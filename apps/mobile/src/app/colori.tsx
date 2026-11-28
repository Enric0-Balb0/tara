import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { PressableScale } from '@/components/PressableScale';
import { TaraText } from '@/components/TaraText';
import { MACRO_TOKENS, type MacroToken } from '@/theme/colors';
import { radius, space, touch } from '@/theme/layout';
import { macroSwatches, type MacroSwatch } from '@/theme/macroColors';
import { useMacroColors } from '@/theme/MacroColorsProvider';
import { useTheme } from '@/theme/useTheme';

const MACRO_LABELS: Record<MacroToken, string> = {
  protein: 'Proteine',
  carbs: 'Carboidrati',
  fat: 'Grassi',
  fiber: 'Fibre',
};

/** Diametro del colore dentro il tocco da 44: resta lo spazio per l'anello della scelta. */
const DOT = space.xxxl;

/** "Proteine: viola, selezionato": il nome della tinta, la correzione e la scelta. */
function swatchLabel(macro: MacroToken, swatch: MacroSwatch): string {
  const name = swatch.id === null ? `${swatch.name} predefinito` : swatch.name;
  const corrected = swatch.corrected ? ', corretto per la leggibilità' : '';
  const selected = swatch.selected ? ', selezionato' : '';
  return `${MACRO_LABELS[macro]}: ${name}${corrected}${selected}`;
}

/** Sotto il nome del macro: la tinta scelta, e se il colore è stato corretto. */
function swatchCaption(swatch: MacroSwatch): string {
  const name = swatch.id === null ? `Predefinito, ${swatch.name}` : capitalize(swatch.name);
  return swatch.corrected ? `${name}, corretto per la leggibilità` : name;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Colori dei macro (RF-59): per proteine, carboidrati, grassi e fibre il predefinito e una
 * tavolozza di tinte. La scelta si salva subito e vale in tutta l'app, nei due temi; i
 * campioni mostrano il colore del tema attuale, già corretto se non si leggeva.
 */
export default function MacroColorsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const { choice, choose, reset } = useMacroColors();
  const customized = Object.keys(choice).length > 0;
  const cardColors = { backgroundColor: colors.surface, borderColor: colors.border };

  const confirmReset = () =>
    Alert.alert('Ripristinare i colori predefiniti?', 'Tutti i macro tornano ai loro colori.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Ripristina', style: 'destructive', onPress: reset },
    ]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <PressableScale
          onPress={() => router.back()}
          accessibilityLabel="Indietro"
          testID="colori-indietro"
          style={styles.iconButton}
        >
          <Icon name="chevronLeft" color="text" />
        </PressableScale>
        <TaraText variant="section" accessibilityRole="header">
          Colori dei macro
        </TaraText>
      </View>
      {/* La ScrollView occupa lo spazio che resta: in fondo lo spazio sicuro della barra dei
          gesti più quello del tema, così l'ultimo pulsante non finisce sotto la barra. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: space.l + insets.bottom }]}
        testID="colori"
      >
        <TaraText color="textSecondary">
          Il colore scelto vale in tutta l’app, nel tema chiaro e in quello scuro.
        </TaraText>
        {MACRO_TOKENS.map((macro) => {
          const swatches = macroSwatches(scheme, macro, choice);
          const current = swatches.find((swatch) => swatch.selected);
          return (
            <View key={macro} style={[styles.card, cardColors]}>
              <View style={styles.heading}>
                <TaraText variant="section" color={macro}>
                  {MACRO_LABELS[macro]}
                </TaraText>
                {current ? (
                  <TaraText variant="caption" color="textSecondary" testID={`colore-${macro}`}>
                    {swatchCaption(current)}
                  </TaraText>
                ) : null}
              </View>
              <View style={styles.swatches}>
                {swatches.map((swatch) => (
                  <PressableScale
                    key={swatch.id ?? 'predefinito'}
                    onPress={() => choose(macro, swatch.id)}
                    accessibilityLabel={swatchLabel(macro, swatch)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: swatch.selected }}
                    testID={`colore-${macro}-${swatch.id ?? 'predefinito'}`}
                    // La scelta si riconosce anche dall'anello e dalla spunta, non solo dal colore.
                    style={[
                      styles.swatch,
                      { borderColor: swatch.selected ? colors.text : 'transparent' },
                    ]}
                  >
                    <View style={[styles.dot, { backgroundColor: swatch.color }]}>
                      {swatch.selected ? <Icon name="check" color="surface" size={20} /> : null}
                    </View>
                  </PressableScale>
                ))}
              </View>
            </View>
          );
        })}
        {customized ? (
          <Button
            kind="quiet"
            label="Ripristina i colori predefiniti"
            onPress={confirmReset}
            testID="colori-ripristina"
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  iconButton: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: space.l, gap: space.s },
  card: {
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.m,
    paddingVertical: space.m,
    gap: space.s,
  },
  heading: { gap: space.xs },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  swatch: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
