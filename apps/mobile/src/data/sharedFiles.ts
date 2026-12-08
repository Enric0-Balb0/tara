/**
 * File con dati personali scritti per condividerli (export JSON, immagine della giornata):
 * stanno tutti in una cartella della cache, `tara-share`, e a ogni uscita si cancellano
 * (RNF-15); l'export svuota la cartella anche prima di scrivere il suo file. La pulizia toglie
 * anche le immagini che react-native-view-shot lascia in cima alla cache con il suo nome
 * predefinito, così l'immagine della giornata è coperta anche prima di finire in `tara-share`.
 *
 * Logica pura con la cache come porta: la colla di expo-file-system è in `sharedFilesPorts.ts`.
 */

/** La cartella dei file condivisi, dentro la cache dell'app. */
export const SHARED_DIR = 'tara-share';

/** Il prefisso del file temporaneo predefinito di react-native-view-shot (`tmpfile`). */
export const SNAPSHOT_PREFIX = 'ReactNative-snapshot-image';

/** Una voce in cima alla cartella della cache: file o cartella (questa si toglie tutta). */
export interface CacheEntry {
  readonly name: string;
  remove(): Promise<void>;
}

export interface SharedFilesPorts {
  /** Le voci in cima alla cartella della cache. */
  list(): Promise<CacheEntry[]>;
}

function isShared(name: string): boolean {
  return name === SHARED_DIR || name.startsWith(SNAPSHOT_PREFIX);
}

/**
 * Cancella `tara-share` e le immagini di view-shot. Un file che non si cancella non ferma
 * gli altri; alla fine arriva un errore che lo dice (con la prima causa), così chi pulisce
 * per davvero (l'uscita con la pulizia) non esce lasciando file indietro.
 */
export async function clearSharedFiles(ports: SharedFilesPorts): Promise<void> {
  const failures: unknown[] = [];
  for (const entry of await ports.list()) {
    if (!isShared(entry.name)) continue;
    try {
      await entry.remove();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Non sono riuscito a cancellare ${failures.length} file condivisi.`, {
      cause: failures[0],
    });
  }
}

/**
 * Il nome di un file in `tara-share`, controllato: niente percorsi, così ogni file condiviso
 * resta nella cartella che la pulizia conosce.
 */
export function sharedFileName(name: string): string {
  if (name === '' || name === '.' || name === '..' || /[/\\]/.test(name)) {
    throw new Error('Il nome di un file condiviso non può essere un percorso.');
  }
  return name;
}
