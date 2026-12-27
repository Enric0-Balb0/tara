/**
 * "Scarica i miei dati" (RNF-09c): l'export JSON dell'utente scritto in un file temporaneo e
 * passato al foglio di condivisione del telefono. Il file non si cancella appena il foglio si
 * chiude: su Android l'app scelta può leggerlo dopo. Resta nella cache (`tara-share`) fino al
 * prossimo export, che toglie i file precedenti prima di scrivere, o fino all'uscita, che
 * svuota la cartella (RNF-15). Logica pura con file e condivisione come porte; la colla di
 * expo-file-system e expo-sharing è in `PersonalDataActions`.
 */
import { toLocalDate } from '@/domain/diary';
import { exportPersonalData } from './privacyStore';
import type { SqlDatabase } from '../database/sql';

/** Il telefono non offre la condivisione di file. */
export class SharingUnavailableError extends Error {
  constructor() {
    super('Condivisione non disponibile');
    this.name = 'SharingUnavailableError';
  }
}

/** Un file temporaneo scritto: il suo indirizzo. */
export interface WrittenFile {
  readonly uri: string;
}

export interface ShareablePorts {
  isSharingAvailable(): Promise<boolean>;
  /** Toglie i file condivisi lasciati dagli export precedenti. */
  clearPrevious(): Promise<void>;
  writeFile(name: string, text: string): Promise<WrittenFile>;
  share(uri: string): Promise<void>;
}

/** `tara-export-AAAA-MM-GG.json`, con il giorno locale del telefono. */
export function exportFileName(now: Date): string {
  return `tara-export-${toLocalDate(now)}.json`;
}

/**
 * Esporta i dati dell'utente e li condivide. Se la condivisione non c'è, non tocca niente.
 * Prima di scrivere toglie i file degli export precedenti; se non ci riesce va avanti (li
 * toglie l'uscita) e lo scrive nel log.
 */
export async function sharePersonalExport(
  args: { db: SqlDatabase; userId: string; now: Date } & ShareablePorts,
): Promise<void> {
  const { db, userId, now, isSharingAvailable, clearPrevious, writeFile, share } = args;
  if (!(await isSharingAvailable())) throw new SharingUnavailableError();
  try {
    await clearPrevious();
  } catch (error) {
    console.warn('File dell’export precedente non cancellati', error);
  }
  const data = await exportPersonalData(db, userId, now);
  const file = await writeFile(exportFileName(now), JSON.stringify(data, null, 2));
  await share(file.uri);
}
