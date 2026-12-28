import { useCanGoBack, useRouter } from 'expo-router';

import { PolicyDocument } from '@/components/profilo/PolicyDocument';
import { Button } from '@/components/ui/Button';

/** L'informativa dalla schermata del consenso, prima di decidere; con il consenso è `informativa.tsx`. */
export default function ConsentPolicyScreen() {
  const router = useRouter();
  // Aperta da un link con l'app chiusa, sotto non c'è il consenso (come in `i-tuoi-dati.tsx`).
  const canGoBack = useCanGoBack();
  return (
    <PolicyDocument>
      {canGoBack ? null : (
        <Button
          kind="quiet"
          label="Torna al consenso"
          onPress={() => router.replace('/consenso')}
        />
      )}
    </PolicyDocument>
  );
}
