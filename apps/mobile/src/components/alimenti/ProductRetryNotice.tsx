import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ProgressTrack } from '@/components/ui/ProgressTrack';
import { TaraText } from '@/components/ui/TaraText';
import { canRetry, type EmptyReason } from '@/data/barcodeChain';
import type { RetryState } from '@/data/productRetry';
import { space } from '@/theme/layout';

export const PRODUCT_WAITING = 'Ricerca del prodotto in corso…';
export const PRODUCT_WAITING_LONG = 'La ricerca può richiedere fino a un minuto.';

interface Props {
  state: RetryState | null;
  /** Il messaggio, secondo perché non c'è un prodotto. */
  text: (reason: EmptyReason) => string;
  /** Senza, "Riprova" non c'è. */
  onRetry?: () => void;
  /** Il prodotto trovato è nei campi: false se si è scelto di tenere ciò che era scritto. */
  filled: boolean;
  testID: string;
}

/**
 * In cima a un form aperto dallo scanner senza un prodotto (RF-10): perché è vuoto e, se la
 * ricerca non è riuscita, "Riprova". Mentre cerca il form resta usabile.
 */
export function ProductRetryNotice({ state, text, onRetry, filled, testID }: Props) {
  if (state === null || (state === 'found' && !filled)) return null;
  return (
    <View style={styles.notice}>
      {/* collapsable={false}: senza, React Native la toglie dall'albero nativo e con lei l'annuncio. */}
      <View accessibilityLiveRegion="polite" collapsable={false} testID={testID}>
        {state === 'searching' ? (
          <View style={styles.searching}>
            <ProgressTrack fraction={null} accessibilityLabel={PRODUCT_WAITING} />
            <TaraText variant="bodyStrong">{PRODUCT_WAITING}</TaraText>
            <TaraText variant="caption" color="textSecondary">
              {PRODUCT_WAITING_LONG}
            </TaraText>
          </View>
        ) : state === 'found' ? (
          <View style={styles.row}>
            <Icon name="check" color="text" size={20} />
            <TaraText style={styles.text}>Prodotto trovato</TaraText>
          </View>
        ) : (
          <View style={styles.row}>
            <Icon name="alert" color="review" size={20} />
            <TaraText color="review" style={styles.text}>
              {text(state)}
            </TaraText>
          </View>
        )}
      </View>
      {onRetry !== undefined && state !== 'searching' && state !== 'found' && canRetry(state) ? (
        <Button label="Riprova" kind="secondary" onPress={onRetry} testID="riprova-prodotto" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { gap: space.m },
  searching: { gap: space.xs },
  row: { flexDirection: 'row', gap: space.s, alignItems: 'flex-start' },
  text: { flex: 1 },
});
