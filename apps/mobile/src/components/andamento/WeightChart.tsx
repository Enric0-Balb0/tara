import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { addDays, shortDayLabel } from '@/domain/diary';
import { formatNumber } from '@/domain/format';
import { averageSegments, type ChartPoint, type ChartSeries } from '@/domain/weight';
import { space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { TaraText } from '../ui/TaraText';

const HEIGHT = 160;
const PAD = 8;
const AXIS = 44;

interface Props {
  series: ChartSeries;
  days: number;
  /** L'ultimo giorno della finestra (AAAA-MM-GG): da qui la data d'inizio sotto il grafico. */
  endDate: string;
  accessibilityLabel: string;
}

/**
 * Grafico del peso (RF-70): punti delle pesate in `textSecondary`, linea della media mobile in
 * `text`, asse zoomato sull'intervallo reale, nessun riempimento sotto la linea.
 */
export function WeightChart({ series, days, endDate, accessibilityLabel }: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const plotWidth = Math.max(width - AXIS, 0);
  const span = series.max - series.min || 1;
  const x = (index: number) => AXIS + PAD + (index / Math.max(days - 1, 1)) * (plotWidth - 2 * PAD);
  const y = (kg: number) => PAD + (1 - (kg - series.min) / span) * (HEIGHT - 2 * PAD);
  // Un pezzo di linea per ogni tratto continuo della media: i vuoti non si uniscono.
  const line = averageSegments(series.average)
    .filter((segment) => segment.length > 1)
    .map((segment) =>
      segment
        .map((point: ChartPoint, i) => `${i === 0 ? 'M' : 'L'}${x(point.index)} ${y(point.kg)}`)
        .join(' '),
    )
    .join(' ');

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={styles.box}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.plot}>
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            <Line x1={AXIS} x2={width} y1={PAD} y2={PAD} stroke={colors.border} strokeWidth={1} />
            <Line
              x1={AXIS}
              x2={width}
              y1={HEIGHT - PAD}
              y2={HEIGHT - PAD}
              stroke={colors.border}
              strokeWidth={1}
            />
            {line !== '' ? (
              <Path
                d={line}
                stroke={colors.text}
                strokeWidth={2}
                fill="none"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {series.points.map((point) => (
              <Circle
                key={point.index}
                cx={x(point.index)}
                cy={y(point.kg)}
                r={3}
                fill={colors.textSecondary}
              />
            ))}
          </Svg>
        ) : null}
        <View style={[styles.axis, { top: 0 }]} pointerEvents="none">
          <TaraText variant="minimum" color="textSecondary">
            {formatNumber(series.max, 1)}
          </TaraText>
        </View>
        <View style={[styles.axis, { bottom: 0 }]} pointerEvents="none">
          <TaraText variant="minimum" color="textSecondary">
            {formatNumber(series.min, 1)}
          </TaraText>
        </View>
      </View>
      <View style={styles.time} pointerEvents="none">
        <TaraText variant="minimum" color="textSecondary">
          {shortDayLabel(addDays(endDate, 1 - days))}
        </TaraText>
        <TaraText variant="minimum" color="textSecondary">
          oggi
        </TaraText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.xs },
  plot: { height: HEIGHT },
  time: {
    marginLeft: AXIS + PAD,
    marginRight: PAD,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  axis: { position: 'absolute', left: 0, width: AXIS - space.xs, alignItems: 'flex-end' },
});
