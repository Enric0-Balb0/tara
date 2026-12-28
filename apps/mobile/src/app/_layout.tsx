import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { firstScreenReady } from '@/components/ui/splash';
import { CatalogProvider } from '@/providers/CatalogProvider';
import { ConsentProvider, useConsent } from '@/providers/ConsentProvider';
import { consentGate } from '@/data/account/consentGate';
import { DatabaseProvider } from '@/providers/DatabaseProvider';
import { FirstAccessProvider, useFirstAccess } from '@/providers/FirstAccessProvider';
import { RemindersProvider, useReminderTap } from '@/providers/RemindersProvider';
import { SessionProvider, useSession } from '@/providers/SessionProvider';
import { SyncProvider } from '@/providers/SyncProvider';
import { FONT_FILES } from '@/theme/fonts';
import { AppearanceProvider } from '@/providers/AppearanceProvider';
import { MacroColorsProvider } from '@/providers/MacroColorsProvider';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const { colors } = useTheme();

  // Finché non è pronto tutto resta la schermata di avvio (`splash.ts`); sotto c'è già il fondo
  // del tema, mai la finestra bianca. Se i caratteri non si caricano si usa quello di sistema.
  return (
    // I gesti fuori dai fogli, come trascinare un alimento, funzionano solo qui dentro.
    <GestureHandlerRootView style={[styles.fill, { backgroundColor: colors.background }]}>
      {fontsLoaded || fontError ? <Providers /> : null}
    </GestureHandlerRootView>
  );
}

function Providers() {
  // Database cifrato e sessione si preparano, poi il database si apre e si migra, prima della
  // prima schermata (RNF-15); il catalogo si controlla con il server subito dopo, senza
  // bloccare l'app. Il catalogo sta sopra l'accesso: il download parte mentre si inserisce
  // l'email, così intanto il backend si sveglia.
  return (
    <DatabaseProvider>
      <CatalogProvider>
        <SessionProvider>
          <ConsentProvider>
            {/* Sincronizzazione dell'utente dentro sessione e consenso (RNF-03), e notifiche dei
                promemoria che ne seguono le scritture (RF-150). */}
            <RemindersProvider>
              <SyncProvider>
                {/* Tema, avatar e colori dei macro scelti dall'utente, per tutte le schermate
                    (RF-59, RF-161, RF-162). */}
                <AppearanceProvider>
                  <MacroColorsProvider>
                    <ThemedStatusBar />
                    <FirstAccessProvider>
                      <View style={styles.fill} onLayout={firstScreenReady}>
                        <Screens />
                      </View>
                    </FirstAccessProvider>
                  </MacroColorsProvider>
                </AppearanceProvider>
              </SyncProvider>
            </RemindersProvider>
          </ConsentProvider>
        </SessionProvider>
      </CatalogProvider>
    </DatabaseProvider>
  );
}

/** Le icone della barra di stato seguono il tema dell'app, non quello del telefono. */
function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}

/**
 * Tutta l'app è chiusa finché non si accede (RNF-04); da fuori si vede solo l'accesso. Dopo
 * l'accesso, senza un consenso valido ai dati di salute (RNF-09a) si vede solo il consenso,
 * e da lì l'informativa e "Scarica o elimina i dati": nessuna tab è raggiungibile. Poi, una volta sola e per
 * chi non ha un target, il primo accesso guidato (RF-160). Sessione, consenso e primo accesso si
 * leggono in modo sincrono, quindi la prima schermata è già quella giusta.
 *
 * Quando la guardia cambia, la prima schermata di un gruppo la sceglie expo-router: i gruppi
 * tra parentesi, poi il nome di route più corto, non l'ordine qui sotto. Lo controlla
 * `consentGate.test.ts`.
 */
function Screens() {
  const { colors } = useTheme();
  const { session } = useSession();
  const { needed } = useConsent();
  const firstAccess = useFirstAccess();
  const gate = consentGate(session !== null, needed, firstAccess.needed);
  useReminderTap(gate === 'app');
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: textStyles.section.fontFamily },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={gate === 'app'}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="profilo" options={{ title: 'Profilo' }} />
        <Stack.Screen name="obiettivo-e-misure" options={{ headerShown: false }} />
        <Stack.Screen name="privacy" options={{ title: 'Privacy e consensi' }} />
        <Stack.Screen name="informativa" options={{ title: 'Informativa' }} />
        <Stack.Screen name="sincronizzazione" options={{ title: 'Sincronizzazione' }} />
        <Stack.Screen name="pasti" options={{ headerShown: false }} />
        <Stack.Screen name="integratori" options={{ headerShown: false }} />
        <Stack.Screen name="integratore" options={{ headerShown: false }} />
        <Stack.Screen name="aggiungi-integratore" options={{ headerShown: false }} />
        <Stack.Screen name="promemoria" options={{ headerShown: false }} />
        <Stack.Screen name="avatar" options={{ headerShown: false }} />
        <Stack.Screen name="impostazioni" options={{ title: 'Impostazioni' }} />
        <Stack.Screen name="account" options={{ title: 'Account' }} />
        <Stack.Screen name="fonti" options={{ title: 'Fonti dei dati' }} />
        <Stack.Screen name="oggi-e-piano" options={{ headerShown: false }} />
        <Stack.Screen name="colori" options={{ headerShown: false }} />
        <Stack.Screen name="traguardi" options={{ headerShown: false }} />
        <Stack.Screen name="cerca" options={{ title: 'Cerca un alimento' }} />
        <Stack.Screen name="alimento/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="nuovo-alimento" options={{ headerShown: false }} />
        <Stack.Screen name="scansiona" options={{ headerShown: false }} />
        <Stack.Screen name="ricetta" options={{ headerShown: false }} />
        <Stack.Screen name="pasto/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="design" options={{ title: 'Componenti' }} />
      </Stack.Protected>
      {/* Finito il questionario si apre Oggi, o il Piano per chi vuole ritoccare i target. */}
      <Stack.Protected
        guard={gate === 'primo-accesso'}
        redirectTo={firstAccess.landing ?? undefined}
      >
        <Stack.Screen name="primo-accesso" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={gate === 'consenso'}>
        <Stack.Screen name="consenso" options={{ headerShown: false }} />
        <Stack.Screen name="i-tuoi-dati" options={{ title: 'Scarica o elimina i tuoi dati' }} />
        <Stack.Screen name="leggi-informativa" options={{ title: 'Informativa' }} />
      </Stack.Protected>
      <Stack.Protected guard={gate === 'accesso'}>
        <Stack.Screen name="accesso" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
