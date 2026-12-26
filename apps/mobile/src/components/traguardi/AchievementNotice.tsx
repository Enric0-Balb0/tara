import { StyleSheet, View } from 'react-native';

import { type Milestone, milestoneText, noticeLabels } from '@/domain/achievements';
import { space, touch } from '@/theme/layout';
import { plateSize } from '@/theme/plates';
import { useTheme } from '@/theme/useTheme';

import { Icon } from '../ui/Icon';
import { PlateMark } from './PlateMark';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

interface Props {
  milestones: readonly Milestone[];
  /** Un foglio è aperto sopra Oggi: chi legge lo schermo non deve finire qui. */
  hidden: boolean;
  onOpen: () => void;
  onClose: () => void;
}

/**
 * Il traguardo appena raggiunto, in Oggi (RF-163): una riga ferma sopra la ricerca, che non sposta
 * la giornata sotto il dito. Si tocca per aprire "Traguardi", si chiude con la croce.
 */
export function AchievementNotice({ milestones, hidden, onOpen, onClose }: Props) {
  const { colors } = useTheme();
  const last = milestones.at(-1);
  if (last === undefined) return null;
  const labels = noticeLabels(milestones);
  return (
    <View
      testID="traguardo-raggiunto"
      accessibilityLiveRegion="polite"
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={hidden}
      style={[styles.row, { backgroundColor: colors.surface, borderTopColor: colors.border }]}
    >
      <PressableScale
        onPress={onOpen}
        accessibilityLabel={labels.open}
        accessibilityHint="Apre i traguardi"
        style={styles.open}
      >
        <PlateMark milestone={last} reached size={plateSize.notice} />
        <View style={styles.text}>
          {milestones.map(milestoneText).map((text) => (
            <TaraText key={text} variant="bodyStrong">
              {text}
            </TaraText>
          ))}
        </View>
      </PressableScale>
      <PressableScale
        testID="chiudi-traguardo"
        onPress={onClose}
        accessibilityLabel={labels.close}
        style={styles.close}
      >
        <Icon name="close" color="textSecondary" size={20} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingLeft: space.l,
    paddingRight: space.xs,
  },
  open: {
    flex: 1,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.s,
  },
  text: { flex: 1, minWidth: 0 },
  close: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
