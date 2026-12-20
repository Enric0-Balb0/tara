import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { formatAmount } from '@/domain/format';
import {
  DETAILS_TITLE,
  formatPortions,
  MISSING_VALUE_TEXT,
  recipeSummary,
  type RecipeSize,
  spokenGrams,
  spokenKcal,
  spokenPortion,
  spokenShares,
  SUMMARY_MACROS,
  type SummaryMacro,
} from '@/domain/recipeSummary';
import type { MacroToken } from '@/theme/colors';
import { radius, space, touch } from '@/theme/layout';
import { durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

const TOKENS: Record<SummaryMacro, MacroToken> = {
  protein_g: 'protein',
  carbs_g: 'carbs',
  fat_g: 'fat',
};

interface Props {
  /** I valori della ricetta per 100 g, per codice; un nutriente ignoto è assente. */
  per100: Readonly<Record<string, number | null | undefined>>;
  size: RecipeSize;
}

/**
 * Riepilogo di una ricetta (RF-26; docs/design.md, "Riepilogo della ricetta"): i valori di
 * tutta la ricetta, da dove vengono le calorie, una porzione e, con un tocco, il resto. Prende
 * il posto dell'etichetta per 100 g, che è solo dei singoli alimenti. I colori dei macro sono
 * quelli scelti dall'utente, ma ogni numero ha accanto il suo nome.
 */
export function RecipeSummary({ per100, size }: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const { totalWeightG, whole, shares, portion, details } = recipeSummary(per100, size);
  const missing =
    Object.values(whole).some((amount) => amount === null) ||
    (open && details.some((row) => row.amount === null));

  return (
    <View
      testID="riepilogo-ricetta"
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.between}>
        <TaraText variant="section" accessibilityRole="header">
          Tutta la ricetta
        </TaraText>
        <TaraText
          variant="caption"
          color="textSecondary"
          accessibilityLabel={spokenGrams(totalWeightG, 'grams')}
        >
          {formatAmount(totalWeightG, 'grams')} g
        </TaraText>
      </View>

      <View accessible accessibilityLabel={spokenKcal(whole.energy_kcal)} style={styles.kcal}>
        <TaraText variant="total">{formatAmount(whole.energy_kcal, 'kcal')}</TaraText>
        <TaraText color="textSecondary">kcal</TaraText>
      </View>

      {shares ? (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={spokenShares(shares)}
          style={styles.bar}
        >
          {SUMMARY_MACROS.filter(({ code }) => shares[code] > 0).map(({ code }) => (
            <View
              key={code}
              style={[
                styles.share,
                { flexGrow: shares[code], backgroundColor: colors[TOKENS[code]] },
              ]}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.columns}>
        {SUMMARY_MACROS.map(({ code, label }) => (
          <View
            key={code}
            accessible
            accessibilityLabel={`${label} ${spokenGrams(whole[code])}`}
            style={styles.column}
          >
            <TaraText variant="figure">
              {formatAmount(whole[code], 'macro')}
              {/* Un valore che manca è un trattino, senza unità. */}
              <TaraText variant="caption" color="textSecondary">
                {whole[code] === null ? '' : ' g'}
              </TaraText>
            </TaraText>
            <TaraText
              variant="bodyStrong"
              color={TOKENS[code]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {label}
            </TaraText>
            {/* La quota scritta: la barra si legge anche senza distinguere i colori. */}
            {shares ? (
              <TaraText variant="minimum" color="textSecondary">
                {shares[code]}% kcal
              </TaraText>
            ) : null}
          </View>
        ))}
      </View>

      {portion ? (
        <View
          accessible
          accessibilityLabel={spokenPortion(portion)}
          testID="porzione-ricetta"
          style={[styles.block, { borderColor: colors.border }]}
        >
          <View style={styles.between}>
            <TaraText color="textSecondary" style={styles.shrink}>
              <TaraText variant="bodyStrong">1 porzione</TaraText> di{' '}
              {formatPortions(portion.count)} · {formatAmount(portion.grams, 'grams')} g
            </TaraText>
            <TaraText color="textSecondary">
              <TaraText variant="number">
                {formatAmount(portion.amounts.energy_kcal, 'kcal')}
              </TaraText>{' '}
              kcal
            </TaraText>
          </View>
          {/* Sotto le colonne dei macro, ognuno con il suo nome: mai solo il colore. */}
          <View style={styles.columns}>
            {SUMMARY_MACROS.map(({ code, short }) => (
              <TaraText key={code} variant="caption" color="textSecondary" style={styles.column}>
                <TaraText variant="number" color={TOKENS[code]}>
                  {formatAmount(portion.amounts[code], 'macro')}
                </TaraText>
                {portion.amounts[code] === null ? ` ${short}` : ` g ${short}`}
              </TaraText>
            ))}
          </View>
        </View>
      ) : null}

      <View style={[styles.more, { borderColor: colors.border }]}>
        <PressableScale
          onPress={() => setOpen((current) => !current)}
          accessibilityLabel={DETAILS_TITLE}
          accessibilityState={{ expanded: open }}
          testID="altri-valori"
          style={styles.toggle}
        >
          <TaraText color="textSecondary" style={styles.shrink}>
            {DETAILS_TITLE}
          </TaraText>
          <Icon name={open ? 'chevronUp' : 'chevronDown'} color="textSecondary" size={20} />
        </PressableScale>
        {open ? (
          <Animated.View entering={FadeIn.duration(durations.quick)} style={styles.details}>
            {details.map((row) => (
              <View
                key={row.code}
                accessible
                accessibilityLabel={`${row.label} ${spokenGrams(row.amount, row.kind)}`}
                style={styles.between}
              >
                <TaraText>{row.label}</TaraText>
                <TaraText variant="number">
                  {formatAmount(row.amount, row.kind)}
                  {row.amount === null ? '' : ' g'}
                </TaraText>
              </View>
            ))}
          </Animated.View>
        ) : null}
        {missing ? (
          <TaraText variant="caption" color="textSecondary" style={styles.note}>
            {MISSING_VALUE_TEXT}
          </TaraText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingTop: space.l,
    gap: space.m,
  },
  between: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: space.s,
  },
  shrink: { flexShrink: 1 },
  kcal: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  bar: { flexDirection: 'row', height: 14, gap: 3 },
  // Anche l'1% resta una tacca visibile.
  share: { flexBasis: 0, minWidth: 4, borderRadius: radius.label },
  columns: { flexDirection: 'row', gap: space.m },
  column: { flex: 1 },
  block: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.m, gap: space.xs },
  more: { borderTopWidth: StyleSheet.hairlineWidth },
  toggle: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s,
  },
  details: { gap: space.s, paddingBottom: space.l },
  note: { paddingBottom: space.l },
});
