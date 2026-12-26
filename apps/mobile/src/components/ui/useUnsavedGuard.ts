import { usePreventRemove } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

/**
 * Chiede conferma prima di uscire da un modulo cambiato e non salvato: vale per "Indietro", tasto e
 * gesto di Android. Cambiare sessione o consenso non passa di qui: chiude e basta. Restituisce ciò
 * che spegne la domanda: si chiama a scrittura riuscita, subito prima di navigare. Mentre si salva
 * non si esce: se ne va la schermata da sola, o resta con il suo errore.
 */
export function useUnsavedGuard(changed: boolean, saving: boolean): () => void {
  const [released, setReleased] = useState(false);
  const allowRemoval = usePreventRemove(!released && (changed || saving), ({ repeat }) => {
    if (saving) return;
    Alert.alert('Uscire senza salvare?', 'Le modifiche inserite vanno perse.', [
      { text: 'Continua a modificare', style: 'cancel' },
      {
        text: 'Esci',
        style: 'destructive',
        onPress: () => {
          setReleased(true);
          repeat();
        },
      },
    ]);
  });
  return useCallback(() => {
    setReleased(true);
    allowRemoval();
  }, [allowRemoval]);
}
