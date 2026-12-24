/**
 * Contro il doppio tocco sui pulsanti di Oggi che registrano (RF-44, RF-130): dopo la scrittura
 * restano a schermo finché la giornata non è riletta, e un secondo tocco copierebbe due volte o
 * chiuderebbe l'avviso con "Annulla".
 */

export interface GuardedTap {
  /**
   * Che cosa scrive il tocco: finché non è riletto, un altro tocco sulle stesse cose non vale.
   * `giorno:pasto` comprende ogni `giorno:pasto:alimento`.
   */
  keys: readonly string[];
  /** Gestisce da sé i propri errori. */
  write: () => Promise<void>;
  /**
   * Si rilegge anche dopo un errore: la schermata deve dire com'è davvero. Risponde quando i dati
   * nuovi sono a schermo: una lettura scartata non basta, il pulsante è ancora lì.
   */
  reread: () => Promise<void>;
}

const overlaps = (one: string, other: string) =>
  one === other || one.startsWith(`${other}:`) || other.startsWith(`${one}:`);

/**
 * Una scrittura alla volta. Durante la rilettura si può già toccare altro, per esempio la voce
 * prevista successiva.
 */
export function createTapGuard(): (tap: GuardedTap) => Promise<void> {
  let writing = false;
  let running = 0;
  const stale = new Set<string>();
  return async ({ keys, write, reread }) => {
    if (writing || keys.some((key) => [...stale].some((held) => overlaps(key, held)))) return;
    writing = true;
    running += 1;
    keys.forEach((key) => stale.add(key));
    try {
      try {
        await write();
      } finally {
        writing = false;
      }
      await reread();
    } finally {
      running -= 1;
      // Una rilettura superata da una più recente non aggiorna lo schermo: si libera con l'ultima.
      if (running === 0) stale.clear();
    }
  };
}
