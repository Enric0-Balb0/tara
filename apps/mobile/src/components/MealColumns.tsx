import { StyleSheet, View } from 'react-native';

import { formatTotal, type Total } from '@/domain/diary';
import { columns, space } from '@/theme/layout';

import { TaraText } from './TaraText';
import { useEntryColumns } from './useEntryColumns';

/** "quantità · kcal · prot." sopra le colonne delle voci; le righe si leggono già per intero. */
export function MealLegend() {
  const entry = useEntryColumns();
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
        style={[styles.number, { width: entry.protein }]}
      >
        prot.
      </TaraText>
    </View>
  );
}

interface TotalsProps {
  /** Il nome del pasto, per il lettore dello schermo. */
  name: string;
  kcal: Total;
  protein: Total;
}

/**
 * La riga dei totali di un pasto, nelle stesse colonne delle voci: "Totale" al posto del nome,
 * kcal e proteine sotto le loro.
 */
export function MealTotals({ name, kcal, protein }: TotalsProps) {
  const entry = useEntryColumns();
  const kcalText = formatTotal(kcal, 'kcal');
  const proteinText = formatTotal(protein, 'macro');
  return (
    <View
      accessible
      accessibilityLabel={`Totale ${name}: ${kcalText} kcal, ${proteinText} grammi di proteine`}
      style={styles.totals}
    >
      <TaraText color="textSecondary" numberOfLines={1} style={styles.name}>
        Totale
      </TaraText>
      <TaraText numberOfLines={1} style={[styles.number, { width: entry.kcal }]}>
        {kcalText}
      </TaraText>
      <TaraText numberOfLines={1} style={[styles.number, { width: entry.protein }]}>
        {proteinText}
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
