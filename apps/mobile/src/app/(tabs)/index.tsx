import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';
import Animated, { LayoutAnimationConfig, useAnimatedRef } from 'react-native-reanimated';

import { AchievementNotice } from '@/components/traguardi/AchievementNotice';
import { AddMenu } from '@/components/diario/AddMenu';
import { Button } from '@/components/ui/Button';
import { CalendarSheet } from '@/components/diario/CalendarSheet';
import { DayGoals } from '@/components/diario/DayGoals';
import { DayImage, type DayImageHandle } from '@/components/diario/DayImage';
import { DiaryRow } from '@/components/diario/DiaryRow';
import { DragLayer, DragRow, DropTarget } from '@/components/diario/EntryDrag';
import { EntryMenu } from '@/components/diario/EntryMenu';
import { GramSheet } from '@/components/alimenti/GramSheet';
import { Icon } from '@/components/ui/Icon';
import { MealSection } from '@/components/diario/MealSection';
import { PressableScale } from '@/components/ui/PressableScale';
import { ProgressTrack } from '@/components/ui/ProgressTrack';
import { ReadNotice } from '@/components/ui/ReadNotice';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Segmented } from '@/components/ui/Segmented';
import { shareDayImage } from '@/components/diario/shareDayImage';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { SupplementsRow } from '@/components/diario/SupplementsRow';
import { UndoNotice } from '@/components/diario/UndoNotice';
import { useAchievementNotice } from '@/components/traguardi/useAchievementNotice';
import { useEntryDrag } from '@/components/diario/useEntryDrag';
import { useEntryLayout } from '@/components/ui/useEntryLayout';
import { usePieceRules } from '@/components/alimenti/usePieceRules';
import { useReadView } from '@/components/ui/useReadView';
import { useRowMenu } from '@/components/ui/useRowMenu';
import { useUndoNotice } from '@/components/diario/useUndoNotice';
import { WaterRow } from '@/components/diario/WaterRow';
import { monthSummary } from '@/data/calendarStore';
import { getFood } from '@/data/catalogStore';
import { useDatabase } from '@/providers/DatabaseProvider';
import {
  addEntry,
  type DiaryEntry,
  deleteEntry,
  archivedSlotsWithEntries,
  ensureMealSlots,
  entriesForDay,
  type MealSlot,
  moveEntry,
  updateEntryQuantity,
} from '@/data/diaryStore';
import { undoEntries } from '@/data/entryUndo';
import { useFirstAccess } from '@/providers/FirstAccessProvider';
import { type Habit, mealHistory, type MealMenu, mealMenus } from '@/data/mealMenuStore';
import { planFoods } from '@/data/planFoodsStore';
import {
  confirmPlanItem,
  confirmPlanItems,
  pendingPlan,
  type PlanItem,
  planFor,
} from '@/data/planStore';
import { copyEntries } from '@/data/quickStore';
import { saveMealFromDiary } from '@/data/savedMealsStore';
import { useSession } from '@/providers/SessionProvider';
import { useSync } from '@/providers/SyncProvider';
import { defaultsAllowed, initialPullDone, restoreThenDefaults } from '@/data/sync/syncRestore';
import {
  type DayTarget,
  type DayType,
  dayTypeFor,
  ensureDayTypes,
  keepDayType,
  setDayType,
  targetOn,
} from '@/data/targetsStore';
import { setViewedDay } from '@/data/viewedDay';
import {
  setIntake,
  type SupplementDay,
  supplementDay,
  takeAll,
  undoTakeAll,
} from '@/data/supplementsStore';
import {
  addWater,
  lastWater,
  undoLastWater,
  waterIncrements,
  waterOn,
  waterTarget,
} from '@/data/waterStore';
import { weights } from '@/data/weightStore';
import {
  addDays,
  dayHeading,
  dayLabel,
  defaultSavedMealName,
  entryAmount,
  isRecipeSnapshot,
  mealPlanStatus,
  moveToMeal,
  toLocalDate,
  totals,
} from '@/domain/diary';
import { addedNotice } from '@/domain/addedNotice';
import { isShown } from '@/domain/appearance';
import { buildDayImage } from '@/domain/dayImage';
import { createEditQueue } from '@/domain/editQueue';
import { copiedInto, type EntryCopy, steppedText } from '@/domain/entryMenu';
import { type Amount, amountSteps, entryPieceRule, type PieceWeight } from '@/domain/pieces';
import { recipeShortcuts } from '@/domain/recipe';
import { createTapGuard } from '@/domain/tapGuard';
import { createSettle } from '@/domain/stepGuard';
import { nextStatus } from '@/domain/supplements';
import { type Undoable, undoRefusal } from '@/domain/undoNotice';
import { movingAverage } from '@/domain/weight';
import { successHaptic } from '@/theme/haptics';
import { radius, space, touch } from '@/theme/layout';
import { STEP_REREAD_MS } from '@/theme/motion';
import { useAppearance, useFoodColumn } from '@/providers/AppearanceProvider';
import { useTheme } from '@/theme/useTheme';

const entryKey = (entry: DiaryEntry) => `voce:${entry.id}`;

/**
 * Oggi (RF-40, RF-45, RF-48, RF-50, RF-51, RF-60, RF-130), come in docs/design.md:
 * intestazione con il giorno, che apre il calendario, le frecce, il profilo e il tipo di
 * giornata; la scheda degli obiettivi con l'acqua in fondo; i pasti con le voci registrate e
 * quelle previste dal piano. Un tocco su una voce registrata ne apre il menù; tenendola premuta
 * si trascina in un altro pasto (RF-44).
 */
