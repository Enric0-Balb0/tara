/**
 * "Scarica i miei dati" (RNF-09c): l'export JSON dell'utente scritto in un file temporaneo e
 * passato al foglio di condivisione del telefono; il file si cancella sempre, a condivisione
 * finita o fallita (RNF-15). Logica pura con file e condivisione come porte; la colla di
 * expo-file-system e expo-sharing è nella schermata Privacy.
 */
import { toLocalDate } from "@/domain/diary";
import { exportPersonalData } from "./privacyStore";
import type { SqlDatabase } from "./sql";

/** Il telefono non offre la condivisione di file. */
export class SharingUnavailableError extends Error {
  constructor() {
    super("Condivisione non disponibile");
    this.name = "SharingUnavailableError";
  }
}

/** Un file temporaneo scritto: il suo indirizzo e come cancellarlo. */
export interface WrittenFile {
  readonly uri: string;
  remove(): void;
}

export interface ShareablePorts {
  isSharingAvailable(): Promise<boolean>;
  writeFile(name: string, text: string): Promise<WrittenFile>;
  share(uri: string): Promise<void>;
}

/** `tara-export-AAAA-MM-GG.json`, con il giorno locale del telefono. */
export function exportFileName(now: Date): string {
  return `tara-export-${toLocalDate(now)}.json`;
}

/**
 * Esporta i dati dell'utente e li condivide. Se la condivisione non c'è, non scrive niente.
 * Il file si cancella sempre; un errore nel cancellare non copre l'esito della condivisione.
 */
export async function sharePersonalExport(
  args: { db: SqlDatabase; userId: string; now: Date } & ShareablePorts,
): Promise<void> {
  const { db, userId, now, isSharingAvailable, writeFile, share } = args;
  if (!(await isSharingAvailable())) throw new SharingUnavailableError();
  const data = await exportPersonalData(db, userId, now);
  const file = await writeFile(
    exportFileName(now),
    JSON.stringify(data, null, 2),
  );
  try {
    await share(file.uri);
  } finally {
    try {
      file.remove();
    } catch (error) {
      console.error("File dell’export non cancellato", error);
    }
  }
}
