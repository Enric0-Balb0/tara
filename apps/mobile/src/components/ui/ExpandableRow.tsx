import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { space, touch } from '@/theme/layout';
import { durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  title: string;
  /** Una linea la separa dalla riga sopra. */
  divided: boolean;
  testID?: string;
  children: ReactNode;
}

/**
 * Riga che si apre sul posto, chiusa all'inizio e indipendente dalle altre: il titolo con la
 * freccia, poi il contenuto. Il lettore dello schermo dice "espanso" o "compresso".
 */
export function ExpandableRow({ title, divided, testID, children }: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={divided ? [styles.divided, { borderColor: colors.border }] : null}>
      <PressableScale
        onPress={() => setOpen((current) => !current)}
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        testID={testID}
        style={styles.head}
      >
        <TaraText variant="bodyStrong" style={styles.title}>
          {title}
        </TaraText>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} color="textSecondary" size={20} />
      </PressableScale>
      {open ? (
        <Animated.View entering={FadeIn.duration(durations.quick)} style={styles.body}>
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  divided: { borderTopWidth: 1 },
  head: {
    minHeight: touch.primary,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  title: { flex: 1 },
  body: { paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m },
});
