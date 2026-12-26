import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { addMonths, CALENDAR_WEEKDAYS, monthLabel, monthOf, monthWeeks } from '@/domain/calendar';
import { dayLabel } from '@/domain/diary';
import { calendarInset, radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  title: string;
  selected: string;
  today: string;
  /** Il primo giorno che si può scegliere; quelli prima si vedono e non si toccano. */
  min?: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}

/** Scelta di una data in un foglio dal basso, con la griglia del calendario di Oggi (RF-48). */
export function DateSheet({ title, selected, today, min, onSelect, onClose }: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [month, setMonth] = useState(() => monthOf(selected));
  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <BottomSheet
        testID="scelta-data"
        flush
        onClose={onClose}
        header={
          <View style={styles.header}>
            <View style={styles.title}>
              <TaraText variant="caption" color="textSecondary">
                {title}
              </TaraText>
              <TaraText
                variant="section"
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
              >
                {monthLabel(month)}
              </TaraText>
            </View>
            <PressableScale
              testID="data-mese-precedente"
              onPress={() => setMonth(addMonths(month, -1))}
              accessibilityLabel="Mese precedente"
              style={styles.iconButton}
            >
              <Icon name="chevronLeft" color="text" />
            </PressableScale>
            <PressableScale
              testID="data-mese-successivo"
              onPress={() => setMonth(addMonths(month, 1))}
              accessibilityLabel="Mese successivo"
              style={styles.iconButton}
            >
              <Icon name="chevronRight" color="text" />
            </PressableScale>
          </View>
        }
      >
        <ScrollView style={styles.scroll} bounces={false}>
          <View style={{ marginHorizontal: calendarInset(width) }}>
            <View
              style={styles.week}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {CALENDAR_WEEKDAYS.map((name) => (
                <TaraText key={name} variant="minimum" color="textSecondary" style={styles.weekday}>
                  {name}
                </TaraText>
              ))}
            </View>
            {monthWeeks(month).map((week, index) => (
              <View key={`${month}-${index}`} style={styles.week}>
                {week.map((date, weekday) => {
                  if (date === null) return <View key={weekday} style={styles.cell} />;
                  const on = date === selected;
                  const closed = min !== undefined && date < min;
                  return (
                    <PressableScale
                      key={date}
                      testID={`data-${date}`}
                      disabled={closed}
                      onPress={() => onSelect(date)}
                      accessibilityLabel={
                        date === today ? `Oggi, ${dayLabel(date)}` : dayLabel(date)
                      }
                      accessibilityState={{ selected: on, disabled: closed }}
                      style={[
                        styles.cell,
                        styles.day,
                        { borderColor: date === today ? colors.text : 'transparent' },
                        on ? { backgroundColor: colors.action } : null,
                      ]}
                    >
                      <TaraText variant="bodyStrong" color={on ? 'background' : 'text'}>
                        {Number(date.slice(8))}
                      </TaraText>
                    </PressableScale>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
        <Button label="Chiudi" kind="quiet" onPress={onClose} />
      </BottomSheet>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.l,
    paddingRight: space.s,
  },
  title: { flex: 1, minWidth: 0 },
  iconButton: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, minHeight: touch.min, borderWidth: 2, borderColor: 'transparent' },
  day: { borderRadius: radius.key, alignItems: 'center', justifyContent: 'center' },
});
