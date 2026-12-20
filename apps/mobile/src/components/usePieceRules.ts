import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { useDatabase } from '@/data/DatabaseProvider';
import { pieceRules, savePieceWeight } from '@/data/piecesStore';
import { useSession } from '@/data/SessionProvider';
import { type PieceRule, pieceToRemember, type PieceWeight } from '@/domain/pieces';

/**
 * Come si contano a pezzi gli alimenti in vista (RF-41), per id, e come ricordare il peso di un
 * pezzo scritto nel foglio. Si rilegge tornando alla schermata: la porzione di un alimento
 * personale si cambia anche dal suo form. Un alimento non ancora letto manca.
 */
export function usePieceRules(foodIds: readonly string[]): {
  rules: Readonly<Record<string, PieceRule>>;
  /** `shown` è il peso che il foglio mostrava prima della modifica. */
  remember: (foodId: string, weight: PieceWeight, shown: PieceWeight | null) => void;
} {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const [rules, setRules] = useState<Record<string, PieceRule>>({});
  // Come testo: un elenco nuovo a ogni render con gli stessi alimenti non fa rileggere.
  const wanted = [...new Set(foodIds)].sort().join(',');

  const load = useCallback(async () => {
    if (userId === undefined || wanted === '') return null;
    return pieceRules(db, userId, wanted.split(','));
  }, [db, userId, wanted]);

  useFocusEffect(
    useCallback(() => {
      let current = true;
      void load()
        .then((read) => {
          if (current && read !== null) setRules(read);
        })
        .catch((error: unknown) => console.error('Pezzi non letti', error));
      return () => {
        current = false;
      };
    }, [load]),
  );

  const remember = useCallback(
    (foodId: string, weight: PieceWeight, shown: PieceWeight | null) => {
      if (userId === undefined) return;
      const next = pieceToRemember(weight, shown, rules[foodId]?.weight ?? null);
      void savePieceWeight(db, userId, foodId, next, new Date())
        .then(load)
        .then((read) => {
          if (read !== null) setRules(read);
        })
        .catch((error: unknown) => {
          // La voce si registra lo stesso con questo peso: solo la prossima volta lo richiede.
          console.error('Peso del pezzo non salvato', error);
          Alert.alert(
            'Peso del pezzo non salvato',
            'Vale per questa voce, ma il telefono non è riuscito a ricordarlo.',
          );
        });
    },
    [db, userId, load, rules],
  );

  return { rules, remember };
}
