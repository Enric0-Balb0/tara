import { StyleSheet, View } from 'react-native';

import type { SavedMealItem } from '@/data/savedMealsStore';
import { space } from '@/theme/layout';

import { StateTag } from './StateTag';
import { TaraText } from '../ui/TaraText';

interface Props {
  item: Pick<SavedMealItem, 'foodName' | 'foodState' | 'isRecipe'>;
  /** L'alimento non c'è più: il nome in secondario. */
  missing?: boolean;
}

/**
 * Il nome di una voce di un pasto salvato, con "ricetta" sotto se lo è: in un pasto stanno
 * alimenti e ricette insieme (RF-30), e si devono distinguere.
 */
export function SavedMealItemName({ item, missing = false }: Props) {
  return (
    <View style={styles.wrapper}>
      <View style={styles.name}>
        <TaraText
          numberOfLines={2}
          color={missing ? 'textSecondary' : 'text'}
          style={styles.shrink}
        >
          {item.foodName}
        </TaraText>
        {missing ? null : <StateTag state={item.foodState} />}
      </View>
      {item.isRecipe ? (
        <TaraText variant="minimum" color="textSecondary">
          ricetta
        </TaraText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Con il nome su due righe e "ricetta" sotto, il testo non tocca la linea della riga.
  wrapper: { flex: 1, paddingVertical: space.xs },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  shrink: { flexShrink: 1 },
});
