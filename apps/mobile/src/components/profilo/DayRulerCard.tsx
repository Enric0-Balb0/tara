import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Line, Path, Pattern, Rect } from 'react-native-svg';

import type { DayRuler } from '@/domain/remindersPage';
import { radius, space } from '@/theme/layout';
import { ruler } from '@/theme/ruler';
import { useTheme } from '@/theme/useTheme';

import { TaraText } from '../ui/TaraText';

const HOURS = Array.from({ length: 25 }, (_, hour) => hour);
const LABELS = [0, 6, 12, 18, 24];
const HEIGHT = 54;
/** La linea da cui scendono le tacche; i segni dei promemoria le stanno sopra. */
const BASE = 40;
const PIN = { width: 5, height: 32, radius: 2 } as const;
const LABEL_WIDTH = 32;

interface Props {
  day: DayRuler;
  /** Le fasce di silenzio, in ore. */
  quiet: readonly (readonly [number, number])[];
  quietText: string;
  /** Senza permesso i segni sono vuoti: previsti, ma non arrivano. */
  granted: boolean;
}

/** La giornata da 0 a 24 (RF-150): un segno per promemoria, tratteggiata la fascia di silenzio. */
export function DayRulerCard({ day, quiet, quietText, granted }: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const x = (hour: number) => 1 + (hour / 24) * (width - 2);
  return (
    <View
      accessible
      accessibilityLabel={day.spoken}
      testID="promemoria-giornata"
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.head}>
        <TaraText variant="section" numberOfLines={1} style={styles.title}>
          {day.title}
        </TaraText>
        <TaraText variant="caption" color="textSecondary">
          {day.count}
        </TaraText>
      </View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.ruler}>
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <Pattern
                id="silenzio"
                width={ruler.hatchSpacing}
                height={ruler.hatchSpacing}
                patternUnits="userSpaceOnUse"
              >
                <Path
                  d={`M0 ${ruler.hatchSpacing}L${ruler.hatchSpacing} 0`}
                  stroke={colors.borderStrong}
                  strokeWidth={1.5}
                />
              </Pattern>
            </Defs>
            {quiet.map(([from, to]) => (
              <Rect
                key={from}
                x={x(from)}
                y={BASE - PIN.height / 2}
                width={x(to) - x(from)}
                height={PIN.height / 2}
                fill="url(#silenzio)"
              />
            ))}
            {HOURS.map((hour) => (
              <Line
                key={hour}
                x1={x(hour)}
                x2={x(hour)}
                y1={BASE}
                y2={BASE + (hour % 6 === 0 ? 13 : 7)}
                stroke={colors[ruler.tickColor]}
                strokeWidth={hour % 6 === 0 ? 2 : 1}
              />
            ))}
            {day.hours.map((hour, index) => (
              <Rect
                key={index}
                x={x(hour) - PIN.width / 2}
                y={BASE - PIN.height}
                width={PIN.width}
                height={PIN.height}
                rx={PIN.radius}
                fill={granted ? colors.text : colors.surface}
                stroke={granted ? colors.surface : colors.text}
                strokeWidth={1}
              />
            ))}
          </Svg>
        ) : null}
        <View style={styles.labels}>
          {LABELS.map((hour) => (
            <TaraText
              key={hour}
              variant="minimum"
              color="textSecondary"
              style={[
                styles.label,
                hour === 0
                  ? styles.first
                  : hour === 24
                    ? styles.last
                    : { left: x(hour) - LABEL_WIDTH / 2 },
              ]}
            >
              {hour}
            </TaraText>
          ))}
        </View>
      </View>
      <TaraText variant="caption" color="textSecondary">
        {quietText}
      </TaraText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.s,
  },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  title: { flex: 1, minWidth: 0 },
  ruler: { minHeight: HEIGHT + space.xl },
  labels: { height: space.xl },
  label: { position: 'absolute', width: LABEL_WIDTH, textAlign: 'center' },
  first: { left: 0, textAlign: 'left' },
  last: { right: 0, textAlign: 'right' },
});
