import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { UndoNotice as Notice } from '@/domain/undoNotice';
import { radius, space, touch } from '@/theme/layout';
import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

// Solo dissolvenza, anche con il movimento ridotto: di base Reanimated la toglierebbe.
const timing = {
  duration: durations.quick,
  easing: Easing.bezier(...curves.standard),
  reduceMotion: ReduceMotion.Never,
};

interface Props {
  notice: Notice | null;
  /** Un foglio è aperto sopra la schermata: chi legge lo schermo non deve finire qui. */
  hidden: boolean;
  onUndo: () => void;
}

/**
 * Che cosa è appena stato rimosso, confermato o copiato, con "Annulla" (RF-44): una riga ferma
 * sopra la ricerca, come quella dei traguardi. Quanto resta lo decide `useUndoNotice`.
 */
export function UndoNotice({ notice, hidden, onUndo }: Props) {
  // L'ultimo avviso resta montato finché la dissolvenza in uscita non è finita. Con `exiting` non
  // si vedrebbe: il contenitore si chiude subito e la riga uscirebbe dall'area della schermata.
  const [shown, setShown] = useState(notice);
  if (notice !== null && notice !== shown) setShown(notice);
  const unmount = useCallback(() => setShown(null), []);
  return (
    // C'è anche vuota, come in ReadNotice: il lettore dello schermo annuncia ciò che ci compare.
    <View
      accessibilityLiveRegion="polite"
      collapsable={false}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={hidden}
    >
      {shown ? (
        <NoticeRow
          key={shown.undo.ids[0]}
          notice={shown}
          leaving={notice === null}
          onUndo={onUndo}
          onLeft={unmount}
        />
      ) : null}
    </View>
  );
}

interface RowProps {
  notice: Notice;
  /** In uscita: si vede ancora, ma non si tocca e non si legge più. */
  leaving: boolean;
  onUndo: () => void;
  onLeft: () => void;
}

function NoticeRow({ notice, leaving, onUndo, onLeft }: RowProps) {
  const { colors } = useTheme();
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.set(
      withTiming(leaving ? 0 : 1, timing, (finished) => {
        if (leaving && finished) scheduleOnRN(onLeft);
      }),
    );
  }, [leaving, onLeft, opacity]);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      testID="avviso-annulla"
      pointerEvents={leaving ? 'none' : 'auto'}
      importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={leaving}
      style={[
        styles.row,
        { backgroundColor: colors.surface, borderTopColor: colors.border },
        fade,
      ]}
    >
      <TaraText variant="bodyStrong" style={styles.text}>
        {notice.text}
      </TaraText>
      <PressableScale
        testID="annulla-azione"
        onPress={onUndo}
        accessibilityLabel={notice.undoLabel}
        style={[styles.undo, { borderColor: colors.borderStrong }]}
      >
        <TaraText variant="bodyStrong">Annulla</TaraText>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.l,
    paddingVertical: space.xs,
  },
  text: { flex: 1, minWidth: 0 },
  undo: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: space.m,
    borderRadius: radius.field,
    borderWidth: 1,
  },
});
