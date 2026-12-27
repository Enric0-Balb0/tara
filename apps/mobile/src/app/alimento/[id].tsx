import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GramSheet } from '@/components/alimenti/GramSheet';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { NutritionLabel } from '@/components/alimenti/NutritionLabel';
import { PressableScale } from '@/components/ui/PressableScale';
import { ReadNotice } from '@/components/ui/ReadNotice';
import { RecipeSummary } from '@/components/alimenti/RecipeSummary';
import { Segmented } from '@/components/ui/Segmented';
import { StateTag } from '@/components/alimenti/StateTag';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { type FoodDetail, getFood } from '@/data/catalogStore';
import { useCatalog } from '@/providers/CatalogProvider';
import { usePieceRules } from '@/components/alimenti/usePieceRules';
import { useReadView } from '@/components/ui/useReadView';
import { useDatabase } from '@/providers/DatabaseProvider';
import { addEntry, ensureMealSlots, lastAmounts, type MealSlot } from '@/data/diaryStore';
import { lastUse } from '@/data/piecesStore';
import { addItem as addRecipeItem, getDraft } from '@/data/recipeDraft';
import {
  duplicateRecipe,
  type RecipeDetail,
  recipeDetail,
  setCookedWeight,
} from '@/data/recipesStore';
import { addPlanItem } from '@/data/planStore';
import { isFavorite, setFavorite } from '@/data/quickStore';
import { foodGroup, setFoodGroup } from '@/data/pantryStore';
import { addToSavedMeal } from '@/data/savedMealsStore';
import { useSession } from '@/providers/SessionProvider';
import { type AddedTo, addedNotice, serializeAdded } from '@/domain/addedNotice';
import { minutesOfDay, slotForTime, toLocalDate } from '@/domain/diary';
import { parseLabelValue } from '@/domain/foodForm';
import { FOOD_GROUPS, type FoodGroup, foodGroupLabel } from '@/domain/foodGroup';
import { formatTime } from '@/domain/format';
import { newId } from '@/domain/ids';
import { lastAmountFor, type MealAmount } from '@/domain/lastAmount';
import { type Amount, fullAmountText, ingredientAmount, spokenAmount } from '@/domain/pieces';
import { MISSING_INGREDIENT_TEXT, recipeShortcuts } from '@/domain/recipe';
import { registrationDayLabel } from '@/domain/registrationDay';
import { sourceLabel } from '@/domain/sources';
import { successHaptic } from '@/theme/haptics';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Scheda alimento: etichetta per 100 g con la fonte, o il riepilogo di tutta la ricetta
 * (RF-26), il pasto a cui va e il foglio dei grammi (RF-41). Pasto e giorno arrivano da
 * "Aggiungi" in Oggi, anche passando dallo scanner; dalla barra sopra le tab il giorno è quello in vista in Oggi
 * (dalle altre tab oggi) e il pasto quello con l'orario più vicino, sempre modificabile, anche dal
 * foglio. Se il giorno non è oggi la scheda lo scrive.
 * Dopo un'aggiunta riuscita il foglio non si chiude: se ne va con la schermata, in un movimento
 * solo.
 * L'intestazione nativa è nascosta perché il foglio copra tutta la schermata.
 */
