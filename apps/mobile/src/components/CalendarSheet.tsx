import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  addMonths,
  CALENDAR_WEEKDAYS,
  type CalendarDay,
  calendarDayLabel,
  calendarMark,
  calendarSummary,
  monthLabel,
  monthOf,
  monthWeeks,
} from '@/domain/calendar';
import { dayLabel } from '@/domain/diary';
import { MISSING } from '@/domain/format';
import { calendarInset, radius, space, touch } from '@/theme/layout';
import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Button } from './Button';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  /** Il giorno in vista in Oggi: il calendario si apre sul suo mese. */
  selected: string;
  today: string;
  /** I giorni di un mese ("AAAA-MM"), con una lettura sola. */
  loadMonth: (month: string) => Promise<CalendarDay[]>;
  onSelect: (date: string) => void;
  onClose: () => void;
}

/** I giorni letti, per data; un mese non ancora letto non c'è. */
type Days = Readonly<Record<string, CalendarDay>>;

/**
 * Il calendario di Oggi (RF-48), un foglio dal basso come gli altri: il mese da lunedì a
 * domenica con quanto del target di calorie è registrato ogni giorno, e sotto il riepilogo del
 * giorno in vista. Toccare un giorno lo sceglie e chiude. Sta dentro un Modal.
 */
export function CalendarSheet({ selected, today, loadMonth, onSelect, onClose }: Props) {
  const { colors, reduceMotion } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState(() => monthOf(selected));
  const [days, setDays] = useState<Days>({});
  // Il mese la cui lettura non è riuscita: sfogliare e tornarci riprova.
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    loadMonth(month)
      .then((read) => {
        if (!current) return;
        setFailed(null);
        // I mesi già letti restano: il riepilogo è del giorno in vista, anche sfogliando.
        setDays((known) => ({
          ...known,
          ...Object.fromEntries(read.map((day) => [day.date, day])),
        }));
      })
      .catch((error: unknown) => {
        console.error('Mese non letto', error);
        if (current) setFailed(month);
      });
    return () => {
      current = false;
    };
  }, [month, loadMonth]);

  const fadeIn = FadeIn.duration(durations.quick);
  const fadeOut = FadeOut.duration(durations.quick);
  const sheetIn = reduceMotion
    ? fadeIn
    : SlideInDown.duration(durations.sheetIn).easing(Easing.bezier(...curves.standard));
  const sheetOut = reduceMotion
    ? fadeOut
    : SlideOutDown.duration(durations.sheetOut).easing(Easing.bezier(...curves.exit));

  const weeks = monthWeeks(month);
  const dots = weeks
    .flat()
    .some((date) => date !== null && calendarMark(days[date]).kind === 'dot');

  return (
    <>
      <Animated.View entering={fadeIn} exiting={fadeOut} style={StyleSheet.absoluteFill}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
      </Animated.View>
      {/* Sotto la barra di stato: un foglio alto quanto lo schermo non ci finisce dietro. */}
      <View pointerEvents="box-none" style={[styles.frame, { paddingTop: insets.top }]}>
        <Animated.View
          testID="calendario"
          entering={sheetIn}
          exiting={sheetOut}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderStrong,
              paddingBottom: space.s + insets.bottom,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
          {/* Scorre solo se non ci sta: schermi bassi, sei settimane, testo grande. */}
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false}>
            <View style={styles.header}>
              <TaraText
                testID="calendario-mese"
                variant="section"
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                style={styles.month}
              >
                {monthLabel(month)}
              </TaraText>
              <PressableScale
                testID="calendario-oggi"
                onPress={() => onSelect(today)}
                accessibilityLabel={`Oggi, ${dayLabel(today)}`}
                style={styles.todayButton}
              >
                <TaraText variant="bodyStrong">Oggi</TaraText>
              </PressableScale>
              <PressableScale
                testID="mese-precedente"
                onPress={() => setMonth(addMonths(month, -1))}
                accessibilityLabel="Mese precedente"
                style={styles.iconButton}
              >
                <Icon name="chevronLeft" color="text" />
              </PressableScale>
              <PressableScale
                testID="mese-successivo"
                onPress={() => setMonth(addMonths(month, 1))}
                accessibilityLabel="Mese successivo"
                style={styles.iconButton}
              >
                <Icon name="chevronRight" color="text" />
              </PressableScale>
            </View>

            <View style={[styles.grid, { marginHorizontal: calendarInset(width) }]}>
              {/* Ogni giorno si legge già con il nome della settimana. */}
              <View
                style={styles.week}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                {CALENDAR_WEEKDAYS.map((name) => (
                  <TaraText
                    key={name}
                    variant="minimum"
                    color="textSecondary"
                    style={styles.weekday}
                  >
                    {name}
                  </TaraText>
                ))}
              </View>
              {weeks.map((week, index) => (
                <View key={`${month}-${index}`} style={styles.week}>
                  {week.map((date, weekday) =>
                    date === null ? (
                      <View key={weekday} style={styles.cell} />
                    ) : (
                      <DayCell
                        key={date}
                        date={date}
                        day={days[date]}
                        today={today}
                        selected={date === selected}
                        onPress={() => onSelect(date)}
                      />
                    ),
                  )}
                </View>
              ))}
            </View>

            <View style={styles.notes}>
              <TaraText variant="minimum" color="textSecondary">
                La barra indica la quota registrata del target di calorie.
                {dots ? ' Il punto indica un giorno con registrazioni e senza target.' : ''}
              </TaraText>
              {failed === month ? (
                <TaraText variant="caption" color="error">
                  Impossibile caricare il mese. Riapri il calendario per riprovare.
                </TaraText>
              ) : null}
            </View>

            <Summary date={selected} day={days[selected]} />
          </ScrollView>
          <Button label="Chiudi" kind="quiet" onPress={onClose} />
        </Animated.View>
      </View>
    </>
  );
}

