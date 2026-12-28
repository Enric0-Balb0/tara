import Constants from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeVersion } from '@/components/profilo/appVersion';
import { NavCard, NavRow, Section } from '@/components/ui/NavCard';
import { PressableScale } from '@/components/ui/PressableScale';
import { Segmented } from '@/components/ui/Segmented';
import { TaraText } from '@/components/ui/TaraText';
import { describeCatalog } from '@/data/catalogStatus';
import { measureSqlcipher } from '@/data/database/cipherBenchmarkPorts';
import { supplementRemindersOn } from '@/data/remindersStore';
import { THEMES, todaySummary } from '@/domain/appearance';
import { POLICY_DATE } from '@/domain/consentPage';
import { formatDate, MISSING } from '@/domain/format';
import { remindersStatus } from '@/domain/remindersPage';
import { SOURCES_SUMMARY } from '@/domain/sources';
import { describeSync } from '@/domain/syncText';
import { useAppearance } from '@/providers/AppearanceProvider';
import { useCatalog } from '@/providers/CatalogProvider';
import { useConsent } from '@/providers/ConsentProvider';
import { useDatabase } from '@/providers/DatabaseProvider';
import { useReminders } from '@/providers/RemindersProvider';
import { useSession } from '@/providers/SessionProvider';
import { useSync } from '@/providers/SyncProvider';
import { MACRO_TOKENS } from '@/theme/colors';
import { space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const DOT = space.m;

// Fissa finché l'app è aperta: sta nella configurazione dentro l'APK.
const version = describeVersion(Constants.expoConfig?.version, Constants.expoConfig?.extra?.build);

/**
 * Impostazioni (RF-162), dal Profilo: aspetto, notifiche, dati e account, informazioni. Ogni riga
 * mostra il valore di adesso e apre la sua pagina; il tema si cambia qui. In fondo la versione
 * installata (RF-165) e, solo nelle build di sviluppo, gli strumenti.
 */
export default function SettingsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const { appearance, change } = useAppearance();
  const { latest } = useConsent();
  const { access } = useReminders();
  const sync = useSync();
  // null finché non si è letto se sono accesi su questo telefono.
  const [remindersOn, setRemindersOn] = useState<boolean | null>(null);
  const reminders =
    remindersOn === null || access === null ? null : remindersStatus(remindersOn, access.granted);

  // Si rilegge tornando qui da "Promemoria".
  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) return;
      let active = true;
      supplementRemindersOn(db, userId)
        .then((on) => active && setRemindersOn(on))
        .catch((error: unknown) => console.error('Promemoria non letti', error));
      return () => {
        active = false;
      };
    }, [db, userId]),
  );

  return (
    <ScrollView
      testID="schermata-impostazioni"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: space.l + insets.bottom }]}
    >
      <Section title="Aspetto">
        <NavCard>
          <View style={styles.theme}>
            <TaraText>Tema</TaraText>
            <Segmented
              label="Tema"
              options={THEMES}
              selectedKey={appearance.theme}
              onSelect={(theme) => change({ theme })}
            />
          </View>
          <NavRow
            testID="oggi-e-piano"
            title="Oggi e Piano"
            detail={todaySummary(appearance)}
            onPress={() => router.push('/oggi-e-piano')}
          />
          <NavRow
            testID="colori-macro"
            title="Colori dei macronutrienti"
            trailing={
              <View style={styles.dots}>
                {MACRO_TOKENS.map((macro) => (
                  <View key={macro} style={[styles.dot, { backgroundColor: colors[macro] }]} />
                ))}
              </View>
            }
            onPress={() => router.push('/colori')}
          />
        </NavCard>
      </Section>

      <Section title="Notifiche">
        <NavCard>
          <NavRow
            testID="promemoria"
            title="Promemoria"
            detail={reminders ?? MISSING}
            accessibilityLabel={`Promemoria: ${reminders ?? 'caricamento in corso'}`}
            onPress={() => router.push('/promemoria')}
          />
        </NavCard>
      </Section>

      <Section title="Dati e account">
        <NavCard>
          <NavRow
            testID="sincronizzazione"
            title="Sincronizzazione"
            detail={describeSync(sync.state, new Date())}
            onPress={() => router.push('/sincronizzazione')}
          />
          {/* Anche nel Profilo, apposta: è il percorso scritto nell'informativa. */}
          <NavRow
            testID="impostazioni-privacy"
            title="Privacy e consensi"
            detail={
              latest === null
                ? undefined
                : `Consenso fornito il ${formatDate(new Date(latest.granted_at))}`
            }
            onPress={() => router.push('/privacy')}
          />
          <NavRow
            testID="account"
            title="Account"
            detail={session?.user.email ?? MISSING}
            onPress={() => router.push('/account')}
          />
        </NavCard>
      </Section>

      <Section title="Informazioni">
        <NavCard>
          <NavRow
            testID="fonti"
            title="Fonti dei dati"
            detail={SOURCES_SUMMARY}
            onPress={() => router.push('/fonti')}
          />
          <NavRow
            testID="impostazioni-informativa"
            title="Informativa"
            detail={POLICY_DATE}
            onPress={() => router.push('/informativa')}
          />
          {version === null ? null : (
            <View
              accessible
              accessibilityLabel={version.spoken}
              testID="versione-app"
              style={styles.version}
            >
              <TaraText>{version.title}</TaraText>
              {version.detail === null ? null : (
                <TaraText variant="caption" color="textSecondary">
                  {version.detail}
                </TaraText>
              )}
            </View>
          )}
        </NavCard>
      </Section>

      {__DEV__ ? <DevelopmentTools /> : null}
    </ScrollView>
  );
}

