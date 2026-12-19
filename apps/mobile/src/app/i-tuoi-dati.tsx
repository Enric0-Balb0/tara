import { useCanGoBack, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { PersonalDataActions } from '@/components/PersonalDataActions';
import { TaraText } from '@/components/TaraText';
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
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
      testID="schermata-i-tuoi-dati"
    >
      <View style={styles.intro}>
        <TaraText>
          Per scaricare i tuoi dati o eliminare l’account non serve dare il consenso.
        </TaraText>
        <TaraText color="textSecondary">
          I dati che hai inserito restano su questo telefono e, se sono stati sincronizzati, sul
          server finché non elimini l’account.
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
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  intro: { gap: space.s },
});
