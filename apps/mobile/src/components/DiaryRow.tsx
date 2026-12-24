import { StyleSheet, View } from 'react-native';

import type { FoodState } from '@/domain/food';
import { formatAmount } from '@/domain/format';
import { type Amount, amountText, spokenAmount } from '@/domain/pieces';
import { useFoodColumn } from '@/theme/AppearanceProvider';
import { columns, space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';

import { PressableScale } from './PressableScale';
import { StateTag } from './StateTag';
import { TaraText } from './TaraText';
import { useEntryColumns } from './useEntryColumns';

interface Props {
  name: string;
  state: FoodState;
  amount: Amount;
  unit: 'g' | 'ml';
  /** Nel piano una quantità a pezzi non ripete i grammi: "2 uova" e basta (RF-41). */
  piecesOnly?: boolean;
  kcal: number | null;
  /** I grammi del macro scelto per la seconda colonna (`useFoodColumn`). */
  macro: number | null;
  onPress: () => void;
  /** In Oggi il tocco apre un menù sotto la riga (`EntryMenu`); senza, apre il foglio. */
  menu?: 'closed' | 'open';
}

/**
 * Voce di diario registrata (docs/design.md, "Componenti"): nome, quantità, kcal e il macro
 * scelto (RF-162) nelle colonne fisse, le stesse dell'intestazione del pasto. A pezzi la quantità è "2 uova",
 * con i grammi sotto. Un tocco la modifica, o in Oggi ne apre il menù.
 */
export function DiaryRow({
  name,
  state,
  amount,
  unit,
  piecesOnly = false,
  kcal,
  macro,
  onPress,
  menu,
}: Props) {
  const entry = useEntryColumns();
  const column = useFoodColumn();
  const kcalText = formatAmount(kcal, 'kcal');
  const macroText = formatAmount(macro, 'macro');
  const spoken = [
    `${name}${state === 'cooked' ? ', cotto' : ''}`,
    spokenAmount(amount, unit),
    `${kcalText} kcal`,
    `${macroText} grammi di ${column.spoken}`,
  ].join(', ');
  return (
    <PressableScale
      onPress={onPress}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      accessibilityLabel={spoken}
      {...(menu ? { accessibilityState: { expanded: menu === 'open' } } : null)}
      accessibilityHint={
        menu === undefined
          ? 'Modifica o rimuove l’alimento'
          : menu === 'closed'
            ? 'Mostra le azioni'
            : undefined
      }
      style={styles.row}
    >
      <View style={styles.name}>
        <TaraText numberOfLines={1} style={styles.nameText}>
          {name}
        </TaraText>
        <StateTag state={state} />
      </View>
      {/* "2 fette di pane" chiede più posto dei grammi: la colonna cresce verso il nome, così
          kcal e macro restano allineate. */}
      <View style={{ minWidth: entry.weight, maxWidth: entry.weight * 2 }}>
        <TaraText variant="number" numberOfLines={amount.pieces ? 2 : 1} style={styles.number}>
          {amountText(amount, unit)}
        </TaraText>
        {amount.pieces && !piecesOnly ? (
          <TaraText variant="minimum" color="textSecondary" numberOfLines={1} style={styles.number}>
            {amountText({ ...amount, pieces: null }, unit)}
          </TaraText>
        ) : null}
      </View>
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
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: columns.gap,
    paddingHorizontal: space.m,
  },
  name: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minWidth: 0 },
  nameText: { flexShrink: 1 },
  // Larghezze da useEntryColumns: crescono con il testo, la stessa fonte per righe e legenda.
  number: { textAlign: 'right' },
});
