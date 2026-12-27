import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { GramSheet } from '@/components/alimenti/GramSheet';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { RecipeSummary } from '@/components/alimenti/RecipeSummary';
import { Segmented } from '@/components/ui/Segmented';
import { StateTag } from '@/components/alimenti/StateTag';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { usePieceRules } from '@/components/alimenti/usePieceRules';
import { useUnsavedGuard } from '@/components/ui/useUnsavedGuard';
import { useDatabase } from '@/providers/DatabaseProvider';
import {
  clearDraft,
  getDraft,
  readYield,
  removeItem,
  setItemAmount,
  setName,
  setYieldMode,
  setYieldText,
  startDraft,
  useDraftChanged,
  useRecipeDraft,
} from '@/data/recipeDraft';
import {
  createRecipe,
  deleteRecipe,
  ingredientValues,
  recipeDetail,
  updateRecipe,
} from '@/data/recipesStore';
import { useSession } from '@/providers/SessionProvider';
import { entryPieceRule, fullAmountText, ingredientAmount, spokenAmount } from '@/domain/pieces';
import { RECIPE_TEXT } from '@/domain/pantry';
import { MISSING_INGREDIENT_TEXT, recipeValues } from '@/domain/recipe';
import { space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

const YIELDS = [
  { key: 'portions', label: 'Porzioni' },
  { key: 'weight', label: 'Peso finale' },
] as const;

type Per100 = Record<string, number>;

// Il numero come si scrive nel campo: virgola decimale, senza zeri in coda.
const typed = (value: number) => String(value).replace('.', ',');

/**
 * Nuova ricetta (RF-20), o la modifica di una esistente con `id` (la bozza si carica da
 * sola). Gli ingredienti si scelgono dalla ricerca (`ricetta=1`) e tornano nella bozza in
 * memoria; si scrive nel database solo con "Salva la ricetta", e uscendo prima lo si chiede.
 */
export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const draft = useRecipeDraft();
  const [missing, setMissing] = useState(false);
  const [values, setValues] = useState<Record<string, Per100>>({});
  // Peso intero degli ingredienti che sono ricette: il foglio ne dice il totale.
  const [recipeWeights, setRecipeWeights] = useState<Record<string, number>>({});
  // Gli ingredienti spariti dal catalogo: vanno sostituiti prima di salvare.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const allowLeaving = useUnsavedGuard(useDraftChanged(), saving);
  // La ricetta già caricata nella bozza: si carica una volta per id, non a ogni cambio della
  // bozza, così un altro editor non la riporta indietro.
  const loadedId = useRef<string | null>(null);
  const ready = id === undefined || draft.recipeId === id;

  // Uscendo dalla schermata (salvata o no) la bozza si butta; la ricerca degli ingredienti
  // sta sopra di lei nello Stack, quindi non la smonta.
  useEffect(() => () => clearDraft(), []);

  useEffect(() => {
    if (id === undefined || userId === undefined || loadedId.current === id) return undefined;
    if (getDraft().recipeId === id) {
      loadedId.current = id;
      return undefined;
    }
    let current = true;
    void recipeDetail(db, userId, id)
      .then((detail) => {
        if (!current) return;
        loadedId.current = id;
        if (detail === null) {
          setMissing(true);
          return;
        }
        startDraft({
          recipeId: id,
          name: detail.name,
          yield:
            detail.yield.mode === 'portions'
              ? { mode: 'portions', text: typed(detail.yield.portions) }
              : { mode: 'weight', text: typed(detail.yield.cookedWeightG) },
          items: detail.items.map((item) => ({
            key: item.id,
            foodId: item.foodId,
            foodName: item.foodName,
            foodState: item.foodState,
            baseUnit: item.foodBaseUnit,
            gramsRaw: item.gramsRaw,
            pieces: item.pieces,
          })),
        });
      })
      .catch((error: unknown) => {
        console.error('Ricetta non letta', error);
        if (current) setMissing(true);
      });
    return () => {
      current = false;
    };
  }, [db, userId, id]);

  // I valori degli ingredienti, una volta per alimento, letti come li legge il salvataggio
  // (anche di un alimento personale eliminato).
  const wanted = [...new Set(draft.items.map((item) => item.foodId))]
    .filter((foodId) => values[foodId] === undefined && !gone.has(foodId))
    .join(',');
  useEffect(() => {
    if (wanted === '') return undefined;
    let current = true;
    void ingredientValues(db, wanted.split(','))
      .then((read) => {
        if (!current) return;
        setValues((previous) => ({ ...previous, ...read.values }));
        setRecipeWeights((previous) => ({ ...previous, ...read.recipeWeights }));
        if (read.missing.length > 0) setGone((previous) => new Set([...previous, ...read.missing]));
      })
      .catch((error: unknown) => console.error('Valori non letti', error));
    return () => {
      current = false;
    };
  }, [db, wanted]);

  const { rules: pieceRules, remember: rememberPiece } = usePieceRules(
    draft.items.map((item) => item.foodId),
  );
  const recipeYield = readYield(draft.yield);
  const nameOk = draft.name.trim() !== '';
  const itemsOk = draft.items.length > 0;
  const hasGone = draft.items.some((item) => gone.has(item.foodId));
  const errors = {
    name: nameOk ? undefined : 'Inserisci il nome della ricetta.',
    items: itemsOk ? undefined : 'Aggiungi almeno un ingrediente.',
    yield:
      recipeYield !== null
        ? undefined
        : draft.yield.mode === 'portions'
          ? 'Inserisci un numero di porzioni maggiore di zero.'
          : 'Inserisci il peso finale in grammi, maggiore di zero.',
  };
  // Gli errori compaiono dopo il primo "Salva", non mentre si inizia a scrivere.
  const shown = tried ? errors : { name: undefined, items: undefined, yield: undefined };

  const loadedAll = draft.items.every((item) => values[item.foodId] !== undefined);
  // Con un ingrediente sparito l'anteprima non c'è: il salvataggio non saprebbe calcolarla.
  const result =
    recipeYield !== null && itemsOk && loadedAll && !hasGone
      ? recipeValues(
          draft.items.map((item) => ({
            grams: item.gramsRaw,
            per100: values[item.foodId] ?? {},
          })),
          recipeYield,
        )
      : null;

  const editing = draft.items.find((item) => item.key === editingKey);
  const editingAmount = editing && ingredientAmount(editing);

  async function save() {
    setTried(true);
    if (
      !nameOk ||
      !itemsOk ||
      hasGone ||
      recipeYield === null ||
      userId === undefined ||
      busy.current
    ) {
      return;
    }
    busy.current = true;
    setSaving(true);
    const input = {
      name: draft.name,
      yield: recipeYield,
      items: draft.items.map(({ foodId, gramsRaw, pieces }) => ({ foodId, gramsRaw, pieces })),
    };
    try {
      if (draft.recipeId !== null) {
        if (!(await updateRecipe(db, userId, draft.recipeId, input, new Date()))) {
          Alert.alert('Impossibile salvare le modifiche', 'La ricetta non è più disponibile.');
          allowLeaving();
          router.back();
          return;
        }
      } else await createRecipe(db, userId, input, new Date());
      // La bozza la butta lo smontaggio: toglierla ora svuoterebbe la schermata che sta uscendo.
      allowLeaving();
      router.back();
    } catch (error: unknown) {
      console.error('Ricetta non salvata', error);
      Alert.alert('Impossibile salvare la ricetta', 'Riprova.');
      busy.current = false;
      setSaving(false);
    }
  }

  function confirmDelete() {
    const recipeId = draft.recipeId;
    if (recipeId === null || userId === undefined) return;
    Alert.alert(
      `Eliminare «${draft.name.trim()}»?`,
      'Le registrazioni già nel diario restano, con i valori originali.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            void deleteRecipe(db, userId, recipeId, new Date())
              // Una ricetta esistente si apre solo dalla sua scheda: via l'editor e la scheda.
              .then(() => {
                allowLeaving();
                router.dismiss(2);
              })
              .catch((error: unknown) => {
                console.error('Ricetta non eliminata', error);
                Alert.alert('Impossibile eliminare la ricetta', 'Riprova.');
              });
          },
        },
      ],
    );
  }

  return (
    // Come in nuovo-alimento: intestazione propria e padding per la tastiera su Android.
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}
      behavior="padding"
    >
      <View style={styles.topBar}>
        <PressableScale
          onPress={() => router.back()}
          accessibilityLabel="Indietro"
          style={styles.back}
        >
          <Icon name="chevronLeft" color="text" />
        </PressableScale>
        <TaraText variant="section" accessibilityRole="header">
          {id ? 'Modifica ricetta' : 'Nuova ricetta'}
        </TaraText>
      </View>
      {missing ? (
        <View style={styles.missing}>
          <TaraText variant="section">Ricetta non trovata</TaraText>
          <Button label="Torna indietro" kind="secondary" onPress={() => router.back()} />
        </View>
      ) : ready ? (
        <>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            testID="ricetta"
          >
            {id === undefined ? <TaraText color="textSecondary">{RECIPE_TEXT}</TaraText> : null}
            <View style={styles.field}>
              <TextField
                label="Nome"
                value={draft.name}
                onChangeText={setName}
                invalid={shown.name !== undefined}
                autoCapitalize="sentences"
                testID="campo-nome-ricetta"
              />
              {shown.name ? (
                <TaraText variant="caption" color="error">
                  {shown.name}
                </TaraText>
              ) : null}
            </View>

            <Segmented
              label="Quantità ottenuta"
              options={YIELDS}
              selectedKey={draft.yield.mode}
              onSelect={(key) => setYieldMode(key as 'portions' | 'weight')}
            />
            <View style={styles.field}>
              <TextField
                label={draft.yield.mode === 'portions' ? 'Porzioni' : 'Peso finale (g)'}
                value={draft.yield.text}
                onChangeText={setYieldText}
                keyboardType="decimal-pad"
                invalid={shown.yield !== undefined}
                testID={draft.yield.mode === 'portions' ? 'campo-porzioni' : 'campo-peso-cotto'}
              />
              {shown.yield ? (
                <TaraText variant="caption" color="error">
                  {shown.yield}
                </TaraText>
              ) : draft.yield.mode === 'weight' ? (
                <TaraText variant="caption" color="textSecondary">
                  Il peso della ricetta pronta: dopo la cottura, se prevista.
                </TaraText>
              ) : null}
            </View>

            <View style={styles.field}>
              <TaraText variant="bodyStrong" accessibilityRole="header">
                Ingredienti
              </TaraText>
              {draft.items.map((item) => {
                const itemGone = gone.has(item.foodId);
                const amount = ingredientAmount(item);
                return (
                  <PressableScale
                    key={item.key}
                    onPress={() => setEditingKey(item.key)}
                    unstable_pressDelay={ROW_PRESS_DELAY_MS}
                    accessibilityLabel={`${item.foodName}, ${spokenAmount(amount, item.baseUnit)}${itemGone ? ', da sostituire' : ''}. Modifica`}
                    testID={`ingrediente-${item.foodId}`}
                    style={[styles.item, { borderBottomColor: colors.border }]}
                  >
                    <View style={styles.itemName}>
                      <TaraText
                        numberOfLines={2}
                        style={styles.itemText}
                        color={itemGone ? 'error' : undefined}
                      >
                        {item.foodName}
                      </TaraText>
                      <StateTag state={item.foodState} />
                    </View>
                    <TaraText variant="bodyStrong" style={styles.itemAmount}>
                      {fullAmountText(amount, item.baseUnit)}
                    </TaraText>
                  </PressableScale>
                );
              })}
              {hasGone ? (
                <TaraText variant="caption" color="error" testID="ingrediente-mancante">
                  {MISSING_INGREDIENT_TEXT}
                </TaraText>
              ) : null}
              {shown.items ? (
                <TaraText variant="caption" color="error">
                  {shown.items}
                </TaraText>
              ) : null}
              <Button
                label="Aggiungi ingrediente"
                kind="secondary"
                onPress={() => router.push({ pathname: '/cerca', params: { ricetta: '1' } })}
                testID="aggiungi-ingrediente"
              />
            </View>

            {result !== null && recipeYield !== null ? (
              <RecipeSummary
                per100={result.per100}
                size={{ totalWeightG: result.totalWeightG, yield: recipeYield }}
              />
            ) : null}

            {draft.recipeId !== null ? (
              <Button
                label="Elimina ricetta"
                kind="quiet"
                onPress={confirmDelete}
                testID="elimina-ricetta"
              />
            ) : null}
          </ScrollView>
          <View
            style={[
              styles.actions,
              { paddingBottom: space.l + insets.bottom, borderTopColor: colors.border },
            ]}
          >
            <Button
              label="Salva ricetta"
              onPress={() => void save()}
              loading={saving}
              testID="salva-ricetta"
            />
          </View>
          {editing && editingAmount ? (
            <GramSheet
              visible
              food={{
                name: editing.foodName,
                state: editing.foodState,
                per100: values[editing.foodId] ?? {},
                recipeWeightG: recipeWeights[editing.foodId],
              }}
              start={editingAmount}
              piece={entryPieceRule(pieceRules[editing.foodId], editingAmount)}
              onPieceWeight={(...weights) => rememberPiece(editing.foodId, ...weights)}
              unit={editing.baseUnit}
              confirmVerb="Salva"
              onConfirm={(amount) => {
                setItemAmount(editing.key, amount);
                setEditingKey(null);
              }}
              onDelete={() => {
                removeItem(editing.key);
                setEditingKey(null);
              }}
              onClose={() => setEditingKey(null)}
            />
          ) : null}
        </>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  back: {
    width: touch.min,
    height: touch.min,
    marginLeft: space.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: space.l, gap: space.l },
  field: { gap: space.xs },
  item: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemName: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s },
  itemText: { flexShrink: 1 },
  itemAmount: { flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.l },
  actions: {
    paddingHorizontal: space.l,
    paddingTop: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
