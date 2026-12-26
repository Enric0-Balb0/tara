import { type ComponentRef, type Ref, useImperativeHandle, useRef } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';

import { stepSettled } from '@/domain/stepGuard';
import { radius, space, touch } from '@/theme/layout';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';

export interface SearchFieldHandle {
  /** Mette il cursore nel campo e apre la tastiera, se non lo è già. */
  focus: () => void;
}

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  /** Lo scanner del codice a barre (RF-10), al posto del tasto per svuotare finché non si scrive. */
  onScan?: () => void;
  autoFocus?: boolean;
  /** Cosa si cerca: "Cerca un alimento", o anche una ricetta per un pasto salvato. */
  label?: string;
  ref?: Ref<SearchFieldHandle>;
}

/** Campo "Cerca un alimento": stessa forma della barra in basso, con il tasto per svuotarlo o, vuoto, lo scanner. */
export function SearchField({
  value,
  onChangeText,
  onScan,
  autoFocus = false,
  label = 'Cerca un alimento',
  ref,
}: Props) {
  const { colors } = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Lo scanner prende il posto della croce: il secondo tocco di un doppio tocco non lo apre.
  const clearedAt = useRef<number | null>(null);
  useImperativeHandle(ref, () => ({
    focus: () => {
      // Su Android, tornando da una schermata con un campo attivo, il sistema può dare il fuoco
      // a questo senza aprire la tastiera: per `focus` sarebbe già a posto.
      if (input.current?.isFocused() && !Keyboard.isVisible()) input.current.blur();
      input.current?.focus();
    },
  }));
  return (
    <View
      style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]}
    >
      <Icon name="search" color="text" size={20} />
      <TextInput
        ref={input}
        testID="campo-ricerca"
        value={value}
        onChangeText={onChangeText}
        autoFocus={autoFocus}
        placeholder={label}
        placeholderTextColor={colors.textSecondary}
        accessibilityLabel={label}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={colors.text}
        maxFontSizeMultiplier={1.3}
        style={[styles.input, { color: colors.text }]}
      />
      {value !== '' ? (
        <PressableScale
          onPress={() => {
            // Chi svuota la ricerca vuole riscrivere subito: il campo resta pronto.
            clearedAt.current = Date.now();
            onChangeText('');
            input.current?.focus();
          }}
          accessibilityLabel="Cancella la ricerca"
          style={styles.clear}
        >
          <Icon name="close" color="textSecondary" size={20} />
        </PressableScale>
      ) : onScan ? (
        <PressableScale
          onPress={() => {
            if (stepSettled(clearedAt.current, Date.now())) onScan();
          }}
          accessibilityLabel="Scansiona un codice a barre"
          testID="scansiona-da-cerca"
          style={styles.clear}
        >
          <Icon name="scan" color="text" />
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    height: touch.primary,
    borderRadius: radius.button,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingLeft: space.l,
  },
  input: {
    flex: 1,
    alignSelf: 'stretch',
    fontFamily: textStyles.body.fontFamily,
    fontSize: textStyles.body.fontSize,
  },
  clear: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
