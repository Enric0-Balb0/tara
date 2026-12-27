import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

type Kind = 'primary' | 'secondary' | 'quiet';

interface Props {
  label: string;
  onPress: () => void;
  /**
   * primary: pieno in `azione`, uno per schermata; secondary: contorno; quiet: solo testo,
   * per le azioni di contorno ("Cambia email").
   */
  kind?: Kind;
  disabled?: boolean;
  /** Mostra l'attesa al posto del testo e blocca il tocco, senza cambiare dimensione. */
  loading?: boolean;
  /** Un testo lungo va su due righe invece di accorciarsi, con il testo grande su 320 dp. */
  wrap?: boolean;
  /** Divide la riga con un altro pulsante: stessa larghezza e stessa altezza. */
  fill?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/** Pulsante di Tara: altezza 52 (44 per quiet), raggio dei pulsanti, testo `corpoForte`. */
export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled = false,
  loading = false,
  wrap = false,
  fill = false,
  accessibilityLabel,
  testID,
}: Props) {
  const { colors } = useTheme();
  const textColor = kind === 'primary' ? 'background' : 'text';
  const shape =
    kind === 'primary'
      ? [styles.button, { backgroundColor: colors.action }]
      : kind === 'secondary'
        ? [styles.button, { borderColor: colors.borderStrong, borderWidth: 1 }]
        : styles.quiet;
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      testID={testID}
      style={[shape, wrap ? styles.wrap : null, fill ? styles.fill : null]}
    >
      {/* Il testo resta per tenere la larghezza; durante l'attesa lo copre l'indicatore. */}
      <TaraText
        variant="bodyStrong"
        color={textColor}
        numberOfLines={wrap ? 2 : 1}
        style={[wrap ? styles.centered : null, loading ? styles.hidden : null]}
      >
        {label}
      </TaraText>
      {loading ? (
        <View style={styles.spinner}>
          <ActivityIndicator color={colors[textColor]} />
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    height: touch.primary,
    borderRadius: radius.button,
    paddingHorizontal: space.l,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quiet: {
    minHeight: touch.min,
    paddingHorizontal: space.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wrap: { height: undefined, minHeight: touch.primary, paddingVertical: space.xs },
  fill: { flex: 1 },
  centered: { textAlign: 'center' },
  hidden: { opacity: 0 },
  spinner: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