/** Solo nelle build di sviluppo: strumenti per provare l'app senza terminale. */
function DevelopmentTools() {
  const router = useRouter();
  const catalog = useCatalog();
  const [measuring, setMeasuring] = useState(false);
  const status = describeCatalog(catalog.info, catalog.last, catalog.syncing);

  // Tempi di importazione e ricerca con e senza SQLCipher (riga TARA_BENCH).
  const measure = () => {
    setMeasuring(true);
    measureSqlcipher()
      .then((line) => Alert.alert('Misura SQLCipher', line))
      .catch((error: unknown) => {
        console.error('Misura SQLCipher non riuscita', error);
        Alert.alert('Misura SQLCipher', 'Non riuscita: vedi il log.');
      })
      .finally(() => setMeasuring(false));
  };

  return (
    <Section title="Sviluppo">
      <NavCard>
        <View style={styles.version}>
          <TaraText>{status.title}</TaraText>
          <TaraText variant="caption" color="textSecondary">
            {status.detail}
          </TaraText>
        </View>
        <PressableScale onPress={catalog.refresh} disabled={catalog.syncing} style={styles.tool}>
          <TaraText>Aggiorna catalogo</TaraText>
        </PressableScale>
        <PressableScale
          testID="svuota-catalogo"
          onPress={catalog.reset}
          disabled={catalog.syncing}
          style={styles.tool}
        >
          <TaraText>Svuota e riscarica il catalogo</TaraText>
        </PressableScale>
        <PressableScale
          testID="misura-sqlcipher"
          onPress={measure}
          disabled={measuring}
          style={styles.tool}
        >
          <TaraText>{measuring ? 'Misura in corso…' : 'Misura SQLCipher'}</TaraText>
        </PressableScale>
        <NavRow
          testID="catalogo-componenti"
          title="Catalogo dei componenti"
          onPress={() => router.push('/design')}
        />
      </NavCard>
    </Section>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  theme: { paddingHorizontal: space.l, paddingVertical: space.m, gap: space.s },
  dots: { flexDirection: 'row', gap: space.xs },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  version: {
    minHeight: touch.primary,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    gap: 2,
  },
  tool: { minHeight: touch.primary, justifyContent: 'center', paddingHorizontal: space.l },
});
