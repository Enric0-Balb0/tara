import { StyleSheet, View } from 'react-native';

import { foodColumn, isShown } from '@/domain/appearance';
import { formatAmount } from '@/domain/format';
import { macroGoal, waterGoal } from '@/domain/goalDisplay';
import { useAppearance } from '@/providers/AppearanceProvider';
import { avatarSize, radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { ProfileAvatar } from '../ui/Avatar';
import { DiaryRow } from '../diario/DiaryRow';
import { GOAL_MACROS, GoalColumns, GoalRow, WATER_KEY } from '../diario/GoalRow';
import { MealLegend } from '../diario/MealColumns';
import { TaraText } from '../ui/TaraText';
import { WaterLine } from '../diario/WaterRow';

// Un esempio fisso: i numeri della tavola di Oggi, non il diario di chi guarda.
const PROTEIN = GOAL_MACROS[0]!;
const LOGGED = { amount: 49, incomplete: false };
const TARGET = 240;
const WATER = { ml: 1250, target: 3000 };
const FOOD = {
  name: 'Riso basmati',
  quantity: 80,
  kcal: 281,
  macros: { protein_g: 6.8, carbs_g: 62.4, fat_g: 0.6 },
};

/**
 * Anteprima di Oggi in "Personalizza" (RF-162), con i componenti veri: intestazione con
 * l'avatar, una riga degli obiettivi, l'acqua se è in vista e un alimento. Non si tocca, e il
 * lettore dello schermo la legge come una cosa sola.
 */
export function AppearancePreview() {
  const { colors } = useTheme();
  const { goals, hidden, column: columnKey } = useAppearance().appearance;
  const column = foodColumn(columnKey);
  const macro = FOOD.macros[column.code];
  const water = isShown(hidden, 'water');
  const spoken = [
    `Anteprima di Oggi. Proteine ${macroGoal(goals, LOGGED, TARGET).spoken}`,
    water ? `Acqua ${waterGoal(goals, WATER.ml, WATER.target).spoken}` : null,
    `${FOOD.name}, ${FOOD.quantity} grammi, ${FOOD.kcal} kcal, ${formatAmount(macro, 'macro')} grammi di ${column.spoken}`,
  ]
    .filter((part) => part !== null)
    .join('. ');
  return (
    <View
      testID="anteprima"
      accessible
      accessibilityLabel={spoken}
      style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.stack}
      >
        <View style={styles.header}>
          <TaraText variant="section">Oggi</TaraText>
          <ProfileAvatar size={avatarSize.header} />
        </View>
        <GoalColumns keys={[PROTEIN.code, ...(water ? [WATER_KEY] : [])]}>
          <GoalRow macro={PROTEIN} logged={LOGGED} target={TARGET} display={goals} />
          {water ? <WaterLine {...WATER} display={goals} /> : null}
        </GoalColumns>
        <View style={[styles.food, { borderColor: colors.border }]}>
          <View style={styles.legend}>
            <MealLegend />
          </View>
          <DiaryRow
            name={FOOD.name}
            state="raw"
            amount={{ quantity: FOOD.quantity, pieces: null }}
            unit="g"
            kcal={FOOD.kcal}
            macro={macro}
            onPress={() => undefined}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.panel, borderWidth: 1, padding: space.l },
  stack: { gap: space.m },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // Le voci hanno già il loro rientro: la riga arriva ai bordi della scheda, come in Oggi.
  food: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.m,
    marginHorizontal: -space.m,
  },
  legend: { alignItems: 'flex-end', paddingHorizontal: space.m },
});
