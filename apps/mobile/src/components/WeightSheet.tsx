import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  pressWeightKey,
  startWeightInput,
  type WeightInput,
  weightFromInput,
} from '@/domain/weight';
import { radius, space, touch } from '@/theme/layout';
import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { Keypad } from './Keypad';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  visible: boolean;
  /** Il giorno della pesata (AAAA-MM-GG): cambiandolo il tastierino riparte. */
  dayKey: string;
  /** Il titolo del giorno, come "Peso di oggi" o "domenica 22 novembre". */
  title: string;
  /** Il peso già registrato quel giorno: il foglio parte da lì e compare "Elimina". */
  startKg?: number;
  /** Se c'è, sotto il titolo compare la scelta del giorno (frecce "Giorno precedente/successivo"). */
  picker?: { canPrevious: boolean; canNext: boolean; onPrevious: () => void; onNext: () => void };
  onConfirm: (kg: number) => void;
  onDelete?: () => void;
  onClose: () => void;
}

/** Foglio del peso (RF-70): tastierino con la virgola, un decimale, "Salva 82,4 kg". */
export function WeightSheet(props: Props) {
  const { visible, onClose } = props;

  useEffect(() => {
    if (!visible) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [visible, onClose]);

  return visible ? <OpenSheet {...props} /> : null;
}

function OpenSheet({ dayKey, title, startKg, picker, onConfirm, onDelete, onClose }: Props) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState<WeightInput>(() => startWeightInput(startKg));

  // Cambiando giorno il tastierino riparte dalla pesata di quel giorno, se c'è.
  const [seenDay, setSeenDay] = useState(dayKey);
  if (seenDay !== dayKey) {
    setSeenDay(dayKey);
    setInput(startWeightInput(startKg));
  }

  // Su iOS la live region non c'è: il nuovo giorno si annuncia a voce.
  const shownDay = useRef(dayKey);
  useEffect(() => {
    if (shownDay.current === dayKey) return;
    shownDay.current = dayKey;
    AccessibilityInfo.announceForAccessibility(title);
  }, [dayKey, title]);

  const fadeIn = FadeIn.duration(durations.quick);
  const fadeOut = FadeOut.duration(durations.quick);
  const sheetIn = reduceMotion
    ? fadeIn
    : SlideInDown.duration(durations.sheetIn).easing(Easing.bezier(...curves.standard));
  const sheetOut = reduceMotion
    ? fadeOut
    : SlideOutDown.duration(durations.sheetOut).easing(Easing.bezier(...curves.exit));

  const kg = weightFromInput(input);
  // "82," si legge e si salva come 82.
  const shown = input.text.replace(/,$/, '');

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
      <Animated.View
        entering={sheetIn}
        exiting={sheetOut}
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderStrong,
            paddingBottom: space.l + insets.bottom,
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
        <View style={styles.headerRow}>
          {picker ? (
            <View style={styles.picker}>
              <PressableScale
                testID="giorno-precedente"
                disabled={!picker.canPrevious}
                onPress={picker.onPrevious}
                accessibilityLabel="Giorno precedente"
                style={styles.close}
              >
                <Icon name="chevronLeft" color="text" />
              </PressableScale>
              <TaraText
                testID="giorno-pesata"
                variant="section"
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.pickerTitle}
              >
                {title}
              </TaraText>
              <PressableScale
                testID="giorno-successivo"
                disabled={!picker.canNext}
                onPress={picker.onNext}
                accessibilityLabel="Giorno successivo"
                style={styles.close}
              >
                <Icon name="chevronRight" color="text" />
              </PressableScale>
            </View>
          ) : (
            <TaraText variant="section" accessibilityRole="header">
              {title}
            </TaraText>
          )}
          <PressableScale onPress={onClose} accessibilityLabel="Chiudi" style={styles.close}>
            <Icon name="close" color="textSecondary" />
          </PressableScale>
        </View>

        <View
          style={[
            styles.readoutPanel,
            { backgroundColor: colors.background, borderColor: colors.border },
          ]}
        >
          <View style={styles.readoutRow}>
            <TaraText
              variant="readout"
              color={kg === null ? 'textSecondary' : 'text'}
              accessibilityLabel={shown === '' ? 'Nessun peso inserito' : `${shown} chili`}
              accessibilityLiveRegion="polite"
              adjustsFontSizeToFit
              numberOfLines={1}
              maxFontSizeMultiplier={1}
              style={styles.readout}
            >
              {shown === '' ? '0' : input.text}
            </TaraText>
            <TaraText variant="section" color="textSecondary">
              kg
            </TaraText>
          </View>
          <TaraText variant="minimum" color="textSecondary">
            Tra 20 e 400 kg, con un decimale
          </TaraText>
          <TaraText variant="minimum" color="textSecondary">
            Consigliato al mattino, a digiuno, dopo il bagno.
          </TaraText>
        </View>

        <Keypad decimal onKey={(key) => setInput((current) => pressWeightKey(current, key))} />

        <View style={styles.actions}>
          {onDelete ? (
            <PressableScale
              testID="elimina-peso"
              onPress={onDelete}
              accessibilityLabel="Elimina la pesata"
              style={[styles.action, { borderColor: colors.error, borderWidth: 1 }]}
            >
              <TaraText variant="bodyStrong" color="error" style={styles.actionLabel}>
                Elimina
              </TaraText>
            </PressableScale>
          ) : null}
          <PressableScale
            testID="salva-peso"
            disabled={kg === null}
            onPress={() => {
              if (kg === null) return;
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              onConfirm(kg);
            }}
            accessibilityLabel={kg === null ? 'Salva' : `Salva ${shown} chili`}
            style={[styles.action, { backgroundColor: colors.action }]}
          >
            <TaraText
              variant="bodyStrong"
              color="background"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={styles.actionLabel}
            >
              {kg === null ? 'Salva' : `Salva ${shown} kg`}
            </TaraText>
          </PressableScale>
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '100%',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    paddingHorizontal: space.l,
    paddingTop: space.s,
    gap: space.m,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  picker: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  pickerTitle: { flexShrink: 1 },
  close: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
  readoutPanel: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    gap: space.xs,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    gap: space.s,
  },
  readout: { flexShrink: 1 },
  actions: { flexDirection: 'row', gap: space.s },
  actionLabel: { alignSelf: 'stretch', textAlign: 'center' },
  action: {
    flex: 1,
    paddingHorizontal: space.s,
    height: touch.primary,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
