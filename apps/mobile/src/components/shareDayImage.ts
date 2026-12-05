import type { RefObject } from 'react';

import type { DayImageHandle } from './DayImage';

/**
 * Cattura la vista come PNG e apre il foglio di condivisione di sistema (RF-47). I moduli
 * nativi si caricano solo qui, al primo tocco: una build senza di loro mostra comunque Oggi
 * e fallisce soltanto quando si prova a condividere.
 */
export async function shareDayImage(
  target: RefObject<DayImageHandle | null>,
  date: string,
  isStillCurrent: () => boolean = () => true,
): Promise<void> {
  const [{ captureRef }, Sharing] = await Promise.all([
    import('react-native-view-shot'),
    import('expo-sharing'),
  ]);
  if (!isStillCurrent()) throw new Error('Giorno cambiato durante la condivisione');
  if (target.current === null) throw new Error('Immagine della giornata non pronta');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Condivisione non disponibile');
  const uri = await captureRef(target, {
    format: 'png',
    quality: 1,
    result: 'tmpfile',
  });
  await Sharing.shareAsync(uri, {
    mimeType: 'image/png',
    dialogTitle: `Giornata del ${date}`,
    UTI: 'public.png',
  });
}
