import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { PlanFoods } from '@/data/planFoodsStore';
import { radius, space } from '@/theme/layout';
import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

const TITLE = 'Alimenti nel piano';
const PURPOSE = 'Prepari cosa mangi in ogni pasto: in Oggi lo confermi con un tocco.';

// Binario 52 × 32 con il cursore da 24: spento è un contorno con il cursore piccolo, acceso è
// pieno, così i due stati si distinguono anche senza colore.
const TRACK = { width: 52, height: 32, border: 2 } as const;
const KNOB = 24;
const KNOB_OFF_SCALE = 2 / 3;
const TRAVEL = TRACK.width - 2 * TRACK.border - KNOB - space.xs;
const timing = { duration: durations.quick, easing: Easing.bezier(...curves.standard) };

interface Props {
  foods: PlanFoods;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}

/**
 * "Alimenti nel piano" (RF-130): l'interruttore che aggiunge gli alimenti ai pasti del piano.
 * Spegnerlo non elimina niente, e lo dice quando ci sono alimenti. Si tocca tutta la scheda.
 */
export function PlanFoodsCard({ foods, disabled = false, onChange }: Props) {
  const { colors } = useTheme();
  const { enabled, hasItems } = foods;
  const note = !hasItems
    ? null
    : enabled
      ? 'Se lo spegni gli alimenti restano salvati.'
      : 'Gli alimenti già scelti sono salvati: tornano quando lo riaccendi.';
  return (
    <PressableScale
      testID="alimenti-nel-piano"
      accessibilityRole="switch"
      accessibilityLabel={TITLE}
      accessibilityHint={note === null ? PURPOSE : `${PURPOSE} ${note}`}
      accessibilityState={{ checked: enabled, disabled }}
      disabled={disabled}
      onPress={() => onChange(!enabled)}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.text}>
        <TaraText variant="bodyStrong">{TITLE}</TaraText>
        <TaraText variant="caption" color="textSecondary">
          {PURPOSE}
        </TaraText>
        {note ? (
          <TaraText variant="caption" color="textSecondary">
            {note}
          </TaraText>
        ) : null}
      </View>
      <Knob on={enabled} />
    </PressableScale>
  );
}

function Knob({ on }: { on: boolean }) {
  const { colors, reduceMotion } = useTheme();
  const position = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    const target = on ? 1 : 0;
    position.set(reduceMotion ? target : withTiming(target, timing));
  }, [on, reduceMotion, position]);
  const moved = useAnimatedStyle(() => ({
    transform: [
      { translateX: position.get() * TRAVEL },
      { scale: KNOB_OFF_SCALE + position.get() * (1 - KNOB_OFF_SCALE) },
    ],
  }));
  return (
    <View
      style={[
        styles.track,
        on
          ? { backgroundColor: colors.action, borderColor: colors.action }
          : { backgroundColor: colors.raised, borderColor: colors.textSecondary },
      ]}
    >
      <Animated.View
        style={[
          styles.knob,
          { backgroundColor: on ? colors.background : colors.textSecondary },
          moved,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
  },
  text: { flex: 1, gap: space.xs },
  track: {
    width: TRACK.width,
    height: TRACK.height,
    borderRadius: TRACK.height / 2,
    borderWidth: TRACK.border,
    justifyContent: 'center',
    paddingHorizontal: space.xs / 2,
  },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
});
