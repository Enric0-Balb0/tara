import { StyleSheet, View } from 'react-native';

import type { ReadView } from '@/domain/readView';
import { space } from '@/theme/layout';

import { Button } from './Button';
import { TaraText } from './TaraText';

interface Props {
  view: ReadView;
  /** Le parole dell'attesa lunga, es. "Caricamento della giornata in corso…". */
  waiting: string;
  /** Es. "Impossibile caricare la giornata."; sotto c'è "Riprova". */
  error: string;
  onRetry: () => void;
}

/**
 * Al posto dei dati che non ci sono (docs/design.md, "Lettura dei dati"): niente per un'attesa
 * breve, le parole se si allunga, l'errore con "Riprova" se la lettura fallisce.
 */
export function ReadNotice({ view, waiting, error, onRetry }: Props) {
  return (
    <View style={styles.notice}>
      {/* C'è anche vuota: il lettore dello schermo annuncia ciò che ci compare dentro. Senza
          collapsable={false} React Native la toglierebbe dall'albero nativo, e con lei l'annuncio. */}
      <View accessibilityLiveRegion="polite" collapsable={false}>
        {view === 'waiting' ? (
          <TaraText color="textSecondary" testID="lettura-in-corso">
            {waiting}
          </TaraText>
        ) : null}
        {view === 'error' ? (
          <TaraText color="error" testID="lettura-non-riuscita">
            {error}
          </TaraText>
        ) : null}
      </View>
      {view === 'error' ? (
        <Button label="Riprova" kind="secondary" onPress={onRetry} testID="riprova-lettura" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { gap: space.m, paddingVertical: space.m },
});
