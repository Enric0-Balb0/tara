import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { GoalDisplay } from '@/domain/appearance';
import type { DiaryNutrient, Total } from '@/domain/diary';
import { formatAmount } from '@/domain/format';
import { macroGoal } from '@/domain/goalDisplay';
import type { MacroToken } from '@/theme/colors';
import { fitColumn, goalColumns, goals, space } from '@/theme/layout';

import { GoalBar } from '../ui/GoalBar';
import { TaraText } from '../ui/TaraText';

export const GOAL_MACROS: readonly {
  code: Exclude<DiaryNutrient, 'energy_kcal'>;
  label: string;
  token: MacroToken;
}[] = [
  { code: 'protein_g', label: 'Proteine', token: 'protein' },
  { code: 'carbs_g', label: 'Carboidrati', token: 'carbs' },
  { code: 'fat_g', label: 'Grassi', token: 'fat' },
];

/** La chiave con cui la riga dell'acqua misura il suo valore. */
export const WATER_KEY = 'water';

// Sotto questa larghezza la barra non si legge più: il valore va a capo, sotto la barra.
const BAR_MIN = space.xxxl;

/**
 * Le colonne delle righe degli obiettivi, uguali per i macro e per l'acqua: crescono con il
 * testo del telefono, e la colonna dei valori si allarga al valore più largo. Ogni riga misura
 * il suo valore con `measure(chiave)`.
 */
interface GoalColumnsState {
  label: number;
  value: number;
  measure: (key: string) => (event: LayoutChangeEvent) => void;
}

const GoalColumnsContext = createContext<GoalColumnsState>({
  label: goals.label,
  value: goals.value,
  measure: () => () => undefined,
});

/** Tiene in colonna le righe degli obiettivi che contiene; `keys` sono quelle in vista. */
export function GoalColumns({ keys, children }: { keys: readonly string[]; children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  const base = goalColumns(fontScale);
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>({});
  const measure = useCallback(
    (key: string) => (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      setWidths((current) => (current[key] === width ? current : { ...current, [key]: width }));
    },
    [],
  );
  const shown = keys.flatMap((key) => widths[key] ?? []);
  return (
    <GoalColumnsContext.Provider
      value={{ label: base.label, value: fitColumn(base.value, shown), measure }}
    >
      {children}
    </GoalColumnsContext.Provider>
  );
}

interface FiguresProps {
  /** La chiave della riga in `GoalColumns`. */
  id: string;
  /** Il nome della riga, con un'eventuale nota sotto. */
  name: ReactNode;
  bar: ReactNode;
  value: string;
  rest: string;
  testID?: string;
  /** Solo se la riga non si legge già tutta insieme. */
  accessibilityLabel?: string;
}

/**
 * Nome, barra sottile e valore ("**49** / 240") nelle colonne della scheda: il valore è
 * allineato a destra, mai rimpicciolito, e la sua larghezza vera allarga la colonna se serve.
 */
export function GoalLine({ id, name, bar, value, rest, testID, accessibilityLabel }: FiguresProps) {
  const columns = useContext(GoalColumnsContext);
  return (
    <View style={styles.row}>
      <View style={{ width: columns.label }}>{name}</View>
      <View style={styles.bar}>{bar}</View>
      <View style={[styles.value, { minWidth: columns.value }]}>
        <TaraText
          testID={testID}
          color="textSecondary"
          numberOfLines={1}
          accessibilityLabel={accessibilityLabel}
          onLayout={columns.measure(id)}
        >
          <TaraText variant="figure">{value}</TaraText>
          {rest}
        </TaraText>
      </View>
    </View>
  );
}

interface Props {
  macro: (typeof GOAL_MACROS)[number];
  logged: Total;
  /** Ancora previsto dal piano, in grammi. */
  planned?: number;
  target: number | null;
  /** "Registrato" o "Rimanente" (RF-162). */
  display: GoalDisplay;
  /** Sotto il nome, es. "2,1 g/kg", e come lo legge lo schermo. */
  note?: { text: string; spoken: string; testID?: string };
  day?: string;
}

/** Una riga dei macro negli obiettivi (RF-45): si legge tutta insieme. */
export function GoalRow({ macro, logged, planned = 0, target, display, note, day }: Props) {
  const goal = macroGoal(display, logged, target);
  const plannedSpoken = planned > 0 ? `, ${formatAmount(planned, 'grams')} previsti dal piano` : '';
  return (
    <View
      accessible
      accessibilityLabel={`${macro.label} ${goal.spoken}${plannedSpoken}${note ? `, ${note.spoken}` : ''}`}
    >
      <GoalLine
        id={macro.code}
        name={
          <>
            <TaraText
              variant="bodyStrong"
              color={macro.token}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {macro.label}
            </TaraText>
            {note ? (
              <TaraText
                testID={note.testID}
                variant="minimum"
                color="textSecondary"
                numberOfLines={1}
              >
                {note.text}
              </TaraText>
            ) : null}
          </>
        }
        bar={
          <GoalBar
            color={macro.token}
            logged={logged.amount}
            planned={planned}
            target={target}
            day={day}
          />
        }
        value={goal.value}
        rest={goal.rest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Se nome, barra e valore non stanno in una riga, il valore va sotto, a destra.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: goals.gap,
    rowGap: space.xs,
  },
  bar: { flex: 1, minWidth: BAR_MIN },
  value: { marginLeft: 'auto', alignItems: 'flex-end' },
});
