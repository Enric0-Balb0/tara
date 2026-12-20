import { StyleSheet, View } from 'react-native';

import type { calorieShares } from '@/domain/nutrition';
import type { MacroToken } from '@/theme/colors';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

type Shares = NonNullable<ReturnType<typeof calorieShares>>;

const MACROS: readonly { key: keyof Shares; label: string; token: MacroToken }[] = [
  { key: 'protein', label: 'proteine', token: 'protein' },
  { key: 'carbs', label: 'carboidrati', token: 'carbs' },
  { key: 'fat', label: 'grassi', token: 'fat' },
];

/**
 * Da dove vengono le calorie: una barra sottile divisa tra i tre macro. I grammi sono già
 * scritti nei campi sopra, nello stesso ordine; il lettore dello schermo dice le percentuali.
 */
export function CalorieShareBar({ shares }: { shares: Shares }) {
  const { colors } = useTheme();
  const spoken = MACROS.map(({ key, label }) => `${label} ${shares[key]}%`).join(', ');
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Da dove vengono le calorie: ${spoken}`}
      style={styles.bar}
    >
      {MACROS.filter(({ key }) => shares[key] > 0).map(({ key, token }) => (
        <View
          key={key}
          style={[styles.share, { flexGrow: shares[key], backgroundColor: colors[token] }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', height: space.s, gap: space.xs },
  // Anche l'1% resta una tacca visibile.
  share: { flexBasis: 0, minWidth: space.xs, borderRadius: radius.label },
});
