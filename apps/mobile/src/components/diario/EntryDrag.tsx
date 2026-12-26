import { type ComponentRef, type ReactNode, useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { radius, space } from '@/theme/layout';
import { durations, LIFT_DELAY_MS, LIFT_SCALE } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import type { EntryDragControls } from './useEntryDrag';

type ViewRef = ComponentRef<typeof View>;

// Solo dissolvenza, anche con il movimento ridotto: di base Reanimated la toglierebbe.
const highlight = { duration: durations.press, reduceMotion: ReduceMotion.Never };

/**
 * Una voce che si solleva tenendola premuta. Prima di `LIFT_DELAY_MS` il gesto fallisce appena il
 * dito si muove, e la lista scorre; quando parte toglie il tocco alla riga, che non apre il menù.
 */
export function DragRow({
  drag,
  id,
  children,
}: {
  drag: EntryDragControls;
  id: string;
  children: ReactNode;
}) {
  const { lift, follow, release, attachRow } = drag;
  const pan = usePanGesture({
    activateAfterLongPress: LIFT_DELAY_MS,
    // Un secondo dito annulla.
    maxPointers: 1,
    onActivate: (event) => {
      lift(id, event.absoluteY, event.y);
    },
    onUpdate: (event) => {
      follow(id, event.absoluteY, event.translationY);
    },
    onDeactivate: (event) => {
      release(id, event.canceled, event.velocityY);
    },
  });
  const attach = useCallback(
    (row: ViewRef | null) => (row === null ? undefined : attachRow(id, row)),
    [attachRow, id],
  );
  return (
    <GestureDetector gesture={pan}>
      <View ref={attach} collapsable={false} style={drag.lifted === id ? styles.lifted : null}>
        {children}
      </View>
    </GestureDetector>
  );
}

/** Dietro a un pasto su cui si può lasciare la voce: si accende quando il dito ci passa sopra. */
export function DropTarget({ drag, id }: { drag: EntryDragControls; id: string }) {
  const { colors } = useTheme();
  const { over, attachMeal } = drag;
  const attach = useCallback(
    (meal: ViewRef | null) => (meal === null ? undefined : attachMeal(id, meal)),
    [attachMeal, id],
  );
  const shown = useAnimatedStyle(() => ({
    opacity: withTiming(over.get() === id ? 1 : 0, highlight),
  }));
  return (
    <View ref={attach} collapsable={false} pointerEvents="none" style={styles.target}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.highlight,
          { backgroundColor: colors.raised, borderColor: colors.text },
          shown,
        ]}
      />
    </View>
  );
}

/**
 * Sopra la schermata: la copia della riga che segue il dito, su un fondo rialzato. L'originale resta
 * al suo posto, attenuato. Il lettore dello schermo non la vede: per lui c'è "Sposta".
 */
export function DragLayer({
  drag,
  children,
}: {
  drag: EntryDragControls;
  /** La riga sollevata; null quando non si trascina niente. */
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const { top, raise, plate, opacity } = drag.copy;
  // Dove comincia la schermata nelle coordinate del dito.
  const origin = useSharedValue(0);
  const layer = useRef<ViewRef>(null);
  const copy = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateY: top.get() - origin.get() },
      { scale: 1 + raise.get() * (LIFT_SCALE - 1) },
    ],
  }));
  const back = useAnimatedStyle(() => ({ opacity: plate.get() }));
  return (
    <View
      ref={layer}
      collapsable={false}
      onLayout={() =>
        layer.current?.measure((_x, _y, _width, _height, _pageX, pageY) => origin.set(pageY))
      }
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {children ? (
        <Animated.View style={[styles.copy, copy]}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.plate,
              { backgroundColor: colors.raised, borderColor: colors.borderStrong },
              back,
            ]}
          />
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lifted: { opacity: 0.4 },
  // Sporge di 4 intorno al pasto: tra due pasti ne restano 4.
  target: {
    position: 'absolute',
    top: -space.xs,
    bottom: -space.xs,
    left: -space.xs,
    right: -space.xs,
  },
  highlight: { borderRadius: radius.panel, borderWidth: 2 },
  // Largo e rientrato come le righe della lista.
  copy: { position: 'absolute', top: 0, left: space.l, right: space.l },
  plate: { borderRadius: radius.key, borderWidth: 1 },
});
