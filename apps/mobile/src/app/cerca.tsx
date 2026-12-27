import {
  type NativeStackNavigationProp,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, FlatList, Keyboard, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CheckNotice } from '@/components/ui/CheckNotice';
import { FoodMenu, FoodMenuSheet } from '@/components/alimenti/FoodMenu';
import { GramSheet } from '@/components/alimenti/GramSheet';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ProgressTrack } from '@/components/ui/ProgressTrack';
import { QuickRow } from '@/components/alimenti/QuickRow';
import { ResultRow } from '@/components/alimenti/ResultRow';
import { MenuButton } from '@/components/ui/RowMenu';
import { SavedMealSheet } from '@/components/alimenti/SavedMealSheet';
import { SearchField, type SearchFieldHandle } from '@/components/alimenti/SearchField';
import { TaraText } from '@/components/ui/TaraText';
import { useFoodMenu } from '@/components/alimenti/useFoodMenu';
import { usePieceRules } from '@/components/alimenti/usePieceRules';
import { useCatalog } from '@/providers/CatalogProvider';
import { type FoodHit, searchFoods } from '@/data/catalogStore';
import { useDatabase } from '@/providers/DatabaseProvider';
import { ensureMealSlots } from '@/data/diaryStore';
import { getDraft } from '@/data/recipeDraft';
import { ingredientValues, recipesContaining } from '@/data/recipesStore';
import {
  favorites as loadFavorites,
  type QuickFood,
  type RecentFood,
  recentFoods,
} from '@/data/quickStore';
import {
  logSavedMeal,
  type SavedMealItem,
  type SavedMealSummary,
  savedMealItems,
  savedMeals as loadSavedMeals,
  unavailableFoodIds,
} from '@/data/savedMealsStore';
import { useSession } from '@/providers/SessionProvider';
import { type AddedNotice, addedNotice, parseAdded } from '@/domain/addedNotice';
import { addTarget } from '@/domain/addTarget';
import { toLocalDate } from '@/domain/diary';
import { type MenuAdded, undoAddedLabel } from '@/domain/foodMenu';
import { newId } from '@/domain/ids';
import { savedMealContentLabel } from '@/domain/pantry';
import { type Amount, amountText, entryPieceRule } from '@/domain/pieces';
import { catalogReadyNotice, downloadProgress, searchStatus } from '@/domain/searchStatus';
import { successHaptic } from '@/theme/haptics';
import { radius, space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

/**
 * "Cerca un alimento": a ogni lettera cerca nel catalogo sul telefono, anche offline. Aggiungendo
 * al diario o al piano un tocco su una riga ne apre il menù (`FoodMenu`); altrimenti apre la scheda.
 * Pasto e giorno, se arrivano da "Aggiungi" in Oggi, valgono per il menù e per la scheda; dalla
 * barra sotto Oggi arriva solo il giorno in vista. Dopo "Aggiungi e continua" la scheda torna qui
 * con `aggiunto`: la ricerca riparte vuota, con i recenti e l'avviso di che cosa è entrato.
 * Con `ricetta=1` si scelgono gli ingredienti di una ricetta (RF-20): la ricetta in modifica e
 * quelle che la contengono non si offrono, per non chiudere un giro. Con `pasto` si sceglie una
 * voce di quel pasto salvato (RF-33), alimento o ricetta: `nomePasto` c'è se è ancora da creare.
 * Con `dispensa=1` si sceglie un alimento da tenere nella Dispensa, senza registrarlo.
 */
export default function SearchScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const { slot, date, plan, ricetta, pasto, nomePasto, dispensa, aggiunto } = useLocalSearchParams<{
    slot?: string;
    date?: string;
    plan?: string;
    ricetta?: string;
    pasto?: string;
    nomePasto?: string;
    dispensa?: string;
    aggiunto?: string;
  }>();
  const db = useDatabase();
  const { info, syncing, progress, refresh } = useCatalog();
  const [query, setQuery] = useState('');
  // I risultati restano legati alla ricerca che li ha prodotti.
  const [results, setResults] = useState<{ query: string; hits: FoodHit[] } | null>(null);
  // L'ultima aggiunta: il suo avviso resta finché si scrive o si aggiunge altro.
  const arrived = useMemo(() => parseAdded(aggiunto), [aggiunto]);
  const [seenId, setSeenId] = useState(arrived?.id);
  // `undo`: aggiunto dal menù, si annulla da qui; dalla scheda no.
  const [added, setAdded] = useState<(AddedNotice & { undo?: MenuAdded }) | null>(arrived);
  // Il pasto in cui si aggiunge: si cambia anche dal menù di un alimento o dalla scheda.
  const [mealId, setMealId] = useState(slot);
  if (arrived !== null && arrived.id !== seenId) {
    setSeenId(arrived.id);
    setAdded(arrived);
    setMealId(slot);
    setQuery('');
    // Subito i recenti, senza rivedere i risultati di prima.
    setResults(null);
  }
  const latest = useRef(0);
  const retried = useRef(false);
  const catalogSize = info?.foodCount;
  const { session } = useSession();
  const userId = session?.user.id;
  // Con il campo vuoto: preferiti e recenti, per registrare senza scrivere (RF-44).
  const [focusCount, setFocusCount] = useState(0);
  const focusedOnce = useRef(false);
  const [quick, setQuick] = useState<{ favorites: QuickFood[]; recent: RecentFood[] }>({
    favorites: [],
    recent: [],
  });

  // Pasti salvati (RF-31): solo arrivando da un pasto di Oggi, cioè con `slot`; non dal piano
  // né dalla scelta di un ingrediente, dove registrerebbero nel diario voci non volute, né
  // per un pasto salvato, che non contiene altri pasti.
  const canLogMeals = slot !== undefined && !plan && !ricetta && !pasto;
  const [savedMeals, setSavedMeals] = useState<SavedMealSummary[]>([]);
  const [openMeal, setOpenMeal] = useState<{
    meal: SavedMealSummary;
    items: SavedMealItem[];
    mealName: string;
    // Valori per 100 degli alimenti, per l'anteprima dei macro nel foglio dei grammi.
    values: Record<string, Record<string, number>>;
    // Peso intero delle ricette tra gli alimenti: il foglio ne dice il totale.
    recipeWeights: Record<string, number>;
    // Alimenti spariti o eliminati: la registrazione li salta.
    missing: ReadonlySet<string>;
  } | null>(null);
  const [amounts, setAmounts] = useState<Record<string, Amount>>({});
  const [editingItem, setEditingItem] = useState<SavedMealItem | null>(null);
  const editingAmount = editingItem ? (amounts[editingItem.id] ?? editingItem) : null;
  const { rules: pieceRules, remember: rememberPiece } = usePieceRules(
    (openMeal?.items ?? []).map((item) => item.foodId),
  );
  const [logging, setLogging] = useState(false);
  const loggingNow = useRef(false);
  const opening = useRef(false);

  const field = useRef<SearchFieldHandle>(null);
  const list = useRef<FlatList<FoodHit>>(null);
  // Una ricerca nuova si legge dall'inizio, anche se la lista era scorsa.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query, arrived?.id]);

  // Il fuoco torna sul campo a transizione finita: aprire la tastiera mentre la schermata si
  // muove la fa scattare. Se Cerca era sotto la scheda, `autoFocus` non vale più e serve
  // `focus`; se è stata montata adesso (scheda aperta dallo scanner o dalla Dispensa) ha già
  // fatto `autoFocus`, e un secondo `focus` non serve.
  const [mountedWithId] = useState(arrived?.id);
  const settledId = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (arrived === null || settledId.current === arrived.id) return undefined;
      return navigation.addListener('transitionEnd', ({ data }) => {
        if (data.closing || settledId.current === arrived.id) return;
        settledId.current = arrived.id;
        if (arrived.id !== mountedWithId) field.current?.focus();
        // A transizione in corso la live region dell'avviso non si sente.
        AccessibilityInfo.announceForAccessibility(arrived.spoken);
      });
    }, [arrived, mountedWithId, navigation]),
  );

  // Ricette da non offrire come ingredienti: quella in modifica e chi la contiene.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const recipeId = ricetta ? getDraft().recipeId : null;
    if (recipeId === null) return undefined;
    let current = true;
    void recipesContaining(db, recipeId)
      .then((ids) => {
        if (current) setExcluded(new Set([recipeId, ...ids]));
      })
      .catch((error: unknown) => console.error('Ricette annidate non lette', error));
    return () => {
      current = false;
    };
  }, [db, ricetta]);
  const hits = useMemo(
    () =>
      (results?.hits ?? []).filter(
        // Le ricette sono già in Dispensa, nella loro sezione.
        (hit) => !excluded.has(hit.id) && !(dispensa && hit.recipeWeightG !== null),
      ),
    [results, excluded, dispensa],
  );
  const recent = quick.recent.filter(
    (food) => !excluded.has(food.foodId) && !(dispensa && food.isRecipe),
  );

  useFocusEffect(
    useCallback(() => {
      // Al primo focus la ricerca è appena partita: si ripete solo tornando alla schermata.
      if (focusedOnce.current) setFocusCount((count) => count + 1);
      focusedOnce.current = true;
    }, []),
  );
  const readQuick = useCallback(() => {
    if (userId === undefined) return undefined;
    let current = true;
    void Promise.all([
      loadFavorites(db, userId),
      recentFoods(db, userId, 10),
      canLogMeals ? loadSavedMeals(db, userId) : Promise.resolve([]),
    ])
      .then(([favorites, recent, meals]) => {
        if (!current) return;
        setQuick({ favorites, recent });
        setSavedMeals(meals);
      })
      .catch((error: unknown) => console.error('Recenti non letti', error));
    return () => {
      current = false;
    };
  }, [db, userId, canLogMeals]);
  // Anche quando il campo si svuota: dal menù può essere entrato un alimento.
  const empty = query === '';
  useFocusEffect(useCallback(() => (empty ? readQuick() : undefined), [empty, readQuick]));

  // Il foglio "Registra «nome»": le voci del pasto salvato e il nome del pasto di Oggi.
  async function openSavedMeal(meal: SavedMealSummary) {
    if (userId === undefined || mealId === undefined || opening.current) return;
    opening.current = true;
    foodMenu.menu.close();
    try {
      const [items, slots] = await Promise.all([
        savedMealItems(db, userId, meal.id),
        ensureMealSlots(db, userId, new Date()),
      ]);
      const mealName = slots.find((candidate) => candidate.id === mealId)?.name;
      if (mealName === undefined) {
        Alert.alert('Impossibile aprire il pasto salvato', 'Il pasto scelto in Oggi non è più disponibile. Torna indietro e riprova.');
        return;
      }
      const foodIds = items.map((item) => item.foodId);
      const [{ values, recipeWeights }, missing] = await Promise.all([
        ingredientValues(db, foodIds),
        unavailableFoodIds(db, foodIds),
      ]);
      setAmounts({});
      setEditingItem(null);
      setOpenMeal({
        meal,
        items,
        mealName,
        values,
        recipeWeights,
        missing: new Set(missing),
      });
    } catch (error: unknown) {
      console.error('Pasto salvato non letto', error);
      Alert.alert('Impossibile aprire il pasto salvato', 'Riprova.');
    } finally {
      opening.current = false;
    }
  }

  async function logMeal() {
    if (userId === undefined || mealId === undefined || openMeal === null || loggingNow.current) {
      return;
    }
    loggingNow.current = true;
    setLogging(true);
    try {
      const logged = await logSavedMeal(db, {
        userId,
        savedMealId: openMeal.meal.id,
        date: date ?? toLocalDate(new Date()),
        mealSlotId: mealId,
        amounts,
        now: new Date(),
      });
      if (logged === 0) {
        // Niente scritto (voci sparite nel frattempo): il foglio resta aperto.
        Alert.alert('Impossibile registrare il pasto salvato', 'Gli alimenti che contiene non sono più disponibili.');
        return;
      }
      successHaptic();
      const skipped = openMeal.items.length - logged;
      if (skipped > 0) {
        Alert.alert(
          'Pasto registrato',
          skipped === 1
            ? '1 alimento non è più disponibile e non è stato registrato.'
            : `${skipped} alimenti non sono più disponibili e non sono stati registrati.`,
        );
      }
      setOpenMeal(null);
      router.dismissTo('/');
    } catch (error: unknown) {
      console.error('Pasto salvato non registrato', error);
      Alert.alert(
        'Impossibile registrare il pasto salvato',
        error instanceof Error && error.message.startsWith('Pasto non trovato')
          ? 'Il pasto scelto in Oggi non è più disponibile. Torna indietro e riprova.'
          : 'Riprova.',
      );
    } finally {
      loggingNow.current = false;
      setLogging(false);
    }
  }

  // Dove andrà la voce scelta: passa intatto alla scheda, allo scanner e al form di un alimento nuovo.
  const target = addTarget({ slot: mealId, date, plan, ricetta, pasto, nomePasto, dispensa });
  // Un prodotto che non c'è si crea dalla ricerca, con il nome già scritto (RF-18).
  const create = () =>
    router.push({
      pathname: '/nuovo-alimento',
      params: {
        name: query.trim(),
        from: 'cerca',
        ...target,
      },
    });

  const open = (id: string, meal = mealId) =>
    router.push({
      pathname: '/alimento/[id]',
      params: { id, ...target, ...(meal ? { slot: meal } : {}) },
    });

  // Scegliendo un ingrediente, un alimento di un pasto salvato o della Dispensa non c'è un pasto
  // del giorno: la riga apre la scheda.
  const withMenu = !ricetta && !pasto && !dispensa;
  const foodMenu = useFoodMenu(list, {
    mealId,
    onMeal: setMealId,
    date,
    planId: plan,
    bottomInset: insets.bottom,
    onCard: open,
    onAdded: (done, ready) => {
      // Un esito solo: con il campo vuoto sta al posto del menù.
      if (query.trim() === '') {
        setAdded(null);
        return false;
      }
      const to = done.meals[0]?.name ?? '';
      setAdded({
        id: newId(),
        ...addedNotice(
          plan ? { kind: 'plan', mealName: to } : { kind: 'meal', name: to },
          done.food,
          done.amount,
          done.food.baseUnit,
        ),
        undo: done,
      });
      setQuery('');
      setResults(null);
      void ready.then(() => field.current?.focus());
      return true;
    },
  });
  /** Le proprietà di una riga che apre il menù, o la scheda. */
  const rowProps = (key: string, id: string) =>
    withMenu
      ? { menu: foodMenu.state(key), onPress: () => void foodMenu.press(key, id) }
      : { onPress: () => open(id) };

  async function undoNotice() {
    if (!added?.undo || !(await foodMenu.undo(added.undo))) return;
    setAdded(null);
    readQuick();
  }
  const catalogVersion = info?.version;

  // Se la schermata ha visto il telefono senza alimenti, quando arrivano lo dice: l'avviso
  // resta finché la ricerca non cambia.
  const [waitedForCatalog, setWaitedForCatalog] = useState(false);
  const [ready, setReady] = useState<{ foodCount: number; query: string } | null>(null);
  if (catalogSize === 0 && !waitedForCatalog) setWaitedForCatalog(true);
  if (waitedForCatalog && catalogSize !== undefined && catalogSize > 0) {
    setWaitedForCatalog(false);
    setReady({ foodCount: catalogSize, query });
  }
  const catalogNotice =
    ready !== null && ready.query === query ? catalogReadyNotice(ready.foodCount) : null;

  useEffect(() => {
    if (ready !== null) {
      AccessibilityInfo.announceForAccessibility(catalogReadyNotice(ready.foodCount));
    }
  }, [ready]);

  useEffect(() => {
    const request = ++latest.current;
    searchFoods(db, query, userId ?? null)
      .then((hits) => {
        // Solo l'ultima ricerca conta: una più lenta, arrivata dopo, non copre la nuova.
        if (request === latest.current) setResults({ query, hits });
      })
      .catch((error: unknown) => console.error('Ricerca non riuscita', error));
    // catalogVersion: se arriva un catalogo mentre la schermata è aperta, si cerca di nuovo,
    // così i risultati della ricerca già scritta compaiono da soli.
    // focusCount: tornando dalla scheda o dal form un alimento nuovo, cambiato o eliminato
    // si vede subito.
  }, [db, query, catalogVersion, userId, focusCount]);

  // Senza catalogo sul telefono si riprova una volta da soli: forse la connessione è tornata.
  useEffect(() => {
    if (catalogSize === 0 && !syncing && !retried.current) {
      retried.current = true;
      refresh();
    }
  }, [catalogSize, syncing, refresh]);

  // Finché lo stato del catalogo non è letto, niente messaggi: sarebbero sbagliati.
  const status =
    catalogSize === undefined
      ? null
      : searchStatus({
          query,
          results: results && { query: results.query, count: hits.length },
          catalogSize,
          syncing,
        });

  const footer =
    status?.kind === 'downloading' && status.message ? (
      <Download headline={status.message} {...downloadProgress(progress)} />
    ) : status?.kind === 'hint' &&
      ((quick.favorites.length > 0 && !dispensa) ||
        recent.length > 0 ||
        (canLogMeals && savedMeals.length > 0)) ? (
      <View style={styles.quick}>
        {canLogMeals && savedMeals.length > 0 ? (
          <View>
            <TaraText variant="bodyStrong" accessibilityRole="header" style={styles.quickTitle}>
              Pasti salvati
            </TaraText>
            {savedMeals.map((meal) => (
              <PressableScale
                key={`m-${meal.id}`}
                onPress={() => void openSavedMeal(meal)}
                unstable_pressDelay={ROW_PRESS_DELAY_MS}
                accessibilityLabel={`${meal.name}, pasto salvato, ${savedMealContentLabel(meal)}`}
                style={styles.mealRow}
              >
                <View style={styles.mealText}>
                  <TaraText numberOfLines={1}>{meal.name}</TaraText>
                  <TaraText variant="minimum" color="textSecondary">
                    {savedMealContentLabel(meal)}
                  </TaraText>
                </View>
                <Icon name="chevronRight" color="textSecondary" />
              </PressableScale>
            ))}
          </View>
        ) : null}
        {quick.favorites.length > 0 && !dispensa ? (
          <View>
            <TaraText variant="bodyStrong" accessibilityRole="header" style={styles.quickTitle}>
              Accesso rapido
            </TaraText>
            {quick.favorites
              .filter((food) => !excluded.has(food.foodId))
              .map((food) => (
                <View key={`p-${food.foodId}`}>
                  <QuickRow
                    name={food.foodName}
                    state={food.foodState}
                    {...rowProps(`p-${food.foodId}`, food.foodId)}
                  />
                  <FoodMenu controls={foodMenu} rowKey={`p-${food.foodId}`} />
                </View>
              ))}
          </View>
        ) : null}
        {recent.length > 0 ? (
          <View>
            <TaraText variant="bodyStrong" accessibilityRole="header" style={styles.quickTitle}>
              Recenti
            </TaraText>
            {recent.map((food) => (
              <View key={`r-${food.foodId}`}>
                <QuickRow
                  name={food.foodName}
                  state={food.foodState}
                  detail={`ultima volta ${amountText(food.last, food.unit)}`}
                  {...rowProps(`r-${food.foodId}`, food.foodId)}
                />
                <FoodMenu controls={foodMenu} rowKey={`r-${food.foodId}`} />
              </View>
            ))}
          </View>
        ) : null}
      </View>
    ) : status?.message ? (
      <View style={styles.footer}>
        <TaraText color="textSecondary" style={styles.message}>
          {status.message}
        </TaraText>
        {status.kind === 'offline' ? (
          <PressableScale
            onPress={refresh}
            style={[styles.retry, { borderColor: colors.borderStrong }]}
          >
            <TaraText variant="bodyStrong">Riprova</TaraText>
          </PressableScale>
        ) : null}
      </View>
    ) : null;

  return (
    <View
      style={[styles.screen, { backgroundColor: colors.background }]}
      {...(openMeal === null ? foodMenu.outside : null)}
    >
      {pasto ? <Stack.Screen options={{ title: 'Aggiungi al pasto salvato' }} /> : null}
      {dispensa ? <Stack.Screen options={{ title: 'Aggiungi alla Dispensa' }} /> : null}
      <View style={styles.top}>
        <SearchField
          ref={field}
          value={query}
          onChangeText={(text) => {
            // Solo se si scrive davvero, non per il campo svuotato al ritorno.
            if (text !== query) {
              setAdded(null);
              foodMenu.restart();
            }
            setQuery(text);
          }}
          onScan={() => {
            Keyboard.dismiss();
            router.push({ pathname: '/scansiona', params: { ...target } });
          }}
          autoFocus
          label={pasto ? 'Alimento o ricetta' : undefined}
        />
      </View>
      <FlatList
        ref={list}
        data={hits}
        keyExtractor={(hit) => hit.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={foodMenu.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: foodMenu.bottomSpace }}
        ListHeaderComponent={
          added ? (
            <CheckNotice key={added.id} text={added.text} spoken={added.spoken}>
              {added.undo ? (
                <MenuButton
                  label="Annulla"
                  spoken={undoAddedLabel(added.undo)}
                  onPress={() => foodMenu.menu.tap(undoNotice)}
                  testID="annulla-aggiunta"
                />
              ) : null}
            </CheckNotice>
          ) : catalogNotice ? (
            <CheckNotice key="catalogo" text={catalogNotice} spoken={catalogNotice} />
          ) : undefined
        }
        renderItem={({ item }) => (
          <>
            <ResultRow
              name={item.name}
              state={item.state}
              cooking={item.cooking}
              brand={item.brand}
              kcalPer100={item.per100.energy_kcal}
              proteinPer100={item.per100.protein_g}
              recipeWeightG={item.recipeWeightG}
              {...rowProps(`h-${item.id}`, item.id)}
            />
            <FoodMenu controls={foodMenu} rowKey={`h-${item.id}`} />
          </>
        )}
        ListFooterComponent={
          <>
            {footer}
            {/* Anche senza il catalogo condiviso: gli alimenti personali non lo richiedono. */}
            {status !== null && status.kind !== 'hint' && status.kind !== 'pending' ? (
              <View style={styles.createAfter}>
                <CreateRow query={query} onPress={create} />
              </View>
            ) : null}
          </>
        }
      />
      <FoodMenuSheet controls={foodMenu} />
      <Modal
        visible={openMeal !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => (editingItem ? setEditingItem(null) : setOpenMeal(null))}
      >
        {openMeal ? (
          <>
            <SavedMealSheet
              name={openMeal.meal.name}
              mealName={openMeal.mealName}
              items={openMeal.items}
              amounts={amounts}
              missingFoodIds={openMeal.missing}
              busy={logging}
              onEditItem={setEditingItem}
              onConfirm={() => void logMeal()}
              onClose={() => setOpenMeal(null)}
            />
            {editingItem && editingAmount ? (
              <GramSheet
                visible
                food={{
                  name: editingItem.foodName,
                  state: editingItem.foodState,
                  per100: openMeal.values[editingItem.foodId] ?? {},
                  recipeWeightG: openMeal.recipeWeights[editingItem.foodId],
                }}
                mealName={openMeal.mealName}
                start={editingAmount}
                piece={entryPieceRule(pieceRules[editingItem.foodId], editingAmount)}
                onPieceWeight={(...weights) => rememberPiece(editingItem.foodId, ...weights)}
                unit={editingItem.unit}
                confirmVerb="Salva"
                onConfirm={(amount) => {
                  setAmounts((current) => ({ ...current, [editingItem.id]: amount }));
                  setEditingItem(null);
                }}
                onClose={() => setEditingItem(null)}
              />
            ) : null}
          </>
        ) : null}
      </Modal>
    </View>
  );
}

