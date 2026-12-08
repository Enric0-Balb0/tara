import type { ComponentProps, Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import type { DayImage as DayImageContent } from '@/domain/dayImage';
import { labelColors } from '@/theme/colors';
import { space } from '@/theme/layout';

import { TaraText as ScalingText } from './TaraText';

/** L'immagine ha misure fisse: non segue la dimensione del carattere del telefono di chi la crea. */
function TaraText(props: ComponentProps<typeof ScalingText>) {
  return <ScalingText allowFontScaling={false} {...props} />;
}

/** L'elemento nativo della vista, come lo vede `ref` (in React Native `View` è solo un valore). */
export type DayImageHandle =
  NonNullable<ComponentProps<typeof View>['ref']> extends Ref<infer T> ? T : never;

/** Larghezza fissa dell'immagine condivisa, in dp: la stessa tavola approvata. */
export const DAY_IMAGE_WIDTH = 390;

interface Props {
  content: DayImageContent;
  /** La vista da catturare con react-native-view-shot. */
  ref?: Ref<DayImageHandle>;
}

/**
 * La giornata come etichetta (RF-47): carta bianca e inchiostro nero come NutritionLabel,
 * sempre uguali anche con il tema scuro e con i colori dei macro scelti dall'utente (che
 * qui non si applicano: l'immagine esce dall'app e deve leggersi su qualsiasi sfondo).
 * Senza dati personali: solo data, totali, pasti e fonti.
 */
export function DayImage({ content, ref }: Props) {
  return (
    <View ref={ref} collapsable={false} style={styles.paper}>
      <View style={styles.titleRow}>
        <TaraText variant="bigNumber" color="ink" style={styles.shrink}>
          {content.title}
        </TaraText>
        {content.dayType ? (
          <TaraText variant="caption" color="secondary">
            {content.dayType}
          </TaraText>
        ) : null}
      </View>
      <View style={styles.thick} />

      <View style={styles.totalRow}>
        <View style={styles.name} />
        <TaraText variant="minimum" color="secondary" style={styles.total}>
          totale
        </TaraText>
        {content.hasPlan ? (
          <TaraText variant="minimum" color="secondary" style={styles.plan}>
            piano
          </TaraText>
        ) : null}
      </View>
      {content.totals.map((row, index) => (
        <View
          key={row.label}
          style={[
            styles.totalRow,
            styles.ruled,
            index === content.totals.length - 1 ? styles.lastRow : null,
          ]}
        >
          <TaraText variant="bodyStrong" color="ink" style={styles.name}>
            {row.label}
          </TaraText>
          <TaraText variant="figure" color="ink" style={styles.total}>
            {row.total}
          </TaraText>
          {content.hasPlan ? (
            <TaraText variant="body" color="secondary" style={styles.plan}>
              {row.plan}
            </TaraText>
          ) : null}
        </View>
      ))}

      {content.meals.map((meal) => (
        <View key={meal.name} style={styles.meal}>
          <View style={styles.mealHeader}>
            <TaraText variant="section" color="ink" style={styles.shrink}>
              {meal.name}
            </TaraText>
            <TaraText variant="caption" color="ink">
              {meal.summary}
            </TaraText>
          </View>
          {meal.items.map((item, index) => (
            <View key={`${item.name}-${index}`} style={styles.item}>
              <TaraText variant="body" color="ink" style={styles.shrink}>
                {item.name}
              </TaraText>
              <TaraText variant="number" color="ink">
                {item.quantity}
              </TaraText>
            </View>
          ))}
        </View>
      ))}

      {content.water ? (
        <View style={[styles.meal, styles.mealHeader]}>
          <TaraText variant="section" color="ink">
            Acqua
          </TaraText>
          <TaraText variant="number" color="ink">
            {content.water}
          </TaraText>
        </View>
      ) : null}

      <View style={styles.sources}>
        <TaraText variant="minimum" color="secondary">
          Tara
        </TaraText>
        {content.sources.map((source) => (
          <TaraText key={source} variant="minimum" color="secondary">
            {source}
          </TaraText>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  paper: {
    width: DAY_IMAGE_WIDTH,
    backgroundColor: labelColors.paper,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
  },
  shrink: { flexShrink: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.s,
  },
  thick: {
    height: 8,
    backgroundColor: labelColors.ink,
    marginTop: 8,
    marginBottom: 6,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingVertical: 5,
  },
  ruled: { borderTopWidth: 1, borderColor: labelColors.ink },
  lastRow: { borderBottomWidth: 4 },
  name: { flex: 1 },
  total: { width: 84, textAlign: 'right' },
  plan: { width: 72, textAlign: 'right' },
  meal: { marginTop: 12 },
  mealHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.s,
    borderBottomWidth: 2,
    borderColor: labelColors.ink,
    paddingBottom: 3,
  },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: labelColors.secondary,
  },
  sources: { paddingTop: 14, gap: 2 },
});
