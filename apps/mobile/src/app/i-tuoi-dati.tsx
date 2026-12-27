import { useCanGoBack, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { KeyboardScreen } from '@/components/ui/KeyboardScreen';
import { PersonalDataActions } from '@/components/profilo/PersonalDataActions';
import { TaraText } from '@/components/ui/TaraText';
import { space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * "Scarica o elimina i dati" (RNF-09a), dalla schermata del consenso: senza consenso il
 * Profilo non è raggiungibile, ma scaricare i propri dati ed eliminare l'account non lo
 * richiedono (artt. 7.3, 17 e 20 GDPR). Nessun dato di salute in questa schermata, solo le
 * azioni.
 */
export default function YourDataScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // Aperta da un link con l'app chiusa, sotto non c'è il consenso e l'intestazione non ha la
  // freccia: si torna indietro da qui.
  const canGoBack = useCanGoBack();

  return (
    <KeyboardScreen>
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
        keyboardShouldPersistTaps="handled"
        testID="schermata-i-tuoi-dati"
      >
        <View style={styles.intro}>
          <TaraText>
            Il consenso non è necessario per scaricare i tuoi dati o eliminare l’account.
          </TaraText>
          <TaraText color="textSecondary">
            I dati presenti su questo dispositivo restano qui; quelli sincronizzati restano sul server finché non elimini l’account.
          </TaraText>
          {/* Senza consenso la sincronizzazione non scarica niente: su un telefono nuovo il file è
              quasi vuoto, e l'eliminazione toglierebbe l'unica copia completa. */}
          <TaraText>
            Il file scaricato contiene solo i dati di questo dispositivo. Subito dopo l’accesso possono mancare quelli presenti sul server: se elimini l’account, vanno persi.
          </TaraText>
        </View>
        <PersonalDataActions />
        {canGoBack ? null : (
          <Button
            kind="quiet"
            label="Torna al consenso"
            onPress={() => router.replace('/consenso')}
          />
        )}
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  intro: { gap: space.s },
});
