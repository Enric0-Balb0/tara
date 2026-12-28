/**
 * Che cosa dice la schermata del consenso (RNF-09a): la forma che prende per ogni utente, i
 * testi e l'elenco delle modifiche dell'informativa. Sono anche in docs/privacy/consenso.md, la
 * prova di che cosa si leggeva prima di accettare: un test controlla che coincidano.
 */

import { type ConsentRow, CURRENT_POLICY_VERSION } from './consent';
import { ofDate, toLocalDate } from './diary';
import { formatDate } from './format';

export interface PolicyChange {
  title: string;
  detail: string;
}

/**
 * Che cosa è cambiato in ogni versione dell'informativa, dalla più recente: lo legge chi aveva
 * accettato una versione precedente. Una versione nuova va aggiunta qui in cima. Prima del
 * 19/12/2026 c'è solo la versione iniziale, del 28/11/2026.
 */
export const POLICY_CHANGES: readonly { version: string; changes: readonly PolicyChange[] }[] = [
  {
    version: '2026-12-27',
    changes: [
      {
        title: 'Promemoria degli integratori',
        detail: 'Un uso in più dei dati, disattivato finché non lo attivi.',
      },
      {
        title: 'Dove stanno i promemoria',
        detail:
          'Quelli dei prossimi 14 giorni sono affidati ad Android, fuori dal database cifrato di Tara.',
      },
      {
        title: 'Chi può leggerli',
        detail:
          'Chi vede lo schermo, anche bloccato, e le app o gli orologi con accesso alle notifiche. I nomi degli integratori compaiono solo se li attivi.',
      },
    ],
  },
  {
    version: '2026-12-25',
    changes: [
      {
        title: 'Integratori',
        detail:
          'Dati in più, solo se li inserisci: nome, marca, dose, periodo, nota, valori dell’etichetta e, giorno per giorno, se li hai presi.',
      },
    ],
  },
  {
    version: '2026-12-22',
    changes: [
      {
        title: 'Nome',
        detail:
          'Può comparire in tutta l’app, non solo nel Profilo. Mai nell’immagine della giornata condivisa.',
      },
    ],
  },
  {
    version: '2026-12-20',
    changes: [
      {
        title: 'Obiettivo e dati personali',
        detail:
          'Dati in più, solo se scegli di fornirli: obiettivo, sesso, età, altezza, allenamenti a settimana e nome.',
      },
      {
        title: 'Target proposti',
        detail: 'Un uso in più dei dati: il calcolo di calorie e macronutrienti, fatto sul dispositivo.',
      },
    ],
  },
  {
    version: '2026-12-19',
    changes: [
      {
        title: 'Copia sul server',
        detail:
          'Dopo il consenso i dati si sincronizzano: una copia va su server nell’Unione europea, a Francoforte.',
      },
      {
        title: 'Lettore di codici a barre',
        detail:
          'Le immagini restano sul dispositivo. La libreria di Google che le legge invia a Google metriche tecniche.',
      },
      {
        title: 'Codice di accesso',
        detail: 'Lo invia Brevo, che riceve l’indirizzo email e il codice.',
      },
    ],
  },
];

/** Le modifiche arrivate dopo la versione accettata, anche se sono più di una versione. */
export function policyChangesSince(accepted: string): PolicyChange[] {
  // Le versioni sono date AAAA-MM-GG: l'ordine alfabetico è quello del tempo.
  return POLICY_CHANGES.filter(({ version }) => version > accepted).flatMap(({ changes }) => changes);
}

export type ConsentPage =
  /** La pagina normale; `notice` dice che un consenso c'era ed è stato revocato. */
  | { kind: 'first'; notice: string | null }
  /** L'informativa è cambiata: prima le modifiche, il resto in una riga che si apre. */
  | { kind: 'changed'; notice: string; changes: PolicyChange[] };

/** La forma della schermata per l'ultimo consenso dell'utente (`lastConsent`), o null. */
export function consentPage(last: ConsentRow | null): ConsentPage {
  if (last?.revoked_at != null) {
    return {
      kind: 'first',
      notice: `Consenso revocato il ${formatDate(new Date(last.revoked_at))}.`,
    };
  }
  if (last === null || last.deleted_at !== null || last.age_confirmed !== 1) {
    return { kind: 'first', notice: null };
  }
  const changes = policyChangesSince(last.policy_version);
  // Nessuna modifica: il consenso è per una versione più nuova, data su un telefono aggiornato.
  if (changes.length === 0) return { kind: 'first', notice: null };
  const given = ofDate(toLocalDate(new Date(last.granted_at)));
  return {
    kind: 'changed',
    notice: `L’informativa è cambiata. Per continuare serve di nuovo il consenso. L’ultimo è ${given}.`,
    changes,
  };
}

export const CONSENT_INTRO =
  'Tara usa dati relativi alla tua salute, solo per il funzionamento dell’app.';

/** Sotto "Leggi l’informativa": "Versione del 27 dicembre 2026". */
export const POLICY_DATE = `Versione ${ofDate(CURRENT_POLICY_VERSION)}`;

/** I quattro punti: la riga breve è sempre in vista, le frasi intere si aprono con un tocco. */
export const CONSENT_POINTS = [
  {
    icon: 'health',
    title: 'Quali dati',
    detail: 'Diario, peso, integratori e dati personali',
    paragraphs: [
      'Tara conserva il tuo diario, il peso, l’acqua, gli integratori, i tuoi obiettivi e i dati che scegli di fornire: sesso, età, altezza e allenamenti.',
    ],
  },
  {
    icon: 'trend',
    title: 'A che cosa servono',
    detail: 'Solo al funzionamento dell’app',
    paragraphs: [
      'Registrare pasti, acqua, integratori e peso, mostrare totali e andamenti, proporre i target. Ricordare gli integratori, solo se attivi i promemoria.',
      'Niente pubblicità, e i dati non vengono venduti.',
    ],
  },
  {
    icon: 'device',
    title: 'Dove stanno',
    detail: 'Sul dispositivo e su server nell’UE',
    paragraphs: [
      'Sul dispositivo stanno in un database cifrato. Dopo il consenso, con la sincronizzazione, una copia va su server nell’Unione europea, a Francoforte: serve a ritrovarli su un altro dispositivo.',
      'I promemoria, se li attivi, sono affidati ad Android, fuori dal database cifrato.',
      'I fornitori sono elencati nell’informativa.',
    ],
  },
  {
    icon: 'undo',
    title: 'Come cambiare idea',
    detail: 'Revoca ed eliminazione in ogni momento',
    paragraphs: [
      'In Profilo → Privacy e consensi si revoca il consenso, si scaricano i dati e si elimina l’account.',
      'Copia ed eliminazione sono disponibili anche senza consenso, da questa pagina.',
    ],
  },
] as const;

/** Le due conferme, separate e mai già selezionate: "Continua" le vuole entrambe. */
export const CHECKS = {
  health: 'Acconsento al trattamento dei miei dati di salute per usare Tara',
  adult: 'Ho almeno 18 anni',
} as const;
