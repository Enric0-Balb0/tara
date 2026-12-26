import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { API_URL } from '@/config';
import {
  CONFIRM_WORD,
  deleteAccount,
  deleteAccountFailure,
  freshAccessToken,
  isDeletionConfirmed,
  runAccountDeletion,
} from '@/data/account/accountDeletion';
import { useDatabase } from '@/providers/DatabaseProvider';
import { SharingUnavailableError, sharePersonalExport } from '@/data/account/personalExport';
import { useSession } from '@/providers/SessionProvider';
import { clearSharedDirectory, sharedFile } from '@/data/sharedFilesPorts';
import { supabase } from '@/data/account/supabase';
import { DELETE_ACCOUNT_PROMPT } from '@/domain/privacyPrompts';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Button } from '../ui/Button';
import { showPrompt } from '../ui/showPrompt';
import { TaraText } from '../ui/TaraText';
import { TextField } from '../ui/TextField';

/**
 * "Scarica i miei dati" ed "Elimina l'account", uguali in Privacy e consensi e, senza
 * consenso, in `i-tuoi-dati.tsx`: nessuna delle due azioni chiede un consenso attivo.
 *
 * L'export (RNF-09c) scrive un JSON con tutti i dati dell'utente in un file temporaneo e lo
 * passa al foglio di condivisione; il file resta in cache fino al prossimo export o
 * all'uscita. L'eliminazione dell'account (RNF-09b) chiede due conferme, la seconda scrivendo
 * ELIMINA; dopo, la guardia di `_layout.tsx` porta all'accesso. Con `askDelete` la prima
 * conferma si apre da sola: chi arriva da "Elimina l'account" nel Profilo l'ha già chiesta.
 */
export function PersonalDataActions({ askDelete = false }: { askDelete?: boolean }) {
  const { colors } = useTheme();
  const { session, signOut } = useSession();
  const db = useDatabase();
  const deleting = useRef(false);
  const exporting = useRef(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const confirmDelete = () =>
    showPrompt(DELETE_ACCOUNT_PROMPT, { deleteAccount: () => setConfirmingDelete(true) });
  useEffect(() => {
    if (askDelete) confirmDelete();
  }, [askDelete]);

  const eraseAccount = async () => {
    if (session === null || deleting.current) return;
    deleting.current = true;
    setBusy(true);
    const token = await freshAccessToken(() => supabase.auth.getSession());
    if (token === null) {
      deleting.current = false;
      setBusy(false);
      Alert.alert(
        'Impossibile eliminare l’account',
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
    Alert.alert(
      outcome.kind === 'deleted_local_failed'
        ? 'Dati ancora presenti sul dispositivo'
        : 'Impossibile eliminare l’account',
      deleteAccountFailure(outcome),
    );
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
        Alert.alert('Condivisione non disponibile', 'Il dispositivo non supporta la condivisione di file.');
      } else {
        console.error('Export dei dati non riuscito', error);
        Alert.alert('Impossibile esportare i tuoi dati', 'Riprova.');
      }
    } finally {
      exporting.current = false;
      setExportBusy(false);
    }
  };

  return (
    <View style={styles.actions}>
      <Button
        kind="secondary"
        label="Scarica i miei dati"
        onPress={() => void downloadData()}
        loading={exportBusy}
        testID="scarica-dati"
      />
      <TaraText variant="caption" color="textSecondary">
        File JSON con tutti i tuoi dati presenti su questo dispositivo.
      </TaraText>
      {confirmingDelete ? (
        <View
          style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID="conferma-eliminazione"
        >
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
            label="Elimina definitivamente"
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
  );
}

const styles = StyleSheet.create({
  actions: { gap: space.s },
  panel: {
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
});
