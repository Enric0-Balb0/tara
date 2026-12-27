import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, AppState, Keyboard } from 'react-native';

import { type FoodDetail, getFood } from '@/data/catalogStore';
import { useDatabase } from '@/providers/DatabaseProvider';
import { addEntry, ensureMealSlots, lastAmounts, type MealSlot } from '@/data/diaryStore';
import { undoEntries } from '@/data/entryUndo';
import { lastUse, pieceRules } from '@/data/piecesStore';
import { addPlanItem, deletePlanItems } from '@/data/planStore';
import { type RecipeDetail, recipeDetail } from '@/data/recipesStore';
import { useSession } from '@/providers/SessionProvider';
import type { SqlDatabase } from '@/data/database/sql';
import { minutesOfDay, slotForTime, toLocalDate } from '@/domain/diary';
import { type MenuAdded, menuAmounts } from '@/domain/foodMenu';
import { formatTime } from '@/domain/format';
import type { MealAmount } from '@/domain/lastAmount';
import type { Amount, PieceRule } from '@/domain/pieces';
import { registrationNow } from '@/domain/registrationDay';
import { undoRefusal } from '@/domain/undoNotice';
import { successHaptic } from '@/theme/haptics';

import { usePieceRules } from './usePieceRules';
import { useRowMenu } from '../ui/useRowMenu';

/** Se la tastiera non dice di essersi chiusa si apre lo stesso. */
const KEYBOARD_MS = 500;

/** Il menù si misura a tastiera chiusa: sotto non si vedrebbe. */
function keyboardHidden(): Promise<void> {
  const visible = Keyboard.isVisible();
  Keyboard.dismiss();
  if (!visible) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      subscription.remove();
      clearTimeout(timer);
      resolve();
    };
    const subscription = Keyboard.addListener('keyboardDidHide', finish);
    const timer = setTimeout(finish, KEYBOARD_MS);
  });
}

/** Se la finestra sotto il foglio non dice di aver ripreso il fuoco si prosegue lo stesso. */
const WINDOW_MS = 1000;
/** Il margine per l'ordine con cui Android nasconde la tastiera della finestra che torna. */
const WINDOW_SETTLE_MS = 100;

/**
 * Finché la finestra del foglio è davanti, Android dà il fuoco a un campo ma non gli apre la
 * tastiera. `focus` di AppState (solo Android) arriva quando la schermata torna in primo piano;
 * pochi millisecondi dopo il sistema chiude la tastiera, anche se l'app l'ha appena chiesta.
 */
function windowBack(): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      subscription.remove();
      clearTimeout(timer);
      setTimeout(resolve, WINDOW_SETTLE_MS);
    };
    const subscription = AppState.addEventListener('focus', finish);
    const timer = setTimeout(finish, WINDOW_MS);
  });
}

/** Tutto ciò che il menù mostra, letto prima di aprirlo: non è mai vuoto. */
interface OpenFood {
  key: string;
  id: string;
  /** null: non è ancora scaricato, o non c'è più. */
  detail: FoodDetail | null;
  recipe: RecipeDetail | null;
  lasts: MealAmount[];
  piece: PieceRule | undefined;
  openInPieces: boolean;
  slots: MealSlot[];
  /** Il pasto con l'orario più vicino, se la schermata non ne ha scelto uno. */
  slotByTime: string | undefined;
  /** Il giorno in cui si è letto. */
  readOn: string;
}

async function readFood(
  db: SqlDatabase,
  userId: string,
  id: string,
): Promise<Omit<OpenFood, 'key'>> {
  const now = new Date();
  const [detail, lasts, use, rules, slots] = await Promise.all([
    getFood(db, id),
    lastAmounts(db, userId, id),
    lastUse(db, userId, id),
    pieceRules(db, userId, [id]),
    ensureMealSlots(db, userId, now),
  ]);
  return {
    id,
    detail,
    recipe: detail?.source === 'recipe' ? await recipeDetail(db, userId, id) : null,
    lasts,
    piece: rules[id],
    openInPieces: use?.pieces != null,
    slots,
    slotByTime: slotForTime(slots, minutesOfDay(formatTime(now)))?.id,
    readOn: toLocalDate(now),
  };
}

