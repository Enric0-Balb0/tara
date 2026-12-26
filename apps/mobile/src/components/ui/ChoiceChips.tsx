import { StyleSheet, View } from 'react-native';

import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  /** Nome del gruppo per il lettore dello schermo, es. "Quando". */
  label: string;
  options: readonly { key: string; label: string; spoken?: string }[];
  selected: readonly string[];
  onToggle: (key: string) => void;
  /** Una scelta sola: le voci si leggono come opzioni e non come caselle. */
  single?: boolean;
  /** Prefisso dei testID, con la chiave: "quando-bedtime". */
  testID?: string;
}

/**
 * Scelta tra voci che vanno a capo, anche più d'una insieme: quando prendere un integratore, in
 * quali giorni. Quella scelta è piena e con la spunta: non solo un colore.
 */
export function ChoiceChips({ label, options, selected, onToggle, single = false, testID }: Props) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole={single ? 'radiogroup' : undefined}
      accessibilityLabel={label}
      style={styles.group}
    >
      {options.map((option) => {
        const on = selected.includes(option.key);
        return (
          <PressableScale
            key={option.key}
            testID={testID && `${testID}-${option.key}`}
            accessibilityRole={single ? 'radio' : 'checkbox'}
            accessibilityState={{ checked: on }}
            accessibilityLabel={option.spoken ?? option.label}
            onPress={() => onToggle(option.key)}
            style={[styles.chip, { backgroundColor: on ? colors.action : colors.raised }]}
          >
            {on ? <Icon name="check" color="background" size={16} /> : null}
            <TaraText
              variant="bodyStrong"
              color={on ? 'background' : 'text'}
              numberOfLines={1}
              style={styles.text}
            >
              {option.label}
            </TaraText>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: {
    minHeight: touch.min,
    minWidth: touch.min,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    borderRadius: radius.key,
    paddingHorizontal: space.m,
  },
  text: { flexShrink: 1 },
});
