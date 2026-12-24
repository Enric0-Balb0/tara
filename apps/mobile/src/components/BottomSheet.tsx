import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  SlideInDown,
  SlideOutDown,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { sheetCloses } from '@/domain/sheetDrag';
import { radius, space } from '@/theme/layout';
import { curves, durations, SHEET_DRAG_START, SHEET_SPRING } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

interface Props {
  /** La riga del titolo: con la maniglia è la sola parte che si trascina. */
  header: ReactNode;
  children: ReactNode;
  /** La stessa per croce, sfondo, tasto indietro e trascinamento. */
  onClose: () => void;
  /** Contenuto fino ai bordi e con i suoi spazi: la griglia del calendario. */
  flush?: boolean;
  /** Al massimo questa parte dello spazio sotto la barra di stato; il contenuto scorre. */
  maxHeight?: `${number}%`;
  testID?: string;
}

// Le dissolvenze restano anche con il movimento ridotto: di base Reanimated le toglierebbe.
const fadeIn = FadeIn.duration(durations.quick).reduceMotion(ReduceMotion.Never);
const fadeOut = FadeOut.duration(durations.quick).reduceMotion(ReduceMotion.Never);
const slideIn = SlideInDown.duration(durations.sheetIn).easing(Easing.bezier(...curves.standard));
const slideOut = SlideOutDown.duration(durations.sheetOut).easing(Easing.bezier(...curves.exit));

/**
 * Il foglio dal basso dell'app (docs/design.md, "Componenti"): sfondo oscurato, maniglia, entrata,
 * uscita e trascinamento. Copre tutto il suo contenitore, un Modal o la schermata di cui è
 * l'ultimo figlio.
 */
export function BottomSheet({
  header,
  children,
  onClose,
  flush = false,
  maxHeight = '100%',
  testID,
}: Props) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const height = useSharedValue(0);
  // Di quanto il foglio è sceso, e da dove l'ha preso il dito.
  const offset = useSharedValue(0);
  const grabbedAt = useSharedValue(0);
  const leaving = useSharedValue(false);

  const pan = usePanGesture({
    // Solo verso il basso; ripreso mentre si muove, il foglio riparte da dove si trova.
    activeOffsetY: SHEET_DRAG_START,
    onActivate: () => {
      leaving.set(false);
      grabbedAt.set(offset.get());
    },
    onUpdate: (event) => {
      offset.set(Math.max(0, grabbedAt.get() + event.translationY));
    },
    onDeactivate: (event) => {
      const velocity = event.velocityY;
      const release = { offset: offset.get(), height: height.get(), velocity };
      if (event.canceled || !sheetCloses(release)) {
        offset.set(withSpring(0, { ...SHEET_SPRING, velocity }));
      } else if (reduceMotion) {
        // Niente spostamenti: il foglio si dissolve dov'è.
        scheduleOnRN(onClose);
      } else {
        // Punta oltre il bordo, così lo attraversa ancora in corsa invece di frenarci sopra.
        leaving.set(true);
        offset.set(withSpring(height.get() * 1.25, { ...SHEET_SPRING, velocity }));
      }
    },
  });

  // Si chiude quando il foglio è uscito: l'uscita si vede anche se il Modal sparisce subito.
  useAnimatedReaction(
    () => leaving.get() && offset.get() >= height.get(),
    (gone, before) => {
      if (gone && !before) scheduleOnRN(onClose);
    },
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: height.get() > 0 ? Math.max(0, 1 - offset.get() / height.get()) : 1,
  }));

  // Entrata e uscita stanno su un contenitore a parte: spostamento e opacità del trascinamento
  // non si sovrascrivono, e l'uscita parte da dove il dito ha lasciato il foglio.
  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View entering={fadeIn} exiting={fadeOut} style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, scrimStyle]}>
          {/* Lo sfondo chiude al tocco ma non è un controllo per il lettore dello schermo: c'è
              già il pulsante "Chiudi", e due controlli con lo stesso nome confonderebbero. */}
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
            onPress={onClose}
            accessible={false}
            importantForAccessibility="no"
          />
        </Animated.View>
      </Animated.View>
      {/* Sotto la barra di stato: un foglio alto quanto lo schermo non ci finisce dietro. */}
      <View pointerEvents="box-none" style={[styles.frame, { paddingTop: insets.top }]}>
        <Animated.View
          entering={reduceMotion ? fadeIn : slideIn}
          exiting={reduceMotion ? fadeOut : slideOut}
          style={[styles.shrink, { maxHeight }]}
        >
          <Animated.View
            testID={testID}
            onLayout={(event) => height.set(event.nativeEvent.layout.height)}
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                paddingBottom: (flush ? space.s : space.l) + insets.bottom,
              },
              sheetStyle,
            ]}
          >
            <GestureDetector gesture={pan}>
              <View
                testID="maniglia"
                collapsable={false}
                style={flush ? styles.flushGrip : styles.grip}
              >
                {/* Solo un segno: per il lettore dello schermo c'è già "Chiudi". */}
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.handle, { backgroundColor: colors.borderStrong }]}
                />
                {header}
              </View>
            </GestureDetector>
            <View style={[styles.shrink, flush ? null : styles.content]}>{children}</View>
          </Animated.View>
        </Animated.View>
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  frame: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
  shrink: { flexShrink: 1 },
  sheet: {
    flexShrink: 1,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
  },
  // Gli spazi intorno alla maniglia e al titolo stanno qui: si trascinano anche loro.
  grip: {
    paddingHorizontal: space.l,
    paddingTop: space.s,
    paddingBottom: space.m,
    gap: space.m,
  },
  flushGrip: { paddingTop: space.s, paddingBottom: space.m, gap: space.s },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  content: { paddingHorizontal: space.l, gap: space.m },
});
