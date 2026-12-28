import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { KeyboardScreen } from '@/components/ui/KeyboardScreen';
import { PersonalDataActions } from '@/components/profilo/PersonalDataActions';
import { showPrompt } from '@/components/ui/showPrompt';
import { TaraText } from '@/components/ui/TaraText';
import { useConsent } from '@/providers/ConsentProvider';
import { useDatabaseStatus } from '@/providers/DatabaseProvider';
import { encryptionStatusLabel } from '@/data/database/databaseStatus';
import { formatDate, formatTime } from '@/domain/format';
import { REVOKE_PROMPT } from '@/domain/privacyPrompts';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Privacy e consensi (RNF-09a), dal Profilo e da Impostazioni: lo stato del consenso ai dati di salute e la
 * revoca. Dopo la revoca la guardia di `_layout.tsx` riporta alla schermata del consenso; i
 * dati restano sul telefono e sul server, e da lì si scaricano o si eliminano
 * (`i-tuoi-dati.tsx`). Export ed eliminazione dell'account sono in `PersonalDataActions`. La
 * riga "Dati sul telefono" dice se il database è cifrato (RNF-15) o se, per questo avvio, è
 * ancora in chiaro. Con `elimina` ("Elimina l'account" in Account) parte già dalla prima
 * conferma dell'eliminazione.
 */
export default function PrivacyScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { elimina } = useLocalSearchParams<{ elimina?: string }>();
  const { latest, revoke } = useConsent();
  const revoking = useRef(false);
  const { outcome } = useDatabaseStatus();
  const panel = [styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }];

  const granted = latest === null ? null : new Date(latest.granted_at);
  const status =
    granted === null
      ? 'Nessun consenso registrato'
      : `Fornito il ${formatDate(granted)} alle ${formatTime(granted)}`;

  const confirmRevoke = () =>
    showPrompt(REVOKE_PROMPT, {
      revoke: () => {
        if (revoking.current) return;
        revoking.current = true;
        void revoke().catch((error: unknown) => {
          revoking.current = false;
          console.error('Revoca non salvata', error);
          Alert.alert('Impossibile revocare il consenso', 'Riprova.');
        });
      },
    });

  return (
    <KeyboardScreen>
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
        keyboardShouldPersistTaps="handled"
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
            testID="leggi-informativa"
            onPress={() => router.push('/informativa')}
          />
        </View>

        <View style={styles.section}>
          <TaraText variant="minimum" color="textSecondary">
            I tuoi dati
          </TaraText>
          <View style={panel} testID="stato-cifratura">
            <TaraText variant="bodyStrong">{encryptionStatusLabel(outcome)}</TaraText>
          </View>
          <PersonalDataActions askDelete={elimina === '1'} />
        </View>
      </ScrollView>
    </KeyboardScreen>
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
