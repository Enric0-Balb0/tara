import * as Sharing from 'expo-sharing';
import { useRef, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { showPrompt } from '@/components/showPrompt';
import { TaraText } from '@/components/TaraText';
import { TextField } from '@/components/TextField';
import { API_URL, POLICY_URL } from '@/config';
import {
  CONFIRM_WORD,
  deleteAccount,
  deleteAccountFailure,
  freshAccessToken,
  isDeletionConfirmed,
  runAccountDeletion,
} from '@/data/accountDeletion';
import { useConsent } from '@/data/ConsentProvider';
import { useDatabase, useDatabaseStatus } from '@/data/DatabaseProvider';
import { encryptionStatusLabel } from '@/data/databaseStatus';
import { SharingUnavailableError, sharePersonalExport } from '@/data/personalExport';
import { useSession } from '@/data/SessionProvider';
import { clearSharedDirectory, sharedFile } from '@/data/sharedFilesPorts';
import { supabase } from '@/data/supabase';
import { formatDate, formatTime } from '@/domain/format';
import { DELETE_ACCOUNT_PROMPT, REVOKE_PROMPT } from '@/domain/privacyPrompts';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Privacy e consensi (RNF-09a), dal Profilo: lo stato del consenso ai dati di salute e la
 * revoca. Dopo la revoca la guardia di `_layout.tsx` riporta alla schermata del consenso; i
 * dati restano sul telefono. L'eliminazione dell'account (RNF-09b) chiede due conferme, la
 * seconda scrivendo ELIMINA. L'export (RNF-09c) scrive un JSON con tutti i dati dell'utente
 * in un file temporaneo e lo passa al foglio di condivisione; il file resta in cache fino al
 * prossimo export o all'uscita. La riga "Dati sul telefono" dice se il database è cifrato
 * (RNF-15) o se, per questo avvio, è ancora in chiaro.
 */
export default function PrivacyScreen() {
  const { colors } = useTheme();
  const { latest, revoke } = useConsent();
  const { session, signOut } = useSession();
  const revoking = useRef(false);
  const deleting = useRef(false);
  const exporting = useRef(false);
  const db = useDatabase();
  const { outcome } = useDatabaseStatus();
  const [exportBusy, setExportBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const panel = [styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }];

  const granted = latest === null ? null : new Date(latest.granted_at);
  const status =
    granted === null
      ? 'Nessun consenso registrato'
      : `Dato il ${formatDate(granted)} alle ${formatTime(granted)}`;

  const confirmRevoke = () =>
    showPrompt(REVOKE_PROMPT, {
      revoke: () => {
        if (revoking.current) return;
        revoking.current = true;
        void revoke().catch((error: unknown) => {
          revoking.current = false;
          console.error('Revoca non salvata', error);
          Alert.alert('Non sono riuscito a revocare il consenso', 'Riprova.');
        });
      },
    });

  const confirmDelete = () =>
    showPrompt(DELETE_ACCOUNT_PROMPT, { deleteAccount: () => setConfirmingDelete(true) });

  const eraseAccount = async () => {
    if (session === null || deleting.current) return;
    deleting.current = true;
    setBusy(true);
    const token = await freshAccessToken(() => supabase.auth.getSession());
    if (token === null) {
      deleting.current = false;
      setBusy(false);
      Alert.alert(
        'Account non eliminato',
        deleteAccountFailure({ kind: 'failed', reason: 'unauthorized' }),
      );
      return;
    }
    const outcome = await runAccountDeletion({
      remove: () => deleteAccount(token, { apiUrl: API_URL }),
      wipeAndSignOut: () => signOut({ wipe: true }),
    });
    if (outcome.kind === 'deleted') return; // la guardia di `_layout.tsx` porta all'accesso
    deleting.current = false;
    setBusy(false);
    if (outcome.kind === 'deleted_local_failed') {
      console.error('Pulizia dopo l’eliminazione non riuscita', outcome.cause);
    }
    Alert.alert('Account non eliminato', deleteAccountFailure(outcome));
  };

  const downloadData = async () => {
    if (session === null || exporting.current) return;
    exporting.current = true;
    setExportBusy(true);
    try {
      await sharePersonalExport({
        db,
        userId: session.user.id,
        now: new Date(),
        isSharingAvailable: () => Sharing.isAvailableAsync(),
        clearPrevious: async () => clearSharedDirectory(),
        writeFile: async (name, text) => {
          const file = sharedFile(name);
          file.create({ overwrite: true });
          file.writeSync(text);
          return { uri: file.uri };
        },
        share: (uri) =>
          Sharing.shareAsync(uri, {
            mimeType: 'application/json',
            dialogTitle: 'Scarica i miei dati',
            UTI: 'public.json',
          }),
      });
    } catch (error) {
      if (error instanceof SharingUnavailableError) {
        Alert.alert('Condivisione non disponibile', 'Su questo telefono non posso condividere file.');
      } else {
        console.error('Export dei dati non riuscito', error);
        Alert.alert('Non sono riuscito a preparare i tuoi dati', 'Riprova.');
      }
    } finally {
      exporting.current = false;
      setExportBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Consenso
        </TaraText>
        <View
          accessible
          accessibilityLabel={`Dati di salute. ${status}. Informativa versione ${latest?.policy_version ?? 'nessuna'}`}
          style={panel}
          testID="stato-consenso"
        >
          <TaraText variant="bodyStrong">Dati di salute</TaraText>
          <TaraText variant="caption" color="textSecondary">
            {status}
          </TaraText>
          <TaraText variant="caption" color="textSecondary">
            Informativa versione {latest?.policy_version ?? '–'}
          </TaraText>
        </View>
        <Button kind="secondary" label="Revoca il consenso" onPress={confirmRevoke} />
        <Button
          kind="quiet"
          label="Leggi l’informativa"
          onPress={() => void Linking.openURL(POLICY_URL)}
        />
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          I tuoi dati
        </TaraText>
        <View style={panel} testID="stato-cifratura">
          <TaraText variant="bodyStrong">{encryptionStatusLabel(outcome)}</TaraText>
        </View>
        <Button
          kind="secondary"
          label="Scarica i miei dati"
          onPress={() => void downloadData()}
          loading={exportBusy}
          testID="scarica-dati"
        />
        <TaraText variant="caption" color="textSecondary">
          Un file JSON con tutti i dati che hai su questo telefono.
        </TaraText>
        {confirmingDelete ? (
          <View style={panel} testID="conferma-eliminazione">
            <TaraText variant="bodyStrong">Elimina l’account</TaraText>
            <TaraText variant="caption" color="textSecondary">
              Per confermare scrivi {CONFIRM_WORD}.
            </TaraText>
            <TextField
              label={`Scrivi ${CONFIRM_WORD}`}
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!busy}
              testID="campo-elimina"
              autoFocus
            />
            <Button
              label="Elimina per sempre"
              onPress={() => void eraseAccount()}
              disabled={!isDeletionConfirmed(typed) || busy}
              loading={busy}
              testID="elimina-per-sempre"
            />
            <Button
              kind="quiet"
              label="Annulla"
              testID="annulla-eliminazione"
              disabled={busy}
              onPress={() => {
                setConfirmingDelete(false);
                setTyped('');
              }}
            />
          </View>
        ) : (
          <Button kind="secondary" label="Elimina l’account" onPress={confirmDelete} />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  section: { gap: space.s },
  panel: {
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
});
