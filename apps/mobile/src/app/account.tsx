import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Section } from '@/components/ui/NavCard';
import { showPrompt } from '@/components/ui/showPrompt';
import { TaraText } from '@/components/ui/TaraText';
import { signOutFailure } from '@/data/account/session';
import { WIPE_PROMPT } from '@/domain/privacyPrompts';
import { useSession } from '@/providers/SessionProvider';
import { useSync } from '@/providers/SyncProvider';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Account, da Impostazioni: uscire, uscire e cancellare i dati dal telefono, eliminare l'account
 * (RNF-09b) sono tre cose diverse, e ognuna dice che cosa succede prima della sua conferma. Il
 * 20/12/2026 Enrico aveva scambiato la seconda per la terza.
 */
export default function AccountScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session, signOut } = useSession();
  const sync = useSync();
  const [wiping, setWiping] = useState(false);

  // Un'uscita non riuscita lo dice, distinguendo la pulizia dall'uscita (session.ts).
  const reportSignOut = (error: unknown) => {
    console.error('Uscita non riuscita', error);
    const { title, message } = signOutFailure(error);
    Alert.alert(title, message);
  };

  // Uscire toglie solo la sessione: il catalogo sul telefono resta per il prossimo accesso.
  const confirmSignOut = () =>
    Alert.alert('Uscire dall’account?', 'Per accedere di nuovo servirà un altro codice via email.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Esci',
        style: 'destructive',
        onPress: () => void signOut({ wipe: false }).catch(reportSignOut),
      },
    ]);

  // Toglie dal telefono i dati dell'utente (RNF-09b). Le modifiche non ancora sul server le
  // protegge la sync: prima un giro, poi l'avviso (spec 6.13).
  // Il giro prima dell'uscita può durare: il pulsante aspetta e un secondo tocco non conta.
  const confirmWipe = () => {
    if (wiping) return;
    showPrompt(WIPE_PROMPT, {
      signOutAndWipe: () => {
        setWiping(true);
        void sync
          .signOutAndWipe(() => signOut({ wipe: true }).catch(reportSignOut))
          .catch(reportSignOut)
          .finally(() => setWiping(false));
      },
    });
  };

  return (
    <ScrollView
      testID="schermata-account"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: space.l + insets.bottom }]}
    >
      <View
        accessible
        accessibilityLabel={`Connesso come ${session?.user.email ?? 'utente senza email'}`}
        style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <TaraText variant="caption" color="textSecondary">
          Connesso come
        </TaraText>
        <TaraText variant="bodyStrong" numberOfLines={1}>
          {session?.user.email ?? '–'}
        </TaraText>
      </View>

      <Section title="Uscita">
        <View style={styles.action}>
          <Button kind="secondary" label="Esci" testID="esci" onPress={confirmSignOut} />
          <TaraText variant="caption" color="textSecondary">
            I dati restano sul dispositivo. Per accedere di nuovo serve un codice via email.
          </TaraText>
        </View>
        <View style={styles.action}>
          <Button
            kind="secondary"
            wrap
            label="Esci e cancella i dati dal dispositivo"
            testID="esci-e-cancella"
            onPress={confirmWipe}
            loading={wiping}
          />
          <TaraText variant="caption" color="textSecondary">
            I dati già sincronizzati restano nel tuo account e tornano disponibili al prossimo accesso.
          </TaraText>
        </View>
      </Section>

      <Section title="Eliminazione">
        <View style={styles.action}>
          {/* Le due conferme stanno in Privacy e consensi, dove si può anche scaricare i dati. */}
          <Button
            kind="secondary"
            danger
            icon="trash"
            label="Elimina l’account"
            testID="elimina-account"
            onPress={() => router.push({ pathname: '/privacy', params: { elimina: '1' } })}
          />
          <TaraText variant="caption" color="textSecondary">
            Account e dati vengono eliminati dal server e dal dispositivo e non si possono recuperare.
          </TaraText>
        </View>
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.xxl },
  panel: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
  action: { gap: space.s, marginBottom: space.s },
});
