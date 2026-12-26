import { StyleSheet, View } from 'react-native';

import type { FoodState } from '@/domain/food';
import { space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';

import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { menuRowProps } from '../ui/RowMenu';
import { StateTag } from './StateTag';
import { TaraText } from '../ui/TaraText';

interface Props {
  name: string;
  state: FoodState;
  /** A destra, es. "ultima volta 200 g". */
  detail?: string;
  onPress: () => void;
  /** Il tocco apre un menù sotto la riga (`FoodMenu`); senza, apre la scheda. */
  menu?: 'closed' | 'open';
}

/** Un alimento recente o preferito sotto la ricerca vuota (RF-44). */
export function QuickRow({ name, state, detail, onPress, menu }: Props) {
  return (
    <PressableScale
      onPress={onPress}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      accessibilityLabel={`${name}${state === 'cooked' ? ', cotto' : ''}${detail ? `, ${detail}` : ''}`}
      {...menuRowProps(menu)}
      style={styles.row}
    >
      <View style={styles.name}>
        <TaraText numberOfLines={1} style={styles.nameText}>
          {name}
        </TaraText>
        <StateTag state={state} />
      </View>
      {detail ? (
        <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
          {detail}
        </TaraText>
      ) : null}
      <Icon
        name={menu === undefined ? 'chevronRight' : menu === 'open' ? 'chevronUp' : 'chevronDown'}
        color="textSecondary"
      />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.l,
  },
  name: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minWidth: 0 },
  nameText: { flexShrink: 1 },
});
