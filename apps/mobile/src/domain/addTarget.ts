/**
 * Dove andrà l'alimento che si sta scegliendo: ricerca, scanner, scheda e modulo di un alimento
 * nuovo se lo passano nei parametri della route. E, da lì, che cosa si può fare salvandolo.
 */

// `type` e non `interface`: i parametri della route vogliono un tipo con chiavi qualsiasi.
export type AddTarget = {
  /** Il pasto, con `date` nel diario o con `plan` in un tipo di giornata del piano (RF-130). */
  slot?: string;
  date?: string;
  plan?: string;
  /** Un ingrediente della ricetta in modifica (RF-20). */
  ricetta?: string;
  /** Un pasto salvato (RF-33); `nomePasto` c'è se è ancora da creare. */
  pasto?: string;
  nomePasto?: string;
  /** Si tiene in Dispensa, senza registrarlo. */
  dispensa?: string;
};

const KEYS = ['slot', 'date', 'plan', 'ricetta', 'pasto', 'nomePasto', 'dispensa'] as const;

/** Solo la destinazione, senza gli altri parametri né le chiavi vuote. */
export function addTarget(params: AddTarget): AddTarget {
  return Object.fromEntries(KEYS.flatMap((key) => (params[key] ? [[key, params[key]]] : [])));
}

/** `pantry`: si salva e basta. `sheet`: si salva e si apre la scheda con il foglio della quantità. */
export type SaveThen = 'pantry' | 'sheet';

export interface SaveAction {
  then: SaveThen;
  label: string;
}

/**
 * I pulsanti in fondo al modulo di un alimento; l'ultimo è il principale. Chi lo crea dallo scanner
 * o dalla ricerca (`from`) può volerlo solo tenere in Dispensa. Se invece è partito da un pasto, dal
 * piano o da una ricetta, la quantità serve.
 */
export function saveActions(
  target: AddTarget & { from?: string; editing: boolean },
): readonly SaveAction[] {
  if (target.editing) return [{ then: 'pantry', label: 'Salva le modifiche' }];
  const pantry: SaveAction = { then: 'pantry', label: 'Salva nella Dispensa' };
  const choosing = target.from === 'cerca' || target.from === 'scansiona';
  if (target.dispensa || !choosing) return [pantry];
  if (target.slot || target.plan || target.ricetta || target.pasto) {
    return [{ then: 'sheet', label: 'Salva e continua' }];
  }
  return [pantry, { then: 'sheet', label: 'Aggiungi a un pasto' }];
}
