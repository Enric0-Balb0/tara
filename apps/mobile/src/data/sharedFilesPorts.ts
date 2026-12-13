/**
 * La cache vera dei file condivisi (`sharedFiles.ts`) con expo-file-system.
 * Colla di piattaforma, fuori dai test di Vitest: la logica è in `sharedFiles.ts`.
 */
import { Directory, File, Paths } from 'expo-file-system';

import { SHARED_DIR, sharedFileName, type SharedFilesPorts } from './sharedFiles';

/**
 * Un file dentro `Paths.cache/tara-share`, creando la cartella se manca. Ogni file scritto per
 * condividere dati personali passa da qui, così l'uscita lo cancella.
 */
export function sharedFile(name: string): File {
  const directory = new Directory(Paths.cache, SHARED_DIR);
  directory.create({ idempotent: true, intermediates: true });
  return new File(directory, sharedFileName(name));
}

/** Svuota `tara-share` (la cartella si ricrea al prossimo `sharedFile`). */
export function clearSharedDirectory(): void {
  const directory = new Directory(Paths.cache, SHARED_DIR);
  if (directory.exists) directory.delete();
}

export const sharedFilesPorts: SharedFilesPorts = {
  list: async () =>
    Paths.cache.list().map((entry) => ({
      name: entry.name,
      async remove() {
        // Directory.delete toglie anche il contenuto; una voce già sparita va bene.
        if (entry.exists) entry.delete();
      },
    })),
};
