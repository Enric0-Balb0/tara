import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { menuThird, radius, space, touch } from '@/theme/layout';
import { durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon, type IconName } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';
import { useEntryLayout } from './useEntryLayout';
import { MENU_MARGIN, type RowMenuControls } from './useRowMenu';

const ICON = 18;
// La dissolvenza resta anche con il movimento ridotto: di base Reanimated la toglierebbe.
const fadeIn = FadeIn.duration(durations.entry).reduceMotion(ReduceMotion.Never);
const fadeOut = FadeOut.duration(durations.quick).reduceMotion(ReduceMotion.Never);

/** Che cosa dice al lettore dello schermo una riga che apre un menù; senza menù, niente. */
export function menuRowProps(menu: 'closed' | 'open' | undefined) {
  if (menu === undefined) return null;
  return {
    accessibilityState: { expanded: menu === 'open' },
    accessibilityHint: menu === 'closed' ? 'Mostra le azioni' : undefined,
  };
}

interface Props {
  menu: Pick<RowMenuControls, 'attach' | 'still'>;
  children: ReactNode;
}

/**
 * Il riquadro del menù di una riga (docs/design.md, "Menù di riga"): sta nella lista, sotto la riga
 * che lo ha aperto, e spinge in basso il resto senza coprire niente. Il contenuto si fa con
 * `MenuLine`, `MenuButton` e `MenuBack`. Stato e scorrimento: `useRowMenu`.
 */
export function RowMenu({ menu: { attach, still }, children }: Props) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={fadeIn}
      exiting={fadeOut}
      layout={useEntryLayout(still)}
      style={styles.margins}
    >
      <View
        ref={attach}
        collapsable={false}
        // Un tocco tra un pulsante e l'altro non è fuori dal menù: non lo chiude.
        onStartShouldSetResponder={() => true}
        style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        {children}
      </View>
    </Animated.View>
  );
}

/** Pulsanti in fila, che vanno a capo interi. */
export function MenuLine({ children }: { children: ReactNode }) {
  return <View style={styles.line}>{children}</View>;
}

interface ButtonProps {
  /**
   * `amount`: una quantità che si registra; `choice`: un pasto da scegliere; `action`: ogni altra
   * azione; `danger`: "Rimuovi".
   */
  kind?: 'amount' | 'choice' | 'action' | 'danger';
  label: string;
  /** Per il lettore dello schermo, quando `label` da sola non basta. */
  spoken?: string;
  icon?: IconName;
  /** Apre una scelta o un altro livello: la freccia dopo il testo. */
  opens?: 'chevronDown' | 'chevronRight';
  /** Già fatto: la spunta, e non si tocca più. */
  done?: boolean;
  /** Oltre non si può andare: "−" alla quantità minima. */
  disabled?: boolean;
  /** Prende lo spazio che resta nella riga. */
  grow?: boolean;
  /** Mezza riga al massimo, poi il testo va a capo: accanto c'è un nome da leggere e toccare. */
  half?: boolean;
  /** Una di tre azioni in fila, larghe uguali. */
  third?: boolean;
  onPress: () => void;
  testID?: string;
}

export function MenuButton({
  kind = 'action',
  label,
  spoken,
  icon,
  opens,
  done = false,
  disabled = false,
  grow = false,
  half = false,
  third = false,
  onPress,
  testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const filled = kind === 'amount' || kind === 'choice';
  const color = done ? 'textSecondary' : kind === 'danger' ? 'error' : 'text';
  const shown = done ? 'check' : icon;
  return (
    <PressableScale
      onPress={onPress}
      disabled={done || disabled}
      readable={done}
      accessibilityLabel={spoken}
      testID={testID}
      style={[
        styles.button,
        grow && styles.grow,
        half && styles.half,
        third && [styles.third, { minWidth: menuThird(fontScale) }],
        filled
          ? [styles.amount, done ? null : { backgroundColor: colors.raised }]
          : [
              styles.outlined,
              { borderColor: kind === 'danger' ? colors.error : colors.borderStrong },
            ],
      ]}
    >
      {shown ? <Icon name={shown} color={color} size={ICON} /> : null}
      <TaraText variant={kind === 'amount' ? 'number' : 'bodyStrong'} color={color} style={styles.label}>
        {label}
      </TaraText>
      {opens ? <Icon name={opens} color={color} size={ICON} /> : null}
    </PressableScale>
  );
}

/** In cima al secondo livello: "Indietro" e che cosa si sta scegliendo. */
export function MenuBack({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <View style={styles.back}>
      <PressableScale onPress={onPress} testID="menu-indietro" style={styles.backButton}>
        <Icon name="chevronLeft" color="text" size={ICON} />
        <TaraText variant="bodyStrong">Indietro</TaraText>
      </PressableScale>
      <TaraText variant="bodyStrong" accessibilityRole="header" style={styles.label}>
        {title}
      </TaraText>
    </View>
  );
}

const styles = StyleSheet.create({
  margins: { marginTop: MENU_MARGIN.top, marginBottom: MENU_MARGIN.bottom },
  box: { borderRadius: radius.key, borderWidth: 1, padding: space.s, gap: space.s },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  button: {
    minHeight: touch.min,
    maxWidth: '100%',
    borderRadius: radius.field,
    paddingHorizontal: space.m,
    paddingVertical: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  grow: { flexGrow: 1 },
  half: { maxWidth: '50%' },
  third: { flexGrow: 1, flexBasis: 0 },
  amount: { minWidth: 72 },
  outlined: { borderWidth: 1 },
  label: { flexShrink: 1 },
  back: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.s },
  backButton: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.xs,
  },
});
