import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AchievementCard } from '@/components/traguardi/AchievementCard';
import { BackHeader } from '@/components/ui/BackHeader';
import { TaraText } from '@/components/ui/TaraText';
import { achievementDates } from '@/data/achievementsStore';
import { useDatabase } from '@/providers/DatabaseProvider';
import { useSession } from '@/providers/SessionProvider';
import { ACHIEVEMENT_GROUPS, type AchievementDates } from '@/domain/achievements';
import { toLocalDate } from '@/domain/diary';
import { space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * "Traguardi" (RF-163): conteggi che crescono e basta, ricavati dai dati sul telefono. Per ogni
 * famiglia il prossimo passo e quelli raggiunti, con la data.
 */
export default function AchievementsScreen() {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [read, setRead] = useState<{ dates: AchievementDates; today: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) return;
      let active = true;
      const today = toLocalDate(new Date());
      achievementDates(db, userId, today)
        .then((dates) => {
          if (!active) return;
          setRead({ dates, today });
          setFailed(false);
        })
        .catch((error: unknown) => {
          console.error('Traguardi non letti', error);
          if (active) setFailed(true);
        });
      return () => {
        active = false;
      };
    }, [db, userId]),
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <BackHeader title="Traguardi" testID="traguardi-indietro" />
      <ScrollView
        testID="traguardi-elenco"
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingBottom: space.xxxl + insets.bottom }]}
      >
        {failed && read === null ? (
          <TaraText color="textSecondary">
            Impossibile caricare i traguardi. Riapri la schermata per riprovare.
          </TaraText>
        ) : null}
        {read === null
          ? null
          : ACHIEVEMENT_GROUPS.map((group) => (
              <AchievementCard
                key={group.title}
                group={group}
                dates={read.dates}
                today={read.today}
              />
            ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.m },
});