export default function FoodScreen() {
  // plan: id del tipo di giornata quando si aggiunge al piano invece che al diario (RF-130).
  // ricetta: si sta scegliendo un ingrediente per la ricetta in modifica (RF-20).
  // pasto: id del pasto salvato a cui va la voce (RF-33); con nomePasto è ancora da creare.
  // dispensa: si sta scegliendo un alimento da tenere in Dispensa, senza registrarlo.
  // foglio: il foglio della quantità si apre da solo, dopo un codice a barre o un alimento nuovo da
  // registrare.
  const params = useLocalSearchParams<{
    id: string;
    slot?: string;
    date?: string;
    plan?: string;
    ricetta?: string;
    pasto?: string;
    nomePasto?: string;
    dispensa?: string;
    foglio?: string;
  }>();
  const { id } = params;
  // L'alimento va in una ricetta o in un pasto salvato: niente pasto del giorno da scegliere, e
  // la ricetta aperta non si copia né si pesa, perché la copia perderebbe la destinazione.
  const choosing = params.ricetta !== undefined || params.pasto !== undefined;
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const { info: catalog } = useCatalog();
  const catalogVersion = catalog?.version;
  // null: l'alimento non c'è. Vale solo dopo la lettura di questo `id`: lo dice `view`.
  const [food, setFood] = useState<FoodDetail | null>(null);
  const { view, succeed, fail, retry } = useReadView(id);
  const [slots, setSlots] = useState<MealSlot[]>([]);
  const [slotId, setSlotId] = useState<string | undefined>(params.slot);
  // Le ultime quantità dell'alimento in ogni pasto (RF-42), lette insieme: cambiando pasto quella
  // giusta c'è già. Valgono solo per l'alimento per cui sono state lette.
  const [lasts, setLasts] = useState<{ id: string; amounts: MealAmount[] } | null>(null);
  const last = lasts?.id === id ? lastAmountFor(lasts.amounts, slotId) : null;
  // Il foglio si apre nell'unità usata l'ultima volta per l'alimento, in qualunque pasto (RF-41).
  const [usedPieces, setUsedPieces] = useState<{ id: string; yes: boolean } | null>(null);
  const { rules: pieceRules, remember: rememberPiece } = usePieceRules([id]);
  // 'waiting': si apre da solo appena c'è tutto ciò che propone, altrimenti partirebbe da zero.
  const [sheet, setSheet] = useState<'closed' | 'waiting' | 'open'>(
    params.foglio ? 'waiting' : 'closed',
  );
  const sheetOpen = sheet === 'open';
  // Solo per una ricetta: ingredienti e resa, riletti dopo ogni aggiornamento del peso.
  const [recipe, setRecipe] = useState<RecipeDetail | null>(null);
  const [cookedText, setCookedText] = useState('');
  const [cookedInvalid, setCookedInvalid] = useState(false);
  const [favorite, setFavoriteState] = useState(false);
  // La categoria in Dispensa (RF-05): quella scelta a mano o quella suggerita dal nome.
  const [group, setGroup] = useState<FoodGroup | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  // Dopo un tocco sulla stella la lettura iniziale, se arriva tardi, non la riporta indietro.
  const starTouched = useRef(false);
  // Una sola scrittura alla volta: un doppio tocco su "Aggiungi" non registra due voci.
  const saving = useRef(false);
  const today = toLocalDate(new Date());
  const date = params.date ?? today;
  // Il piano non ha un giorno.
  const dayNote = params.plan ? null : registrationDayLabel(date, today);

  const sheetReady =
    view === 'data' &&
    food !== null &&
    pieceRules[id] !== undefined &&
    usedPieces?.id === id &&
    (choosing || (lasts?.id === id && slots.some((candidate) => candidate.id === slotId)));
  if (sheet === 'waiting' && sheetReady) setSheet('open');
  // Se una lettura non riesce, o intanto si passa ad altro, resta la scheda: aprirsi dopo
  // sorprenderebbe.
  const stopWaiting = useCallback(
    () => setSheet((current) => (current === 'waiting' ? 'closed' : current)),
    [],
  );
  useFocusEffect(useCallback(() => stopWaiting, [stopWaiting]));

  const load = useCallback(
    async (isCurrent: () => boolean) => {
      const found = await getFood(db, id);
      const detail =
        found?.source === 'recipe' && userId !== undefined
          ? await recipeDetail(db, userId, id)
          : null;
      const foundGroup =
        found !== null && userId !== undefined ? await foodGroup(db, userId, found) : null;
      if (!isCurrent()) return;
      setFood(found);
      succeed(id);
      setGroup(foundGroup);
      setRecipe(detail);
      if (detail?.yield.mode === 'weight') {
        setCookedText(String(detail.yield.cookedWeightG).replace('.', ','));
      }
    },
    [db, id, userId, succeed],
  );

  const read = useCallback(
    async (isCurrent: () => boolean) => {
      try {
        await load(isCurrent);
      } catch (error: unknown) {
        console.error('Alimento non letto', error);
        if (isCurrent()) {
          fail(id);
          stopWaiting();
        }
      }
    },
    [load, fail, id, stopWaiting],
  );

  // Alla scheda si torna anche dal form di modifica: si rilegge a ogni ritorno.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      void read(() => current);
      return () => {
        current = false;
      };
    }, [read]),
  );

  // Un alimento aperto dalla Dispensa prima che il catalogo arrivi compare da solo. Solo se
  // manca: rileggere una scheda già aperta cancellerebbe il peso finale che si sta scrivendo.
  const missing = view === 'data' && food === null;
  useEffect(() => {
    if (!missing || !catalogVersion) return undefined;
    let current = true;
    void getFood(db, id)
      .then((found) => (current && found !== null ? load(() => current) : undefined))
      .catch((error: unknown) => console.error('Alimento non riletto', error));
    return () => {
      current = false;
    };
  }, [missing, catalogVersion, db, id, load]);

  // I pasti si rileggono a ogni ritorno: possono essere stati cambiati in Profilo (RF-40).
  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) return undefined;
      let current = true;
      void (async () => {
        const mealSlots = await ensureMealSlots(db, userId, new Date());
        if (!current) return;
        setSlots(mealSlots);
        // Il pasto scelto che non c'è più si sostituisce con quello dell'ora.
        setSlotId((chosen) =>
          chosen !== undefined && mealSlots.some((candidate) => candidate.id === chosen)
            ? chosen
            : slotForTime(mealSlots, minutesOfDay(formatTime(new Date())))?.id,
        );
      })().catch((error: unknown) => {
        console.error('Pasti non letti', error);
        if (current) stopWaiting();
      });
      return () => {
        current = false;
      };
    }, [db, userId, stopWaiting]),
  );

  useEffect(() => {
    if (userId === undefined) return undefined;
    let current = true;
    starTouched.current = false;
    void isFavorite(db, userId, id)
      .then((value) => {
        if (current && !starTouched.current) setFavoriteState(value);
      })
      .catch((error: unknown) => console.error('Preferito non letto', error));
    return () => {
      current = false;
    };
  }, [db, userId, id]);

  // "Ultima volta a pranzo: 300 g" (RF-42), e l'unità dell'ultimo uso (RF-41).
  useEffect(() => {
    if (userId === undefined) return undefined;
    let current = true;
    void Promise.all([lastAmounts(db, userId, id), lastUse(db, userId, id)])
      .then(([amounts, use]) => {
        if (!current) return;
        setLasts({ id, amounts });
        setUsedPieces({ id, yes: use?.pieces != null });
      })
      .catch((error: unknown) => {
        console.error('Ultima quantità non letta', error);
        if (current) stopWaiting();
      });
    return () => {
      current = false;
    };
  }, [db, userId, id, stopWaiting]);

  const back = (
    <PressableScale onPress={() => router.back()} accessibilityLabel="Indietro" style={styles.back}>
      <Icon name="chevronLeft" color="text" />
    </PressableScale>
  );
  const screenStyle = [
    styles.screen,
    { backgroundColor: colors.background, paddingTop: insets.top },
  ];

  // Anche mentre si legge, o se non si riesce, si torna indietro.
  if (view !== 'data') {
    return (
      <View style={screenStyle}>
        {back}
        <View style={styles.content}>
          <ReadNotice
            view={view}
            waiting="Caricamento dell’alimento in corso…"
            error="Impossibile caricare l’alimento."
            onRetry={() => void retry(() => read(() => true))}
          />
        </View>
      </View>
    );
  }
  if (food === null) {
    return (
      <View style={screenStyle}>
        {back}
        <View style={styles.missing}>
          <TaraText variant="section">
            {catalog?.foodCount === 0 ? 'Alimento non ancora scaricato' : 'Alimento non trovato'}
          </TaraText>
          {catalog?.foodCount === 0 ? (
            <TaraText color="textSecondary">
              I valori nutrizionali compaiono al termine del download degli alimenti.
            </TaraText>
          ) : null}
          <PressableScale
            onPress={() => router.back()}
            style={[styles.secondary, { borderColor: colors.borderStrong }]}
          >
            <TaraText variant="bodyStrong">Torna indietro</TaraText>
          </PressableScale>
        </View>
      </View>
    );
  }

  const per100 = Object.fromEntries(food.nutrients.map((n) => [n.code, n.amountPer100]));
  const source = sourceLabel(food.source);
  const slot = slots.find((candidate) => candidate.id === slotId);
  const meals = slots.map((candidate) => ({ key: candidate.id, label: candidate.name }));

  // Un generico del catalogo sta in Dispensa quando è tra i preferiti; i propri ci sono sempre.
  const generic = !food.personal && food.source !== 'recipe';
  const inPantry = food.source !== 'recipe' && (food.personal || favorite);

  async function saveFavorite(next: boolean): Promise<boolean> {
    if (userId === undefined || !food) return false;
    starTouched.current = true;
    setFavoriteState(next);
    try {
      await setFavorite(db, userId, food, next, new Date());
      return true;
    } catch (error: unknown) {
      console.error('Preferito non salvato', error);
      setFavoriteState(!next);
      return false;
    }
  }

  async function togglePantry() {
    if (await saveFavorite(!favorite)) return;
    Alert.alert('Impossibile aggiornare la Dispensa', 'Riprova.');
  }

  /** Dalla Dispensa: aggiunge e torna alla lista, dove l'alimento compare. */
  async function addToPantry() {
    if (saving.current) return;
    saving.current = true;
    const saved = favorite || (await saveFavorite(true));
    saving.current = false;
    if (saved) router.dismissTo('/dispensa');
    else Alert.alert('Impossibile aggiungere l’alimento', 'Riprova.');
  }

  async function chooseGroup(next: FoodGroup) {
    if (userId === undefined) return;
    const before = group;
    setGroup(next);
    setGroupOpen(false);
    try {
      await setFoodGroup(db, userId, id, next, new Date());
    } catch (error: unknown) {
      console.error('Categoria non salvata', error);
      setGroup(before);
      Alert.alert('Impossibile modificare la categoria', 'Riprova.');
    }
  }

  // "Aggiungi e continua": la ricerca riparte vuota e dice che cosa è entrato. L'id è sempre
  // nuovo, così due aggiunte uguali di seguito cambiano comunque i parametri.
  function addedParam(to: AddedTo, added: FoodDetail, amount: Amount): string {
    return serializeAdded({ id: newId(), ...addedNotice(to, added, amount, added.baseUnit) });
  }

  // Ingrediente di una ricetta: va nella bozza in memoria, non nel database.
  function addToRecipe(amount: Amount, andContinue: boolean) {
    if (!food || saving.current) return;
    saving.current = true;
    addRecipeItem(
      { id: food.id, name: food.name, state: food.state, baseUnit: food.baseUnit },
      amount,
    );
    successHaptic();
    if (andContinue) {
      router.dismissTo({
        pathname: '/cerca',
        params: { ricetta: '1', aggiunto: addedParam({ kind: 'recipe' }, food, amount) },
      });
      return;
    }
    // Tornando al editor i parametri si sostituiscono: senza `id` una ricetta in modifica
    // si presenterebbe come nuova.
    const recipeId = getDraft().recipeId;
    router.dismissTo(recipeId ? { pathname: '/ricetta', params: { id: recipeId } } : '/ricetta');
  }

  // Un ingrediente sparito: peso e copia aspettano che lo si sostituisca nell'editor.
  const missingIngredient = (recipe?.missingIngredients.length ?? 0) > 0;

  // RF-23: il peso da cotto di oggi; le voci già registrate restano come erano.
  async function updateCookedWeight() {
    if (userId === undefined || !recipe || missingIngredient || saving.current) return;
    const grams = parseLabelValue(cookedText);
    if (grams === null || grams === undefined || grams <= 0) {
      setCookedInvalid(true);
      return;
    }
    setCookedInvalid(false);
    saving.current = true;
    try {
      const result = await setCookedWeight(db, userId, recipe.id, grams, new Date());
      if (result === 'not_found') {
        Alert.alert('Impossibile aggiornare il peso finale', 'La ricetta non è più disponibile.');
      }
      // Con 'missing_ingredients' la rilettura mostra l'avviso: il peso resta quello di prima.
      await load(() => true);
    } catch (error: unknown) {
      console.error('Impossibile aggiornare il peso finale', error);
      Alert.alert('Peso non aggiornato', 'Riprova.');
    } finally {
      saving.current = false;
    }
  }

  async function duplicate() {
    if (userId === undefined || !recipe || saving.current) return;
    if (missingIngredient) {
      Alert.alert('Impossibile duplicare la ricetta', MISSING_INGREDIENT_TEXT);
      return;
    }
    saving.current = true;
    try {
      const copy = await duplicateRecipe(db, userId, recipe.id, new Date());
      if (copy !== null) {
        // La scheda diventa quella della copia: tornando dall'editor si vede la copia, con il
        // pasto scelto e il giorno o il piano di prima.
        router.replace({
          pathname: '/alimento/[id]',
          params: {
            id: copy,
            ...(slotId ? { slot: slotId } : {}),
            ...(params.date ? { date: params.date } : {}),
            ...(params.plan ? { plan: params.plan } : {}),
          },
        });
        router.push({ pathname: '/ricetta', params: { id: copy } });
      }
    } catch (error: unknown) {
      console.error('Impossibile duplicare la ricetta', error);
      Alert.alert('Ricetta non duplicata', 'Riprova.');
    } finally {
      saving.current = false;
    }
  }

  // RF-33: in fondo al pasto salvato; la prima voce di uno nuovo lo crea con il suo nome.
  async function addToMeal(amount: Amount, andContinue: boolean) {
    if (userId === undefined || params.pasto === undefined || !food || saving.current) return;
    saving.current = true;
    try {
      await addToSavedMeal(db, {
        userId,
        savedMealId: params.pasto,
        newName: params.nomePasto,
        item: {
          foodId: food.id,
          foodName: food.name,
          foodState: food.state,
          ...amount,
          unit: food.baseUnit,
        },
        now: new Date(),
      });
    } catch (error: unknown) {
      saving.current = false;
      console.error('Voce non salvata nel pasto', error);
      Alert.alert(
        'Impossibile aggiungere l’alimento',
        error instanceof Error && error.message.startsWith('Pasto salvato non trovato')
          ? 'Il pasto salvato non è più disponibile.'
          : 'Riprova.',
      );
      return;
    }
    successHaptic();
    if (andContinue) {
      router.dismissTo({
        pathname: '/cerca',
        params: {
          pasto: params.pasto,
          ...(params.nomePasto ? { nomePasto: params.nomePasto } : {}),
          aggiunto: addedParam({ kind: 'savedMeal' }, food, amount),
        },
      });
      return;
    }
    // I parametri si sostituiscono: senza `nuovo`, finché non rilegge il pasto appena nato la
    // schermata direbbe "Pasto non trovato".
    router.dismissTo({
      pathname: '/pasto/[id]',
      params: { id: params.pasto, ...(params.nomePasto ? { nuovo: '1' } : {}) },
    });
  }

  async function add(amount: Amount, andContinue: boolean) {
    if (userId === undefined || slot === undefined || !food || saving.current) return;
    saving.current = true;
    try {
      if (params.plan) {
        await addPlanItem(db, {
          userId,
          dayTypeId: params.plan,
          mealSlotId: slot.id,
          food,
          ...amount,
          now: new Date(),
        });
      } else {
        await addEntry(db, { userId, date, mealSlotId: slot.id, food, ...amount, now: new Date() });
      }
    } catch (error: unknown) {
      saving.current = false;
      console.error('Impossibile aggiungere l’alimento', error);
      Alert.alert('Voce non salvata', 'Riprova.');
      return;
    }
    successHaptic();
    // "Aggiungi e continua" torna alla ricerca per il prossimo alimento dello stesso pasto,
    // con pasto e giorno scelti qui; altrimenti si torna a Oggi, dove la voce compare.
    // Dal piano si torna al Piano, dal diario a Oggi.
    if (andContinue) {
      router.dismissTo({
        pathname: '/cerca',
        params: params.plan
          ? {
              slot: slot.id,
              plan: params.plan,
              aggiunto: addedParam({ kind: 'plan', mealName: slot.name }, food, amount),
            }
          : {
              slot: slot.id,
              date,
              aggiunto: addedParam({ kind: 'meal', name: slot.name }, food, amount),
            },
      });
    } else router.dismissTo(params.plan ? '/piano' : '/');
  }

  return (
    <View style={screenStyle}>
      {/* Con il foglio aperto la scheda dietro non esiste per il lettore dello schermo:
          su Android accessibilityViewIsModal del foglio non basta. */}
      <View
        style={styles.body}
        importantForAccessibility={sheetOpen ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={sheetOpen}
      >
        <View style={styles.topBar}>
          {back}
          <View style={styles.topActions}>
            {/* Scegliendo un ingrediente la ricetta non si modifica né si copia: l'editor
                aperto sopra prenderebbe la bozza di quello che sta sotto. */}
            {params.ricetta ? null : food.source === 'recipe' ? (
              <PressableScale
                onPress={() => router.push({ pathname: '/ricetta', params: { id: food.id } })}
                accessibilityLabel="Modifica ricetta"
                testID="modifica-ricetta"
                style={styles.edit}
              >
                <TaraText variant="bodyStrong">Modifica</TaraText>
              </PressableScale>
            ) : food.personal ? (
              <PressableScale
                onPress={() =>
                  router.push({ pathname: '/nuovo-alimento', params: { id: food.id } })
                }
                accessibilityLabel="Modifica alimento"
                style={styles.edit}
              >
                <TaraText variant="bodyStrong">Modifica</TaraText>
              </PressableScale>
            ) : null}
            {/* Per un generico c'è il pulsante della Dispensa, che fa la stessa cosa a parole. */}
            {generic ? null : (
              <PressableScale
                onPress={() => void saveFavorite(!favorite)}
                accessibilityRole="switch"
                accessibilityState={{ checked: favorite }}
                accessibilityLabel="Preferito"
                style={styles.back}
              >
                <Icon name="star" color="text" filled={favorite} />
              </PressableScale>
            )}
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.heading}>
            <View style={styles.title}>
              <TaraText variant="title">{food.name}</TaraText>
              <StateTag state={food.state} />
            </View>
            {food.brand !== null || food.cooking !== null ? (
              <TaraText variant="caption" color="textSecondary">
                {[food.brand, food.cooking].filter((text) => text !== null).join(' · ')}
              </TaraText>
            ) : null}
          </View>
          {generic && !choosing && !params.dispensa ? (
            <Button
              label={favorite ? 'Rimuovi dalla Dispensa' : 'Aggiungi alla Dispensa'}
              kind="secondary"
              onPress={() => void togglePantry()}
              testID="in-dispensa"
            />
          ) : null}
          {inPantry && !choosing && group !== null ? (
            <View style={styles.group}>
              <PressableScale
                onPress={() => setGroupOpen((open) => !open)}
                accessibilityLabel={`Categoria: ${foodGroupLabel(group)}`}
                accessibilityHint="Cambia la categoria nella Dispensa"
                accessibilityState={{ expanded: groupOpen }}
                testID="categoria"
                style={styles.groupRow}
              >
                <TaraText color="textSecondary">Categoria</TaraText>
                <View style={styles.groupValue}>
                  <TaraText variant="bodyStrong">{foodGroupLabel(group)}</TaraText>
                  <Icon
                    name={groupOpen ? 'chevronUp' : 'chevronDown'}
                    color="textSecondary"
                    size={18}
                  />
                </View>
              </PressableScale>
              {groupOpen ? (
                <Segmented
                  compact
                  wrap
                  label="Categoria"
                  options={FOOD_GROUPS}
                  selectedKey={group}
                  onSelect={(next) => void chooseGroup(next)}
                  testID="categoria"
                />
              ) : null}
            </View>
          ) : null}
          {recipe ? (
            <RecipeSummary per100={per100} size={recipe} />
          ) : (
            <NutritionLabel per100={per100} unit={food.baseUnit} />
          )}
          {recipe ? (
            <View style={styles.ingredients} testID="ingredienti-ricetta">
              <TaraText variant="bodyStrong" accessibilityRole="header">
                Ingredienti
              </TaraText>
              {recipe.items.map((item) => (
                <View key={item.id} style={styles.ingredient}>
                  <TaraText style={styles.ingredientName} numberOfLines={2}>
                    {item.foodName}
                  </TaraText>
                  <TaraText
                    variant="bodyStrong"
                    // In grammi il testo si legge già bene; a pezzi il punto in mezzo no.
                    accessibilityLabel={
                      item.pieces
                        ? spokenAmount(ingredientAmount(item), item.foodBaseUnit)
                        : undefined
                    }
                    style={styles.ingredientAmount}
                  >
                    {fullAmountText(ingredientAmount(item), item.foodBaseUnit)}
                  </TaraText>
                </View>
              ))}
              <TaraText variant="caption" color="textSecondary">
                Quantità prima della preparazione
              </TaraText>
              {missingIngredient ? (
                <TaraText variant="caption" color="error" testID="ingrediente-mancante">
                  {MISSING_INGREDIENT_TEXT}
                </TaraText>
              ) : null}
            </View>
          ) : null}
          {recipe?.yield.mode === 'weight' && !choosing ? (
            <View style={styles.cooked}>
              <TextField
                label="Peso finale di oggi (g)"
                value={cookedText}
                onChangeText={setCookedText}
                keyboardType="decimal-pad"
                invalid={cookedInvalid}
                testID="campo-peso-oggi"
              />
              {cookedInvalid ? (
                <TaraText variant="caption" color="error">
                  Inserisci il peso finale in grammi, maggiore di zero.
                </TaraText>
              ) : null}
              <Button
                label="Aggiorna peso finale"
                kind="secondary"
                onPress={() => void updateCookedWeight()}
                disabled={missingIngredient}
                testID="aggiorna-peso"
              />
            </View>
          ) : null}
          {recipe && !choosing ? (
            <Button
              label="Duplica"
              kind="secondary"
              onPress={() => void duplicate()}
              testID="duplica-ricetta"
            />
          ) : null}
          {source !== null ? (
            <TaraText variant="caption" color="textSecondary">
              Fonte: {source}
            </TaraText>
          ) : null}
        </ScrollView>
        <View style={[styles.actions, { paddingBottom: space.l + insets.bottom }]}>
          {choosing || params.dispensa ? null : (
            <>
              {dayNote ? (
                <TaraText variant="bodyStrong" testID="giorno-registrazione">
                  {dayNote}
                </TaraText>
              ) : null}
              <Segmented
                label="Pasto"
                options={meals}
                selectedKey={slotId}
                onSelect={setSlotId}
              />
            </>
          )}
          {params.dispensa ? (
            <Button
              label={inPantry || recipe ? 'Già nella Dispensa' : 'Aggiungi alla Dispensa'}
              onPress={() => void addToPantry()}
              disabled={inPantry || recipe !== null}
              testID="aggiungi-alla-dispensa"
            />
          ) : (
            <PressableScale
              onPress={() => setSheet('open')}
              disabled={slot === undefined && !choosing}
              testID="aggiungi-alimento"
              style={[styles.primary, { backgroundColor: colors.action }]}
            >
              <TaraText variant="bodyStrong" color="background">
                {params.ricetta
                  ? 'Aggiungi alla ricetta'
                  : params.pasto
                    ? 'Aggiungi al pasto salvato'
                    : slot
                      ? params.plan
                        ? `Aggiungi al piano: ${slot.name}`
                        : `Aggiungi a ${slot.name}`
                      : 'Aggiungi'}
              </TaraText>
            </PressableScale>
          )}
        </View>
      </View>

      <GramSheet
        visible={sheetOpen}
        food={{
          name: food.name,
          state: food.state,
          per100,
          recipeWeightG: recipe?.totalWeightG,
        }}
        mealName={choosing ? undefined : slot?.name}
        mealChoice={
          choosing ? undefined : { options: meals, selectedKey: slotId, onSelect: setSlotId }
        }
        last={choosing ? undefined : last?.amount}
        lastElsewhere={last?.sameMeal === false}
        piece={pieceRules[id]}
        openInPieces={usedPieces?.id === id && usedPieces.yes}
        onPieceWeight={(...weights) => rememberPiece(id, ...weights)}
        confirmVerb="Aggiungi"
        unit={food.baseUnit}
        shortcuts={recipe ? recipeShortcuts(recipe) : undefined}
        onConfirm={(amount) => {
          if (params.ricetta) addToRecipe(amount, false);
          else if (params.pasto) void addToMeal(amount, false);
          else void add(amount, false);
        }}
        onConfirmAndContinue={(amount) => {
          if (params.ricetta) addToRecipe(amount, true);
          else if (params.pasto) void addToMeal(amount, true);
          else void add(amount, true);
        }}
        onClose={() => setSheet('closed')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  back: {
    width: touch.min,
    height: touch.min,
    marginLeft: space.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', marginRight: space.s },
  topActions: { flexDirection: 'row', alignItems: 'center' },
  edit: { minHeight: touch.min, paddingHorizontal: space.m, justifyContent: 'center' },
  content: { padding: space.l, gap: space.l },
  ingredients: { gap: space.xs },
  ingredient: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  ingredientName: { flex: 1 },
  ingredientAmount: { flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  cooked: { gap: space.s },
  heading: { gap: space.xs },
  group: { gap: space.s },
  groupRow: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  groupValue: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  title: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.s },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.l },
  secondary: {
    minHeight: touch.min,
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  actions: { paddingHorizontal: space.l, paddingTop: space.m, gap: space.m },
  primary: {
    minHeight: touch.primary,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
