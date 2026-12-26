import { SetupFlow } from '@/components/profilo/SetupFlow';
import { useFirstAccess } from '@/providers/FirstAccessProvider';

/**
 * Primo accesso guidato (RF-160): dopo il consenso e il ripristino, una volta sola, per chi non
 * ha ancora un target. Finito o saltato, la guardia di `_layout.tsx` apre l'app da sola.
 */
export default function FirstAccessScreen() {
  const { check, leave } = useFirstAccess();
  return (
    <SetupFlow
      first
      onDataArrived={check}
      onClose={() => leave()}
      onSaved={(edit) => leave(edit ? '/piano' : undefined)}
    />
  );
}
