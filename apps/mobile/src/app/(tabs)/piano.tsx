import { useFocusEffect, useRouter } from 'expo-router';
import {
  type ComponentRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';

import { DayGoals } from '@/components/diario/DayGoals';
import { DayTypeCard } from '@/components/piano/DayTypeCard';
import { WaterIncrements } from '@/components/piano/WaterIncrements';
import { DiaryRow } from '@/components/diario/DiaryRow';
import { EntryMenu } from '@/components/diario/EntryMenu';
import { GramSheet } from '@/components/alimenti/GramSheet';
import { Icon } from '@/components/ui/Icon';
import { PlanFoodsCard } from '@/components/piano/PlanFoodsCard';
import { PlanMeal } from '@/components/piano/PlanMeal';
import { PressableScale } from '@/components/ui/PressableScale';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Segmented } from '@/components/ui/Segmented';
import { TaraText } from '@/components/ui/TaraText';
import { usePieceRules } from '@/components/alimenti/usePieceRules';
import { useRowMenu } from '@/components/ui/useRowMenu';
import { WeekDaysCard } from '@/components/piano/WeekDaysCard';
import { useDatabase } from '@/providers/DatabaseProvider';
import { ensureMealSlots, type MealSlot } from '@/data/diaryStore';
import { type PlanFoods, planFoods, setPlanFoods } from '@/data/planFoodsStore';
import {
  copyPlanItem,
  deletePlanItem,
  type PlanItem,
  planFor,
  updatePlanQuantity,
} from '@/data/planStore';
import { useSession } from '@/providers/SessionProvider';
import { useSync } from '@/providers/SyncProvider';
import {
  addDayType,
  type DayTarget,
  type DayType,
  deleteDayType,
  ensureDayTypes,
  saveDayType,
  targetOn,
} from '@/data/targetsStore';
import { setWaterIncrements, waterIncrements, waterTarget } from '@/data/waterStore';
import { setWeekDay, setWeekEnabled, weekPlan, type WeekPlanView } from '@/data/weekPlanStore';
import {
  draftAfterSave,
  type DayTypeDraft,
  type DayTypeValues,
  NO_TARGET,
} from '@/domain/dayTypeForm';
import { entryAmount, isRecipeSnapshot, toLocalDate, totals } from '@/domain/diary';
import { createEditQueue } from '@/domain/editQueue';
import { planCopies, type PlanSpot, steppedText } from '@/domain/entryMenu';
import { type Amount, amountSteps, entryPieceRule, type PieceWeight } from '@/domain/pieces';
import { deleteDayTypeText } from '@/domain/weekPlan';
import { successHaptic } from '@/theme/haptics';
import { radius, space, touch } from '@/theme/layout';
import { STEP_REREAD_MS } from '@/theme/motion';
import { useFoodColumn } from '@/providers/AppearanceProvider';
import { useTheme } from '@/theme/useTheme';

interface Loaded {
  types: DayType[];
  targets: Record<string, DayTarget | undefined>;
  waters: Record<string, number | null>;
  increments: number[];
  week: WeekPlanView;
  slots: MealSlot[];
  foods: PlanFoods;
  /** Gli alimenti del tipo scelto; vuoto con "Alimenti nel piano" spento. */
  plan: PlanItem[];
}

/**
 * Piano (RF-40, RF-50, RF-53, RF-130, RF-164), come in docs/design.md: i target del tipo di
 * giornata scelto (uno solo per chi comincia), con più tipi i giorni della settimana, i pasti, e
 * solo se l'utente lo accende gli alimenti di ogni pasto, con il loro totale contro i target. Un
 * target cambiato vale da oggi: i giorni passati restano confrontati con il loro. Un tocco su un
 * alimento ne apre il menù; in Oggi gli alimenti del piano sono voci previste.
 */
