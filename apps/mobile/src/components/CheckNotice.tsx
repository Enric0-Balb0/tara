import { StyleSheet } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { Notice } from '@/domain/addedNotice';
import { space } from '@/theme/layout';
import { durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { TaraText } from './TaraText';

/**
 * Un esito positivo in cima a una lista, con la spunta: "Alimento aggiunto a Pranzo: …". Resta
 * finché la schermata lo tiene, senza timer; con una `key` nuova ricompare in dissolvenza.
 */
export function CheckNotice({ text, spoken }: Notice) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={FadeIn.duration(durations.entry)}
      accessibilityLiveRegion="polite"
      style={[styles.notice, { borderColor: colors.border }]}
    >
      <Icon name="check" color="text" size={20} />
      <TaraText variant="bodyStrong" accessibilityLabel={spoken} style={styles.text}>
        {text}
      </TaraText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    marginBottom: space.m,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flexShrink: 1 },
});
