import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { PressableScale } from '@/components/PressableScale';
import { TaraText } from '@/components/TaraText';
import { useCatalog } from '@/data/CatalogProvider';
import { describeCatalog } from '@/data/catalogStatus';
import { useSession } from '@/data/SessionProvider';
import { CIQUAL_ATTRIBUTION } from '@/domain/sources';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

export default function ProfileScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const catalog = useCatalog();
  const { session, signOut } = useSession();
  const status = describeCatalog(catalog.info, catalog.last, catalog.syncing);
  const rowStyle = [styles.row, { backgroundColor: colors.surface, borderColor: colors.border }];

  // Uscire toglie solo la sessione: il catalogo sul telefono resta per il prossimo accesso.
  const confirmSignOut = () =>
    Alert.alert('Vuoi uscire?', 'Per rientrare ti servirà un nuovo codice via email.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Esci', style: 'destructive', onPress: () => void signOut({ wipe: false }) },
    ]);

  // Toglie dal telefono i dati dell'utente (RNF-09b); quelli già sincronizzati si riscaricano
  // al prossimo accesso, gli altri si perdono: la conferma lo dice.
  const confirmWipe = () =>
    Alert.alert(
      'Esci e cancella i dati',
      'I dati di Tara su questo telefono verranno cancellati. Quelli non ancora sincronizzati andranno persi.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Esci e cancella',
          style: 'destructive',
          onPress: () =>
            void signOut({ wipe: true }).catch((error: unknown) => {
              console.error('Pulizia del telefono non riuscita', error);
              Alert.alert('Non sono riuscito a cancellare i dati', 'Non sei uscito. Riprova.');
            }),
        },
      ],
    );
  return (
    // Scorre: con le voci di sviluppo il profilo non sta più in uno schermo piccolo.
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.screen}
    >
      <View style={styles.placeholder}>
        <TaraText variant="section">Profilo</TaraText>
        <TaraText color="textSecondary" style={styles.center}>
          Tipi di giornata e target, fase della dieta, stack integratori e notifiche.
        </TaraText>
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Dieta
        </TaraText>
        <PressableScale
          testID="pasti-giornata"
          onPress={() => router.push('/pasti')}
          accessibilityLabel="Pasti della giornata"
          style={rowStyle}
        >
          <TaraText>Pasti della giornata</TaraText>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
        <PressableScale
          testID="colori-macro"
          onPress={() => router.push('/colori')}
          accessibilityLabel="Colori dei macro"
          style={rowStyle}
        >
          <TaraText>Colori dei macro</TaraText>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Account
        </TaraText>
        <View
          accessible
          accessibilityLabel={`Accesso come ${session?.user.email ?? 'utente senza email'}`}
          style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <TaraText variant="caption" color="textSecondary">
            Accesso come
          </TaraText>
          <TaraText variant="bodyStrong" numberOfLines={1}>
            {session?.user.email ?? '–'}
          </TaraText>
        </View>
        <PressableScale
          testID="privacy-consensi"
          onPress={() => router.push('/privacy')}
          accessibilityLabel="Privacy e consensi"
          style={rowStyle}
        >
          <TaraText>Privacy e consensi</TaraText>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
        <Button kind="secondary" label="Esci" onPress={confirmSignOut} />
        <Button
          kind="quiet"
          label="Esci e cancella i dati da questo telefono"
          onPress={confirmWipe}
        />
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Fonti dei dati
        </TaraText>
        <TaraText variant="caption" color="textSecondary">
          Valori nutrizionali dei generici: {CIQUAL_ATTRIBUTION}
        </TaraText>
      </View>

      {__DEV__ ? (
        // Solo nelle build di sviluppo: strumenti per provare l'app senza terminale.
        <View style={styles.section}>
          <TaraText variant="minimum" color="textSecondary">
            Sviluppo
          </TaraText>
          <View
            style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <TaraText>{status.title}</TaraText>
            <TaraText variant="caption" color="textSecondary">
              {status.detail}
            </TaraText>
          </View>
          <PressableScale onPress={catalog.refresh} disabled={catalog.syncing} style={rowStyle}>
            <TaraText>Aggiorna catalogo</TaraText>
          </PressableScale>
          <PressableScale
            testID="svuota-catalogo"
            onPress={catalog.reset}
            disabled={catalog.syncing}
            style={rowStyle}
          >
            <TaraText>Svuota e riscarica il catalogo</TaraText>
          </PressableScale>
          <PressableScale onPress={() => router.push('/design')} style={rowStyle}>
            <TaraText>Catalogo dei componenti</TaraText>
            <Icon name="chevronRight" color="textSecondary" />
          </PressableScale>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: space.l },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s },
  center: { textAlign: 'center' },
  section: { gap: space.s, marginTop: space.l },
  panel: {
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
  row: {
    minHeight: touch.primary,
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
