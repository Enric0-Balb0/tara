import type { ComponentProps, Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import type { DayImage as DayImageContent, DayImageGoal } from '@/domain/dayImage';
import type { ColorToken } from '@/theme/colors';
import { goals, radius, space } from '@/theme/layout';
import { SchemeContext, useTheme } from '@/theme/useTheme';

import { TaraText as ScalingText } from '../ui/TaraText';

/** L'immagine ha misure fisse: non segue la dimensione del carattere del telefono di chi la crea. */
function TaraText(props: ComponentProps<typeof ScalingText>) {
  return <ScalingText allowFontScaling={false} {...props} />;
}

/** L'elemento nativo della vista, come lo vede `ref` (in React Native `View` è solo un valore). */
export type DayImageHandle =
  NonNullable<ComponentProps<typeof View>['ref']> extends Ref<infer T> ? T : never;

/** Larghezza fissa dell'immagine condivisa, in dp: la stessa tavola approvata. */
export const DAY_IMAGE_WIDTH = 390;

const COLORS = { protein_g: 'protein', carbs_g: 'carbs', fat_g: 'fat' } as const;

interface Props {
  content: DayImageContent;
  /** La vista da catturare con react-native-view-shot. */
  ref?: Ref<DayImageHandle>;
}

/**
 * La giornata da condividere (RF-47; docs/design.md, "Immagine della giornata"), nello stile
 * di Oggi ma sempre nel tema chiaro: esce dall'app e deve leggersi ovunque. I macro hanno i
 * colori scelti dall'utente, quelli del tema chiaro. Senza dati personali: solo data, totali,
 * pasti e fonti, citate per intero. I nomi lunghi vanno a capo e i pasti in più l'allungano.
 */
export function DayImage(props: Props) {
  return (
    <SchemeContext.Provider value="light">
      <Content {...props} />
    </SchemeContext.Provider>
  );
}

function Content({ content, ref }: Props) {
  const { colors } = useTheme();
  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  return (
    <View
      ref={ref}
      collapsable={false}
      style={[styles.page, { backgroundColor: colors.background }]}
    >
      <View style={styles.titleRow}>
        <View>
          <TaraText variant="title">{content.title.weekday}</TaraText>
          <TaraText variant="title">{content.title.day}</TaraText>
        </View>
        {content.dayType ? (
          <View style={[styles.dayType, { backgroundColor: colors.action }]}>
            <TaraText variant="bodyStrong" color="background">
              {content.dayType}
            </TaraText>
          </View>
        ) : null}
      </View>

      <View style={card}>
        <View style={styles.kcal}>
          <TaraText variant="total">{content.kcal.value}</TaraText>
          <TaraText color="textSecondary">{content.kcal.rest.trim()}</TaraText>
        </View>
        {content.macros.map((macro) => (
          <Goal key={macro.code} label={macro.label} color={COLORS[macro.code]} goal={macro} />
        ))}
        {content.water ? (
          <View style={[styles.water, { borderColor: colors.border }]}>
            <Goal label="Acqua" color="text" goal={content.water} />
          </View>
        ) : null}
      </View>

      {content.meals.map((meal, index) => (
        <View key={`${meal.name}-${index}`} style={[card, styles.meal]}>
          <View style={styles.line}>
            <TaraText variant="section" style={styles.shrink}>
              {meal.name}
            </TaraText>
            <TaraText color="textSecondary">
              <TaraText variant="number">{meal.kcal}</TaraText> kcal ·{' '}
              <TaraText variant="number" color="protein">
                {meal.protein}
              </TaraText>{' '}
              g prot.
            </TaraText>
          </View>
          {meal.items.map((item, position) => (
            <View key={`${item.name}-${position}`} style={styles.line}>
              <TaraText color="textSecondary" style={styles.shrink}>
                {item.name}
              </TaraText>
              <TaraText color="textSecondary">{item.quantity}</TaraText>
            </View>
          ))}
        </View>
      ))}

      <View style={styles.sources}>
        <TaraText variant="figure">Tara</TaraText>
        {content.sources.map((source) => (
          <TaraText key={source} variant="minimum" color="textSecondary">
            {source}
          </TaraText>
        ))}
      </View>
    </View>
  );
}

/** Nome, barra e "**101** / 160 g"; senza target la barra non c'è e il valore resta a destra. */
function Goal({ label, color, goal }: { label: string; color: ColorToken; goal: DayImageGoal }) {
  return (
    <View style={styles.goal}>
      <TaraText variant="bodyStrong" color={color} style={styles.label}>
        {label}
      </TaraText>
      <View style={styles.bar}>
        {goal.bar ? <Bar color={color} logged={goal.bar.logged} target={goal.bar.target} /> : null}
      </View>
      <TaraText color="textSecondary" style={styles.value}>
        <TaraText variant="figure">{goal.value}</TaraText>
        {goal.rest}
      </TaraText>
    </View>
  );
}

/**
 * Barra ferma, in sole viste: GoalBar misura la sua larghezza e si muove, e l'immagine si
 * cattura da una vista fuori schermo. Oltre il target l'eccesso resta visibile dopo il segno.
 */
function Bar({
  color,
  logged,
  target,
}: {
  color: ColorToken;
  logged: number;
  target: number | null;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: colors.raised }]}>
      {logged > 0 ? (
        <View
          style={[styles.fill, { width: `${logged * 100}%`, backgroundColor: colors[color] }]}
        />
      ) : null}
      {target !== null && target < 1 ? (
        <View
          style={[styles.mark, { left: `${target * 100}%`, backgroundColor: colors.text }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    width: DAY_IMAGE_WIDTH,
    paddingHorizontal: space.l,
    paddingVertical: space.xl,
    gap: space.m,
  },
  shrink: { flexShrink: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.s,
  },
  // Un nome lungo va a capo nella pillola: la data non si stringe.
  dayType: {
    flexShrink: 1,
    borderRadius: radius.field,
    paddingHorizontal: space.m,
    paddingVertical: space.xs,
  },
  card: { borderRadius: radius.panel, borderWidth: 1, padding: space.l, gap: space.m },
  kcal: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  goal: { flexDirection: 'row', alignItems: 'center', gap: goals.gap },
  label: { width: goals.label },
  bar: { flex: 1 },
  // Larga per "≥ 120 / 160 g": se serve di più cresce, e si accorcia la barra.
  value: { minWidth: 100, textAlign: 'right' },
  track: { height: 10, borderRadius: radius.label },
  fill: { height: 10, minWidth: 4, borderRadius: radius.label },
  mark: { position: 'absolute', top: -2, bottom: -2, width: 2 },
  water: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.m },
  meal: { paddingVertical: space.m, gap: space.xs },
  line: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.m,
  },
  sources: { gap: space.xs },
});
