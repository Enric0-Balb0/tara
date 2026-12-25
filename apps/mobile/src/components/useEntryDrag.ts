import { useFocusEffect } from 'expo-router';
import {
  type ComponentRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ScrollViewInstance, View } from 'react-native';
import {
  type AnimatedRef,
  Easing,
  type FrameInfo,
  ReduceMotion,
  scrollTo,
  useDerivedValue,
  useFrameCallback,
  useScrollOffset,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import {
  dropMeal,
  edgeSpeed,
  type ListView,
  type MealBand,
  restingPlace,
  samePlaces,
  scrolledTo,
} from '@/domain/entryDrag';
import { liftHaptic } from '@/theme/haptics';
import { touch } from '@/theme/layout';
import { curves, durations, LIFT_SLOP, SHEET_SPRING } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

type ViewRef = ComponentRef<typeof View>;

/** Nessun gesto, dito sulla voce, copia che si posa. Un gesto nuovo parte solo dal primo. */
const IDLE = 0;
const DRAGGING = 1;
const SETTLING = 2;

const standard = Easing.bezier(...curves.standard);
// Le dissolvenze restano anche con il movimento ridotto: di base Reanimated le toglierebbe.
const fade = { duration: durations.quick, easing: standard, reduceMotion: ReduceMotion.Never };

type ListRef = AnimatedRef<ScrollViewInstance>;

/** Dove sta una vista nel contenuto della lista: già disegnata, non ancora animata. */
function placeOf(list: ListRef, target: ViewRef | undefined): Omit<MealBand, 'id'> | null {
  const content = list.current?.getScrollResponder()?.getInnerViewRef();
  if (!target || !content) return null;
  const found = { top: 0, bottom: 0 };
  target.measureLayout(content, (_x, y, _width, height) => {
    found.top = y;
    found.bottom = y + height;
  });
  return found;
}

/** Il riquadro in cui si vede la lista, nelle coordinate del dito. */
function listFrame(list: ListRef): ListView | null {
  const frame = list.current?.getScrollResponder()?.getNativeScrollRef();
  if (!frame) return null;
  const found = { top: 0, height: 0 };
  frame.measure((_x, _y, _width, height, _pageX, pageY) => {
    found.top = pageY;
    found.height = height;
  });
  return found;
}

interface Options {
  list: ListRef;
  /** Il giorno nel titolo: se cambia il gesto si annulla. */
  day: string;
  /** Le voci in vista: se cambiano mentre si trascina, la copia torna al suo posto. */
  entries: readonly { id: string; mealSlotId: string }[];
  canLift: () => boolean;
  /** La voce si è appena sollevata. */
  onLift: () => void;
  /** Lasciata su un altro pasto: la schermata la sposta subito, poi scrive. */
  onDrop: (entryId: string, mealId: string) => void;
}

/**
 * Trascinare una voce di Oggi in un altro pasto (RF-44, docs/design.md, "Trascinare un alimento").
 * Dito, copia e scorrimento stanno sul thread dell'interfaccia; React sa solo quale voce è
 * sollevata. La schermata avvolge le voci in `<DragRow>`, mette `<DropTarget>` nei pasti su cui si
 * può lasciare e `<DragLayer>` sopra la lista.
 */
export function useEntryDrag(options: Options) {
  const { list, day, entries } = options;
  const { reduceMotion } = useTheme();
  const [lifted, setLifted] = useState<string | null>(null);
  // Lasciata su un altro pasto: dove si posa si misura quando la riga è già lì.
  const [landing, setLanding] = useState<{ id: string; mealId: string; velocity: number } | null>(
    null,
  );
  const live = useRef<'idle' | 'drag' | 'landing'>('idle');
  const rows = useRef(new Map<string, ViewRef>());
  const meals = useRef(new Map<string, ViewRef>());
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  const offset = useScrollOffset(list);
  const phase = useSharedValue(IDLE);
  const owner = useSharedValue<string | null>(null);
  /**
   * Il bordo alto della copia, nelle coordinate del dito, e dov'era quando si è sollevata. Mentre si
   * posa (`pinned`) ci è sommato lo scorrimento: la copia segue la lista, che può ancora muoversi
   * perché si accorcia o perché un menù si chiude.
   */
  const top = useSharedValue(0);
  const pinned = useSharedValue(false);
  const grabbedAt = useSharedValue(0);
  const finger = useSharedValue(0);
  const moved = useSharedValue(false);
  /** Il pasto evidenziato, quello della voce e tutti quelli su cui si può lasciare. */
  const over = useSharedValue<string | null>(null);
  const own = useSharedValue<string | null>(null);
  const bands = useSharedValue<readonly MealBand[]>([]);
  /** La riga originale, dentro il contenuto della lista; null finché non è misurata. */
  const home = useSharedValue<number | null>(null);
  const view = useSharedValue<ListView>({ top: 0, height: 0 });
  const contentHeight = useSharedValue(0);
  /** Dove si è fatta scorrere la lista: gli eventi di scorrimento arrivano un fotogramma dopo. */
  const scrolling = useSharedValue<number | null>(null);
  /** Quanto è cresciuta la copia, quanto si vede il suo fondo e quanto si vede lei. */
  const raise = useSharedValue(0);
  const plate = useSharedValue(1);
  const opacity = useSharedValue(1);

  const onFrame = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';
      if (phase.get() !== DRAGGING) return;
      const frame = view.get();
      const speed = moved.get() ? edgeSpeed(finger.get(), frame) : 0;
      let at = offset.get();
      if (speed === 0) {
        scrolling.set(null);
      } else {
        const from = scrolling.get() ?? at;
        at = scrolledTo({
          offset: from,
          speed,
          elapsed: timeSincePreviousFrame ?? 0,
          max: contentHeight.get() - frame.height,
        });
        scrolling.set(at);
        if (at !== from) scrollTo(list, 0, at, false);
      }
      over.set(
        dropMeal({
          finger: finger.get(),
          offset: at,
          view: frame,
          bands: bands.get(),
          own: own.get(),
        }),
      );
    },
    [list, phase, view, moved, finger, offset, scrolling, contentHeight, over, bands, own],
  );
  const { setActive } = useFrameCallback(onFrame, false);
  const shownTop = useDerivedValue(() => (pinned.get() ? top.get() - offset.get() : top.get()));

  /** Finito, comunque sia andata: la copia sparisce e la riga torna piena nello stesso disegno. */
  const end = useCallback(() => {
    live.current = 'idle';
    setActive(false);
    over.set(null);
    phase.set(IDLE);
    setLifted(null);
    setLanding(null);
  }, [setActive, over, phase]);

  /** Di netto, senza posare la copia: la riga su cui posarla non è più quella. */
  const cancel = useCallback(() => {
    if (live.current !== 'idle') end();
  }, [end]);

  /** `to` è sullo schermo, con la lista scorsa com'è adesso. */
  const settle = useCallback(
    (to: number, velocity: number, fades: boolean) => {
      'worklet';
      const scrolled = offset.get();
      top.set(top.get() + scrolled);
      pinned.set(true);
      if (reduceMotion || fades) {
        opacity.set(
          withTiming(0, fade, (finished) => {
            if (finished) scheduleOnRN(end);
          }),
        );
      }
      if (reduceMotion) return;
      raise.set(withTiming(0, fade));
      top.set(
        withSpring(to + scrolled, { ...SHEET_SPRING, velocity }, (landed) => {
          if (!landed || fades) return;
          // Posata sopra la riga, il fondo si dissolve: togliendo la copia non cambia niente.
          plate.set(
            withTiming(0, { ...fade, duration: durations.press }, (finished) => {
              if (finished) scheduleOnRN(end);
            }),
          );
        }),
      );
    },
    [reduceMotion, offset, opacity, raise, top, pinned, plate, end],
  );

  /** Sopra una riga del contenuto; se è fuori dalla vista la copia va da quella parte e svanisce. */
  const rest = useCallback(
    (at: number, velocity: number, fades: boolean) => {
      'worklet';
      const { to, seen } = restingPlace({
        at,
        offset: offset.get(),
        view: view.get(),
        row: touch.min,
      });
      settle(to, velocity, fades || !seen);
    },
    [view, offset, settle],
  );

  const goHome = useCallback(
    (velocity: number) => {
      'worklet';
      const at = home.get();
      if (at === null) settle(grabbedAt.get(), velocity, false);
      else rest(at, velocity, false);
    },
    [home, grabbedAt, settle, rest],
  );

  /** La giornata è cambiata sotto il dito: il gesto non vale più e la copia torna alla sua riga. */
  const interrupt = useCallback(
    (at: number | null) => {
      'worklet';
      if (phase.get() !== DRAGGING) return;
      phase.set(SETTLING);
      over.set(null);
      home.set(at);
      goHome(0);
    },
    [phase, over, home, goHome],
  );

  const land = useCallback(
    (at: number | null, velocity: number, fades: boolean) => {
      'worklet';
      if (at === null) settle(top.get(), 0, true);
      else rest(at, velocity, fades);
    },
    [settle, top, rest],
  );

  const measureView = useCallback(() => {
    const frame = listFrame(list);
    if (frame !== null) view.set(frame);
  }, [list, view]);

  const measure = useCallback(
    (id: string) => {
      measureView();
      own.set(latest.current.entries.find((entry) => entry.id === id)?.mealSlotId ?? null);
      home.set(placeOf(list, rows.current.get(id))?.top ?? null);
      bands.set(
        [...meals.current].flatMap(([mealId, meal]) => {
          const at = placeOf(list, meal);
          return at === null ? [] : [{ id: mealId, ...at }];
        }),
      );
    },
    [list, measureView, own, home, bands],
  );

  const begin = useCallback(
    (id: string) => {
      const { canLift, onLift, entries: shown } = latest.current;
      if (live.current !== 'idle' || !canLift() || !shown.some((entry) => entry.id === id)) {
        phase.set(IDLE);
        return;
      }
      live.current = 'drag';
      onLift();
      setLifted(id);
    },
    [phase],
  );

  const drop = useCallback((id: string, mealId: string, velocity: number) => {
    if (live.current !== 'drag') return;
    live.current = 'landing';
    latest.current.onDrop(id, mealId);
    setLanding({ id, mealId, velocity });
  }, []);

  // La copia è a schermo: la vibrazione parte con lei. I pasti si misurano adesso, dopo che il menù
  // aperto si è chiuso.
  useLayoutEffect(() => {
    if (lifted === null) return;
    liftHaptic();
    measure(lifted);
    if (!reduceMotion) raise.set(withTiming(1, { duration: durations.press, easing: standard }));
    setActive(true);
  }, [lifted, measure, raise, reduceMotion, setActive]);

  // La voce è già nel pasto nuovo: la copia ci si posa sopra. In un pasto chiuso in una riga non si
  // vede, e la copia si dissolve lì.
  useLayoutEffect(() => {
    if (landing === null) return;
    const row = rows.current.get(landing.id);
    const at = placeOf(list, row ?? meals.current.get(landing.mealId));
    scheduleOnUI(land, at?.top ?? null, landing.velocity, row === undefined);
  }, [landing, land, list]);

  // Riletta la giornata mentre si trascina: se le voci sono le stesse, per esempio dopo un "+", si
  // rimisurano i pasti; altrimenti il gesto si annulla. Si annulla anche se la riga non c'è più,
  // perché il suo pasto si è chiuso: con lei se n'è andato il gesto, che può non dire di essere finito.
  const shown = useRef(entries);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = entries;
    if (before === entries || lifted === null || live.current !== 'drag') return;
    if (samePlaces(before, entries)) {
      if (rows.current.has(lifted)) measure(lifted);
      else cancel();
    } else if (entries.some((entry) => entry.id === lifted)) {
      scheduleOnUI(interrupt, placeOf(list, rows.current.get(lifted))?.top ?? null);
    } else {
      cancel();
    }
  }, [entries, lifted, interrupt, cancel, measure, list]);

  useEffect(() => cancel, [day, cancel]);
  useFocusEffect(useCallback(() => cancel, [cancel]));

  /** Sul thread dell'interfaccia, dal gesto di una riga. `inside`: il dito dentro la riga. */
  const lift = useCallback(
    (id: string, at: number, inside: number) => {
      'worklet';
      if (phase.get() !== IDLE) return;
      phase.set(DRAGGING);
      owner.set(id);
      grabbedAt.set(at - inside);
      top.set(at - inside);
      pinned.set(false);
      finger.set(at);
      moved.set(false);
      over.set(null);
      bands.set([]);
      home.set(null);
      scrolling.set(null);
      raise.set(0);
      plate.set(1);
      opacity.set(1);
      scheduleOnRN(begin, id);
    },
    [
      phase,
      owner,
      grabbedAt,
      top,
      pinned,
      finger,
      moved,
      over,
      bands,
      home,
      scrolling,
      raise,
      plate,
      opacity,
      begin,
    ],
  );

  const follow = useCallback(
    (id: string, at: number, translation: number) => {
      'worklet';
      if (owner.get() !== id || phase.get() !== DRAGGING) return;
      finger.set(at);
      top.set(grabbedAt.get() + translation);
      if (Math.abs(translation) > LIFT_SLOP) moved.set(true);
    },
    [owner, phase, finger, top, grabbedAt, moved],
  );

  const release = useCallback(
    (id: string, canceled: boolean, velocity: number) => {
      'worklet';
      if (owner.get() !== id || phase.get() !== DRAGGING) return;
      const target = canceled ? null : over.get();
      phase.set(SETTLING);
      over.set(null);
      if (target === null) goHome(canceled ? 0 : velocity);
      else scheduleOnRN(drop, id, target, velocity);
    },
    [owner, phase, over, goHome, drop],
  );

  const attachRow = useCallback((id: string, row: ViewRef) => {
    const known = rows.current;
    known.set(id, row);
    return () => {
      // La stessa voce può essere già ricomparsa in un altro pasto.
      if (known.get(id) === row) known.delete(id);
    };
  }, []);
  const attachMeal = useCallback((id: string, meal: ViewRef) => {
    const known = meals.current;
    known.set(id, meal);
    return () => {
      if (known.get(id) === meal) known.delete(id);
    };
  }, []);

  return {
    /** L'id della voce sollevata, finché la copia non si è posata. */
    lifted,
    /** Per `DragRow`. */
    lift,
    follow,
    release,
    attachRow,
    /** Per `DropTarget`. */
    over,
    attachMeal,
    /** Per `DragLayer`. */
    copy: { top: shownTop, raise, plate, opacity },
    /** Per la lista. Un avviso che compare o se ne va sotto di lei ne cambia l'altezza. */
    onLayout: measureView,
    onContentSizeChange: (_width: number, height: number) => contentHeight.set(height),
  };
}

export type EntryDragControls = ReturnType<typeof useEntryDrag>;
