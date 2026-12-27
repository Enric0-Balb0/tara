import { StyleSheet, View } from 'react-native';

import type { CalorieShares } from '@/domain/nutrition';
import { spokenShares, SUMMARY_MACROS, type SummaryMacro } from '@/domain/recipeSummary';
import type { MacroToken } from '@/theme/colors';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const TOKENS: Record<SummaryMacro, MacroToken> = {
  protein_g: 'protein',
  carbs_g: 'carbs',
  fat_g: 'fat',
};

interface Props {
  shares: CalorieShares;
  /** Sottile nella scheda dei target del Piano, alta nel riepilogo di una ricetta. */
  thin?: boolean;
}

/**
 * Da dove vengono le calorie: una barra divisa tra i tre macro. I grammi, con i nomi dei macro
 * nello stesso ordine, li scrive chi la usa; il lettore dello schermo dice le percentuali.
 */
export function CalorieShareBar({ shares, thin = false }: Props) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={spokenShares(shares)}
      style={[styles.bar, thin ? styles.thin : styles.tall]}
    >
      {SUMMARY_MACROS.filter(({ code }) => shares[code] > 0).map(({ code }) => (
        <View
          key={code}
          style={[styles.share, { flexGrow: shares[code], backgroundColor: colors[TOKENS[code]] }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row' },
  thin: { height: space.s, gap: space.xs },
  tall: { height: 14, gap: 3 },
  // Anche l'1% resta una tacca visibile.
  share: { flexBasis: 0, minWidth: space.xs, borderRadius: radius.label },
});
