import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { NavCard, NavRow } from '@/components/ui/NavCard';
import { PressableScale } from '@/components/ui/PressableScale';
import { TaraText } from '@/components/ui/TaraText';
import { achievementDates } from '@/data/achievementsStore';
import { savedProfile } from '@/data/profileStore';
import { reachedSummary } from '@/domain/achievements';
import { toLocalDate } from '@/domain/diary';
import { MISSING } from '@/domain/format';
import { type Profile, profileSummary } from '@/domain/profile';
import { useAppearance } from '@/providers/AppearanceProvider';
import { useDatabase } from '@/providers/DatabaseProvider';
import { useSession } from '@/providers/SessionProvider';
import { avatarSize, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Profilo, dall'avatar di ogni tab: la persona, l'obiettivo e i traguardi; in fondo le due porte.
 * "Privacy e consensi" è anche in Impostazioni ma resta qui, perché l'informativa dice "Profilo →
 * Privacy e consensi".
 */
export default function ProfileScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const { appearance, name, refresh: refreshAppearance } = useAppearance();
  const [profile, setProfile] = useState<Profile | null>(null);
  // "7 di 20 raggiunti"; null finché non si è letto.
  const [achievements, setAchievements] = useState<string | null>(null);
  const showAchievements = appearance.achievements;
  // Il nome è quello dell'aspetto: appena cambiato in "Avatar e nome" può non essere ancora scritto.
  const summary = profileSummary(profile && { ...profile, name });

  // Si rilegge tornando qui, per esempio dopo "Obiettivo e dati personali".
  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) return;
      refreshAppearance();
      let active = true;
      savedProfile(db, userId)
        .then((saved) => active && setProfile(saved))
        .catch((error: unknown) => console.error('Profilo non letto', error));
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

  return (
    <ScrollView
      testID="schermata-profilo"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: space.l + insets.bottom }]}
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

      <NavCard>
        <NavRow
          testID="obiettivo-e-misure"
          title="Obiettivo e dati personali"
          detail={summary}
          onPress={() => router.push('/obiettivo-e-misure')}
        />
        {showAchievements ? (
          <NavRow
            testID="traguardi"
            title="Traguardi"
            detail={achievements ?? MISSING}
            accessibilityLabel={`Traguardi: ${achievements ?? 'caricamento in corso'}`}
            onPress={() => router.push('/traguardi')}
          />
        ) : null}
      </NavCard>

      <NavCard>
        <NavRow
          testID="privacy-consensi"
          title="Privacy e consensi"
          onPress={() => router.push('/privacy')}
        />
        <NavRow
          testID="impostazioni"
          title="Impostazioni"
          detail="Tema, promemoria, account, informazioni"
          onPress={() => router.push('/impostazioni')}
        />
      </NavCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  identityText: { flex: 1, minWidth: 0, gap: space.xs },
});
