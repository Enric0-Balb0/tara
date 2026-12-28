import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/ui/PressableScale';
import { TaraText } from '@/components/ui/TaraText';
import { DATA_SOURCES } from '@/domain/sources';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Fonti dei dati (RNF-10), da Impostazioni: a che cosa serve ognuna, citazione e licenza. */
export default function SourcesScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      testID="schermata-fonti"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: space.l + insets.bottom }]}
    >
      {DATA_SOURCES.map(({ source, name, use, citation, link }) => (
        <View
          key={source}
          style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <TaraText variant="bodyStrong" accessibilityRole="header">
            {name}
          </TaraText>
          <TaraText variant="caption" color="textSecondary">
            {use}
          </TaraText>
          <TaraText>{citation}</TaraText>
          {link === undefined ? null : (
            <PressableScale
              testID={`fonte-${source}`}
              accessibilityRole="link"
              accessibilityLabel={`Apri ${link.label}`}
              onPress={() => {
                Linking.openURL(link.url).catch((error: unknown) =>
                  console.error('Sito della fonte non aperto', error),
                );
              }}
              style={styles.link}
            >
              <TaraText variant="bodyStrong" style={styles.underlined}>
                {link.label}
              </TaraText>
            </PressableScale>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  panel: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
  link: { minHeight: touch.min, justifyContent: 'center', alignSelf: 'flex-start' },
  underlined: { textDecorationLine: 'underline' },
});
