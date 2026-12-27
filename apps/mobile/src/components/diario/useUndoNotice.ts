import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import {
  UNDO_NOTICE_MS,
  type Undoable,
  type UndoNotice,
  undoNotice,
  undoNoticeMs,
} from '@/domain/undoNotice';

/** Per quanto tenerlo, con le impostazioni di accessibilità di adesso; null: senza scadenza. */
async function noticeMs(): Promise<number | null> {
  try {
    const [screenReader, recommendedMs] = await Promise.all([
      AccessibilityInfo.isScreenReaderEnabled(),
      AccessibilityInfo.getRecommendedTimeoutMillis(UNDO_NOTICE_MS),
    ]);
    return undoNoticeMs({ screenReader, recommendedMs });
  } catch (error: unknown) {
    console.error('Impostazioni di accessibilità non lette', error);
    return UNDO_NOTICE_MS;
  }
}

/**
 * L'avviso con "Annulla" di una schermata che mostra il giorno `day`: scade da solo e si chiude
 * cambiando giorno. Chi scrive chiama `close` prima di ogni nuova scrittura e `show` dopo quelle
 * che si possono annullare.
 */
export function useUndoNotice(day: string) {
  const [notice, setNotice] = useState<UndoNotice | null>(null);
  const close = useCallback(() => setNotice(null), []);
  const show = useCallback(
    (on: string, action: Undoable) => setNotice(undoNotice(on, action)),
    [],
  );
  /** Rimette un avviso il cui annullamento non è riuscito: riparte anche il tempo. */
  const reopen = useCallback((failed: UndoNotice) => setNotice({ ...failed }), []);

  useEffect(() => {
    if (notice === null) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    void noticeMs().then((ms) => {
      if (active && ms !== null) timer = setTimeout(close, ms);
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [notice, close]);

  useEffect(() => close, [day, close]);

  // Una scrittura può finire dopo il cambio di giorno: il suo avviso non è di questo giorno.
  return { notice: notice?.day === day ? notice : null, show, close, reopen };
}
