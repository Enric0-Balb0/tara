import Constants from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describeVersion } from '@/components/profilo/appVersion';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { showPrompt } from '@/components/ui/showPrompt';
import { TaraText } from '@/components/ui/TaraText';
import { achievementDates } from '@/data/achievementsStore';
import { useCatalog } from '@/providers/CatalogProvider';
import { describeCatalog } from '@/data/catalogStatus';
import { measureSqlcipher } from '@/data/database/cipherBenchmarkPorts';
import { useDatabase } from '@/providers/DatabaseProvider';
import { savedProfile } from '@/data/profileStore';
import { supplementRemindersOn } from '@/data/remindersStore';
import { signOutFailure } from '@/data/account/session';
import { useReminders } from '@/providers/RemindersProvider';
import { useSession } from '@/providers/SessionProvider';
import { useSync } from '@/providers/SyncProvider';
import { reachedSummary } from '@/domain/achievements';
import { remindersStatus } from '@/domain/remindersPage';
import { toLocalDate } from '@/domain/diary';
import { WIPE_PROMPT } from '@/domain/privacyPrompts';
import { MISSING } from '@/domain/format';
import { type Profile, profileSummary } from '@/domain/profile';
import { BLS_ATTRIBUTION, CIQUAL_ATTRIBUTION } from '@/domain/sources';
import { describeSync } from '@/domain/syncText';
import { useAppearance } from '@/providers/AppearanceProvider';
import { avatarSize, radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

// Fissa finché l'app è aperta: sta nella configurazione dentro l'APK.
const version = describeVersion(
  Constants.expoConfig?.version,
  Constants.expoConfig?.extra?.build,
);

export default function ProfileScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const catalog = useCatalog();
  const db = useDatabase();
  const { session, signOut } = useSession();
  const userId = session?.user.id;
  const { appearance, name, refresh: refreshAppearance } = useAppearance();
  const [profile, setProfile] = useState<Profile | null>(null);
  // "7 di 20 raggiunti"; null finché non si è letto.
  const [achievements, setAchievements] = useState<string | null>(null);
  const showAchievements = appearance.achievements;
  // null finché non si è letto se sono accesi su questo telefono.
  const [remindersOn, setRemindersOn] = useState<boolean | null>(null);
  const { access } = useReminders();
  const reminders =
    remindersOn === null || access === null ? null : remindersStatus(remindersOn, access.granted);
  const sync = useSync();
  const syncText = describeSync(sync.state, new Date());
  const [measuring, setMeasuring] = useState(false);
  const [wiping, setWiping] = useState(false);
  const status = describeCatalog(catalog.info, catalog.last, catalog.syncing);
  // Il nome è quello dell'aspetto: appena cambiato in "Avatar e nome" può non essere ancora scritto.
  const summary = profileSummary(profile && { ...profile, name });
  const rowStyle = [styles.row, { backgroundColor: colors.surface, borderColor: colors.border }];

  // Si rilegge tornando qui, per esempio dopo "Obiettivo e dati personali".
  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) return;
      refreshAppearance();
      let active = true;
      savedProfile(db, userId)
        .then((saved) => active && setProfile(saved))
        .catch((error: unknown) => console.error('Profilo non letto', error));
      supplementRemindersOn(db, userId)
        .then((on) => active && setRemindersOn(on))
        .catch((error: unknown) => console.error('Promemoria non letti', error));
      if (showAchievements) {
        achievementDates(db, userId, toLocalDate(new Date()))
          .then((dates) => active && setAchievements(reachedSummary(dates)))
          .catch((error: unknown) => console.error('Traguardi non letti', error));
      }
      return () => {
        active = false;
      };
    }, [db, refreshAppearance, showAchievements, userId]),
  );

  // Un'uscita non riuscita lo dice, distinguendo la pulizia dall'uscita (session.ts).
  const reportSignOut = (error: unknown) => {
    console.error('Uscita non riuscita', error);
    const { title, message } = signOutFailure(error);
    Alert.alert(title, message);
  };
  const leave = (wipe: boolean) => () => void signOut({ wipe }).catch(reportSignOut);

  // Solo sviluppo: tempi di importazione e ricerca con e senza SQLCipher (riga TARA_BENCH).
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

  // Uscire toglie solo la sessione: il catalogo sul telefono resta per il prossimo accesso.
  const confirmSignOut = () =>
    Alert.alert('Uscire dall’account?', 'Per accedere di nuovo servirà un altro codice via email.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Esci', style: 'destructive', onPress: leave(false) },
    ]);

  // Toglie dal telefono i dati dell'utente (RNF-09b). Le modifiche non ancora sul server le
  // protegge la sync: prima un giro, poi l'avviso (spec 6.13).
  // Il giro prima dell'uscita può durare: il pulsante aspetta e un secondo tocco non conta.
  const confirmWipe = () => {
    if (wiping) return;
    showPrompt(WIPE_PROMPT, {
      signOutAndWipe: () => {
        setWiping(true);
        void sync
          .signOutAndWipe(() => signOut({ wipe: true }).catch(reportSignOut))
          .catch(reportSignOut)
          .finally(() => setWiping(false));
      },
    });
  };
  return (
    // Scorre: con le voci di sviluppo il profilo non sta più in uno schermo piccolo.
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.screen, { paddingBottom: space.l + insets.bottom }]}
    >
      <PressableScale
        testID="avatar-profilo"
        onPress={() => router.push('/avatar')}
        accessibilityLabel={name === null ? 'Scegli avatar e nome' : `${name}, avatar e nome`}
        accessibilityHint="Modifica l’avatar e il nome"
        style={styles.identity}
      >
        <Avatar
          avatar={appearance.avatar}
          color={appearance.avatar_color}
          name={name}
          size={avatarSize.profile}
        />
        <View style={styles.identityText}>
          {/* Un nome lungo si rimpicciolisce, non si spezza a metà parola. */}
          {name === null ? null : (
            <TaraText variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {name}
            </TaraText>
          )}
          <TaraText color="textSecondary">
            {name === null ? 'Scegli avatar e nome' : 'Modifica avatar e nome'}
          </TaraText>
        </View>
      </PressableScale>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Alimentazione
        </TaraText>
        <PressableScale
          testID="obiettivo-e-misure"
          onPress={() => router.push('/obiettivo-e-misure')}
          accessibilityLabel={`Obiettivo e dati personali: ${summary}`}
          style={rowStyle}
        >
          <View style={styles.rowText}>
            <TaraText>Obiettivo e dati personali</TaraText>
            <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
              {summary}
            </TaraText>
          </View>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          App
        </TaraText>
        <PressableScale
          testID="personalizza"
          onPress={() => router.push('/personalizza')}
          accessibilityLabel="Personalizza: tema, colori e contenuti di Oggi"
          style={rowStyle}
        >
          <View style={styles.rowText}>
            <TaraText>Personalizza</TaraText>
            <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
              Tema, colori e contenuti di Oggi
            </TaraText>
          </View>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
        <PressableScale
          testID="promemoria"
          onPress={() => router.push('/promemoria')}
          accessibilityLabel={`Promemoria: ${reminders ?? 'caricamento in corso'}`}
          style={rowStyle}
        >
          <View style={styles.rowText}>
            <TaraText>Promemoria</TaraText>
            <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
              {reminders ?? MISSING}
            </TaraText>
          </View>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
        {showAchievements ? (
          <PressableScale
            testID="traguardi"
            onPress={() => router.push('/traguardi')}
            accessibilityLabel={`Traguardi: ${achievements ?? 'caricamento in corso'}`}
            style={rowStyle}
          >
            <View style={styles.rowText}>
              <TaraText>Traguardi</TaraText>
              <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
                {achievements ?? MISSING}
              </TaraText>
            </View>
            <Icon name="chevronRight" color="textSecondary" />
          </PressableScale>
        ) : null}
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Account
        </TaraText>
        <View
          accessible
          accessibilityLabel={`Connesso come ${session?.user.email ?? 'utente senza email'}`}
          style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <TaraText variant="caption" color="textSecondary">
            Connesso come
          </TaraText>
          <TaraText variant="bodyStrong" numberOfLines={1}>
            {session?.user.email ?? '–'}
          </TaraText>
        </View>
        <PressableScale
          testID="sincronizzazione"
          onPress={() => router.push('/sincronizzazione')}
          accessibilityLabel={`Sincronizzazione: ${syncText}`}
          style={rowStyle}
        >
          <View style={styles.rowText}>
            <TaraText>Sincronizzazione</TaraText>
            <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
              {syncText}
            </TaraText>
          </View>
          <Icon name="chevronRight" color="textSecondary" />
        </PressableScale>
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
          label="Esci e cancella i dati dal dispositivo"
          onPress={confirmWipe}
          loading={wiping}
        />
        <Button
          kind="quiet"
          label="Elimina l’account"
          testID="elimina-account"
          onPress={() => router.push({ pathname: '/privacy', params: { elimina: '1' } })}
        />
      </View>

      <View style={styles.section}>
        <TaraText variant="minimum" color="textSecondary">
          Fonti dei dati
        </TaraText>
        <TaraText variant="caption" color="textSecondary">
          Valori nutrizionali degli alimenti generici: {CIQUAL_ATTRIBUTION}
        </TaraText>
        <TaraText variant="caption" color="textSecondary">
          Alcuni alimenti e valori: {BLS_ATTRIBUTION}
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
          <PressableScale
            testID="misura-sqlcipher"
            onPress={measure}
            disabled={measuring}
            style={rowStyle}
          >
            <TaraText>{measuring ? 'Misura in corso…' : 'Misura SQLCipher'}</TaraText>
          </PressableScale>
          <PressableScale onPress={() => router.push('/design')} style={rowStyle}>
            <TaraText>Catalogo dei componenti</TaraText>
            <Icon name="chevronRight" color="textSecondary" />
          </PressableScale>
        </View>
      ) : null}

      {version === null ? null : (
        <TaraText
          testID="versione-app"
          variant="caption"
          color="textSecondary"
          accessibilityLabel={version.spoken}
          style={styles.version}
        >
          {version.text}
        </TaraText>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: space.l },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  identityText: { flex: 1, minWidth: 0, gap: space.xs },
  rowText: { flex: 1, gap: space.xs, paddingVertical: space.s },
  section: { gap: space.s, marginTop: space.l },
  panel: {
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
  version: { marginTop: space.l },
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
