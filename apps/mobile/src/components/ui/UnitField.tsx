import { type ComponentRef, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { MAX_FONT_SCALE, radius, space, touch } from '@/theme/layout';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

import { TaraText } from './TaraText';

interface Props {
  /** Etichetta sopra il campo: "Calorie". */
  label: string;
  /** L'unità scritta in fondo al campo: "kcal", "l", "g". */
  unit: string;
  /** L'unità come si legge: "in grammi". */
  spokenUnit: string;
  value: string;
  onChangeText: (text: string) => void;
  invalid?: boolean;
  testID?: string;
}

/**
 * Campo per un numero con la sua unità dentro (docs/design.md, "Piano"): vuoto mostra un
 * trattino, cioè un valore non impostato. Toccare l'unità porta nel campo.
 */
export function UnitField({
  label,
  unit,
  spokenUnit,
  value,
  onChangeText,
  invalid = false,
  testID,
}: Props) {
  const { colors } = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const border = invalid ? colors.error : focused ? colors.text : colors.borderStrong;
  const text = textStyles.number;
  return (
    <View style={styles.wrapper}>
      <TaraText
        variant="caption"
        color="textSecondary"
        numberOfLines={1}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {label}
      </TaraText>
      <Pressable
        accessible={false}
        onPress={() => input.current?.focus()}
        style={[styles.field, { backgroundColor: colors.raised, borderColor: border }]}
      >
        <TextInput
          ref={input}
          testID={testID}
          accessibilityLabel={`${label} ${spokenUnit}`}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          returnKeyType="done"
          selectTextOnFocus
          placeholder="–"
          placeholderTextColor={colors.textSecondary}
          selectionColor={colors.text}
          cursorColor={colors.text}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[
            styles.input,
            {
              color: colors.text,
              fontFamily: text.fontFamily,
              fontSize: text.fontSize,
              fontVariant: ['tabular-nums'],
            },
          ]}
        />
        <TaraText
          variant="caption"
          color="textSecondary"
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {unit}
        </TaraText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: space.xs },
  field: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.field,
    borderWidth: 1,
    paddingHorizontal: space.m,
  },
  // Senza i margini che Android mette da sé: il numero parte allineato all'etichetta.
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: touch.min,
    paddingHorizontal: 0,
    paddingVertical: space.s,
  },
});
