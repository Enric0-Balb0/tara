import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { radius, space } from '@/theme/layout';
import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

// Binario 52 × 32 con il cursore da 24: spento è un contorno con il cursore piccolo, acceso è
// pieno, così i due stati si distinguono anche senza colore.
const TRACK = { width: 52, height: 32, border: 2 } as const;
const KNOB = 24;
const KNOB_OFF_SCALE = 2 / 3;
const TRAVEL = TRACK.width - 2 * TRACK.border - KNOB - space.xs;
const timing = { duration: durations.quick, easing: Easing.bezier(...curves.standard) };

interface Props {
  title: string;
  /** Che cosa fa, sotto il titolo. */
  purpose: string;
  /** Una seconda riga, es. che cosa resta salvato quando è spento. */
  note?: string | null;
  on: boolean;
  disabled?: boolean;
  /** Dentro una scheda che c'è già: senza bordo, fondo e spazi suoi. */
  bare?: boolean;
  onChange: (on: boolean) => void;
  testID?: string;
}

/** Un interruttore con il suo titolo e che cosa fa: si tocca tutta la scheda. */
export function SwitchCard({
  title,
  purpose,
  note = null,
  on,
  disabled = false,
  bare = false,
  onChange,
  testID,
}: Props) {
  const { colors } = useTheme();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={note === null ? purpose : `${purpose} ${note}`}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => onChange(!on)}
      style={[
        styles.row,
        bare
          ? null
          : [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }],
      ]}
    >
      <View style={styles.text}>
        <TaraText variant="bodyStrong">{title}</TaraText>
        <TaraText variant="caption" color="textSecondary">
          {purpose}
        </TaraText>
        {note ? (
          <TaraText variant="caption" color="textSecondary">
            {note}
          </TaraText>
        ) : null}
      </View>
      <Knob on={on} />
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
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  card: {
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
