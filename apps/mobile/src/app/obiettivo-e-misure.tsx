import { useRouter } from 'expo-router';

import { SetupFlow } from '@/components/profilo/SetupFlow';

/**
 * "Obiettivo e dati personali" (RF-160), dal Profilo: le tre schermate del primo accesso con i dati
 * salvati. Chiudere senza confermare non cambia niente.
 */
export default function GoalAndMeasuresScreen() {
  const router = useRouter();
  return (
    <SetupFlow
      onClose={() => router.back()}
      onSaved={(edit) => (edit ? router.dismissTo('/piano') : router.back())}
    />
  );
}
