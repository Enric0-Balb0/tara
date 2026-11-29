import { useRef } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { TaraText } from '@/components/TaraText';
import { POLICY_URL } from '@/config';
import { useConsent } from '@/data/ConsentProvider';
import { formatDate, formatTime } from '@/domain/format';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Testo delle voci che arrivano con i prossimi task del piano privacy (P3, P5). */
const COMING = 'Arriva con il prossimo aggiornamento';

/**
 * Privacy e consensi (RNF-09a), dal Profilo: lo stato del consenso ai dati di salute e la
 * revoca. Dopo la revoca la guardia di `_layout.tsx` riporta alla schermata del consenso; i
 * dati restano sul telefono. Export (RNF-09c) ed eliminazione dell'account (RNF-09b)
 * arrivano qui con i task P5 e P3.
 */
export default function PrivacyScreen() {
  const { colors } = useTheme();
  const { latest, revoke } = useConsent();
  const revoking = useRef(false);
  const panel = [styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }];

  const granted = latest === null ? null : new Date(latest.granted_at);
  const status =
    granted === null
      ? 'Nessun consenso registrato'
      : `Dato il ${formatDate(granted)} alle ${formatTime(granted)}`;

  const confirmRevoke = () =>
    Alert.alert(
      'Revocare il consenso?',
      'Senza consenso Tara si ferma finché non lo dai di nuovo. I tuoi dati restano su questo telefono.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Revoca',
          style: 'destructive',
          onPress: () => {
            if (revoking.current) return;
            revoking.current = true;
            void revoke().catch((error: unknown) => {
              revoking.current = false;
              console.error('Revoca non salvata', error);
              Alert.alert('Non sono riuscito a revocare il consenso', 'Riprova.');
            });
          },
        },
      ],
    );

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
        <View accessible accessibilityLabel={`Elimina l’account. ${COMING}`} style={panel}>
          <TaraText>Elimina l’account</TaraText>
          <TaraText variant="caption" color="textSecondary">
            {COMING}
          </TaraText>
        </View>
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