/** In fondo ai risultati: il prodotto che non c'è si crea con il nome già scritto. */
function CreateRow({ query, onPress }: { query: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      testID="crea-alimento"
      style={[styles.create, { borderColor: colors.borderStrong }]}
    >
      <Icon name="plus" color="text" size={20} />
      <TaraText variant="bodyStrong" numberOfLines={1} style={styles.createText}>
        Crea «{query.trim()}»
      </TaraText>
    </PressableScale>
  );
}

/** Il primo download: cosa succede, la barra e la fase in parole. */
function Download({
  headline,
  detail,
  fraction,
}: {
  headline: string;
  detail: string;
  fraction: number | null;
}) {
  return (
    <View style={styles.download}>
      <TaraText variant="bodyStrong">{headline}</TaraText>
      <ProgressTrack
        fraction={fraction}
        accessibilityLabel={`${headline} ${detail}`}
        testID="avanzamento-alimenti"
      />
      <TaraText variant="caption" color="textSecondary">
        {detail}
      </TaraText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { paddingHorizontal: space.l, paddingBottom: space.m },
  download: {
    paddingHorizontal: space.l,
    paddingVertical: space.xl,
    gap: space.s,
  },
  footer: {
    paddingHorizontal: space.l,
    paddingVertical: space.xl,
    alignItems: 'center',
    gap: space.l,
  },
  message: { textAlign: 'center' },
  createAfter: { padding: space.l },
  create: {
    minHeight: touch.min,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    paddingHorizontal: space.l,
    borderRadius: radius.button,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  createText: { flexShrink: 1 },
  quick: { gap: space.l, paddingBottom: space.xl },
  mealRow: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.l,
    paddingVertical: space.xs,
  },
  mealText: { flex: 1 },
  quickTitle: { paddingHorizontal: space.l, paddingBottom: space.xs },
  retry: {
    minHeight: touch.min,
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
