import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { AchievementNotice } from '@/components/AchievementNotice';
import { ProfileAvatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { CalendarSheet } from '@/components/CalendarSheet';
import { DayGoals } from '@/components/DayGoals';
import { DayImage, type DayImageHandle } from '@/components/DayImage';
import { DiaryRow } from '@/components/DiaryRow';
import { GramSheet } from '@/components/GramSheet';
import { Icon } from '@/components/Icon';
import { MealSection } from '@/components/MealSection';
import { PressableScale } from '@/components/PressableScale';
import { ProgressTrack } from '@/components/ProgressTrack';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Segmented } from '@/components/Segmented';
import { shareDayImage } from '@/components/shareDayImage';
import { TaraText } from '@/components/TaraText';
import { TextField } from '@/components/TextField';
import { useAchievementNotice } from '@/components/useAchievementNotice';
import { usePieceRules } from '@/components/usePieceRules';
import { WaterRow } from '@/components/WaterRow';
import { monthSummary } from '@/data/calendarStore';
import { useDatabase } from '@/data/DatabaseProvider';
import {
  type DiaryEntry,
  deleteEntry,
  archivedSlotsWithEntries,
  ensureMealSlots,
  entriesForDay,
  type MealSlot,
  updateEntryQuantity,
} from '@/data/diaryStore';
import { useFirstAccess } from '@/data/FirstAccessProvider';
import { planFoods } from '@/data/planFoodsStore';
import { confirmPlanItem, pendingPlan, type PlanItem, planFor } from '@/data/planStore';
import { copyEntries } from '@/data/quickStore';
import { saveMealFromDiary } from '@/data/savedMealsStore';
import { useSession } from '@/data/SessionProvider';
import { useSync } from '@/data/SyncProvider';
import { initialPullDone, restoreThenDefaults } from '@/data/syncRestore';
import {
  type DayTarget,
  type DayType,
  dayTypeFor,
  ensureDayTypes,
  keepDayType,
  setDayType,
  targetOn,
} from '@/data/targetsStore';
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
  toLocalDate,
  totals,
} from '@/domain/diary';
import { isShown } from '@/domain/appearance';
import { buildDayImage } from '@/domain/dayImage';
import { type Amount, entryPieceRule } from '@/domain/pieces';
import { movingAverage } from '@/domain/weight';
import { avatarSize, radius, space, touch } from '@/theme/layout';
import { useAppearance, useFoodColumn } from '@/theme/AppearanceProvider';
import { useTheme } from '@/theme/useTheme';

