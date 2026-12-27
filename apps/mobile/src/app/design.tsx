import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { GramSheet, type SheetFood } from '@/components/alimenti/GramSheet';
import { MacroRuler } from '@/components/ui/MacroRuler';
import { NutritionLabel } from '@/components/alimenti/NutritionLabel';
import { PressableScale } from '@/components/ui/PressableScale';
import { RecipeSummary } from '@/components/alimenti/RecipeSummary';
import { ResultRow } from '@/components/alimenti/ResultRow';
import { SearchDock } from '@/components/alimenti/SearchDock';
import { TaraText } from '@/components/ui/TaraText';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

// Albume d'uovo di CIQUAL 2025, per 100 g; i nutrienti assenti mostrano il trattino.
const EGG_WHITE: Record<'raw' | 'cooked', SheetFood> = {
  raw: {
    name: "Albume d'uovo",
    state: 'raw',
    per100: { energy_kcal: 48.1, protein_g: 10.9, carbs_g: 0.73, fat_g: 0.17 },
  },
  cooked: {
    name: "Albume d'uovo",
    state: 'cooked',
    per100: { energy_kcal: 47.3, protein_g: 10.3, carbs_g: 1.12, fat_g: 0.17 },
  },
};

// Una ricetta inventata, per 100 g: gli zuccheri mancano a un ingrediente.
const PANCAKE = {
  energy_kcal: 102,
  protein_g: 11.3,
  carbs_g: 10.6,
  fat_g: 1.3,
  fiber_g: 1.7,
  sat_fat_g: 0.2,
  salt_g: 0.35,
};

const LONG_NAME =
  'Insalata di pasta al prosciutto crudo, formaggio e verdure crude, con salsa, pronta';

/** Catalogo dei componenti, solo in sviluppo: si apre con tara://design. */
export default function DesignScreen() {
  const { colors } = useTheme();
  // L'albume nel foglio dei grammi, crudo o cotto secondo la riga toccata.
  const [sheet, setSheet] = useState<'raw' | 'cooked' | null>(null);
  const [calcOpen, setCalcOpen] = useState(false);

  if (!__DEV__) return <Redirect href="/" />;

  const covered = sheet !== null || calcOpen;
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {/* Come nella scheda alimento: dietro un foglio aperto non c'è niente da leggere. */}
      <View
        style={styles.screen}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <TaraText variant="title">Componenti</TaraText>

          <View>
            <ResultRow
              name="Albume d'uovo"
              state="raw"
              kcalPer100={48.1}
              proteinPer100={10.9}
              onPress={() => setSheet('raw')}
            />
            <ResultRow
              name="Albume d'uovo"
              state="cooked"
              kcalPer100={47.3}
              proteinPer100={10.3}
              onPress={() => setSheet('cooked')}
            />
            <ResultRow
              name="Broccoli"
              state="cooked"
              cooking="alla griglia, in padella, fritto"
              kcalPer100={35.3}
              proteinPer100={2.6}
              onPress={() => undefined}
            />
            <ResultRow
              name="Pancake"
              state="not_applicable"
              kcalPer100={PANCAKE.energy_kcal}
              proteinPer100={PANCAKE.protein_g}
              recipeWeightG={240}
              onPress={() => undefined}
            />
            <ResultRow
              name={LONG_NAME}
              state="not_applicable"
              kcalPer100={null}
              proteinPer100={null}
              onPress={() => undefined}
            />
          </View>

          <View
            style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <MacroRuler macro="protein" label="Proteine" logged={120} target={240} />
            <MacroRuler macro="carbs" label="Carboidrati" logged={49} planned={191} target={240} />
            <MacroRuler macro="fat" label="Grassi" logged={300} target={240} />
          </View>

          <NutritionLabel per100={EGG_WHITE.raw.per100} />

          <RecipeSummary
            per100={PANCAKE}
            size={{ totalWeightG: 240, yield: { mode: 'portions', portions: 4 } }}
          />

          <PressableScale
            onPress={() => setSheet('raw')}
            style={[styles.button, { backgroundColor: colors.action }]}
          >
            <TaraText variant="bodyStrong" color="background">
              Apri il foglio dei grammi
            </TaraText>
          </PressableScale>

          <PressableScale
            onPress={() => setCalcOpen(true)}
            style={[styles.button, { borderColor: colors.borderStrong, borderWidth: 1 }]}
          >
            <TaraText variant="bodyStrong">Foglio solo calcolo</TaraText>
          </PressableScale>
        </ScrollView>

        <SearchDock onSearch={() => setSheet('raw')} onScan={() => undefined} />
      </View>

      <GramSheet
        visible={sheet !== null}
        food={EGG_WHITE[sheet ?? 'raw']}
        mealName="Cena"
        last={{ quantity: 500, pieces: null }}
        piece={{ kind: 'free', weight: { grams: 33, name: 'uovo' } }}
        onConfirm={() => setSheet(null)}
        onConfirmAndContinue={() => setSheet(null)}
        onClose={() => setSheet(null)}
      />

      {/* In F0 la scheda alimento calcola soltanto: niente pasto né "Aggiungi e continua". */}
      <GramSheet
        visible={calcOpen}
        food={EGG_WHITE.raw}
        confirmVerb="Usa"
        onConfirm={() => setCalcOpen(false)}
        onClose={() => setCalcOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.l, gap: space.xl },
  panel: { borderRadius: radius.panel, borderWidth: 1, padding: space.l, gap: space.m },
  button: {
    height: touch.primary,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
