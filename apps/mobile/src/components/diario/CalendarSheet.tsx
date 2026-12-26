import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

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
import { useTheme } from '@/theme/useTheme';

import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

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
  const { width } = useWindowDimensions();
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

  const unread = failed === month;

  return (
    <BottomSheet
      testID="calendario"
      flush
      onClose={onClose}
      header={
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
      }
    >
      {/* Scorre solo se non ci sta: schermi bassi, testo grande. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false}>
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
          {monthWeeks(month).map((week, index) => (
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

        {/* L'errore prende il posto della nota, che resta a tenere l'altezza: una riga in più
            sposterebbe le frecce. */}
        <View style={styles.notes}>
          <TaraText
            variant="minimum"
            color="textSecondary"
            accessibilityElementsHidden={unread}
            importantForAccessibility={unread ? 'no-hide-descendants' : 'auto'}
            style={unread ? styles.covered : null}
          >
            La barra indica la quota registrata del target di calorie. Il punto indica un giorno
            con registrazioni e senza target.
          </TaraText>
          {unread ? (
            <TaraText variant="caption" color="error" style={styles.error}>
              Impossibile caricare il mese. Riapri il calendario per riprovare.
            </TaraText>
          ) : null}
        </View>

        <Summary date={selected} day={days[selected]} />
      </ScrollView>
      <Button label="Chiudi" kind="quiet" onPress={onClose} />
    </BottomSheet>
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
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: space.m },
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
  notes: { marginHorizontal: space.l },
  covered: { opacity: 0 },
  // Più corto della nota: ci sta sopra a ogni larghezza e con il testo ingrandito.
  error: { position: 'absolute', top: 0, left: 0, right: 0 },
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