interface Options {
  /** Il pasto scelto: dalla schermata di prima o dalle pillole; senza, quello dell'ora. */
  mealId: string | undefined;
  onMeal: (id: string) => void;
  /** Il giorno in cui si registra; senza, oggi. */
  date?: string;
  /** Il tipo di giornata, se si aggiunge al piano invece che al diario. */
  planId?: string;
  bottomInset?: number;
  /** "Scheda alimento"; `mealId` è il pasto del menù. */
  onCard: (foodId: string, mealId: string | undefined) => void;
  /**
   * Dopo un'aggiunta: true se l'esito lo mostra la schermata, e il menù si chiude. `ready` arriva
   * quando un campo può aprire la tastiera: dal foglio, solo dopo che è sparito.
   */
  onAdded?: (added: MenuAdded, ready: Promise<void>) => boolean;
}

/**
 * Lo stato del menù di un alimento in Cerca e in Dispensa (RF-42): letture, scritture, esito e
 * annullamento. Si disegna con `FoodMenu` sotto la riga e `FoodMenuSheet` fuori dalla lista.
 */
export function useFoodMenu(
  listRef: Parameters<typeof useRowMenu>[0],
  { mealId, onMeal, date, planId, bottomInset, onCard, onAdded }: Options,
) {
  const db = useDatabase();
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.user.id;
  const [food, setFood] = useState<OpenFood | null>(null);
  const [added, setAdded] = useState<(MenuAdded & { key: string }) | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const menu = useRowMenu(listRef, { doneKey: added?.key, bottomInset });
  const { rules, remember } = usePieceRules(food ? [food.id] : []);
  const latest = useRef(0);
  // Una scrittura alla volta, anche dal foglio e per "Annulla".
  const writing = useRef(false);

  const open = food !== null && menu.openKey === food.key ? food : null;
  // Un pasto scelto che non c'è più si sostituisce con quello dell'ora, come nella scheda.
  const slot =
    open?.slots.find(({ id }) => id === mealId) ??
    open?.slots.find(({ id }) => id === open.slotByTime);
  const piece = open ? (rules[open.id] ?? open.piece) : undefined;

  // Una lettura ancora in corso non apre il menù su una schermata, o una lista, che non c'è più.
  const forget = useCallback(() => {
    latest.current += 1;
  }, []);
  useFocusEffect(useCallback(() => forget, [forget]));

  // Tornando all'app in un altro giorno il pasto dell'ora e l'esito sono di ieri: il menù si chiude.
  const { close } = menu;
  const readOn = food?.readOn;
  useEffect(() => {
    if (readOn === undefined) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && toLocalDate(new Date()) !== readOn) close();
    });
    return () => subscription.remove();
  }, [readOn, close]);

  /** Tocco sulla riga `key`: apre il menù dell'alimento, o lo chiude. */
  async function press(key: string, foodId: string) {
    if (menu.openKey === key) {
      menu.toggle(key);
      return;
    }
    // Anche prima di leggere: la lettura può finire dopo i 400 ms di un doppio tocco.
    if (userId === undefined || !menu.settled()) return;
    const request = ++latest.current;
    let read: Awaited<ReturnType<typeof readFood>> | null = null;
    try {
      [read] = await Promise.all([readFood(db, userId, foodId), keyboardHidden()]);
    } catch (error: unknown) {
      console.error('Alimento non letto', error);
    }
    if (request !== latest.current) return;
    if (read === null || read.slots.length === 0) {
      // La scheda sa dire che cosa manca e riprovare.
      onCard(foodId, mealId);
      return;
    }
    if (!menu.toggle(key)) return;
    setFood({ ...read, key });
    setAdded(null);
    setSheetOpen(false);
  }

  /** `leave`: dal foglio, "Aggiungi 180 g" torna a Oggi o al Piano. */
  async function add(amount: Amount, to: MealSlot | undefined, leave = false) {
    if (userId === undefined || !open?.detail || to === undefined || writing.current) return;
    const { key, detail } = open;
    writing.current = true;
    let id: string;
    try {
      const now = new Date();
      const entry = { userId, mealSlotId: to.id, food: detail, ...amount, now };
      ({ id } = planId
        ? await addPlanItem(db, { ...entry, dayTypeId: planId })
        : await addEntry(db, { ...entry, date: registrationNow(date, now).date }));
    } catch (error: unknown) {
      console.error('Alimento non aggiunto', error);
      Alert.alert('Impossibile aggiungere l’alimento', 'Riprova.');
      return;
    } finally {
      writing.current = false;
    }
    successHaptic();
    // Prima di chiudere il foglio, per non perdere il ritorno della finestra.
    const ready = sheetOpen && !leave ? windowBack() : Promise.resolve();
    setSheetOpen(false);
    if (leave) {
      router.dismissTo(planId ? '/piano' : '/');
      return;
    }
    // "Anche in un altro pasto" si somma a ciò che l'esito dice già.
    const before = added?.key === key ? added : null;
    const next: MenuAdded = {
      food: detail,
      amount,
      meals: [...(before?.meals ?? []), to],
      plan: planId !== undefined,
      ids: [...(before?.ids ?? []), id],
    };
    menu.hold();
    if (onAdded?.(next, ready)) menu.restart();
    else setAdded({ ...next, key });
  }

  /** Tutto o niente. Restituisce true se non resta niente da annullare. */
  async function undo(what: MenuAdded): Promise<boolean> {
    if (userId === undefined || writing.current) return false;
    writing.current = true;
    try {
      if (what.plan) {
        await deletePlanItems(db, userId, what.ids, new Date());
      } else {
        const outcome = await undoEntries(db, {
          userId,
          undo: { kind: 'remove', ids: what.ids },
          now: new Date(),
        });
        if (outcome !== 'done') {
          // L'alimento c'è ancora: riproporre le quantità farebbe aggiungere due volte.
          Alert.alert('Impossibile annullare la modifica', undoRefusal(outcome));
          menu.close();
          return true;
        }
      }
    } catch (error: unknown) {
      console.error('Aggiunta non annullata', error);
      Alert.alert('Impossibile annullare la modifica', 'Riprova.');
      return false;
    } finally {
      writing.current = false;
    }
    AccessibilityInfo.announceForAccessibility('Modifica annullata');
    // Torna il menù, con le stesse quantità.
    setAdded(null);
    return true;
  }

  return {
    menu,
    open: open && {
      ...open,
      slot,
      piece,
      day: planId ? null : registrationNow(date, new Date()).label,
      amounts: menuAmounts({
        lasts: open.lasts,
        mealSlotId: slot?.id,
        weight: piece?.weight ?? null,
        recipeWeightG: open.recipe?.totalWeightG ?? null,
        unit: open.detail?.baseUnit ?? 'g',
      }),
    },
    plan: planId !== undefined,
    /** L'esito al posto del menù. */
    added: added !== null && added.key === open?.key ? added : null,
    press,
    add,
    undo,
    onMeal,
    onCard,
    rememberPiece: remember,
    sheetOpen: sheetOpen && open !== null,
    setSheetOpen,
    /** La lista riparte dall'alto, per un'altra ricerca o sezione: il menù si chiude. */
    restart: () => {
      forget();
      menu.restart();
    },
    /** Per la lista e la vista che la contiene, come in `useRowMenu`. */
    onScroll: menu.onScroll,
    bottomSpace: menu.bottomSpace,
    // I tocchi nel foglio risalgono fin lì anche se sta in un Modal: non chiudono il menù sotto.
    outside: sheetOpen ? null : menu.outside,
    /** Per la riga: se il suo menù è aperto. */
    state: (key: string) => (open?.key === key ? ('open' as const) : ('closed' as const)),
  };
}

export type FoodMenuControls = ReturnType<typeof useFoodMenu>;
