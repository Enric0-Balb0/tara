import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppearancePreview } from '@/components/profilo/AppearancePreview';
import { BackHeader } from '@/components/ui/BackHeader';
import { Segmented } from '@/components/ui/Segmented';
import { SwitchCard } from '@/components/ui/SwitchCard';
import { TaraText } from '@/components/ui/TaraText';
import {
  type Appearance,
  FOOD_COLUMNS,
  GOAL_DISPLAYS,
  isShown,
  withRow,
} from '@/domain/appearance';
import { useAppearance } from '@/providers/AppearanceProvider';
import { space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

// Sotto questa altezza l'anteprima ferma lascerebbe poco posto alle scelte: scorre con loro.
const PINNED_MIN_HEIGHT = 640;

const GOAL_NOTES: Record<Appearance['goals'], string> = {
  logged: 'Valore registrato e target, ad esempio 49 / 240.',
  remaining: 'Differenza rispetto al target, ad esempio 191 g rimasti, oppure +12 g se superato.',
};

/**
 * "Oggi e Piano" (RF-162), da Impostazioni: che cosa mostrano Oggi e gli elenchi di alimenti. Ogni
 * scelta si salva subito e si vede nell'anteprima in alto, fatta con i componenti veri.
 */
export default function TodayAndPlanScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const pinned = useWindowDimensions().height >= PINNED_MIN_HEIGHT;
  const { appearance, change } = useAppearance();
  const water = isShown(appearance.hidden, 'water');

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <BackHeader title="Oggi e Piano" testID="oggi-e-piano-indietro" />
      {/* L'anteprima resta ferma in alto: le scelte in fondo si vedono senza tornare su. */}
      {pinned ? (
        <View style={styles.preview}>
          <AppearancePreview />
        </View>
      ) : null}
      <ScrollView
        testID="oggi-e-piano-scelte"
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingBottom: space.xxxl + insets.bottom }]}
      >
        {pinned ? null : <AppearancePreview />}
        <Group title="Target in Oggi" note={GOAL_NOTES[appearance.goals]}>
          <Segmented
            label="Target in Oggi"
            options={GOAL_DISPLAYS}
            selectedKey={appearance.goals}
            onSelect={(goals) => change({ goals })}
          />
        </Group>

        <Group title="Righe visibili in Oggi">
          <SwitchCard
            testID="mostra-acqua"
            title="Acqua"
            purpose="Riga dell’acqua sotto i target, con i pulsanti per registrarla."
            note={water ? null : 'La riga è nascosta: acqua registrata e target restano salvati.'}
            on={water}
            onChange={(shown) => change({ hidden: withRow(appearance.hidden, 'water', shown) })}
          />
          <TaraText variant="caption" color="textSecondary">
            Kcal, proteine, carboidrati e grassi sono sempre visibili.
          </TaraText>
        </Group>

        <Group
          title="Seconda colonna degli alimenti"
          note="Valore mostrato accanto alle kcal in Oggi e nel Piano."
        >
          <Segmented
            label="Seconda colonna degli alimenti"
            options={FOOD_COLUMNS}
            selectedKey={appearance.column}
            onSelect={(column) => change({ column })}
          />
        </Group>

        <Group title="Traguardi">
          <SwitchCard
            testID="mostra-traguardi"
            title="Mostra i traguardi"
            purpose="Traguardi per giornate, pesate e ricette: nel Profilo e, quando ne raggiungi uno, anche in Oggi."
            note={appearance.achievements ? null : 'I traguardi sono nascosti, ma i conteggi continuano ad aggiornarsi.'}
            on={appearance.achievements}
            onChange={(achievements) => change({ achievements })}
          />
        </Group>
      </ScrollView>
    </View>
  );
}

/** Un gruppo di scelte: il titolo, i controlli e, sotto, che cosa cambia. */
function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <TaraText variant="minimum" color="textSecondary" accessibilityRole="header">
        {title}
      </TaraText>
      {children}
      {note === undefined ? null : (
        <TaraText variant="caption" color="textSecondary">
          {note}
        </TaraText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  preview: { paddingHorizontal: space.l, paddingVertical: space.s },
  content: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.xl },
  group: { gap: space.s },
});
