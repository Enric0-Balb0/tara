import { StyleSheet, View } from 'react-native';

import { formatAmount } from '@/domain/format';
import { type Amount, amountText, spokenAmount } from '@/domain/pieces';
import type { FoodColumn } from '@/domain/appearance';
import { useFoodColumn } from '@/providers/AppearanceProvider';
import { columns, radius, space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';
import { useEntryColumns } from './useEntryColumns';

export interface PlannedItem {
  key: string;
  name: string;
  amount: Amount;
  unit: 'g' | 'ml';
  kcal: number | null;
  /** I grammi del macro scelto per la seconda colonna (`useFoodColumn`). */
  macro: number | null;
  /** Conferma con la quantità del piano. */
  onConfirm: () => void;
  /** Apre il foglio per cambiare la quantità prima di confermare. */
  onEdit: () => void;
}

function texts({ name, amount, unit, kcal, macro }: PlannedItem, column: FoodColumn) {
  const kcalText = formatAmount(kcal, 'kcal');
  const macroText = formatAmount(macro, 'macro');
  return {
    quantity: amountText(amount, unit),
    kcalText,
    macroText,
    spoken: `${name}, previsto ${spokenAmount(amount, unit)}, ${kcalText} kcal, ${macroText} grammi di ${column.spoken}`,
  };
}

/**
 * Voce prevista dal piano (docs/design.md, "Voce di diario"): bordo tratteggiato, testo
 * attenuato e "Conferma". Un tocco sulla riga permette di cambiare la quantità prima.
 */
export function PlannedRow({ item }: { item: PlannedItem }) {
  const { colors } = useTheme();
  const column = useFoodColumn();
  const { quantity, kcalText, macroText, spoken } = texts(item, column);
  return (
    <View style={[styles.row, { borderColor: colors.borderStrong }]}>
      <PressableScale
        onPress={item.onEdit}
        unstable_pressDelay={ROW_PRESS_DELAY_MS}
        accessibilityLabel={spoken}
        accessibilityHint="Modifica la quantità prima della conferma"
        style={styles.text}
      >
        <TaraText color="textSecondary" numberOfLines={1}>
          {item.name}
        </TaraText>
        {/* Con il testo grande va su due righe invece di tagliare i numeri. */}
        <TaraText variant="caption" color="textSecondary" numberOfLines={2}>
          previsto {quantity}, {kcalText} kcal, {macroText} {column.short}
        </TaraText>
      </PressableScale>
      <PressableScale
        onPress={item.onConfirm}
        accessibilityLabel={`Conferma ${item.name}`}
        style={[styles.confirm, { borderColor: colors.text }]}
      >
        <TaraText variant="bodyStrong">Conferma</TaraText>
      </PressableScale>
    </View>
  );
}

/**
 * Voce prevista dentro un pasto tutto da piano: la stessa griglia delle voci registrate (nome,
 * peso, kcal, macro), attenuata, senza "Conferma" (c'è "Conferma tutto" sotto). Un
 * tocco apre il foglio per confermarla da sola, anche con un'altra quantità.
 */
export function PlannedLine({ item }: { item: PlannedItem }) {
  const entry = useEntryColumns();
  const { quantity, kcalText, macroText, spoken } = texts(item, useFoodColumn());
  return (
    <PressableScale
      onPress={item.onEdit}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      accessibilityLabel={spoken}
      accessibilityHint="Conferma l’alimento, anche con una quantità diversa"
      style={styles.line}
    >
      <TaraText color="textSecondary" numberOfLines={1} style={styles.name}>
        {item.name}
      </TaraText>
      <TaraText
        color="textSecondary"
        numberOfLines={item.amount.pieces ? 2 : 1}
        style={[styles.number, { minWidth: entry.weight, maxWidth: entry.weight * 2 }]}
      >
        {quantity}
      </TaraText>
      <TaraText
        color="textSecondary"
        numberOfLines={1}
        style={[styles.number, { width: entry.kcal }]}
      >
        {kcalText}
      </TaraText>
      <TaraText
        color="textSecondary"
        numberOfLines={1}
        style={[styles.number, { width: entry.macro }]}
      >
        {macroText}
      </TaraText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingLeft: space.m,
    paddingRight: space.xs,
    borderRadius: radius.key,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  text: { flex: 1, minWidth: 0, paddingVertical: space.xs },
  confirm: {
    minHeight: touch.min,
    borderRadius: radius.field,
    borderWidth: 1,
    paddingHorizontal: space.m,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: columns.gap,
    paddingHorizontal: space.m,
  },
  name: { flex: 1, minWidth: 0 },
  // Larghezze da useEntryColumns: crescono con il testo, la stessa fonte per righe e legenda.
  number: { textAlign: 'right' },
});
