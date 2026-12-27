import { StyleSheet, useWindowDimensions, View } from 'react-native';

import type { DayType } from '@/data/targetsStore';
import type { WeekPlanView } from '@/data/weekPlanStore';
import { todayKeptText, WEEKDAYS } from '@/domain/weekPlan';
import { goalColumns, radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Segmented } from '../ui/Segmented';
import { SwitchCard } from '../ui/SwitchCard';
import { TaraText } from '../ui/TaraText';

interface Props {
  week: WeekPlanView;
  types: readonly DayType[];
  /** Se dire che oggi tiene il suo tipo, quando non segue la settimana. */
  showToday: boolean;
  onSwitch: (enabled: boolean) => void;
  /** Il tipo di un giorno, da 0 (lunedì) a 6. */
  onDay: (weekday: number, dayTypeId: string) => void;
}

/**
 * "Giorni della settimana" (RF-164), nel Piano con almeno due tipi di giornata: un interruttore e,
 * acceso, il tipo di ogni giorno. Si salva al tocco e vale da oggi in poi.
 */
export function WeekDaysCard({ week, types, showToday, onSwitch, onDay }: Props) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  // La stessa colonna per ogni giorno: le pillole partono, o vanno a capo, tutte insieme.
  const { label } = goalColumns(fontScale);
  const todayType = types.find((type) => type.id === week.today?.typeId);
  return (
    <View style={styles.section}>
      <SwitchCard
        testID="giorni-della-settimana"
        title="Giorni della settimana"
        purpose="Tipo di giornata assegnato in automatico a ogni nuovo giorno, modificabile in Oggi."
        on={week.enabled}
        onChange={onSwitch}
      />
      {showToday && week.today && todayType ? (
        <View accessibilityLiveRegion="polite" testID="settimana-oggi">
          <TaraText variant="caption" color="textSecondary">
            {todayKeptText(todayType.name, week.today.hasEntries)}
          </TaraText>
        </View>
      ) : null}
      {week.enabled ? (
        <View
          style={[styles.days, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          {WEEKDAYS.map((name, weekday) => (
            <View
              key={name}
              style={[
                styles.day,
                weekday > 0 ? [styles.divided, { borderColor: colors.border }] : null,
              ]}
            >
              <TaraText style={{ minWidth: label }}>{name}</TaraText>
              <Segmented
                compact
                wrap
                testID={`settimana-${weekday}`}
                label={name}
                options={types.map((type) => ({
                  key: type.id,
                  label: type.name,
                  // Sette gruppi uguali: il lettore dello schermo dice anche il giorno.
                  spoken: `${name}, ${type.name}`,
                }))}
                selectedKey={week.days[weekday]}
                onSelect={(dayTypeId) => onDay(weekday, dayTypeId)}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.s },
  days: { borderRadius: radius.panel, borderWidth: 1, paddingHorizontal: space.l },
  day: {
    minHeight: touch.min,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s,
    rowGap: space.xs,
    paddingVertical: space.s,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
});
