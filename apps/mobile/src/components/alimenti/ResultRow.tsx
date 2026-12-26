import { StyleSheet, View } from 'react-native';

import { type FoodState, stateLabel } from '@/domain/food';
import { formatAmount } from '@/domain/format';
import { amountFor } from '@/domain/label';
import { columns, space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from '../ui/PressableScale';
import { menuRowProps } from '../ui/RowMenu';
import { StateTag } from './StateTag';
import { TaraText } from '../ui/TaraText';

interface Props {
  name: string;
  state: FoodState;
  /** Metodo di cottura dei cotti, sotto il nome in secondo piano. */
  cooking?: string | null;
  /** Marca di un prodotto personale (RF-02), sotto il nome prima della cottura. */
  brand?: string | null;
  kcalPer100: number | null;
  proteinPer100: number | null;
  /** Il peso intero, se è una ricetta: kcal e proteine sono di tutta, non per 100 g (RF-26). */
  recipeWeightG?: number | null;
  onPress: () => void;
  /** Il tocco apre un menù sotto la riga (`FoodMenu`); senza, apre la scheda. */
  menu?: 'closed' | 'open';
}

/**
 * Risultato di ricerca: nome, "cotto" se serve (il crudo è il predefinito) con la cottura
 * sotto, kcal e proteine per 100 g; di una ricetta il totale, e sotto il nome lo dice.
 */
export function ResultRow({
  name,
  state,
  cooking = null,
  brand = null,
  kcalPer100,
  proteinPer100,
  recipeWeightG = null,
  onPress,
  menu,
}: Props) {
  const { colors } = useTheme();
  const grams = recipeWeightG ?? 100;
  const kcal = formatAmount(amountFor(kcalPer100, grams), 'kcal');
  const protein = formatAmount(amountFor(proteinPer100, grams), 'macro');
  const weight = formatAmount(grams, 'grams');
  const isRecipe = recipeWeightG !== null;
  const label = isRecipe ? 'ricetta' : stateLabel(state, cooking);
  const whole = isRecipe ? `ricetta intera · ${weight} g` : null;
  const detail = [brand, cooking, whole].filter((text) => text !== null).join(' · ');
  const basis = isRecipe ? `per la ricetta intera, ${weight} grammi` : 'per 100 grammi';
  return (
    <PressableScale
      onPress={onPress}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      accessibilityLabel={`${name}${brand ? `, ${brand}` : ''}${label ? `, ${label}` : ''}, ${kcal} kcal e ${protein} grammi di proteine ${basis}`}
      {...menuRowProps(menu)}
      style={[styles.row, { borderBottomColor: colors.border }]}
    >
      <View style={styles.text}>
        <View style={styles.name}>
          {/* Due righe: molti nomi del catalogo si distinguono solo in fondo. */}
          <TaraText numberOfLines={2} style={styles.shrink}>
            {name}
          </TaraText>
          <StateTag state={state} />
        </View>
        {detail !== '' ? (
          <TaraText variant="minimum" color="textSecondary" numberOfLines={1}>
            {detail}
          </TaraText>
        ) : null}
      </View>
      <View style={styles.value}>
        <TaraText variant="number">{kcal}</TaraText>
        <TaraText variant="minimum" color="textSecondary">
          kcal
        </TaraText>
      </View>
      <View style={styles.value}>
        <TaraText variant="number" color="protein">
          {protein}
        </TaraText>
        <TaraText variant="minimum" color="textSecondary">
          prot.
        </TaraText>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: columns.gap,
    paddingHorizontal: space.l,
    // Con il nome su due righe e il dettaglio sotto, il testo non tocca la linea.
    paddingVertical: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  shrink: { flexShrink: 1 },
  value: { width: columns.weight, alignItems: 'flex-end' },
});
