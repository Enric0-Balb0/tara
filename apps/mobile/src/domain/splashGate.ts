/**
 * Quanto resta la schermata di avvio (docs/design.md, "Icona e avvio"): finché la prima
 * schermata, o l'errore del database, è disegnata. Mai per sempre: se qualcosa si blocca,
 * scaduto il limite si toglie da sola.
 */

/** Più lungo di un avvio lento, compresa la prima cifratura del database. */
export const SPLASH_LIMIT_MS = 10_000;

export interface SplashPorts {
  hide: () => void;
  /** Esegue più tardi; restituisce come annullare. */
  later: (run: () => void, ms: number) => () => void;
}

export function splashGate({ hide, later }: SplashPorts): { open: () => void } {
  let hidden = false;
  const hideOnce = () => {
    if (hidden) return;
    hidden = true;
    hide();
  };
  const cancel = later(hideOnce, SPLASH_LIMIT_MS);
  return {
    open: () => {
      if (hidden) return;
      cancel();
      hideOnce();
    },
  };
}
