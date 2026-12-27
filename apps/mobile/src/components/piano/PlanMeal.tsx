import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Total } from '@/domain/diary';
import { space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Icon } from '../ui/Icon';
import { MealLegend, MealTotals } from '../diario/MealColumns';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

interface Props {
  name: string;
  /** L'orario con cui il pasto viene proposto, se c'è. */
  time: string | null;
  testID?: string;
  /** Gli alimenti del pasto nel piano; senza, "Alimenti nel piano" è spento (RF-130). */
  foods?: {
    /** `menu`: quello aperto sotto la voce (`EntryMenu`). */
    entries: readonly { key: string; row: ReactNode; menu?: ReactNode }[];
    kcal: Total;
    macro: Total;
    onAdd: () => void;
  };
}

/**
 * Un pasto nel Piano (RF-40, RF-130): nome e orario e, con gli alimenti nel piano, le sue voci
 * nelle stesse colonne di Oggi. La riga non si tocca: i pasti si cambiano tutti insieme, da
 * "Modifica" accanto al titolo.
 */
export function PlanMeal({ name, time, testID, foods }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.meal, { borderColor: colors.border }]}>
      <View
        testID={testID}
        accessible
        accessibilityLabel={`${name}${time === null ? '' : `, ${time}`}`}
        style={styles.row}
      >
        <TaraText variant="bodyStrong" numberOfLines={1} style={styles.name}>
          {name}
        </TaraText>
        {time === null ? null : <TaraText color="textSecondary">{time}</TaraText>}
      </View>
      {foods ? (
        <View style={styles.foods}>
          {foods.entries.length > 0 ? (
            <View style={styles.legend}>
              <MealLegend />
            </View>
          ) : null}
          {foods.entries.map(({ key, row, menu }) => (
            <View key={key}>
              {row}
              {menu}
            </View>
          ))}
          {foods.entries.length > 1 ? (
            <MealTotals name={name} kcal={foods.kcal} macro={foods.macro} />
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
    minHeight: touch.min,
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