interface DayCellProps {
  date: string;
  day: CalendarDay | undefined;
  today: string;
  selected: boolean;
  onPress: () => void;
}

/** Un giorno: scelto pieno, oggi con il contorno, i futuri attenuati; sotto, il suo segno. */
function DayCell({ date, day, today, selected, onPress }: DayCellProps) {
  const { colors } = useTheme();
  const mark = calendarMark(day);
  const ink = selected ? 'background' : 'text';
  const future = date > today;
  return (
    <PressableScale
      testID={`giorno-${date}`}
      onPress={onPress}
      accessibilityLabel={calendarDayLabel(date, day, today)}
      accessibilityState={{ selected }}
      style={[
        styles.cell,
        styles.day,
        { borderColor: date === today ? colors.text : 'transparent' },
        selected ? { backgroundColor: colors.action } : null,
      ]}
    >
      <TaraText
        variant={future && !selected ? 'body' : 'bodyStrong'}
        color={future && !selected ? 'textSecondary' : ink}
      >
        {Number(date.slice(8))}
      </TaraText>
      <View style={styles.mark}>
        {mark.kind === 'bar' ? (
          <View
            style={[
              styles.track,
              { backgroundColor: selected ? colors.textSecondary : colors.border },
            ]}
          >
            <View
              style={[
                styles.fill,
                { width: `${mark.fraction * 100}%`, backgroundColor: colors[ink] },
              ]}
            />
          </View>
        ) : mark.kind === 'dot' ? (
          <View style={[styles.dot, { backgroundColor: colors[ink] }]} />
        ) : null}
      </View>
    </PressableScale>
  );
}

/** Il giorno in vista: calorie registrate contro il target e pasti con voci. */
function Summary({ date, day }: { date: string; day: CalendarDay | undefined }) {
  const { colors } = useTheme();
  const summary = day === undefined ? null : calendarSummary(day);
  return (
    <View
      accessible
      accessibilityLabel={summary?.spoken ?? dayLabel(date)}
      testID="calendario-riepilogo"
      style={[
        styles.summary,
        { backgroundColor: colors.background, borderColor: colors.border },
      ]}
    >
      <TaraText variant="caption" color="textSecondary">
        {dayLabel(date)}
      </TaraText>
      <View style={styles.summaryRow}>
        <TaraText color="textSecondary">
          <TaraText variant="bigNumber">{summary?.value ?? MISSING}</TaraText>
          {summary?.rest}
        </TaraText>
        <TaraText color="textSecondary">{summary?.meals}</TaraText>
      </View>
    </View>
  );
}

// Il segno sotto il numero: alto 4, largo 24, come nella tavola.
const MARK = { width: space.xxl, height: space.xs } as const;

const styles = StyleSheet.create({
  frame: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
  sheet: {
    flexShrink: 1,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    paddingTop: space.s,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: space.m, paddingTop: space.s },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.l,
    // Le icone hanno margini propri dentro i 44: l'ultima si allinea al bordo del contenuto.
    paddingRight: space.s,
  },
  month: { flex: 1, minWidth: 0 },
  todayButton: {
    minWidth: touch.min,
    height: touch.min,
    paddingHorizontal: space.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { gap: space.xs },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center' },
  // Il bordo sta anche sulle celle vuote: conta nella larghezza minima: senza, le settimane
  // incomplete avrebbero colonne diverse dalle altre.
  cell: {
    flex: 1,
    minHeight: touch.min + space.xs,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  day: {
    borderRadius: radius.key,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  mark: { height: MARK.height, justifyContent: 'center' },
  track: { ...MARK, borderRadius: MARK.height / 2, overflow: 'hidden' },
  // Poche calorie restano una tacca visibile.
  fill: { height: MARK.height, minWidth: 2, borderRadius: MARK.height / 2 },
  dot: { width: MARK.height, height: MARK.height, borderRadius: MARK.height / 2 },
  notes: { paddingHorizontal: space.l, gap: space.xs },
  summary: {
    marginHorizontal: space.l,
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: space.m,
  },
});