export default function PlanScreen() {
  const db = useDatabase();
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.user.id;
  const { colors } = useTheme();
  const column = useFoodColumn();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  // In un ref per load: come dipendenza farebbe rileggere tutto a ogni cambio di tipo.
  const selected = useRef<string | undefined>(undefined);
  const list = useRef<ScrollViewInstance>(null);
  const rowMenu = useRowMenu(list);
  // Qui le righe vanno a posto senza scorrere, e il menù con loro.
  const entryMenu = { ...rowMenu, still: true };
  // Gli alimenti di adesso, anche tra un tocco e il disegno dopo, come in Oggi.
  const shownPlan = useRef<PlanItem[]>([]);
  useLayoutEffect(() => {
    shownPlan.current = loaded?.plan ?? [];
  }, [loaded]);
  // Le modifiche agli alimenti, in fila: la schermata le mostra subito e si rilegge alla fine.
  const [edits] = useState(createEditQueue);
  // Nel menù di una voce: quanto pesa un pezzo, fermo come in Oggi; le copie fatte; gli alimenti
  // degli altri tipi di giornata, letti aprendo "Copia".
  const [pieceWeight, setPieceWeight] = useState<PieceWeight | null>(null);
  const [copies, setCopies] = useState<readonly PlanSpot[]>([]);
  const [otherPlans, setOtherPlans] = useState<readonly PlanItem[] | null>(null);
  const [editing, setEditing] = useState<PlanItem | null>(null);
  // Ciò che si è scritto nelle schede e non ancora salvato, per tipo: resta quando la schermata
  // si rilegge o si passa a un altro tipo.
  const [drafts, setDrafts] = useState<Readonly<Record<string, DayTypeDraft>>>({});
  const [saving, setSaving] = useState(false);
  // Una scrittura alla volta: un doppio tocco su "Salva" o sull'interruttore ne fa una.
  const writing = useRef(false);
  // Le modifiche ai giorni della settimana, una dopo l'altra: tocchi veloci su giorni diversi
  // valgono tutti.
  const weekWrites = useRef(Promise.resolve());
  // Spenta, la settimana non dice niente di oggi, tranne quando è stata appena spenta.
  const [weekChanged, setWeekChanged] = useState(false);
  const latest = useRef(0);
  const { rules: pieceRules, remember: rememberPiece } = usePieceRules(
    (loaded?.plan ?? []).map((item) => item.foodId),
  );
  // La schermata sta sotto l'intestazione: KeyboardAvoidingView ha bisogno di sapere
  // a che altezza della finestra comincia, altrimenti calcola male quanto copre la tastiera.
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);

  // Restituisce se la schermata mostra davvero ciò che ha letto.
  const load = useCallback(
    async (wanted?: string): Promise<boolean> => {
      if (userId === undefined) return false;
      const request = ++latest.current;
      // Subito: se una sincronizzazione fa rileggere tutto prima della fine, la scelta resta.
      if (wanted !== undefined) selected.current = wanted;
      const today = toLocalDate(new Date());
      // Una lettura a cavallo di una modifica non vale: la fila rilegge quando ha finito.
      const valid = edits.reading();
      try {
        const [types, slots, foods] = await Promise.all([
          ensureDayTypes(db, userId, new Date()),
          ensureMealSlots(db, userId, new Date()),
          planFoods(db, userId),
        ]);
        const targets: Loaded['targets'] = {};
        const waters: Loaded['waters'] = {};
        for (const type of types) {
          targets[type.id] = await targetOn(db, userId, type.id, today);
          waters[type.id] = await waterTarget(db, userId, type.id);
        }
        const increments = await waterIncrements(db, userId);
        const week = await weekPlan(db, userId, new Date());
        const chosen = types.find((type) => type.id === selected.current) ?? types[0];
        const plan = chosen && foods.enabled ? await planFor(db, userId, chosen.id) : [];
        if (request !== latest.current || !valid()) return false;
        setLoaded({ types, targets, waters, increments, week, slots, foods, plan });
        selected.current = chosen?.id;
        setSelectedId(chosen?.id);
        return true;
      } catch (error: unknown) {
        console.error('Piano non letto', error);
        return false;
      }
    },
    [db, userId, edits],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => setWeekChanged(false);
    }, [load]),
  );

  // Un giro di sincronizzazione può portare tipi, target e pasti con la schermata aperta: il
  // primo ripristino, o un altro telefono. Ciò che si sta scrivendo resta nei campi.
  const { lastSuccessAt } = useSync().state;
  useEffect(() => {
    if (lastSuccessAt !== null) void load();
  }, [lastSuccessAt, load]);

  /** Salva la scheda di un tipo; se non riesce, ciò che è scritto resta nei campi. */
  async function save(type: DayType, values: DayTypeValues, shown: DayTypeValues) {
    if (userId === undefined || writing.current) return;
    writing.current = true;
    setSaving(true);
    const submitted = drafts[type.id] ?? {};
    try {
      const saved = await saveDayType(db, userId, type.id, values, shown, new Date());
      const reloaded = await load();
      if (!saved) {
        Alert.alert(
          'Impossibile salvare il tipo di giornata',
          'Il tipo di giornata non è più disponibile. Controlla quelli ricevuti con la sincronizzazione e riprova.',
        );
      } else if (reloaded) {
        setDrafts((current) => ({
          ...current,
          [type.id]: draftAfterSave(current[type.id] ?? {}, submitted),
        }));
      }
    } catch (error: unknown) {
      console.error('Target non salvato', error);
      Alert.alert('Impossibile salvare il tipo di giornata', 'Riprova.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  async function switchFoods(enabled: boolean) {
    if (userId === undefined || writing.current) return;
    writing.current = true;
    try {
      await setPlanFoods(db, userId, enabled, new Date());
    } catch (error: unknown) {
      console.error('Alimenti nel piano non salvati', error);
      Alert.alert('Impossibile salvare la modifica', 'Riprova.');
    } finally {
      writing.current = false;
    }
    await load();
  }

  /** Mostra subito la modifica, la salva e rilegge: se non riesce torna com'era. */
  function changeWeek(shown: Partial<WeekPlanView>, write: (owner: string) => Promise<void>) {
    if (userId === undefined) return;
    // Dopo una copia il menù resta fermo: con i giorni che entrano sopra la lista salterebbe.
    rowMenu.close();
    setWeekChanged(true);
    setLoaded((current) => current && { ...current, week: { ...current.week, ...shown } });
    weekWrites.current = weekWrites.current.then(async () => {
      try {
        await write(userId);
      } catch (error: unknown) {
        console.error('Giorni della settimana non salvati', error);
        Alert.alert('Impossibile salvare la modifica', 'Riprova.');
      }
      await load();
    });
  }

  function remove(type: DayType, { types, foods, week }: Loaded) {
    if (userId === undefined) return;
    // Al suo posto vale il primo tipo che resta.
    const fallback = types.find((candidate) => candidate.id !== type.id);
    Alert.alert(
      `Eliminare «${type.name}»?`,
      deleteDayTypeText({
        name: type.name,
        fallback: fallback?.name,
        withFoods: foods.enabled,
        week: week.enabled ? 'on' : week.used ? 'past' : 'never',
      }),
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () =>
            void deleteDayType(db, userId, type.id, new Date())
              .then(() => load(fallback?.id))
              .catch((error: unknown) => console.error('Tipo non eliminato', error)),
        },
      ],
    );
  }

  async function saveIncrements(values: number[]) {
    if (userId === undefined) return;
    try {
      await setWaterIncrements(db, userId, values, new Date());
    } catch (error: unknown) {
      console.error('Incrementi non salvati', error);
      Alert.alert('Impossibile salvare i pulsanti dell’acqua', 'Riprova.');
      return;
    }
    await load();
  }

  async function add() {
    if (userId === undefined) return;
    try {
      const type = await addDayType(db, userId, 'Nuovo tipo', new Date());
      await load(type.id);
    } catch (error: unknown) {
      console.error('Tipo non aggiunto', error);
    }
  }

  /** Una modifica agli alimenti, in fila; falso se non è riuscita, e allora un avviso lo dice. */
  async function edit(
    write: (owner: string) => Promise<void>,
    { failure = 'Impossibile salvare la modifica', settleMs = 0 } = {},
  ): Promise<boolean> {
    if (userId === undefined) return false;
    return edits.add({
      write: () => write(userId),
      failed: (error) => {
        console.error('Piano non salvato', error);
        Alert.alert(failure, 'Riprova.');
      },
      reread: async () => {
        await load();
      },
      settleMs,
    });
  }

  function showPlan(plan: PlanItem[]) {
    shownPlan.current = plan;
    setLoaded((current) => current && { ...current, plan });
  }

  const showAmount = (id: string, amount: Amount) =>
    showPlan(shownPlan.current.map((item) => (item.id === id ? { ...item, ...amount } : item)));

  // Dal foglio, che si chiude solo a scrittura riuscita; sotto c'è ancora il menù.
  function saveQuantity(id: string, amount: Amount, weight: PieceWeight | null) {
    return edit(async (owner) => {
      await updatePlanQuantity(db, owner, id, amount, new Date());
      setEditing(null);
      showAmount(id, amount);
      setPieceWeight(weight);
    });
  }

  function removeItem(id: string) {
    return edit(async (owner) => {
      await deletePlanItem(db, owner, id, new Date());
      setEditing(null);
      // La riga e il suo menù se ne vanno insieme.
      rowMenu.close();
      showPlan(shownPlan.current.filter((item) => item.id !== id));
    });
  }

  const itemRule = (item: PlanItem) =>
    entryPieceRule(pieceRules[item.foodId], item, isRecipeSnapshot(item.snapshot));

  // Il peso tenuto vale finché dà gli stessi grammi.
  const itemSteps = (item: PlanItem) =>
    amountSteps(item, entryPieceRule({ kind: 'free', weight: pieceWeight }, item).weight);

  function pressItem(item: PlanItem) {
    if (!rowMenu.toggle(item.id)) return;
    setPieceWeight(itemRule(item).weight);
    setCopies([]);
    setOtherPlans(null);
  }

  // "−" e "+": si vede subito e si scrive in fila, un tocco dopo l'altro.
  function step(id: string, direction: 'less' | 'more') {
    const item = shownPlan.current.find((shown) => shown.id === id);
    const amount = item && itemSteps(item)[direction];
    if (!amount) return;
    showAmount(id, amount);
    AccessibilityInfo.announceForAccessibility(
      steppedText({ name: item.foodName, state: item.foodState }, amount, item.unit),
    );
    void edit((owner) => updatePlanQuantity(db, owner, id, amount, new Date()), {
      settleMs: STEP_REREAD_MS,
    });
  }

  async function readOtherPlans(others: readonly DayType[]) {
    if (userId === undefined) return;
    try {
      const plans = await Promise.all(others.map((other) => planFor(db, userId, other.id)));
      setOtherPlans(plans.flat());
    } catch (error: unknown) {
      console.error('Altri tipi di giornata non letti', error);
      Alert.alert('Impossibile caricare gli altri tipi di giornata', 'Riprova.');
    }
  }

  // Il menù resta aperto e fermo, con la spunta. `place` è per il lettore dello schermo: la copia
  // può essere fuori dallo schermo, o in un altro tipo di giornata.
  async function copyTo(
    item: PlanItem,
    to: { dayTypeId: string; mealSlotId: string },
    place: string,
  ) {
    const copy = { foodId: item.foodId, ...to };
    setCopies((current) => [...current, copy]);
    const written = await edit(
      async (owner) => {
        await copyPlanItem(db, { userId: owner, item, ...to, now: new Date() });
        rowMenu.hold();
        successHaptic();
        AccessibilityInfo.announceForAccessibility(`Aggiunto a ${place}`);
      },
      { failure: 'Impossibile copiare l’alimento' },
    );
    if (!written) setCopies((current) => current.filter((other) => other !== copy));
  }

  if (loaded === null)
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Piano" />
      </View>
    );
  const index = Math.max(
    0,
    loaded.types.findIndex((type) => type.id === selectedId),
  );
  const type = loaded.types[index];
  const target = type ? loaded.targets[type.id] : undefined;
  const several = loaded.types.length > 1;
  const editingSlot = editing
    ? loaded.slots.find((slot) => slot.id === editing.mealSlotId)
    : undefined;

  const others = loaded.types.filter((other) => other.id !== type?.id);
  const itemMenu = (item: PlanItem, slot: MealSlot) => {
    const already = planCopies(item, [...loaded.plan, ...(otherPlans ?? []), ...copies]);
    return (
      <EntryMenu
        menu={entryMenu}
        amount={item}
        unit={item.unit}
        steps={itemSteps(item)}
        meals={loaded.slots.filter(({ id }) => id !== slot.id)}
        copied={already.meals}
        onStep={(direction) => step(item.id, direction)}
        onEdit={() => setEditing(item)}
        onCopy={(meal) =>
          void copyTo(item, { dayTypeId: item.dayTypeId, mealSlotId: meal.id }, meal.name)
        }
        onRemove={() => void removeItem(item.id)}
        plan={{
          mealName: slot.name,
          types: others,
          copied: otherPlans && already.types,
          onOpenCopy: () => void readOtherPlans(others),
          onCopy: (other) =>
            void copyTo(
              item,
              { dayTypeId: other.id, mealSlotId: slot.id },
              `${other.name}, ${slot.name}`,
            ),
        }}
      />
    );
  };

  return (
    // I tocchi nel foglio risalgono fin qui anche se sta in un Modal: non chiudono il menù sotto.
    <View style={styles.screen} {...(editing ? null : rowMenu.outside)}>
      <ScreenHeader title="Piano" />
      <View
        ref={frame}
        style={styles.screen}
        onLayout={() => frame.current?.measureInWindow((_x, y) => setTop(y))}
      >
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={styles.screen}>
          <ScrollView
            ref={list}
            testID="piano"
            contentContainerStyle={[
              styles.content,
              { paddingBottom: space.xxxl + rowMenu.bottomSpace },
            ]}
            onScroll={rowMenu.onScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            importantForAccessibility={editing ? 'no-hide-descendants' : 'auto'}
            accessibilityElementsHidden={editing !== null}
          >
            {several ? (
              <Segmented
                label="Tipo di giornata"
                options={loaded.types.map((candidate) => ({
                  key: candidate.id,
                  label: candidate.name,
                }))}
                selectedKey={type?.id}
                onSelect={(id) => {
                  rowMenu.close();
                  void load(id);
                }}
              />
            ) : null}

            {type ? (
              <View style={styles.section}>
                <View style={styles.heading}>
                  <TaraText variant="section" accessibilityRole="header" style={styles.title}>
                    {type.name}
                  </TaraText>
                  <TaraText variant="caption" color="textSecondary">
                    modifiche valide da oggi
                  </TaraText>
                </View>
                <DayTypeCard
                  testID={`tipo-${index}`}
                  saved={{
                    name: type.name,
                    target: target ?? NO_TARGET,
                    waterMl: loaded.waters[type.id] ?? null,
                  }}
                  draft={drafts[type.id] ?? {}}
                  onDraft={(change) => {
                    // La scheda cambia altezza, come in changeWeek.
                    rowMenu.close();
                    setDrafts((current) => ({
                      ...current,
                      [type.id]: { ...current[type.id], ...change },
                    }));
                  }}
                  saving={saving}
                  onSave={(values, shown) => void save(type, values, shown)}
                  onDelete={several ? () => remove(type, loaded) : undefined}
                />
                <PressableScale
                  testID="aggiungi-tipo"
                  onPress={() => void add()}
                  style={[styles.add, { borderColor: colors.borderStrong }]}
                >
                  <Icon name="plus" color="textSecondary" size={18} />
                  <TaraText variant="bodyStrong" color="textSecondary">
                    Aggiungi tipo di giornata
                  </TaraText>
                </PressableScale>
                {several ? null : (
                  <TaraText variant="caption" color="textSecondary">
                    Ad esempio Allenamento e Riposo, con target e giorni della settimana diversi.
                  </TaraText>
                )}
              </View>
            ) : null}

            {several ? (
              <WeekDaysCard
                week={loaded.week}
                types={loaded.types}
                showToday={loaded.week.enabled || weekChanged}
                onSwitch={(enabled) =>
                  changeWeek({ enabled }, (owner) => setWeekEnabled(db, owner, enabled, new Date()))
                }
                onDay={(weekday, typeId) =>
                  changeWeek(
                    { days: loaded.week.days.map((id, day) => (day === weekday ? typeId : id)) },
                    (owner) => setWeekDay(db, owner, weekday, typeId, new Date()),
                  )
                }
              />
            ) : null}

            {type && loaded.slots.length > 0 ? (
              <View>
                <View style={styles.mealsTitle}>
                  <TaraText variant="section" accessibilityRole="header" style={styles.title}>
                    Pasti
                  </TaraText>
                  <PressableScale
                    testID="piano-modifica-pasti"
                    onPress={() => router.push('/pasti')}
                    accessibilityLabel="Modifica i pasti"
                    style={[styles.editMeals, { borderColor: colors.borderStrong }]}
                  >
                    <Icon name="edit" color="text" size={18} />
                    <TaraText variant="bodyStrong">Modifica</TaraText>
                  </PressableScale>
                </View>
                <View style={styles.mealsFoods}>
                  <PlanFoodsCard
                    foods={loaded.foods}
                    onChange={(enabled) => void switchFoods(enabled)}
                  />
                  {several && loaded.foods.enabled ? (
                    <TaraText variant="caption" color="textSecondary">
                      Alimenti previsti per {type.name}.
                    </TaraText>
                  ) : null}
                </View>
                {loaded.plan.length > 0 ? (
                  <View style={styles.total}>
                    <TaraText variant="bodyStrong">Totale del piano</TaraText>
                    <DayGoals
                      label="Totale del piano"
                      totals={totals(loaded.plan)}
                      target={target}
                    />
                  </View>
                ) : null}
                {loaded.slots.map((slot, position) => {
                  const own = loaded.plan.filter((item) => item.mealSlotId === slot.id);
                  const sum = totals(own);
                  return (
                    <PlanMeal
                      key={slot.id}
                      testID={`piano-pasto-${position}`}
                      name={slot.name}
                      time={slot.expectedTime}
                      foods={
                        loaded.foods.enabled
                          ? {
                              kcal: sum.energy_kcal,
                              macro: sum[column.code],
                              // Un menù appena chiuso sposta le righe: il doppio tocco non vale.
                              onAdd: () => {
                                if (!rowMenu.settled()) return;
                                router.push({
                                  pathname: '/cerca',
                                  params: { slot: slot.id, plan: type.id },
                                });
                              },
                              entries: own.map((item) => ({
                                key: item.id,
                                row: (
                                  <DiaryRow
                                    name={item.foodName}
                                    state={item.foodState}
                                    amount={item}
                                    piecesOnly
                                    unit={item.unit}
                                    kcal={entryAmount(item.snapshot, 'energy_kcal', item.quantity)}
                                    macro={entryAmount(item.snapshot, column.code, item.quantity)}
                                    onPress={() => pressItem(item)}
                                    menu={rowMenu.openKey === item.id ? 'open' : 'closed'}
                                  />
                                ),
                                menu:
                                  rowMenu.openKey === item.id ? itemMenu(item, slot) : undefined,
                              })),
                            }
                          : undefined
                      }
                    />
                  );
                })}
                <PressableScale
                  testID="piano-aggiungi-pasto"
                  onPress={() => router.push({ pathname: '/pasti', params: { nuovo: '1' } })}
                  style={[styles.addMeal, { borderColor: colors.border }]}
                >
                  <Icon name="plus" color="text" size={18} />
                  <TaraText variant="bodyStrong">Aggiungi pasto</TaraText>
                </PressableScale>
              </View>
            ) : null}

            {type ? (
              <PressableScale
                testID="piano-integratori"
                onPress={() => router.push('/integratori')}
                accessibilityLabel="Integratori, dose, momento e giorni"
                style={[
                  styles.supplements,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.supplementsText}>
                  <TaraText variant="bodyStrong">Integratori</TaraText>
                  <TaraText variant="caption" color="textSecondary">
                    Dose, momento e giorni. In Oggi una spunta sola.
                  </TaraText>
                </View>
                <Icon name="chevronRight" color="text" />
              </PressableScale>
            ) : null}

            {type ? (
              <>
                <WaterIncrements
                  // Rimonta quando cambiano i valori salvati, così i campi ripartono da lì.
                  key={loaded.increments.join(',')}
                  testID="incrementi"
                  increments={loaded.increments}
                  onSave={saveIncrements}
                />
              </>
            ) : (
              // Primo avvio: i tipi arrivano con il ripristino, o si creano se non arriva.
              <TaraText color="textSecondary">
                Caricamento di target e pasti in corso…
              </TaraText>
            )}
          </ScrollView>
        </KeyboardAvoidingView>

        {/* Nel Modal il foglio copre anche ricerca e tab, che stanno fuori dalla schermata. */}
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
              piece={itemRule(editing)}
              onPieceWeight={(...weights) => rememberPiece(editing.foodId, ...weights)}
              unit={editing.unit}
              confirmVerb="Salva"
              onConfirm={(amount, weight) => void saveQuantity(editing.id, amount, weight)}
              onDelete={() => void removeItem(editing.id)}
              onClose={() => setEditing(null)}
            />
          ) : null}
        </Modal>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.l, gap: space.xl },
  section: { gap: space.m },
  heading: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.s,
  },
  title: { flexShrink: 1 },
  mealsTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s,
    paddingBottom: space.m,
  },
  editMeals: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    borderWidth: 1,
    borderRadius: radius.button,
    paddingHorizontal: space.m,
  },
  mealsFoods: { gap: space.s, paddingBottom: space.m },
  total: { gap: space.xs, paddingBottom: space.m },
  add: {
    minHeight: touch.primary,
    borderRadius: radius.button,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    paddingHorizontal: space.m,
  },
  supplements: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
  },
  supplementsText: { flex: 1, minWidth: 0 },
  addMeal: {
    minHeight: touch.primary,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
});
