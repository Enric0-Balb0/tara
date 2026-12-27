import { StyleSheet, View } from 'react-native';

import { formatNumber } from '@/domain/format';
import type { GoalDisplay } from '@/domain/appearance';
import { waterGoal } from '@/domain/goalDisplay';
import { space, touch, verticalSlop } from '@/theme/layout';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

import { GoalBar } from '../ui/GoalBar';
import { GoalLine, WATER_KEY } from './GoalRow';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

// Pillole basse a vista, ma il tocco resta di 44: il resto lo dà hitSlop, solo in verticale
// perché tra una pillola e l'altra ci sono 4 dp.
const PILL_HEIGHT = touch.min - space.s;
const PILL_SLOP = verticalSlop(PILL_HEIGHT);

interface LineProps {
  /** Gli ml bevuti nel giorno mostrato. */
  ml: number;
  /** Il target dell'acqua del tipo di giornata, in ml; null se non impostato. */
  target: number | null;
  /** "Registrato" o "Rimanente" (RF-162). */
  display: GoalDisplay;
  /** Il giorno mostrato: cambiandolo la barra salta al valore nuovo, senza passaggio. */
  day?: string;
}

/**
 * La riga "Acqua" senza pulsanti, come quelle dei macro: "Acqua" nella colonna dei nomi, la
 * barra sottile (solo con un target) e "1,25 / 3 l" nella colonna dei valori, così la barra
 * finisce dove finiscono le altre.
 */
export function WaterLine({ ml, target, display, day }: LineProps) {
  const goal = waterGoal(display, ml, target);
  return (
    <GoalLine
      id={WATER_KEY}
      name={
        <TaraText variant="bodyStrong" numberOfLines={1}>
          Acqua
        </TaraText>
      }
      bar={target === null ? null : <GoalBar color="text" logged={ml} target={target} day={day} />}
      value={goal.value}
      rest={goal.rest}
      testID="acqua-totale"
      accessibilityLabel={goal.spoken}
    />
  );
}

interface Props extends LineProps {
  increments: readonly number[];
  /** I ml dell'ultima aggiunta del giorno, che "Annulla" toglie; null se non c'è. */
  lastAdded: number | null;
  onAdd: (ml: number) => void;
  onUndo: () => void;
}

/**
 * Acqua del giorno (RF-60), l'ultima riga della scheda degli obiettivi. Sotto la riga, allineati
 * a destra, "Annulla +500", che dice cosa toglie, e una pillola per incremento.
 */
export function WaterRow({ increments, lastAdded, onAdd, onUndo, ...line }: Props) {
  const { colors } = useTheme();
  return (
    <View testID="acqua" style={styles.stack}>
      <WaterLine {...line} />
      <View style={styles.actions}>
        {lastAdded === null ? null : (
          <PressableScale
            testID="acqua-annulla"
            onPress={onUndo}
            accessibilityLabel={`Annulla l'ultima aggiunta di ${formatNumber(lastAdded, 0)} millilitri`}
            hitSlop={PILL_SLOP}
            style={[styles.pill, styles.undo, { borderColor: colors.borderStrong }]}
          >
            <TaraText variant="caption" style={styles.pillText}>
              Annulla +{formatNumber(lastAdded, 0)}
            </TaraText>
          </PressableScale>
        )}
        {increments.map((step) => (
          <PressableScale
            key={step}
            testID={`acqua-${step}`}
            onPress={() => onAdd(step)}
            accessibilityLabel={`Aggiungi ${formatNumber(step, 0)} millilitri d'acqua`}
            hitSlop={PILL_SLOP}
            style={[styles.pill, { backgroundColor: colors.raised }]}
          >
            <TaraText variant="caption" style={styles.pillText}>
              +{formatNumber(step, 0)}
            </TaraText>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.s },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: space.xs,
  },
  pill: {
    height: PILL_HEIGHT,
    minWidth: touch.min,
    paddingHorizontal: space.s,
    borderRadius: PILL_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { fontFamily: textStyles.bodyStrong.fontFamily },
  // "Annulla" un po' staccato dagli incrementi: toglie, non aggiunge.
  undo: { borderWidth: 1, marginRight: space.xs },
});
