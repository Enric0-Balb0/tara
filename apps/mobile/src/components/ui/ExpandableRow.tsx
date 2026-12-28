import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { space, touch } from '@/theme/layout';
import { durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon, type IconName } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

const ICON = 24;

interface Props {
  title: string;
  /** Una riga breve sotto il titolo, in vista anche da chiusa. */
  detail?: string;
  icon?: IconName;
  /** Una linea la separa dalla riga sopra. */
  divided: boolean;
  testID?: string;
  children: ReactNode;
}

/**
 * Riga che si apre sul posto, chiusa all'inizio e indipendente dalle altre: icona, titolo, riga
 * breve e freccia, poi il contenuto, allineato al titolo. Il lettore dello schermo dice "espanso" o "compresso".
 */
export function ExpandableRow({ title, detail, icon, divided, testID, children }: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={divided ? [styles.divided, { borderColor: colors.border }] : null}>
      <PressableScale
        onPress={() => setOpen((current) => !current)}
        accessibilityLabel={detail === undefined ? title : `${title}. ${detail}`}
        accessibilityState={{ expanded: open }}
        testID={testID}
        style={styles.head}
      >
        {icon === undefined ? null : <Icon name={icon} color="text" size={ICON} />}
        <View style={styles.text}>
          <TaraText variant="bodyStrong">{title}</TaraText>
          {detail === undefined ? null : (
            <TaraText variant="caption" color="textSecondary">
              {detail}
            </TaraText>
          )}
        </View>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} color="textSecondary" size={20} />
      </PressableScale>
      {open ? (
        <Animated.View
          entering={FadeIn.duration(durations.quick)}
          style={[styles.body, icon === undefined ? null : styles.indented]}
        >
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
  text: { flex: 1, gap: 2 },
  body: { paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m },
  indented: { paddingLeft: space.l + ICON + space.m },
});
