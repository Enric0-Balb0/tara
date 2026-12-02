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
import { useSession } from '@/data/SessionProvider';
import { supabase } from '@/data/supabase';
import { formatDate, formatTime } from '@/domain/format';
import { DELETE_ACCOUNT_PROMPT, REVOKE_PROMPT } from '@/domain/privacyPrompts';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Testo della voce che arriva con il prossimo task del piano privacy (P5). */
const COMING = 'Arriva con il prossimo aggiornamento';

/**
 * Privacy e consensi (RNF-09a), dal Profilo: lo stato del consenso ai dati di salute e la
 * revoca. Dopo la revoca la guardia di `_layout.tsx` riporta alla schermata del consenso; i
 * dati restano sul telefono. L'eliminazione dell'account (RNF-09b) chiede due conferme, la
 * seconda scrivendo ELIMINA; l'export (RNF-09c) arriva qui con il task P5.
 */
export default function PrivacyScreen() {
  const { colors } = useTheme();
  const { latest, revoke } = useConsent();
  const { session, signOut } = useSession();
  const revoking = useRef(false);
  const deleting = useRef(false);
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
        <View accessible accessibilityLabel={`Scarica i miei dati. ${COMING}`} style={panel}>
          <TaraText>Scarica i miei dati</TaraText>
          <TaraText variant="caption" color="textSecondary">
            {COMING}
          </TaraText>
        </View>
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