export default function TodayScreen() {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const { syncNow } = useSync();
  const { check: checkFirstAccess } = useFirstAccess();
  const router = useRouter();
  const { colors } = useTheme();
  // "Personalizza" (RF-162): registrato o rimanente, righe in vista, macro accanto alle kcal.
  const { appearance, refresh: refreshAppearance } = useAppearance();
  const column = useFoodColumn();
  // Il menù di "Aggiungi", sotto il pasto, e quello di una voce (RF-44): uno aperto alla volta.
  const list = useAnimatedRef<ScrollViewInstance>();
  const rowMenu = useRowMenu(list);
  const { settled: menuSettled, close: closeMenu, hold: holdMenu, onScroll: menuScroll } = rowMenu;
  const mealsLayout = useEntryLayout(rowMenu.still);
  // Un traguardo raggiunto con il gesto appena fatto (RF-163), detto una volta sola.
  const {
    milestones,
    check: checkAchievements,
    dismiss: closeAchievement,
  } = useAchievementNotice(userId, appearance.achievements);
  const [today, setToday] = useState(() => toLocalDate(new Date()));
  const [date, setDate] = useState(today);
  // Il tocco su un promemoria porta al giorno delle sue dosi (`useReminderTap`).
  const { giorno, tocco } = useLocalSearchParams<{ giorno?: string; tocco?: string }>();
  const [seenTap, setSeenTap] = useState<string>();
  if (tocco !== seenTap) {
    setSeenTap(tocco);
    if (giorno) {
      setDate(giorno);
      // Insieme: altrimenti, con Tara aperta da ieri, ieri sarebbe ancora "oggi" e andrebbe avanti.
      setToday(toLocalDate(new Date()));
    }
  }
  // Rimozione, "Conferma tutto" e copia si annullano da un avviso breve (RF-44).
  const {
    notice: undoable,
    show: showUndo,
    close: closeUndo,
    reopen: reopenUndo,
  } = useUndoNotice(date);
  const [slots, setSlots] = useState<MealSlot[]>([]);
  // Pasti archiviati con voci quel giorno: si modificano, ma non si aggiunge (RF-40).
  const [archivedIds, setArchivedIds] = useState<ReadonlySet<string>>(new Set());
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  // Le voci di adesso, anche tra un tocco e il disegno dopo: "+" due volte in fretta vale due passi.
  const shownEntries = useRef(entries);
  useLayoutEffect(() => {
    shownEntries.current = entries;
  }, [entries]);
  const showEntries = useCallback((next: DiaryEntry[]) => {
    shownEntries.current = next;
    setEntries(next);
  }, []);
  // Le modifiche alle voci, in fila: la schermata le mostra subito e si rilegge alla fine.
  const [edits] = useState(createEditQueue);
  // Il giorno dei dati in vista cambia insieme a loro: le barre saltano senza passaggio e i
  // pasti si sostituiscono.
  const { view, loaded: loadedDate, succeed, fail, retry } = useReadView(date);
  // Finché il titolo dice un altro giorno non si scrive: una conferma o una copia dei dati in
  // vista finirebbe nel giorno sbagliato.
  const settled = loadedDate === date;
  const shownDate = loadedDate ?? date;
  // Il contenuto è scorso sotto l'intestazione: la linea sottile la separa.
  const [scrolled, setScrolled] = useState(false);
  // Le voci del giorno prima, per "Copia da ieri" (RF-44).
  const [previous, setPrevious] = useState<DiaryEntry[]>([]);
  const [skippedPrevious, setSkippedPrevious] = useState(0);
  const [editing, setEditing] = useState<DiaryEntry | null>(null);
  // Nel menù di una voce: quanto pesa un pezzo, fermo finché non si salva dal foglio (ricavarlo a
  // ogni passo dai grammi arrotondati lo farebbe scivolare), e i pasti in cui è già stata copiata.
  const [pieceWeight, setPieceWeight] = useState<PieceWeight | null>(null);
  const [copies, setCopies] = useState<readonly EntryCopy[]>([]);
  // Che cosa propone "Aggiungi" in ogni pasto, e gli abituali di quando si è aperto il menù: finché
  // resta aperto non cambiano ordine.
  const [menus, setMenus] = useState<Record<string, MealMenu>>({});
  const [habits, setHabits] = useState<readonly Habit[]>([]);
  // Un abituale di cui si sceglie la quantità nel foglio.
  const [picking, setPicking] = useState<{ habit: Habit; slot: MealSlot; day: string } | null>(null);
  const [dayTypes, setDayTypes] = useState<DayType[]>([]);
  const [dayTypeId, setDayTypeId] = useState<string | undefined>(undefined);
  const [target, setTarget] = useState<DayTarget | undefined>(undefined);
  // Acqua del giorno mostrato: ml bevuti, target del tipo di giornata, incrementi dei pulsanti.
  const [water, setWater] = useState({
    ml: 0,
    last: null as number | null,
    target: null as number | null,
    increments: [250],
  });
  // Integratori del giorno mostrato (RF-82), e le spunte appena messe da «Tutti presi».
  const [supplementsOfDay, setSupplementsOfDay] = useState<SupplementDay>({
    groups: [],
    visible: false,
  });
  const [justTaken, setJustTaken] = useState<{ day: string; ids: readonly string[] } | null>(null);
  // Cambiato giorno non sono più «appena messe»: tornando, «Annulla» non deve ricomparire.
  if (justTaken !== null && justTaken.day !== date) setJustTaken(null);
  // Media mobile del peso alla data mostrata, per le proteine in g/kg (RF-57).
  const [averageKg, setAverageKg] = useState<number | null>(null);
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const [pending, setPending] = useState<PlanItem[]>([]);
  // Pasti completi riaperti a mano; gli altri completi restano chiusi in una riga.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<{ item: PlanItem; day: string } | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // "Crea pasto salvato": il pasto da salvare e il nome che si sta scrivendo (RF-30).
  const [savingMeal, setSavingMeal] = useState<{
    slot: MealSlot;
    name: string;
    day: string;
  } | null>(null);
  // Primo avvio per l'utente su questo telefono: si aspetta il ripristino dal server.
  const [restoring, setRestoring] = useState(false);
  // Il ripristino si è interrotto per un errore: senza pasti la giornata non si può leggere, e
  // "Riprova" deve far ripartire lui.
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  // Il primo accesso guidato (RF-160) si apre solo con Oggi in vista: a chi nell'attesa è andato
  // altrove non si toglie la schermata da sotto le dita, lo vedrà al prossimo avvio.
  const focused = useRef(false);
  const savingNow = useRef(false);
  // La vista nascosta con l'immagine della giornata, catturata da "Condividi la giornata".
  const imageRef = useRef<DayImageHandle>(null);
  const sharing = useRef(false);
  const dayRef = useRef(date);
  useEffect(() => {
    dayRef.current = date;
  }, [date]);
  const [isSharing, setIsSharing] = useState(false);
  const latest = useRef(0);
  // Un doppio tocco non conferma né copia due volte, nemmeno mentre si rilegge la giornata.
  const [guardConfirm] = useState(createTapGuard);
  // Aggiunte e copie insieme: finché la giornata non è riletta la copia proporrebbe ancora
  // l'alimento appena aggiunto.
  const [guardAdd] = useState(createTapGuard);
  // Un'acqua alla volta: due tocchi veloci non aggiungono due volte.
  const drinking = useRef(false);
  // Anche per gli integratori, e «Annulla» e «Tutti presi» si alternano nello stesso posto: il
  // secondo tocco di un doppio tocco disfarebbe il primo.
  const [guardTaking] = useState(createTapGuard);
  const [takenButton] = useState(createSettle);
  // Una modifica dal foglio alla volta: un secondo "Rimuovi" chiuderebbe l'avviso del primo.
  const writing = useRef(false);
  const undoing = useRef(false);

  // La ricerca e lo scanner sotto Oggi registrano nel giorno in vista (RF-42).
  useEffect(() => {
    setViewedDay({ date, today });
    return () => setViewedDay(null);
  }, [date, today]);

  // Dopo mezzanotte, con l'app rimasta aperta, "oggi" va avanti: chi guardava oggi passa
  // al giorno nuovo, chi guardava un altro giorno resta lì.
  const refreshToday = useCallback(() => {
    const now = toLocalDate(new Date());
    setToday((previous) => {
      if (previous !== now) setDate((shown) => (shown === previous ? now : shown));
      return now;
    });
  }, []);

  // Solo con Oggi in vista, dove il giorno nuovo si legge subito; altrimenti ci pensa il ritorno
  // qui, e l'attesa si conta da allora.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && focused.current) refreshToday();
    });
    return () => subscription.remove();
  }, [refreshToday]);

  // `written` è il giorno appena scritto, se non è più quello nel titolo.
  const load = useCallback(async (written: string = date) => {
    if (userId === undefined) return;
    // Solo l'ultima lettura conta: con le frecce toccate in fretta una lettura più lenta,
    // arrivata dopo, mostrerebbe le voci di un altro giorno.
    const request = ++latest.current;
    // Una lettura a cavallo di una modifica non vale: la fila rilegge quando ha finito.
    const valid = edits.reading();
    try {
      const [activeSlots, archivedSlots, dayEntries, types, previousEntries, foods, history] =
        await Promise.all([
          ensureMealSlots(db, userId, new Date()),
          archivedSlotsWithEntries(db, userId, date),
          entriesForDay(db, userId, date),
          ensureDayTypes(db, userId, new Date()),
          entriesForDay(db, userId, addDays(date, -1)),
          planFoods(db, userId),
          mealHistory(db, userId, date),
        ]);
      // Un giorno con voci fissa il suo tipo: cambiare i tipi dopo non riscrive il passato.
      if (dayEntries.length > 0) await keepDayType(db, userId, date, new Date());
      if (written !== date && (await entriesForDay(db, userId, written)).length > 0) {
        await keepDayType(db, userId, written, new Date());
      }
      const typeId = await dayTypeFor(db, userId, date);
      const dayTarget = typeId ? await targetOn(db, userId, typeId, date) : undefined;
      const [dayWater, dayLast, dayWaterTarget, steps, dayWeights, daySupplements] =
        await Promise.all([
        waterOn(db, userId, date),
        lastWater(db, userId, date),
        typeId ? waterTarget(db, userId, typeId) : null,
        waterIncrements(db, userId),
        weights(db, userId, addDays(date, -6), date),
        supplementDay(db, userId, date),
      ]);
      // Il piano vale da oggi in avanti, come i target: un giorno passato non ha voci
      // previste, e cambiare il piano oggi non riapre i pasti di ieri. Con "Alimenti nel piano"
      // spento il giorno è come senza piano: le voci già confermate restano voci normali.
      const planned = foods.enabled && typeId !== undefined && date >= toLocalDate(new Date());
      const [dayPlan, dayPending] = planned
        ? await Promise.all([planFor(db, userId, typeId), pendingPlan(db, userId, date, typeId)])
        : [[], []];
      const dayMenus = await mealMenus(db, {
        userId,
        date,
        history,
        entries: dayEntries,
        pending: dayPending,
        typeId,
        withTypes: types.length > 1,
      });
      // Guarda i dati, non lo schermo: vale anche se intanto si è passati a un altro giorno.
      checkAchievements([date, written, toLocalDate(new Date())]);
      // Senza pasti e senza il permesso di crearli il ripristino non è finito: non è una
      // giornata vuota né una lettura fallita. Che cosa mostrare lo dice il ripristino.
      const restored = activeSlots.length > 0 || (await defaultsAllowed(db, userId));
      if (request !== latest.current || !valid() || !restored) return;
      // I pasti archiviati compaiono solo nei giorni in cui hanno voci, dopo gli attivi.
      setSlots([...activeSlots, ...archivedSlots]);
      setArchivedIds(new Set(archivedSlots.map((slot) => slot.id)));
      setEntries(dayEntries);
      succeed(date);
      // Si copiano solo le voci dei pasti attivi: le altre si contano per dirlo.
      const activeIds = new Set(activeSlots.map((slot) => slot.id));
      const copiable = previousEntries.filter((entry) => activeIds.has(entry.mealSlotId));
      setPrevious(copiable);
      setSkippedPrevious(previousEntries.length - copiable.length);
      setDayTypes(types);
      setDayTypeId(typeId);
      setTarget(dayTarget);
      setAverageKg(movingAverage(dayWeights, date));
      setWater({ ml: dayWater, last: dayLast, target: dayWaterTarget, increments: steps });
      setSupplementsOfDay(daySupplements);
      setPlan(dayPlan);
      setPending(dayPending);
      setMenus(dayMenus);
    } catch (error: unknown) {
      console.error('Diario non letto', error);
      if (request === latest.current && valid()) fail(date);
    }
  }, [db, userId, date, edits, checkAchievements, succeed, fail]);

  // Dopo una scrittura si rilegge il giorno nel titolo adesso, non quello di quando è partita:
  // la sua lettura, arrivando per ultima, scarterebbe quella del giorno scelto intanto.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // Prima il ripristino, poi i pasti e i tipi predefiniti (spec 6.8): finché il primo pull non
  // arriva, o non finisce l'attesa, al posto della giornata c'è "Recupero i tuoi dati…".
  useEffect(() => {
    if (userId === undefined) return;
    let active = true;
    void (async () => {
      let failed = false;
      try {
        if (await initialPullDone(db, userId)) {
          // Il primo pull può essere finito tra l'accesso e qui.
          if (active && focused.current) checkFirstAccess();
          // La giornata la legge già il ritorno in vista; dopo "Riprova" va letta qui.
          if (restoreAttempt === 0) return;
        } else {
          if (active) setRestoring(true);
          const outcome = await restoreThenDefaults(db, userId, syncNow, undefined, {
            isCurrent: () => active,
            reload: () => loadRef.current(),
          });
          // Senza rete niente questionario: i target potrebbero essere sul server.
          if (active && focused.current && outcome === 'restored') checkFirstAccess();
        }
      } catch (error: unknown) {
        console.error('Ripristino non riuscito', error);
        failed = true;
      }
      if (!active) return;
      // Il messaggio lascia il posto ai dati: toglierlo prima mostrerebbe una giornata vuota.
      await loadRef.current();
      if (!active) return;
      setRestoreFailed(failed);
      setRestoring(false);
    })();
    return () => {
      active = false;
    };
  }, [db, userId, syncNow, checkFirstAccess, restoreAttempt]);

  // Si ricarica ogni volta che si torna qui, per esempio dopo aver aggiunto una voce.
  useFocusEffect(
    useCallback(() => {
      refreshToday();
      refreshAppearance();
      void load();
    }, [load, refreshAppearance, refreshToday]),
  );
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      // Altrove si scrive senza passare da qui: uscendo l'avviso si chiude.
      return () => {
        focused.current = false;
        closeUndo();
        setJustTaken(null);
      };
    }, [closeUndo]),
  );

  const loadMonth = useCallback(
    async (month: string) => (userId === undefined ? [] : await monthSummary(db, userId, month)),
    [db, userId],
  );

  // Aprire il calendario non rilegge la giornata; scegliere un giorno è come usare le frecce.
  function openCalendar() {
    // "Oggi" dev'essere quello di adesso, se è passata la mezzanotte con l'app aperta.
    refreshToday();
    setCalendarOpen(true);
  }

  // Le voci in vista stanno sempre in un pasto letto con loro.
  const slotName = (id: string) => slots.find((slot) => slot.id === id)?.name ?? '';

  const showAmount = (id: string, amount: Amount) =>
    showEntries(
      shownEntries.current.map((shown) => (shown.id === id ? { ...shown, ...amount } : shown)),
    );

  // Dopo una scrittura riuscita su `day`; non se intanto si è usciti da Oggi.
  function offerUndo(day: string, action: Undoable) {
    if (focused.current) showUndo(day, action);
  }

  function editFailed(error: unknown) {
    console.error('Diario non salvato', error);
    Alert.alert('Impossibile salvare la modifica', 'Riprova.');
  }

  // Il foglio si chiude solo a scrittura riuscita; se non riesce lo dice e resta aperto. `day` è
  // il giorno della voce, anche se intanto il titolo è cambiato.
  async function write(day: string, change: (owner: string) => Promise<void>) {
    if (userId === undefined || writing.current) return;
    writing.current = true;
    closeUndo();
    await edits.add({
      write: async () => {
        try {
          await change(userId);
          setEditing(null);
        } finally {
          writing.current = false;
        }
      },
      failed: editFailed,
      reread: () => loadRef.current(day),
    });
    // Scartata senza partire, perché quella prima non è riuscita.
    writing.current = false;
  }

  function saveQuantity(entry: DiaryEntry, amount: Amount, weight: PieceWeight | null) {
    return write(entry.date, async (owner) => {
      await updateEntryQuantity(db, owner, entry.id, amount, new Date());
      // Sotto il foglio c'è il menù: "−" e "+" ripartono da qui, senza aspettare la rilettura.
      showAmount(entry.id, amount);
      setPieceWeight(weight);
    });
  }

  function remove(entry: DiaryEntry) {
    return write(entry.date, async (owner) => {
      const removed = await deleteEntry(db, owner, entry.id, new Date());
      // La riga e il suo menù se ne vanno insieme.
      closeMenu();
      showEntries(shownEntries.current.filter(({ id }) => id !== entry.id));
      const meal = slotName(entry.mealSlotId);
      if (removed) offerUndo(entry.date, { kind: 'removed', meal, ids: [entry.id] });
    });
  }

  // Un tocco su una voce registrata: il suo menù, uno per schermata.
  function pressEntry(entry: DiaryEntry) {
    if (!settled || !rowMenu.toggle(entryKey(entry))) return;
    setPieceWeight(entryRule(entry).weight);
    setCopies([]);
  }

  const entryRule = (entry: DiaryEntry) =>
    entryPieceRule(pieceRules[entry.foodId], entry, isRecipeSnapshot(entry.snapshot));

  // Il peso tenuto vale finché dà gli stessi grammi.
  const entrySteps = (entry: DiaryEntry) =>
    amountSteps(entry, entryPieceRule({ kind: 'free', weight: pieceWeight }, entry).weight);

  // "−" e "+" nel menù: si vede subito e si scrive in fila, un tocco dopo l'altro.
  function step(id: string, direction: 'less' | 'more') {
    const entry = shownEntries.current.find((shown) => shown.id === id);
    if (userId === undefined || !settled || entry === undefined) return;
    const amount = entrySteps(entry)[direction];
    if (amount === null) return;
    closeUndo();
    showAmount(id, amount);
    AccessibilityInfo.announceForAccessibility(
      steppedText({ name: entry.foodName, state: entry.foodState }, amount, entry.unit),
    );
    void edits.add({
      write: () => updateEntryQuantity(db, userId, id, amount, new Date()),
      failed: editFailed,
      reread: () => loadRef.current(entry.date),
      settleMs: STEP_REREAD_MS,
    });
  }

  // Dal menù o trascinando: la voce è subito nell'altro pasto, poi si scrive (RF-44).
  function moveTo(id: string, slotId: string) {
    const entry = shownEntries.current.find((shown) => shown.id === id);
    if (userId === undefined || !settled || entry === undefined) return;
    if (entry.mealSlotId === slotId) return;
    const meal = slotName(slotId);
    closeUndo();
    closeMenu();
    showEntries(moveToMeal(shownEntries.current, id, slotId));
    void edits.add({
      write: async () => {
        const outcome = await moveEntry(db, { userId, id, mealSlotId: slotId, now: new Date() });
        if (outcome.kind === 'refused') {
          Alert.alert('Impossibile spostare l’alimento', undoRefusal(outcome.reason));
        } else if (outcome.from !== slotId) {
          const { from } = outcome;
          offerUndo(entry.date, { kind: 'moved', meal, ids: [id], from, to: slotId });
        }
      },
      failed: editFailed,
      reread: () => loadRef.current(entry.date),
    });
  }

  // Una copia in un altro pasto dello stesso giorno. Il menù resta aperto e fermo, con la spunta.
  async function copyTo(entry: DiaryEntry, slot: MealSlot) {
    if (userId === undefined || !settled) return;
    const same = (copy: EntryCopy) => copy.entryId === entry.id && copy.slotId === slot.id;
    closeUndo();
    setCopies((current) => [
      ...current.filter((copy) => !same(copy)),
      { entryId: entry.id, slotId: slot.id, id: null },
    ]);
    let created: string | null = null;
    await edits.add({
      write: async () => {
        const ids = await copyEntries(db, {
          userId,
          ids: [entry.id],
          toDate: entry.date,
          toMealSlotId: slot.id,
          now: new Date(),
        });
        created = ids[0] ?? null;
        if (created === null) {
          Alert.alert(
            'Impossibile copiare l’alimento',
            'L’alimento o il pasto non è più disponibile.',
          );
          return;
        }
        holdMenu();
        successHaptic();
        offerUndo(entry.date, { kind: 'copied', meal: slot.name, ids });
      },
      failed: (error) => {
        console.error('Voce non copiata', error);
        Alert.alert('Impossibile copiare l’alimento', 'Riprova.');
      },
      reread: () => loadRef.current(entry.date),
    });
    const id = created;
    setCopies((current) =>
      id === null
        ? current.filter((copy) => !same(copy))
        : current.map((copy) => (same(copy) ? { ...copy, id } : copy)),
    );
  }

  // Per le protezioni dal doppio tocco: se intanto si è cambiata una voce la prima lettura può
  // essere scartata, e i dati nuovi arrivano con quella della fila.
  async function rereadShown(day: string) {
    await loadRef.current(day);
    await edits.idle();
  }

  // `day` è il giorno per cui le voci sono previste, anche se intanto il titolo è cambiato.
  async function confirm(
    day: string,
    items: readonly PlanItem[],
    change: (owner: string) => Promise<void>,
  ) {
    if (userId === undefined) return;
    await guardConfirm({
      keys: items.map((item) => `${day}:${item.id}`),
      write: async () => {
        closeUndo();
        try {
          await change(userId);
          successHaptic();
          setConfirming(null);
        } catch (error: unknown) {
          console.error('Voce prevista non confermata', error);
          Alert.alert('Conferma non riuscita', 'Riprova.');
        }
      },
      // Anche dopo un errore: la voce può risultare già confermata da un altro telefono.
      reread: () => rereadShown(day),
    });
  }

  function confirmItem(day: string, item: PlanItem, amount?: Amount) {
    return confirm(day, [item], async (owner) => {
      await confirmPlanItem(db, {
        userId: owner,
        date: day,
        item,
        ...(amount ? { amount } : {}),
        now: new Date(),
      });
    });
  }

  // Dalla riga e da "Conferma tutto", senza foglio: solo se il giorno in vista è quello nel titolo.
  // Un menù appena aperto o chiuso sposta le righe: il doppio tocco non registra quella arrivata lì.
  async function confirmShown(item: PlanItem) {
    if (settled && menuSettled()) await confirmItem(date, item);
  }

  async function confirmAll(meal: string, items: readonly PlanItem[]) {
    if (!settled || !menuSettled()) return;
    await confirm(date, items, async (owner) => {
      const ids = await confirmPlanItems(db, { userId: owner, date, items, now: new Date() });
      offerUndo(date, { kind: 'confirmed', meal, ids });
    });
  }

  // Copia dal giorno prima, un pasto o la giornata intera, come voci nuove (RF-44).
  async function copyFromPrevious(slot?: MealSlot) {
    if (userId === undefined || !settled || !menuSettled()) return;
    await guardAdd({
      keys: (slot ? [slot] : slots).map(({ id }) => `${date}:${id}`),
      write: async () => {
        closeUndo();
        try {
          const ids = await copyEntries(db, {
            userId,
            fromDate: addDays(date, -1),
            toDate: date,
            ...(slot ? { mealSlotId: slot.id } : {}),
            now: new Date(),
          });
          if (ids.length > 0) successHaptic();
          offerUndo(
            date,
            slot
              ? { kind: 'copied', meal: slot.name, ids }
              : { kind: 'copiedDay', skipped: skippedPrevious, ids },
          );
        } catch (error: unknown) {
          console.error('Voci non copiate', error);
          Alert.alert('Impossibile copiare gli alimenti', 'Riprova.');
        }
      },
      reread: () => rereadShown(date),
    });
  }

  const openSearch = (slot: MealSlot) =>
    router.push({ pathname: '/cerca', params: { slot: slot.id, date } });
  const openScan = (slot: MealSlot) =>
    router.push({ pathname: '/scansiona', params: { slot: slot.id, date } });

  // "Aggiungi" apre il menù se c'è qualcosa da proporre, altrimenti subito la ricerca.
  function pressAdd(slot: MealSlot, key: string) {
    if (rowMenu.openKey !== key && menus[slot.id] === undefined) {
      if (menuSettled()) openSearch(slot);
      return;
    }
    if (settled && rowMenu.toggle(key)) setHabits(menus[slot.id]?.habits ?? []);
  }

  // Un abituale, con la quantità del menù o del foglio e i valori di adesso. Il menù resta aperto e
  // fermo, per aggiungerne un altro; `day` è il giorno del menù. `sheet` è il foglio che ha
  // confermato: si chiude solo lui, non uno aperto mentre si scriveva.
  async function addHabit(
    day: string,
    slot: MealSlot,
    habit: Habit,
    amount: Amount,
    sheet?: typeof picking,
  ) {
    if (userId === undefined) return;
    await guardAdd({
      keys: [`${day}:${slot.id}:${habit.foodId}`],
      write: async () => {
        closeUndo();
        try {
          const food = await getFood(db, habit.foodId);
          if (food === null) {
            Alert.alert('Impossibile aggiungere l’alimento', 'L’alimento non è più disponibile.');
            return;
          }
          const { quantity, pieces } = amount;
          await addEntry(db, {
            userId,
            date: day,
            mealSlotId: slot.id,
            food,
            quantity,
            pieces,
            now: new Date(),
          });
          holdMenu();
          successHaptic();
          setPicking((current) => (current === sheet ? null : current));
          AccessibilityInfo.announceForAccessibility(
            addedNotice({ kind: 'meal', name: slot.name }, food, amount, food.baseUnit).spoken,
          );
        } catch (error: unknown) {
          console.error('Alimento abituale non aggiunto', error);
          Alert.alert('Impossibile aggiungere l’alimento', 'Riprova.');
        }
      },
      reread: () => rereadShown(day),
    });
  }

  // Gli alimenti di un altro giorno in un pasto: tutti insieme, con "Annulla" (RF-44).
  async function addPastDay(slot: MealSlot, ids: readonly string[]) {
    if (userId === undefined || !settled) return;
    let added = false;
    await guardAdd({
      keys: [`${date}:${slot.id}`],
      write: async () => {
        closeUndo();
        try {
          const copied = await copyEntries(db, { userId, ids, toDate: date, now: new Date() });
          added = copied.length > 0;
          if (!added) {
            Alert.alert(
              'Impossibile copiare gli alimenti',
              'Gli alimenti di quel giorno sono cambiati. Riprova.',
            );
            return;
          }
          successHaptic();
          offerUndo(date, { kind: 'added', meal: slot.name, ids: copied });
        } catch (error: unknown) {
          console.error('Alimenti di un altro giorno non copiati', error);
          Alert.alert('Impossibile copiare gli alimenti', 'Riprova.');
        }
      },
      // Il menù si chiude insieme alle righe nuove, in un movimento solo.
      reread: async () => {
        await loadRef.current(date);
        if (added) closeMenu();
        await edits.idle();
      },
    });
  }

  // Tutto o niente. Se la scrittura fallisce l'avviso resta, per riprovare; se non si può più
  // annullare si dice perché e la giornata riletta mostra com'è davvero.
  async function undoLast() {
    if (userId === undefined || undoable === null || undoing.current) return;
    undoing.current = true;
    try {
      const outcome = await undoEntries(db, { userId, undo: undoable.undo, now: new Date() });
      closeUndo();
      if (outcome === 'done') {
        AccessibilityInfo.announceForAccessibility('Modifica annullata');
      } else {
        Alert.alert('Impossibile annullare la modifica', undoRefusal(outcome));
      }
    } catch (error: unknown) {
      console.error('Modifica non annullata', error);
      // Fuori da Oggi no: al ritorno sarebbe un "Annulla" vecchio.
      if (focused.current) reopenUndo(undoable);
      Alert.alert('Impossibile annullare la modifica', 'Riprova.');
      return;
    } finally {
      undoing.current = false;
    }
    await loadRef.current(undoable.day);
  }

  // Salva le voci del pasto come pasto salvato; il foglio resta aperto se non riesce.
  async function saveAsMeal() {
    if (userId === undefined || savingMeal === null || savingNow.current) return;
    const name = savingMeal.name.trim();
    if (name === '') return;
    savingNow.current = true;
    closeUndo();
    try {
      const id = await saveMealFromDiary(db, {
        userId,
        name,
        date: savingMeal.day,
        mealSlotId: savingMeal.slot.id,
        now: new Date(),
      });
      if (id === null) {
        Alert.alert('Impossibile salvare il pasto', 'Il pasto non contiene alimenti.');
      } else {
        AccessibilityInfo.announceForAccessibility(`Pasto salvato: ${name}`);
      }
      setSavingMeal(null);
      checkAchievements([date, toLocalDate(new Date())]);
    } catch (error: unknown) {
      console.error('Pasto non salvato', error);
      Alert.alert('Impossibile salvare il pasto', 'Riprova.');
    } finally {
      savingNow.current = false;
    }
  }

  // Aggiunge o annulla acqua; la lettura dopo un errore mostra com'è davvero il giorno.
  async function drink(change: (owner: string) => Promise<unknown>) {
    if (userId === undefined || !settled || drinking.current) return;
    drinking.current = true;
    closeUndo();
    try {
      await change(userId);
    } catch (error: unknown) {
      console.error('Acqua non salvata', error);
      Alert.alert('Impossibile aggiornare l’acqua', 'Riprova.');
    } finally {
      drinking.current = false;
    }
    await loadRef.current(date);
  }

  /**
   * Segna una dose, o tutte senza `doseId`; `change` restituisce le spunte che «Annulla» può
   * togliere.
   */
  async function mark(
    change: (owner: string) => Promise<readonly string[]>,
    doseId?: string,
  ): Promise<void> {
    if (userId === undefined || !settled) return;
    await guardTaking({
      keys: [doseId === undefined ? 'integratori' : `integratori:${doseId}`],
      write: async () => {
        closeUndo();
        try {
          const ids = await change(userId);
          setJustTaken(ids.length > 0 ? { day: date, ids } : null);
        } catch (error: unknown) {
          console.error('Integratori non salvati', error);
          Alert.alert('Impossibile segnare gli integratori', 'Riprova.');
        }
      },
      reread: () => rereadShown(date),
    });
    takenButton.changed();
  }

  function takeEverything() {
    if (!takenButton.settled()) return;
    void mark((owner) => takeAll(db, owner, date, new Date()));
  }

  function undoTaken() {
    if (!takenButton.settled()) return;
    void mark(async (owner) => {
      await undoTakeAll(db, owner, justTaken?.ids ?? [], new Date());
      return [];
    });
  }

  const previousDate = addDays(shownDate, -1);
  const previousName =
    shownDate === today ? 'ieri' : previousDate === today ? 'oggi' : dayLabel(previousDate);

  async function chooseDayType(id: string) {
    if (userId === undefined || !settled || id === dayTypeId) return;
    closeUndo();
    setDayTypeId(id);
    try {
      await setDayType(db, userId, date, id, new Date());
    } catch (error: unknown) {
      console.error('Tipo di giornata non salvato', error);
      Alert.alert('Impossibile cambiare il tipo di giornata', 'Riprova.');
    }
    await loadRef.current();
  }

  // Con un tipo solo il suo nome non dice niente: né nell'invito al Piano né nell'immagine.
  const dayTypeName =
    dayTypes.length > 1 ? dayTypes.find((type) => type.id === dayTypeId)?.name : undefined;

  // Anche delle voci previste: si possono confermare a pezzi.
  const { rules: pieceRules, remember: rememberPiece } = usePieceRules(
    [...entries, ...pending, ...(picking ? [picking.habit] : [])].map((item) => item.foodId),
  );
  const dayImage = buildDayImage({
    date: shownDate,
    dayTypeName,
    target,
    slots,
    entries,
    waterMl: water.ml,
    waterTarget: water.target,
  });
  const heading = dayHeading(date, today);

  // Il giorno in vista dev'essere già caricato: altrimenti l'immagine ritrarrebbe quello prima.
  async function shareDay() {
    if (sharing.current || !dayImage.canShare || !settled) return;
    sharing.current = true;
    setIsSharing(true);
    const shared = date;
    try {
      await shareDayImage(imageRef, shared, () => shared === dayRef.current);
    } catch (error: unknown) {
      console.error('Giornata non condivisa', error);
      Alert.alert(
        'Impossibile condividere la giornata',
        "Riprova.",
      );
    } finally {
      sharing.current = false;
      setIsSharing(false);
    }
  }
  const hidden = editing !== null || confirming !== null || picking !== null || calendarOpen;
  const drag = useEntryDrag({
    list,
    day: date,
    entries,
    canLift: () => settled && !hidden && savingMeal === null,
    onLift: closeMenu,
    onDrop: moveTo,
  });
  const lifted = entries.find((entry) => entry.id === drag.lifted);
  const entryRow = (entry: DiaryEntry, menu: 'open' | 'closed' = 'closed') => (
    <DiaryRow
      name={entry.foodName}
      state={entry.foodState}
      amount={entry}
      unit={entry.unit}
      kcal={entryAmount(entry.snapshot, 'energy_kcal', entry.quantity)}
      macro={entryAmount(entry.snapshot, column.code, entry.quantity)}
      onPress={() => pressEntry(entry)}
      menu={menu}
    />
  );
  const waitingRestore = restoring && slots.length === 0;
  // Prima della prima lettura e dopo un errore non c'è una giornata da mostrare: solo
  // l'intestazione, senza zeri né "Nessun target".
  const showsDay = view === 'data' || view === 'previous';
  const restoreStopped = restoreFailed && loadedDate === undefined;

  function retryDay() {
    if (restoreStopped) setRestoreAttempt((attempt) => attempt + 1);
    else void retry(() => loadRef.current());
  }

  return (
    // I tocchi nei fogli risalgono fin qui anche se stanno in un Modal: non chiudono il menù sotto.
    <View style={styles.screen} {...(hidden || savingMeal !== null ? null : rowMenu.outside)}>
      <View
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={hidden}
      >
        <ScreenHeader
          title={heading.title}
          subtitle={heading.subtitle}
          scrolled={scrolled}
          onPressTitle={{
            hint: 'Apre il calendario',
            expanded: calendarOpen,
            onPress: openCalendar,
            testID: 'apri-calendario',
          }}
          actions={
            <>
              <PressableScale
                onPress={() => setDate(addDays(date, -1))}
                accessibilityLabel="Giorno precedente"
                style={styles.iconButton}
              >
                <Icon name="chevronLeft" color="text" />
              </PressableScale>
              <PressableScale
                onPress={() => setDate(addDays(date, 1))}
                accessibilityLabel="Giorno successivo"
                style={styles.iconButton}
              >
                <Icon name="chevronRight" color="text" />
              </PressableScale>
              <PressableScale
                onPress={() => void shareDay()}
                disabled={!dayImage.canShare || isSharing}
                accessibilityLabel="Condividi la giornata"
                style={styles.iconButton}
                testID="condividi-giornata"
              >
                <Icon name="share" color="text" />
              </PressableScale>
            </>
          }
          note={
            date === today ? undefined : (
              <PressableScale
                onPress={() => setDate(today)}
                // 44 in tutto senza alzare la riga, che cambiando giorno salterebbe.
                hitSlop={{ top: space.m, bottom: space.s }}
                testID="torna-a-oggi"
                style={styles.todayButton}
              >
                <TaraText variant="caption" style={styles.todayText}>
                  Torna a oggi
                </TaraText>
              </PressableScale>
            )
          }
          aside={
            showsDay && dayTypes.length > 1 ? (
              <Segmented
                compact
                label="Tipo di giornata"
                options={dayTypes.map((type) => ({ key: type.id, label: type.name }))}
                selectedKey={dayTypeId}
                onSelect={(id) => void chooseDayType(id)}
              />
            ) : undefined
          }
        />
      </View>
      <Animated.ScrollView
        ref={list}
        onLayout={drag.onLayout}
        onContentSizeChange={drag.onContentSizeChange}
        testID="diario"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: space.xxxl + rowMenu.bottomSpace },
        ]}
        onScroll={(event) => {
          setScrolled(event.nativeEvent.contentOffset.y > 0);
          menuScroll(event);
        }}
        scrollEventThrottle={16}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={hidden}
      >
        {waitingRestore ? (
          <View style={styles.restoring} accessibilityLiveRegion="polite" testID="recupero-dati">
            {/* Attesa di durata ignota: tratteggio che scorre e la fase in parole (design.md). */}
            <ProgressTrack fraction={null} accessibilityLabel="Recupero dei dati in corso…" />
            <TaraText variant="caption" color="textSecondary">
              Recupero dei dati in corso…
            </TaraText>
          </View>
        ) : !showsDay ? (
          <ReadNotice
            view={restoreStopped ? 'error' : view}
            waiting="Caricamento della giornata in corso…"
            error="Impossibile caricare la giornata."
            onRetry={retryDay}
          />
        ) : (
          <DayGoals
            totals={totals(entries)}
            planned={totals(pending)}
            target={target}
            dayTypeName={dayTypeName}
            averageKg={averageKg}
            day={loadedDate}
            display={appearance.goals}
            onSetTargets={() => router.navigate('/piano')}
          >
            {isShown(appearance.hidden, 'water') || supplementsOfDay.visible ? (
              <View style={styles.dayRows}>
                {isShown(appearance.hidden, 'water') ? (
                  <WaterRow
                    display={appearance.goals}
                    ml={water.ml}
                    target={water.target}
                    increments={water.increments}
                    lastAdded={water.last}
                    day={loadedDate}
                    onAdd={(ml) => void drink((owner) => addWater(db, owner, date, ml, new Date()))}
                    onUndo={() => void drink((owner) => undoLastWater(db, owner, date, new Date()))}
                  />
                ) : null}
                {supplementsOfDay.visible ? (
                  <SupplementsRow
                    divided={isShown(appearance.hidden, 'water')}
                    groups={supplementsOfDay.groups}
                    future={shownDate > today}
                    canUndo={justTaken?.day === shownDate}
                    onTakeAll={takeEverything}
                    onUndo={undoTaken}
                    onToggle={(dose) =>
                      void mark(async (owner) => {
                        await setIntake(db, owner, date, dose, nextStatus(dose.status), new Date());
                        return [];
                      }, dose.doseId)
                    }
                    onManage={() => router.push('/integratori')}
                  />
                ) : null}
              </View>
            ) : null}
          </DayGoals>
        )}

        {/* Con voci previste dal piano la copia registrerebbe il pasto due volte. */}
        {showsDay && entries.length === 0 && previous.length > 0 && pending.length === 0 ? (
          <PressableScale
            onPress={() => void copyFromPrevious()}
            style={[styles.copyDay, { borderColor: colors.borderStrong }]}
          >
            <TaraText variant="bodyStrong">Copia la giornata di {previousName}</TaraText>
          </PressableScale>
        ) : null}

        {/* Al cambio di giorno il blocco si sostituisce di netto; nello stesso giorno le voci
            si muovono, e il blocco con loro se sopra sparisce "Copia la giornata". Con
            collapsable={false} resta nell'albero nativo: è lui a dire a Reanimated di saltare
            le uscite. */}
        {showsDay ? (
          <LayoutAnimationConfig key={loadedDate} skipEntering skipExiting>
            <Animated.View layout={mealsLayout} collapsable={false} style={styles.meals}>
              {slots.map((slot) => {
                const own = entries.filter((entry) => entry.mealSlotId === slot.id);
                const sum = totals(own);
                const ownPending = pending.filter((item) => item.mealSlotId === slot.id);
                const status = mealPlanStatus(
                  plan.filter((item) => item.mealSlotId === slot.id).map((item) => item.id),
                  own.map((entry) => entry.planItemId),
                  // Anche quelle spostate in un altro pasto.
                  entries.map((entry) => entry.planItemId),
                );
                const openKey = `${shownDate}:${slot.id}`;
                const menuOpen = rowMenu.openKey === openKey;
                return (
                  <MealSection
                    key={slot.id}
                    name={slot.name}
                    kcal={sum.energy_kcal}
                    macro={sum[column.code]}
                    progress={status.progress}
                    collapsed={status.complete && !opened.has(openKey)}
                    onToggle={
                      status.complete
                        ? () =>
                            setOpened((current) => {
                              const next = new Set(current);
                              if (next.has(openKey)) next.delete(openKey);
                              else next.add(openKey);
                              return next;
                            })
                        : undefined
                    }
                    onConfirmAll={() => void confirmAll(slot.name, ownPending)}
                    copy={
                      own.length === 0 &&
                      ownPending.length === 0 &&
                      previous.some((entry) => entry.mealSlotId === slot.id)
                        ? {
                            label: `Copia da ${previousName}`,
                            onPress: () => void copyFromPrevious(slot),
                          }
                        : undefined
                    }
                    planned={ownPending.map((item) => ({
                      key: item.id,
                      name: item.foodName,
                      amount: item,
                      unit: item.unit,
                      kcal: entryAmount(item.snapshot, 'energy_kcal', item.quantity),
                      macro: entryAmount(item.snapshot, column.code, item.quantity),
                      onConfirm: () => void confirmShown(item),
                      onEdit: () => setConfirming({ item, day: shownDate }),
                    }))}
                    onSave={
                      own.length > 0
                        ? () =>
                            setSavingMeal({
                              slot,
                              name: defaultSavedMealName(slot.name, shownDate),
                              day: shownDate,
                            })
                        : undefined
                    }
                    onAdd={
                      archivedIds.has(slot.id) ? undefined : () => pressAdd(slot, openKey)
                    }
                    addMenu={
                      menuOpen ? 'open' : menus[slot.id] === undefined ? undefined : 'closed'
                    }
                    still={rowMenu.still}
                    menu={
                      menuOpen ? (
                        <AddMenu
                          menu={rowMenu}
                          mealName={slot.name}
                          today={today}
                          habits={habits}
                          added={(foodId) =>
                            own.findLast((entry) => entry.foodId === foodId) ?? null
                          }
                          days={menus[slot.id]?.days ?? []}
                          typeName={(id) =>
                            dayTypes.length > 1
                              ? dayTypes.find((type) => type.id === id)?.name
                              : undefined
                          }
                          onAdd={(habit) => {
                            if (settled) void addHabit(date, slot, habit, habit);
                          }}
                          onPick={(habit) => setPicking({ habit, slot, day: shownDate })}
                          onDay={(day) =>
                            void addPastDay(
                              slot,
                              day.entries.map((entry) => entry.id),
                            )
                          }
                          onSearch={() => openSearch(slot)}
                          onScan={() => openScan(slot)}
                        />
                      ) : null
                    }
                    backdrop={
                      archivedIds.has(slot.id) ? undefined : <DropTarget drag={drag} id={slot.id} />
                    }
                    entries={own.map((entry) => {
                      const menuOpened = rowMenu.openKey === entryKey(entry);
                      return {
                        key: entry.id,
                        row: (
                          <DragRow drag={drag} id={entry.id}>
                            {entryRow(entry, menuOpened ? 'open' : 'closed')}
                          </DragRow>
                        ),
                        menu: menuOpened ? (
                          <EntryMenu
                            menu={rowMenu}
                            amount={entry}
                            unit={entry.unit}
                            steps={entrySteps(entry)}
                            meals={slots.filter(
                              ({ id }) => id !== slot.id && !archivedIds.has(id),
                            )}
                            copied={copiedInto(copies, entry.id, entries)}
                            onStep={(direction) => step(entry.id, direction)}
                            onEdit={() => setEditing(entry)}
                            onMove={(meal) => moveTo(entry.id, meal.id)}
                            onCopy={(meal) => void copyTo(entry, meal)}
                            onRemove={() => void remove(entry)}
                          />
                        ) : undefined,
                      };
                    })}
                  />
                );
              })}
            </Animated.View>
          </LayoutAnimationConfig>
        ) : null}
      </Animated.ScrollView>

      <AchievementNotice
        milestones={milestones}
        hidden={hidden || savingMeal !== null}
        onOpen={() => {
          closeAchievement();
          router.push('/traguardi');
        }}
        onClose={closeAchievement}
      />
      <UndoNotice
        notice={undoable}
        hidden={hidden || savingMeal !== null}
        onUndo={() => void undoLast()}
      />
      <DragLayer drag={drag}>{lifted ? entryRow(lifted) : null}</DragLayer>

      {/* L'immagine da condividere: montata ma fuori schermo e nascosta a chi legge lo schermo. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.offscreen}
      >
        <DayImage ref={imageRef} content={dayImage} />
      </View>

      {/* Nel Modal il foglio copre anche ricerca e tab, che stanno fuori dalla schermata. */}
      <Modal
        visible={calendarOpen}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setCalendarOpen(false)}
      >
        {calendarOpen ? (
          <CalendarSheet
            selected={date}
            today={today}
            loadMonth={loadMonth}
            onSelect={(chosen) => {
              setCalendarOpen(false);
              setDate(chosen);
            }}
            onClose={() => setCalendarOpen(false)}
          />
        ) : null}
      </Modal>

      <Modal
        visible={editing !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setEditing(null)}
      >
        {editing ? (
          <GramSheet
            visible
            food={{
              name: editing.foodName,
              state: editing.foodState,
              per100: Object.fromEntries(
                Object.entries(editing.snapshot).map(([code, value]) => [code, value.amount]),
              ),
              recipeWeightG: isRecipeSnapshot(editing.snapshot) ? null : undefined,
            }}
            mealName={slotName(editing.mealSlotId)}
            start={editing}
            piece={entryPieceRule(
              pieceRules[editing.foodId],
              editing,
              isRecipeSnapshot(editing.snapshot),
            )}
            onPieceWeight={(...weights) => rememberPiece(editing.foodId, ...weights)}
            unit={editing.unit}
            confirmVerb="Salva"
            onConfirm={(amount, weight) => void saveQuantity(editing, amount, weight)}
            onDelete={() => void remove(editing)}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Modal>

      <Modal
        visible={confirming !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setConfirming(null)}
      >
        {confirming ? (
          <GramSheet
            visible
            food={{
              name: confirming.item.foodName,
              state: confirming.item.foodState,
              per100: Object.fromEntries(
                Object.entries(confirming.item.snapshot).map(([code, value]) => [
                  code,
                  value.amount,
                ]),
              ),
              recipeWeightG: isRecipeSnapshot(confirming.item.snapshot) ? null : undefined,
            }}
            mealName={slotName(confirming.item.mealSlotId)}
            start={confirming.item}
            piece={entryPieceRule(
              pieceRules[confirming.item.foodId],
              confirming.item,
              isRecipeSnapshot(confirming.item.snapshot),
            )}
            onPieceWeight={(...weights) => rememberPiece(confirming.item.foodId, ...weights)}
            unit={confirming.item.unit}
            confirmVerb="Conferma"
            onConfirm={(amount) => void confirmItem(confirming.day, confirming.item, amount)}
            onClose={() => setConfirming(null)}
          />
        ) : null}
      </Modal>

      <Modal
        visible={picking !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setPicking(null)}
      >
        {picking ? (
          <GramSheet
            visible
            food={{
              name: picking.habit.foodName,
              state: picking.habit.foodState,
              per100: picking.habit.per100,
              recipeWeightG: picking.habit.recipeWeightG,
            }}
            mealName={picking.slot.name}
            last={picking.habit}
            piece={pieceRules[picking.habit.foodId] ?? picking.habit.piece}
            openInPieces={picking.habit.pieces !== null}
            onPieceWeight={(...weights) => rememberPiece(picking.habit.foodId, ...weights)}
            shortcuts={
              picking.habit.recipeWeightG === undefined
                ? undefined
                : recipeShortcuts({
                    totalWeightG: picking.habit.recipeWeightG,
                    servingG: picking.habit.piece?.weight?.grams ?? null,
                  })
            }
            unit={picking.habit.unit}
            confirmVerb="Aggiungi"
            onConfirm={(amount) =>
              void addHabit(picking.day, picking.slot, picking.habit, amount, picking)
            }
            onClose={() => setPicking(null)}
          />
        ) : null}
      </Modal>

      <Modal
        visible={savingMeal !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setSavingMeal(null)}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.dialog}>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
            onPress={() => setSavingMeal(null)}
            accessible={false}
            importantForAccessibility="no"
          />
          {savingMeal ? (
            <View
              accessibilityViewIsModal
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.borderStrong },
              ]}
            >
              <TaraText variant="section" accessibilityRole="header">
                Crea pasto salvato
              </TaraText>
              <TextField
                label="Nome del pasto salvato"
                value={savingMeal.name}
                onChangeText={(name) => setSavingMeal({ ...savingMeal, name })}
                autoCapitalize="sentences"
                autoFocus
                selectTextOnFocus
                testID="campo-nome-pasto"
              />
              <Button
                label="Salva"
                accessibilityLabel="Salva il pasto"
                disabled={savingMeal.name.trim() === ''}
                onPress={() => void saveAsMeal()}
                testID="salva-nome-pasto"
              />
              <Button
                label="Annulla"
                kind="quiet"
                onPress={() => setSavingMeal(null)}
                testID="annulla-nome-pasto"
              />
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  offscreen: { position: 'absolute', left: -10000, top: 0 },
  dayRows: { gap: space.m },
  content: {
    paddingHorizontal: space.l,
    paddingTop: space.xs,
    gap: space.m,
  },
  // Tra un pasto e l'altro poco spazio, come nelle tavole: i pasti vuoti sono una riga.
  meals: { gap: space.m },
  iconButton: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayButton: { minHeight: space.xxl, paddingHorizontal: space.xs, justifyContent: 'center' },
  todayText: { textDecorationLine: 'underline' },
  restoring: { gap: space.s, paddingVertical: space.xxl },
  copyDay: {
    minHeight: touch.min,
    borderRadius: radius.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialog: { flex: 1, justifyContent: 'center', padding: space.l },
  dialogCard: { borderRadius: radius.field, borderWidth: 1, padding: space.l, gap: space.m },
});
