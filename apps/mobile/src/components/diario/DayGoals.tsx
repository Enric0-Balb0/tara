import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import type { GoalDisplay } from '@/domain/appearance';
import type { DiaryNutrient, Total } from '@/domain/diary';
import { formatAmount } from '@/domain/format';
import { kcalGoal } from '@/domain/goalDisplay';
import type { MacroTargets } from '@/domain/targets';
import { proteinPerKgText } from '@/domain/weight';
import { goalsCard, radius, space, verticalSlop } from '@/theme/layout';
import { ruler } from '@/theme/ruler';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

import { DayTotals } from './DayTotals';
import { GOAL_MACROS, GoalColumns, GoalRow, WATER_KEY } from './GoalRow';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

const SWATCH = { width: 14, height: 6 } as const;
// L'invito al Piano è una riga di didascalia: il tocco arriva a 44 con hitSlop, senza fascia vuota.
const LINK_SLOP = verticalSlop(textStyles.caption.lineHeight);

interface Props {
  totals: Record<DiaryNutrient, Total>;
  /** Ancora previsto dal piano: tratteggio nelle barre (RF-130). */
  planned?: Record<DiaryNutrient, Total>;
  /** Il target in vigore quel giorno per il tipo di giornata; undefined se non c'è. */
  target: MacroTargets | undefined;
  /** Per il lettore dello schermo: di base "Obiettivi della giornata". */
  label?: string;
  dayTypeName?: string;
  /** Senza, niente invito al Piano quando manca il target (nel Piano stesso). */
  onSetTargets?: () => void;
  /** Media mobile del peso alla data mostrata, per le proteine in g/kg (RF-57); null senza pesate. */
  averageKg?: number | null;
  /** "Registrato" (di base) o "Rimanente", scelto in "Personalizza" per Oggi (RF-162). */
  display?: GoalDisplay;
  /** Righe in fondo alla scheda, dopo un separatore: in Oggi l'acqua. */
  children?: ReactNode;
  /** Il giorno dei totali: cambiandolo le barre saltano al valore nuovo, senza passaggio. */
  day?: string;
}

function hasAnyTarget(target: MacroTargets | undefined): target is MacroTargets {
  return (
    target !== undefined &&
    [target.kcal, target.protein_g, target.carbs_g, target.fat_g].some((value) => value !== null)
  );
}

/**
 * Obiettivi della giornata (RF-45, RF-50) in una scheda compatta: in prima riga le kcal contro
 * il target con quanto manca, poi una riga per macro (nome colorato | barra sottile | "49 /
 * 240", o "191 g rimasti" con "Rimanente"), la legenda se c'è un piano e in fondo le righe di `children` (l'acqua). Senza target i
 * totali in una riga e l'invito al Piano.
 */
export function DayGoals({
  totals,
  planned,
  target,
  label = 'Target della giornata',
  dayTypeName,
  onSetTargets,
  averageKg = null,
  display = 'logged',
  children,
  day,
}: Props) {
  const { colors } = useTheme();
  const perKg = proteinPerKgText(totals.protein_g.amount, totals.protein_g.incomplete, averageKg);
  const proteinNote = perKg === null ? undefined : { ...perKg, testID: 'proteine-per-kg' };
  const plannedKcal = planned?.energy_kcal.amount ?? 0;
  const footer =
    children === undefined || children === null ? null : (
      <View style={[styles.footer, { borderColor: colors.border }]}>{children}</View>
    );

  if (!hasAnyTarget(target)) {
    return (
      <GoalColumns keys={[WATER_KEY]}>
        <View
          accessibilityLabel={label}
          style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <DayTotals totals={totals} proteinNote={proteinNote} />
          {plannedKcal > 0 ? (
            <TaraText variant="caption" color="textSecondary">
              Previste dal piano: {formatAmount(plannedKcal, 'kcal')} kcal
            </TaraText>
          ) : null}
          {onSetTargets ? (
            <PressableScale onPress={onSetTargets} hitSlop={LINK_SLOP} style={styles.link}>
              <TaraText variant="caption" color="textSecondary">
                {dayTypeName
                  ? `Nessun target per ${dayTypeName}: impostalo nel Piano`
                  : 'Nessun target: impostalo nel Piano'}
              </TaraText>
            </PressableScale>
          ) : null}
          {footer}
        </View>
      </GoalColumns>
    );
  }

  const kcal = kcalGoal(display, totals.energy_kcal, target.kcal, plannedKcal);
  const incomplete = Object.values(totals).some((total) => total.incomplete);
  const anyPlanned = GOAL_MACROS.some((macro) => (planned?.[macro.code].amount ?? 0) > 0);
  return (
    // Contano solo le righe in vista: l'acqua si può nascondere.
    <GoalColumns keys={[...GOAL_MACROS.map(({ code }) => code), ...(footer ? [WATER_KEY] : [])]}>
      <View
        accessibilityLabel={label}
        style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <View accessible accessibilityLabel={kcal.spoken} style={styles.kcalRow}>
          <TaraText color="textSecondary" numberOfLines={1} style={styles.kcal}>
            <TaraText variant="figure">{kcal.value}</TaraText>
            {kcal.rest}
          </TaraText>
          {/* Con il testo grande va su due righe, a destra, invece di tagliarsi. */}
          {kcal.note === null ? null : (
            <TaraText
              variant="caption"
              color={kcal.over ? 'error' : 'textSecondary'}
              style={styles.left}
            >
              {kcal.note}
            </TaraText>
          )}
        </View>
        {GOAL_MACROS.map((macro) => (
          <GoalRow
            key={macro.code}
            macro={macro}
            logged={totals[macro.code]}
            planned={planned?.[macro.code].amount ?? 0}
            target={target[macro.code]}
            display={display}
            note={macro.code === 'protein_g' ? proteinNote : undefined}
            day={day}
          />
        ))}
        {anyPlanned ? <Legend /> : null}
        {incomplete ? (
          <TaraText variant="caption" color="textSecondary">
            Totali parziali: alcuni alimenti non hanno tutti i valori.
          </TaraText>
        ) : null}
        {footer}
      </View>
    </GoalColumns>
  );
}

/** "registrato · previsto": il pieno e il tratteggio delle barre. Le righe lo dicono già a voce. */
function Legend() {
  const { colors } = useTheme();
  const hatch = [0, 4, 8, 12, 16];
  return (
    <View
      style={styles.legend}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.legendItem}>
        <View style={[styles.swatch, { backgroundColor: colors.text }]} />
        <TaraText variant="minimum" color="textSecondary">
          registrato
        </TaraText>
      </View>
      <View style={styles.legendItem}>
        <Svg width={SWATCH.width} height={SWATCH.height}>
          {hatch.map((x) => (
            <Line
              key={x}
              x1={x - SWATCH.height}
              y1={SWATCH.height}
              x2={x}
              y2={0}
              stroke={colors.textSecondary}
              strokeWidth={ruler.hatchWidth}
            />
          ))}
        </Svg>
        <TaraText variant="minimum" color="textSecondary">
          previsto
        </TaraText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start' },
  panel: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingTop: goalsCard.paddingTop,
    paddingBottom: goalsCard.paddingBottom,
    gap: goalsCard.rowGap,
  },
  kcalRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  kcal: { flexShrink: 0 },
  left: { flexGrow: 1, flexShrink: 1, textAlign: 'right' },
  legend: { flexDirection: 'row', gap: space.l },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  swatch: { width: SWATCH.width, height: SWATCH.height, borderRadius: SWATCH.height / 2 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.m },
});
