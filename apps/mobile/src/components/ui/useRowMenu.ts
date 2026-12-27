import { useFocusEffect } from 'expo-router';
import {
  type ComponentRef,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  BackHandler,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollResponderType,
  type View,
} from 'react-native';

import {
  backMenu,
  closedOffset,
  enterMenu,
  type OpenMenu,
  revealOffset,
  toggleMenu,
} from '@/domain/rowMenu';
import { stepSettled } from '@/domain/stepGuard';
import { space, touch } from '@/theme/layout';
import { SCROLL_SETTLE_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

/** Spazio sopra e sotto il riquadro. */
export const MENU_MARGIN = { top: space.xs, bottom: space.s } as const;

/**
 * Posto in più in fondo alla lista con un menù aperto. Per tenere fermo l'ultimo menù mentre sopra
 * entra una riga la lista deve poter scorrere, e Android scorre prima di allungarla.
 */
const HOLD_SPACE = 2 * touch.min + space.xxxl;

/** ScrollView, FlatList e SectionList. */
type ScrollableRef = RefObject<{
  getScrollResponder: () => ScrollResponderType | null | undefined;
} | null>;

interface Options {
  /**
   * La riga che al posto del menù mostra un esito: con lei aperta il tasto indietro non è del menù
   * ed esce subito dalla schermata.
   */
  doneKey?: string | null;
  /** Quanto del fondo della lista sta sotto la barra di sistema: il menù si vede sopra. */
  bottomInset?: number;
}

/**
 * Il menù che si apre sotto una riga (docs/design.md, "Menù di riga"): uno solo per schermata. Tiene
 * quale è aperto e a che livello, il tasto indietro, il doppio tocco e lo scorrimento. La schermata
 * mette `<RowMenu>` sotto la riga con `openKey` e passa alla lista `onScroll` e `bottomSpace`. Chi
 * cambia giorno, sezione o ricerca chiama `close`; uscendo dalla schermata si chiude da solo.
 */
export function useRowMenu(
  listRef: ScrollableRef,
  { doneKey = null, bottomInset = 0 }: Options = {},
) {
  const { reduceMotion } = useTheme();
  const [open, setOpen] = useState<OpenMenu | null>(null);
  const [still, setStill] = useState(false);
  // Appena chiuso: il posto che occupava, finché non si è scorsi via.
  const [leaving, setLeaving] = useState(0);
  const box = useRef<ComponentRef<typeof View>>(null);
  const offset = useRef(0);
  const changedAt = useRef<number | null>(null);
  const heldTop = useRef<number | null>(null);

  /** La lista dopo l'ultimo disegno, prima delle animazioni: React Native risponde subito. */
  const measureList = useCallback(() => {
    const scroll = listRef.current?.getScrollResponder();
    const content = scroll?.getInnerViewRef();
    const frame = scroll?.getNativeScrollRef();
    if (!scroll || !content || !frame) return null;
    const found = { content: 0, viewport: 0 };
    content.measure((_x, _y, _width, height) => {
      found.content = height;
    });
    frame.measure((_x, _y, _width, height) => {
      found.viewport = height;
    });
    const scrollTo = (y: number, animated: boolean) => {
      if (!animated) offset.current = y;
      scroll.scrollTo({ y, animated });
    };
    return { ...found, inner: content, scrollTo };
  }, [listRef]);

  /** La lista e il riquadro aperto. */
  const measure = useCallback(() => {
    const list = measureList();
    if (list === null || box.current === null) return null;
    const found = { top: 0, height: 0 };
    // Dal contenuto e non dalla finestra: così lo scorrimento in corso non conta.
    box.current.measureLayout(list.inner, (_x, y, _width, height) => {
      found.top = y;
      found.height = height;
    });
    return { ...list, ...found };
  }, [measureList]);

  const attach = useCallback((view: ComponentRef<typeof View> | null) => {
    box.current = view;
    if (view !== null) return;
    // La riga non c'è più, per esempio perché il pasto si è chiuso: con lei il suo menù. Passando
    // a un'altra riga, invece, tra un attimo c'è già il riquadro nuovo.
    setTimeout(() => {
      if (box.current === null) setOpen(null);
    }, 0);
  }, []);

  const settled = useCallback(() => stepSettled(changedAt.current, Date.now()), []);

  /** Quanto si accorcia la lista chiudendo. Con il movimento ridotto si accorcia subito. */
  const room = useCallback(() => {
    const at = reduceMotion ? null : measure();
    return at === null ? 0 : at.height + MENU_MARGIN.top + MENU_MARGIN.bottom + HOLD_SPACE;
  }, [measure, reduceMotion]);

  const change = useCallback(
    (next: OpenMenu | null) => {
      changedAt.current = Date.now();
      heldTop.current = null;
      setStill(false);
      setLeaving(next === null ? room() : 0);
      setOpen(next);
    },
    [room],
  );

  const close = useCallback(() => {
    if (box.current !== null) change(null);
  }, [change]);

  /** Chiude quando la lista riparte dall'alto con righe nuove: niente scorrimento da accompagnare. */
  const restart = useCallback(() => {
    offset.current = 0;
    if (box.current === null) return;
    change(null);
    setLeaving(0);
  }, [change]);

  useFocusEffect(useCallback(() => close, [close]));

  useEffect(() => {
    if (open === null || open.key === doneKey) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      change(backMenu(open));
      return true;
    });
    return () => subscription.remove();
  }, [open, doneKey, change]);

  // Appena aperto, o cambiato livello: si scorre quanto basta per vederlo tutto, con la sua riga.
  useLayoutEffect(() => {
    if (open === null) return undefined;
    const at = measure();
    if (at === null) return undefined;
    const target = revealOffset({
      offset: offset.current,
      viewport: at.viewport - bottomInset,
      top: at.top - MENU_MARGIN.top - touch.min,
      bottom: at.top + at.height + MENU_MARGIN.bottom,
    });
    if (target === offset.current) return undefined;
    if (!reduceMotion) {
      at.scrollTo(target, true);
      return undefined;
    }
    // Senza animazione si aspetta che la lista si sia allungata: Android scorre solo fin dove c'è.
    const frame = requestAnimationFrame(() => at.scrollTo(target, false));
    return () => cancelAnimationFrame(frame);
  }, [open, measure, reduceMotion, bottomInset]);

  // Appena chiuso: accorciando la lista il telefono salterebbe alla nuova fine, quindi ci si scorre e
  // poi si accorcia. Si misura qui, dopo il disegno, perché insieme possono essere entrate righe.
  useLayoutEffect(() => {
    if (leaving === 0) return undefined;
    const at = measureList();
    if (at !== null) {
      const target = closedOffset({ ...at, offset: offset.current, removed: leaving });
      if (target !== offset.current) at.scrollTo(target, true);
    }
    const timer = setTimeout(() => setLeaving(0), SCROLL_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [leaving, measureList]);

  // Dopo ogni disegno, prima che si veda: la lista scorre di quanto si è spostato il menù.
  useLayoutEffect(() => {
    if (heldTop.current === null) return;
    const at = measure();
    if (at === null || Math.abs(at.top - heldTop.current) < 0.5) return;
    const target = Math.max(0, offset.current + at.top - heldTop.current);
    heldTop.current = at.top;
    at.scrollTo(target, false);
  });

  return {
    openKey: open?.key ?? null,
    level: open?.level ?? null,
    /** Il menù è tenuto fermo: ciò che sta sotto non deve scivolare al suo posto. */
    still: still && open !== null,
    /** Da aggiungere sotto il contenuto della lista. */
    bottomSpace: open === null ? leaving : HOLD_SPACE,
    /** Il `ref` del riquadro. */
    attach,
    /** Falso per 400 ms dopo un'apertura, una chiusura o un'aggiunta: è un doppio tocco. */
    settled,
    /** Tocco sulla riga. Restituisce se è valso. */
    toggle: (key: string) => {
      if (!settled()) return false;
      change(toggleMenu(open, key));
      return true;
    },
    enter: (level: string) => {
      if (settled()) change(enterMenu(open, level));
    },
    back: () => {
      if (settled()) change(backMenu(open));
    },
    close,
    restart,
    /**
     * Un pulsante del menù che agisce: il secondo tocco di un doppio tocco non vale. Se l'azione
     * scrive, nemmeno appena finita: sotto il dito può esserci già l'esito.
     */
    tap: (action: () => void | Promise<void>) => {
      if (!settled()) return;
      changedAt.current = Date.now();
      void Promise.resolve(action()).then(() => {
        changedAt.current = Date.now();
      });
    },
    /**
     * Da chiamare prima di un'aggiunta sopra il menù: finché non cambia resta sotto il dito. I 400
     * ms ripartono, anche se l'aggiunta viene dal foglio.
     */
    hold: () => {
      changedAt.current = Date.now();
      heldTop.current = measure()?.top ?? null;
      setStill(true);
    },
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y;
    },
    /** Per la vista che contiene la lista: un tocco su un punto vuoto chiude, scorrere no. */
    outside: {
      onStartShouldSetResponder: () => open !== null,
      onResponderRelease: () => {
        if (settled()) close();
      },
    },
  };
}

export type RowMenuControls = ReturnType<typeof useRowMenu>;
