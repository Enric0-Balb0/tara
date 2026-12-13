import type { RefObject } from 'react';

import type { DayImageHandle } from './DayImage';

/** Il nome del PNG in `tara-share`: uno per giorno, sovrascritto a ogni nuova condivisione. */
export function dayImageFileName(date: string): string {
  return `giornata-${date}.png`;
}

/**
 * Cattura la vista come PNG e apre il foglio di condivisione di sistema (RF-47). I moduli
 * nativi si caricano solo qui, al primo tocco: una build senza di loro mostra comunque Oggi
 * e fallisce soltanto quando si prova a condividere.
 *
 * Il file temporaneo di view-shot si sposta in `tara-share` (`sharedFile`), così l'uscita
 * dall'account lo cancella su Android e su iOS (RNF-15).
 */
export async function shareDayImage(
  target: RefObject<DayImageHandle | null>,
  date: string,
  isStillCurrent: () => boolean = () => true,
): Promise<void> {
  const [{ captureRef }, Sharing, { File }, { sharedFile }] = await Promise.all([
    import('react-native-view-shot'),
    import('expo-sharing'),
    import('expo-file-system'),
    import('@/data/sharedFilesPorts'),
  ]);
  if (!isStillCurrent()) throw new Error('Giorno cambiato durante la condivisione');
  if (target.current === null) throw new Error('Immagine della giornata non pronta');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Condivisione non disponibile');
  const captured = new File(
    await captureRef(target, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
    }),
  );
  const image = sharedFile(dayImageFileName(date));
  try {
    if (image.exists) image.delete();
    captured.move(image);
  } catch (error) {
    // Il PNG non deve restare fuori da tara-share: se lo spostamento fallisce, non si condivide.
    if (captured.exists) captured.delete();
    throw error;
  }
  await Sharing.shareAsync(image.uri, {
    mimeType: 'image/png',
    dialogTitle: `Giornata del ${date}`,
    UTI: 'public.png',
  });
}
