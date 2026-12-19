import { useCanGoBack, useRouter } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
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
  // Il campo ELIMINA sta in basso e con l'edge-to-edge la finestra non si ridimensiona per la
  // tastiera. Come nel Piano, KeyboardAvoidingView deve sapere a che altezza comincia.
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);

  return (
    <View
      ref={frame}
      style={styles.screen}
      onLayout={() => frame.current?.measureInWindow((_x, y) => setTop(y))}
    >
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={styles.screen}>
        <ScrollView
          style={{ backgroundColor: colors.background }}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
          keyboardShouldPersistTaps="handled"
          testID="schermata-i-tuoi-dati"
        >
          <View style={styles.intro}>
            <TaraText>
              Per scaricare i tuoi dati o eliminare l’account non serve dare il consenso.
            </TaraText>
            <TaraText color="textSecondary">
              I dati che stanno su questo telefono restano qui; quelli sincronizzati restano sul
              server finché non elimini l’account.
            </TaraText>
            {/* Senza consenso la sincronizzazione non scarica niente: su un telefono nuovo il file è
                quasi vuoto, e l'eliminazione toglierebbe l'unica copia completa. */}
            <TaraText>
              Il file che scarichi contiene solo i dati di questo telefono. Se hai appena fatto
              l’accesso, possono mancare quelli che stanno sul server: se elimini l’account, li
              perdi.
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
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.l, gap: space.l },
  intro: { gap: space.s },
});