/**
 * Oggi (RF-40, RF-45, RF-48, RF-50, RF-51, RF-60, RF-130), come in docs/design.md:
 * intestazione con il giorno, che apre il calendario, le frecce, il profilo e il tipo di
 * giornata; la scheda degli obiettivi con l'acqua in fondo; i pasti con le voci registrate e
 * quelle previste dal piano. Un tocco su una voce la modifica o la elimina.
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
  // Un traguardo raggiunto con il gesto appena fatto (RF-163), detto una volta sola.
  const {
    milestones,
    check: checkAchievements,
    dismiss: closeAchievement,
  } = useAchievementNotice(userId, appearance.achievements);
  const [today, setToday] = useState(() => toLocalDate(new Date()));
  const [date, setDate] = useState(today);
  const [slots, setSlots] = useState<MealSlot[]>([]);
  // Pasti archiviati con voci quel giorno: si modificano, ma non si aggiunge (RF-40).
  const [archivedIds, setArchivedIds] = useState<ReadonlySet<string>>(new Set());
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  // Il giorno dei dati in vista: cambia insieme a loro, e le barre saltano senza passaggio.
  const [loadedDate, setLoadedDate] = useState<string | undefined>(undefined);
  // Il contenuto è scorso sotto l'intestazione: la linea sottile la separa.
  const [scrolled, setScrolled] = useState(false);
  // Le voci del giorno prima, per "Copia da ieri" (RF-44).
  const [previous, setPrevious] = useState<DiaryEntry[]>([]);
  const [skippedPrevious, setSkippedPrevious] = useState(0);
  const [editing, setEditing] = useState<DiaryEntry | null>(null);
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
  // Media mobile del peso alla data mostrata, per le proteine in g/kg (RF-57).
  const [averageKg, setAverageKg] = useState<number | null>(null);
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const [pending, setPending] = useState<PlanItem[]>([]);
  // Pasti completi riaperti a mano; gli altri completi restano chiusi in una riga.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<PlanItem | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // "Salva come pasto": il pasto da salvare e il nome che si sta scrivendo (RF-30).
  const [savingMeal, setSavingMeal] = useState<{ slot: MealSlot; name: string } | null>(null);
  // Primo avvio per l'utente su questo telefono: si aspetta il ripristino dal server.
  const [restoring, setRestoring] = useState(false);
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
  // Una conferma alla volta: un doppio tocco su "Conferma" non registra due voci.
  const confirmingNow = useRef(false);
  // Una copia alla volta: un doppio tocco non copia due volte.
  const copying = useRef(false);
  // Un'acqua alla volta: due tocchi veloci non aggiungono due volte.
  const drinking = useRef(false);

  // Dopo mezzanotte, con l'app rimasta aperta, "oggi" va avanti: chi guardava oggi passa
  // al giorno nuovo, chi guardava un altro giorno resta lì.
  const refreshToday = useCallback(() => {
    const now = toLocalDate(new Date());
    setToday((previous) => {
      if (previous !== now) setDate((shown) => (shown === previous ? now : shown));
      return now;
    });
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshToday();
    });
    return () => subscription.remove();
  }, [refreshToday]);

  const load = useCallback(async () => {
    if (userId === undefined) return;
    // Solo l'ultima lettura conta: con le frecce toccate in fretta una lettura più lenta,
    // arrivata dopo, mostrerebbe le voci di un altro giorno.
    const request = ++latest.current;
    try {
      const [activeSlots, archivedSlots, dayEntries, types, previousEntries, foods] =
        await Promise.all([
          ensureMealSlots(db, userId, new Date()),
          archivedSlotsWithEntries(db, userId, date),
          entriesForDay(db, userId, date),
          ensureDayTypes(db, userId, new Date()),
          entriesForDay(db, userId, addDays(date, -1)),
          planFoods(db, userId),
        ]);
      // Un giorno con voci fissa il suo tipo: cambiare i tipi dopo non riscrive il passato.
      if (dayEntries.length > 0) await keepDayType(db, userId, date, new Date());
      const typeId = await dayTypeFor(db, userId, date);
      const dayTarget = typeId ? await targetOn(db, userId, typeId, date) : undefined;
      const [dayWater, dayLast, dayWaterTarget, steps, dayWeights] = await Promise.all([
        waterOn(db, userId, date),
        lastWater(db, userId, date),
        typeId ? waterTarget(db, userId, typeId) : null,
        waterIncrements(db, userId),
        weights(db, userId, addDays(date, -6), date),
      ]);
      // Il piano vale da oggi in avanti, come i target: un giorno passato non ha voci
      // previste, e cambiare il piano oggi non riapre i pasti di ieri. Con "Alimenti nel piano"
      // spento il giorno è come senza piano: le voci già confermate restano voci normali.
      const planned = foods.enabled && typeId !== undefined && date >= toLocalDate(new Date());
      const dayPlan = planned ? await planFor(db, userId, typeId) : [];
      const dayPending = planned ? await pendingPlan(db, userId, date, typeId) : [];
      // Guarda i dati, non lo schermo: vale anche se intanto si è passati a un altro giorno.
      checkAchievements([date, toLocalDate(new Date())]);
      if (request !== latest.current) return;
      // I pasti archiviati compaiono solo nei giorni in cui hanno voci, dopo gli attivi.
      setSlots([...activeSlots, ...archivedSlots]);
      setArchivedIds(new Set(archivedSlots.map((slot) => slot.id)));
      setEntries(dayEntries);
      setLoadedDate(date);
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
      setPlan(dayPlan);
      setPending(dayPending);
    } catch (error: unknown) {
      console.error('Diario non letto', error);
    }
  }, [db, userId, date, checkAchievements]);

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
      try {
        if (await initialPullDone(db, userId)) {
          // Il primo pull può essere finito tra l'accesso e qui.
          if (active && focused.current) checkFirstAccess();
          return;
        }
        if (active) setRestoring(true);
        const outcome = await restoreThenDefaults(db, userId, syncNow, undefined, {
          isCurrent: () => active,
          reload: () => loadRef.current(),
        });
        // Senza rete niente questionario: i target potrebbero essere sul server.
        if (active && focused.current && outcome === 'restored') checkFirstAccess();
      } catch (error: unknown) {
        console.error('Ripristino non riuscito', error);
      }
      if (!active) return;
      setRestoring(false);
      await loadRef.current();
    })();
    return () => {
      active = false;
    };
  }, [db, userId, syncNow, checkFirstAccess]);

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
      return () => {
        focused.current = false;
      };
    }, []),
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

  // Il foglio si chiude solo a scrittura riuscita; se non riesce lo dice e resta aperto.
  async function write(change: (owner: string) => Promise<void>) {
    if (userId === undefined) return;
    try {
      await change(userId);
    } catch (error: unknown) {
      console.error('Diario non salvato', error);
      Alert.alert('Modifica non salvata', 'Il telefono non è riuscito a salvarla. Riprova.');
      return;
    }
    setEditing(null);
    await load();
  }

  function saveQuantity(entry: DiaryEntry, amount: Amount) {
    return write((owner) => updateEntryQuantity(db, owner, entry.id, amount, new Date()));
  }

  function remove(entry: DiaryEntry) {
    return write((owner) => deleteEntry(db, owner, entry.id, new Date()));
  }

  async function confirm(items: readonly PlanItem[], amount?: Amount) {
    if (userId === undefined || confirmingNow.current) return;
    confirmingNow.current = true;
    try {
      for (const item of items) {
        await confirmPlanItem(db, {
          userId,
          date,
          item,
          ...(amount ? { amount } : {}),
          now: new Date(),
        });
      }
      setConfirming(null);
    } catch (error: unknown) {
      console.error('Voce prevista non confermata', error);
      Alert.alert('Voce non salvata', 'Il telefono non è riuscito a salvarla. Riprova.');
    } finally {
      confirmingNow.current = false;
      // Anche dopo un errore: le voci già salvate non devono restare previste.
      await load();
    }
  }

  // Copia dal giorno prima, un pasto o la giornata intera, come voci nuove (RF-44).
  async function copyFromPrevious(mealSlotId?: string) {
    if (userId === undefined || copying.current) return;
    copying.current = true;
    try {
      await copyEntries(db, {
        userId,
        fromDate: addDays(date, -1),
        toDate: date,
        ...(mealSlotId ? { mealSlotId } : {}),
        now: new Date(),
      });
    } catch (error: unknown) {
      console.error('Voci non copiate', error);
      Alert.alert('Voci non copiate', 'Il telefono non è riuscito a copiarle. Riprova.');
    } finally {
      copying.current = false;
    }
    if (!mealSlotId && skippedPrevious > 0) {
      Alert.alert(
        'Alcune voci non copiate',
        `${skippedPrevious} ${skippedPrevious === 1 ? 'voce' : 'voci'} di pasti archiviati non ${skippedPrevious === 1 ? 'copiata' : 'copiate'}.`,
      );
    }
    await load();
  }

  // Salva le voci del pasto come pasto salvato; il foglio resta aperto se non riesce.
  async function saveAsMeal() {
    if (userId === undefined || savingMeal === null || savingNow.current) return;
    const name = savingMeal.name.trim();
    if (name === '') return;
    savingNow.current = true;
    try {
      const id = await saveMealFromDiary(db, {
        userId,
        name,
        date,
        mealSlotId: savingMeal.slot.id,
        now: new Date(),
      });
      if (id === null) {
        Alert.alert('Pasto non salvato', 'Il pasto non ha voci da salvare.');
      } else {
        AccessibilityInfo.announceForAccessibility(`Pasto salvato: ${name}`);
      }
      setSavingMeal(null);
      checkAchievements([date, toLocalDate(new Date())]);
    } catch (error: unknown) {
      console.error('Pasto non salvato', error);
      Alert.alert('Pasto non salvato', 'Il telefono non è riuscito a salvarlo. Riprova.');
    } finally {
      savingNow.current = false;
    }
  }

  // Aggiunge o annulla acqua; la lettura dopo un errore mostra com'è davvero il giorno.
  async function drink(change: (owner: string) => Promise<unknown>) {
    if (userId === undefined || drinking.current) return;
    drinking.current = true;
    try {
      await change(userId);
    } catch (error: unknown) {
      console.error('Acqua non salvata', error);
      Alert.alert('Acqua non salvata', 'Il telefono non è riuscito a salvarla. Riprova.');
    } finally {
      drinking.current = false;
    }
    await load();
  }

  const previousName =
    date === today ? 'ieri' : addDays(date, -1) === today ? 'oggi' : dayLabel(addDays(date, -1));

  async function chooseDayType(id: string) {
    if (userId === undefined || id === dayTypeId) return;
    setDayTypeId(id);
    try {
      await setDayType(db, userId, date, id, new Date());
    } catch (error: unknown) {
      console.error('Tipo di giornata non salvato', error);
      Alert.alert('Modifica non salvata', 'Il telefono non è riuscito a salvarla. Riprova.');
    }
    await load();
  }

  // Con un tipo solo il suo nome non dice niente: né nell'invito al Piano né nell'immagine.
  const dayTypeName =
    dayTypes.length > 1 ? dayTypes.find((type) => type.id === dayTypeId)?.name : undefined;

  // Anche delle voci previste: si possono confermare a pezzi.
  const { rules: pieceRules, remember: rememberPiece } = usePieceRules(
    [...entries, ...pending].map((item) => item.foodId),
  );
  const editingSlot = editing ? slots.find((slot) => slot.id === editing.mealSlotId) : undefined;
  const dayImage = buildDayImage({
    date: loadedDate ?? date,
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
    if (sharing.current || !dayImage.canShare || loadedDate !== date) return;
    sharing.current = true;
    setIsSharing(true);
    const shared = date;
    try {
      await shareDayImage(imageRef, shared, () => shared === dayRef.current);
    } catch (error: unknown) {
      console.error('Giornata non condivisa', error);
      Alert.alert(
        'Giornata non condivisa',
        "Il telefono non è riuscito a creare l'immagine. Riprova.",
      );
    } finally {
      sharing.current = false;
      setIsSharing(false);
    }
  }
  const hidden = editing !== null || confirming !== null || calendarOpen;
  const waitingRestore = restoring && slots.length === 0;

  return (
    <View style={styles.screen}>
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
              {date === today ? null : (
                <PressableScale
                  onPress={() => setDate(today)}
                  accessibilityLabel={`${dayLabel(date)}, torna a oggi`}
                  style={styles.todayButton}
                >
                  <TaraText variant="bodyStrong">Oggi</TaraText>
                </PressableScale>
              )}
              <PressableScale
                onPress={() => setDate(addDays(date, 1))}
                accessibilityLabel="Giorno successivo"
                style={styles.iconButton}
              >
                <Icon name="chevronRight" color="text" />
              </PressableScale>
              <PressableScale
                onPress={() => void shareDay()}
                disabled={!dayImage.canShare || loadedDate !== date || isSharing}
                accessibilityLabel="Condividi la giornata"
                style={styles.iconButton}
                testID="condividi-giornata"
              >
                <Icon name="share" color="text" />
              </PressableScale>
              <Link href="/profilo" asChild>
                <PressableScale accessibilityLabel="Profilo" style={styles.iconButton}>
                  <ProfileAvatar size={avatarSize.header} />
                </PressableScale>
              </Link>
            </>
          }
          aside={
            dayTypes.length > 1 ? (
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
      <ScrollView
        testID="diario"
        contentContainerStyle={styles.content}
        onScroll={(event) => setScrolled(event.nativeEvent.contentOffset.y > 0)}
        scrollEventThrottle={16}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={hidden}
      >
        {waitingRestore ? (
          <View style={styles.restoring} accessibilityLiveRegion="polite" testID="recupero-dati">
            {/* Attesa di durata ignota: tratteggio che scorre e la fase in parole (design.md). */}
            <ProgressTrack fraction={null} accessibilityLabel="Recupero i tuoi dati…" />
            <TaraText variant="caption" color="textSecondary">
              Recupero i tuoi dati…
            </TaraText>
          </View>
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
          </DayGoals>
        )}

        {/* Con voci previste dal piano la copia registrerebbe il pasto due volte. */}
        {entries.length === 0 && previous.length > 0 && pending.length === 0 ? (
          <PressableScale
            onPress={() => void copyFromPrevious()}
            style={[styles.copyDay, { borderColor: colors.borderStrong }]}
          >
            <TaraText variant="bodyStrong">Copia la giornata di {previousName}</TaraText>
          </PressableScale>
        ) : null}

        {slots.map((slot) => {
          const own = entries.filter((entry) => entry.mealSlotId === slot.id);
          const sum = totals(own);
          const ownPending = pending.filter((item) => item.mealSlotId === slot.id);
          const status = mealPlanStatus(
            plan.filter((item) => item.mealSlotId === slot.id).map((item) => item.id),
            own.map((entry) => entry.planItemId),
          );
          const openKey = `${date}:${slot.id}`;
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
              onConfirmAll={() => void confirm(ownPending)}
              copy={
                own.length === 0 &&
                ownPending.length === 0 &&
                previous.some((entry) => entry.mealSlotId === slot.id)
                  ? {
                      label: `Copia da ${previousName}`,
                      onPress: () => void copyFromPrevious(slot.id),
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
                onConfirm: () => void confirm([item]),
                onEdit: () => setConfirming(item),
              }))}
              onSave={
                own.length > 0
                  ? () =>
                      setSavingMeal({
                        slot,
                        name: defaultSavedMealName(slot.name, date),
                      })
                  : undefined
              }
              onAdd={
                archivedIds.has(slot.id)
                  ? undefined
                  : () => router.push({ pathname: '/cerca', params: { slot: slot.id, date } })
              }
              entries={own.map((entry) => ({
                key: entry.id,
                row: (
                  <DiaryRow
                    name={entry.foodName}
                    state={entry.foodState}
                    amount={entry}
                    unit={entry.unit}
                    kcal={entryAmount(entry.snapshot, 'energy_kcal', entry.quantity)}
                    macro={entryAmount(entry.snapshot, column.code, entry.quantity)}
                    onPress={() => setEditing(entry)}
                  />
                ),
              }))}
            />
          );
        })}
      </ScrollView>

      <AchievementNotice
        milestones={milestones}
        hidden={hidden || savingMeal !== null}
        onOpen={() => {
          closeAchievement();
          router.push('/traguardi');
        }}
        onClose={closeAchievement}
      />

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
            mealName={editingSlot?.name}
            start={editing}
            piece={entryPieceRule(
              pieceRules[editing.foodId],
              editing,
              isRecipeSnapshot(editing.snapshot),
            )}
            onPieceWeight={(...weights) => rememberPiece(editing.foodId, ...weights)}
            unit={editing.unit}
            confirmVerb="Salva"
            onConfirm={(amount) => void saveQuantity(editing, amount)}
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
              name: confirming.foodName,
              state: confirming.foodState,
              per100: Object.fromEntries(
                Object.entries(confirming.snapshot).map(([code, value]) => [code, value.amount]),
              ),
              recipeWeightG: isRecipeSnapshot(confirming.snapshot) ? null : undefined,
            }}
            mealName={slots.find((slot) => slot.id === confirming.mealSlotId)?.name}
            start={confirming}
            piece={entryPieceRule(
              pieceRules[confirming.foodId],
              confirming,
              isRecipeSnapshot(confirming.snapshot),
            )}
            onPieceWeight={(...weights) => rememberPiece(confirming.foodId, ...weights)}
            unit={confirming.unit}
            confirmVerb="Conferma"
            onConfirm={(amount) => void confirm([confirming], amount)}
            onClose={() => setConfirming(null)}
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
                Salva come pasto
              </TaraText>
              <TextField
                label="Nome del pasto"
                value={savingMeal.name}
                onChangeText={(name) => setSavingMeal({ slot: savingMeal.slot, name })}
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
  content: {
    paddingHorizontal: space.l,
    paddingTop: space.xs,
    // Tra un pasto e l'altro poco spazio, come nelle tavole: i pasti vuoti sono una riga.
    gap: space.m,
    paddingBottom: space.xxxl,
  },
  iconButton: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayButton: {
    minWidth: touch.min,
    height: touch.min,
    paddingHorizontal: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
