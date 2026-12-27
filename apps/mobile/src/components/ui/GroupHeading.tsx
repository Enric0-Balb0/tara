import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { TaraText } from './TaraText';

/**
 * Il titolo di un gruppo in una lista a tutta larghezza (categorie della Dispensa, "Recenti" in
 * Cerca): più grande dei nomi sotto e con una linea più forte di quelle tra le righe. Lo spazio
 * sopra lo dà la lista, perché il primo gruppo può non averne bisogno.
 */
export function GroupHeading({ title, style }: { title: string; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={style}>
      <View style={[styles.line, { borderBottomColor: colors.borderStrong }]}>
        <TaraText variant="section" accessibilityRole="header">
          {title}
        </TaraText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { marginHorizontal: space.l, paddingBottom: space.s, borderBottomWidth: 1 },
});
