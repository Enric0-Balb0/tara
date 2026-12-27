/**
 * Logica della guardia del consenso (RNF-09a), senza React: `ConsentProvider` la usa a ogni
 * render, i test la provano sul database vero.
 */

import type { ConsentRow } from '@/domain/consent';

/** Il consenso letto per un utente (null: nessuno ha fatto l'accesso). */
export interface ConsentSnapshot {
  userId: string | null;
  latest: ConsentRow | null;
}

/**
 * Lo stato per l'utente di adesso: lo stesso oggetto se l'utente non è cambiato, altrimenti
 * il suo consenso riletto. Il consenso di un utente non vale mai per un altro.
 */
export function syncConsent(
  state: ConsentSnapshot,
  userId: string | null,
  read: (userId: string) => ConsentRow | null,
): ConsentSnapshot {
  if (state.userId === userId) return state;
  return { userId, latest: userId === null ? null : read(userId) };
}

/**
 * Il consenso riletto dopo un giro di sincronizzazione, che può aver portato una revoca fatta
 * su un altro telefono. Se non è cambiato resta lo stesso oggetto: un consenso "nuovo" fa
 * ripartire i giri fermi per il consenso (`SyncProvider`), e si ripeterebbero all'infinito.
 */
export function refreshConsent(
  state: ConsentSnapshot,
  read: (userId: string) => ConsentRow | null,
): ConsentSnapshot {
  if (state.userId === null) return state;
  const latest = read(state.userId);
  return JSON.stringify(latest) === JSON.stringify(state.latest) ? state : { ...state, latest };
}

export type GateScreen = 'accesso' | 'consenso' | 'primo-accesso' | 'app';

/**
 * Cosa apre `_layout.tsx`: l'accesso, solo il consenso, il primo accesso guidato (RF-160),
 * oppure l'app.
 */
export function consentGate(
  signedIn: boolean,
  needed: boolean,
  firstAccess = false,
): GateScreen {
  if (!signedIn) return 'accesso';
  if (needed) return 'consenso';
  return firstAccess ? 'primo-accesso' : 'app';
}
