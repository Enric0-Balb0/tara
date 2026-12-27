import { StyleSheet, View } from 'react-native';

import { formatTotal, type Total } from '@/domain/diary';
import { useFoodColumn } from '@/providers/AppearanceProvider';
import { columns, space } from '@/theme/layout';

import { TaraText } from '../ui/TaraText';
import { useEntryColumns } from './useEntryColumns';

/**
 * "quantità · kcal · prot." sopra le colonne delle voci, con il macro scelto in "Personalizza"
 * (RF-162); le righe si leggono già per intero.
 */
export function MealLegend() {
  const entry = useEntryColumns();
  const column = useFoodColumn();
  return (
    <View
      style={styles.legend}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <TaraText
        variant="minimum"
        color="textSecondary"
        style={[styles.number, { width: entry.weight }]}
      >
        quantità
      </TaraText>
      <TaraText
        variant="minimum"
        color="textSecondary"
        style={[styles.number, { width: entry.kcal }]}
      >
        kcal
      </TaraText>
      <TaraText
        variant="minimum"
        color="textSecondary"
        style={[styles.number, { width: entry.macro }]}
      >
        {column.short}
      </TaraText>
    </View>
  );
}

interface TotalsProps {
  /** Il nome del pasto, per il lettore dello schermo. */
  name: string;
  kcal: Total;
  /** Il totale del macro della seconda colonna. */
  macro: Total;
}

/**
 * La riga dei totali di un pasto, nelle stesse colonne delle voci: "Totale" al posto del nome,
 * kcal e macro sotto i loro.
 */
export function MealTotals({ name, kcal, macro }: TotalsProps) {
  const entry = useEntryColumns();
  const column = useFoodColumn();
  const kcalText = formatTotal(kcal, 'kcal');
  const macroText = formatTotal(macro, 'macro');
  return (
    <View
      accessible
      accessibilityLabel={`Totale ${name}: ${kcalText} kcal, ${macroText} grammi di ${column.spoken}`}
      style={styles.totals}
    >
      <TaraText color="textSecondary" numberOfLines={1} style={styles.name}>
        Totale
      </TaraText>
      <TaraText numberOfLines={1} style={[styles.number, { width: entry.kcal }]}>
        {kcalText}
      </TaraText>
      <TaraText numberOfLines={1} style={[styles.number, { width: entry.macro }]}>
        {macroText}
      </TaraText>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', gap: columns.gap },
  // Larghezze da useEntryColumns: crescono con il testo, la stessa fonte per righe e legenda.
  number: { textAlign: 'right' },
  name: { flex: 1, minWidth: 0 },
  totals: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: columns.gap,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
  },
});
