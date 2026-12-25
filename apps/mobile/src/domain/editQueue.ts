/**
 * Le modifiche alle voci di Oggi o del Piano, una alla volta e nell'ordine dei tocchi: "−" e "+" si ripetono
 * senza aspettare il database, perché la schermata mostra già il valore nuovo, e la giornata si
 * rilegge una volta sola alla fine.
 */

export interface QueuedEdit {
  /** Rifiuta se non riesce: allora le modifiche in attesa si scartano, non le ha viste nessuno. */
  write: () => Promise<void>;
  failed: (error: unknown) => void;
  /** Gestisce da sé i propri errori. */
  reread: () => Promise<void>;
  /** Quanto aspettare un'altra modifica prima di rileggere. */
  settleMs?: number;
}

export interface EditQueue {
  /** Vero se è stata scritta; risponde a giornata riletta dopo l'ultima modifica. */
  add: (edit: QueuedEdit) => Promise<boolean>;
  /** Risponde quando ogni modifica chiesta finora è scritta e riletta; subito se non ce ne sono. */
  idle: () => Promise<void>;
  /**
   * Da chiamare all'inizio di una lettura: dice poi se vale ancora. Una partita prima di una
   * modifica, o a metà, riporterebbe a schermo i valori di prima; la rilettura arriva da sé.
   */
  reading: () => () => boolean;
}

export function createEditQueue(): EditQueue {
  const waiting: { edit: QueuedEdit; done: (written: boolean) => void }[] = [];
  /** Chi aspetta la rilettura di ciò che è già scritto o scartato. */
  let reports: (() => void)[] = [];
  let running = false;
  let writing = false;
  let changes = 0;
  let wake = () => {};

  const settle = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  async function run() {
    let last: QueuedEdit | undefined;
    running = true;
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      const { edit, done } = next;
      let written = false;
      writing = true;
      try {
        await edit.write();
        written = true;
      } catch (error: unknown) {
        edit.failed(error);
        for (const skipped of waiting.splice(0)) reports.push(() => skipped.done(false));
      }
      writing = false;
      changes += 1;
      reports.push(() => done(written));
      last = edit;
      if (waiting.length === 0 && written && edit.settleMs) await settle(edit.settleMs);
    }
    running = false;
    // Fuori dalla fila: una modifica chiesta mentre si rilegge si scrive subito, e rilegge lei.
    const seen = changes;
    await last?.reread();
    if (changes !== seen) return;
    const ready = reports;
    reports = [];
    ready.forEach((report) => report());
  }

  return {
    add: (edit) =>
      new Promise((done) => {
        changes += 1;
        waiting.push({ edit, done });
        wake();
        if (!running) void run();
      }),
    idle: () =>
      new Promise((resolve) => {
        if (running || reports.length > 0) reports.push(resolve);
        else resolve();
      }),
    reading: () => {
      const seen = changes;
      return () => !writing && waiting.length === 0 && changes === seen;
    },
  };
}
