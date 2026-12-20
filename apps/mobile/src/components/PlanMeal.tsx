import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Total } from '@/domain/diary';
import { space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { MealLegend, MealTotals } from './MealColumns';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  name: string;
  /** L'orario con cui il pasto viene proposto, se c'è. */
  time: string | null;
  onEdit: () => void;
  testID?: string;
  /** Gli alimenti del pasto nel piano; senza, "Alimenti nel piano" è spento (RF-130). */
  foods?: {
    entries: readonly { key: string; row: ReactNode }[];
    kcal: Total;
    protein: Total;
    onAdd: () => void;
  };
}

/**
 * Un pasto nel Piano (RF-40, RF-130): nome e orario in una riga che apre la modifica dei pasti
 * e, con gli alimenti nel piano, le sue voci nelle stesse colonne di Oggi.
 */
export function PlanMeal({ name, time, onEdit, testID, foods }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.meal, { borderColor: colors.border }]}>
      <PressableScale
        testID={testID}
        onPress={onEdit}
        accessibilityLabel={`Modifica ${name}${time === null ? '' : `, ${time}`}`}
        style={styles.row}
      >
        <TaraText variant="bodyStrong" numberOfLines={1} style={styles.name}>
          {name}
        </TaraText>
        {time === null ? null : <TaraText color="textSecondary">{time}</TaraText>}
        <Icon name="chevronRight" color="textSecondary" size={20} />
      </PressableScale>
      {foods ? (
        <View style={styles.foods}>
          {foods.entries.length > 0 ? (
            <View style={styles.legend}>
              <MealLegend />
            </View>
          ) : null}
          {foods.entries.map(({ key, row }) => (
            <View key={key}>{row}</View>
          ))}
          {foods.entries.length > 1 ? (
            <MealTotals name={name} kcal={foods.kcal} protein={foods.protein} />
          ) : null}
          <PressableScale
            onPress={foods.onAdd}
            accessibilityLabel={`Aggiungi al piano: ${name}`}
            style={styles.add}
          >
            <Icon name="plus" color="textSecondary" size={18} />
            <TaraText color="textSecondary">Aggiungi alimento</TaraText>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  meal: { borderTopWidth: StyleSheet.hairlineWidth },
  row: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  name: { flex: 1, minWidth: 0 },
  foods: { paddingBottom: space.s },
  legend: { alignItems: 'flex-end', paddingHorizontal: space.m },
  add: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    paddingHorizontal: space.m,
  },
});
