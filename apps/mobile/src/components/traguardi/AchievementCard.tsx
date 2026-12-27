import { StyleSheet, View } from 'react-native';

import {
  ACHIEVEMENT_GROUPS,
  type AchievementDates,
  nextText,
  reachedDate,
  stepText,
  type TrackKey,
  type TrackProgress,
  trackProgress,
  TRACKS,
} from '@/domain/achievements';
import { radius, space } from '@/theme/layout';
import { plateSize } from '@/theme/plates';
import { useTheme } from '@/theme/useTheme';

import { GoalBar } from '../ui/GoalBar';
import { PlateMark } from './PlateMark';
import { TaraText } from '../ui/TaraText';

interface Props {
  group: (typeof ACHIEVEMENT_GROUPS)[number];
  dates: AchievementDates;
  today: string;
}

/** Una famiglia di "Traguardi" (RF-163): che cosa conta, il prossimo passo e i raggiunti. */
export function AchievementCard({ group, dates, today }: Props) {
  const { colors } = useTheme();
  const tracks = group.tracks.map((track) => ({ track, ...trackProgress(track, dates[track]) }));
  const reached = tracks.reduce((sum, { reached: steps }) => sum + steps.length, 0);
  const all = group.tracks.reduce((sum, track) => sum + TRACKS[track].steps.length, 0);
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${group.title}, ${reached} di ${all} raggiunti`}
          style={styles.titleRow}
        >
          <TaraText variant="section" style={styles.grow}>
            {group.title}
          </TaraText>
          <TaraText variant="caption" color="textSecondary">
            {reached} di {all}
          </TaraText>
        </View>
        <TaraText variant="caption" color="textSecondary">
          {group.note}
        </TaraText>
      </View>
      {tracks.map(({ track, ...progress }, index) => (
        <View
          key={track}
          style={[styles.track, index > 0 && [styles.divided, { borderTopColor: colors.border }]]}
        >
          <Track track={track} progress={progress} today={today} />
        </View>
      ))}
    </View>
  );
}

function Track({
  track,
  progress: { count, next, reached },
  today,
}: {
  track: TrackKey;
  progress: TrackProgress;
  today: string;
}) {
  const goal = next === null ? null : nextText(track, count, next);
  return (
    <>
      {next === null || goal === null ? (
        <TaraText variant="caption" color="textSecondary">
          Tutti raggiunti. Totale attuale: {stepText(track, count)}.
        </TaraText>
      ) : (
        <View
          accessible
          accessibilityLabel={goal.spoken}
          testID={`prossimo-${track}`}
          style={styles.row}
        >
          <PlateMark milestone={{ track, step: next }} reached={false} size={plateSize.row} />
          <View style={styles.next}>
            <TaraText variant="number">
              {goal.value}
              <TaraText color="textSecondary">{goal.rest}</TaraText>
            </TaraText>
            <GoalBar color="text" logged={count} target={next} />
          </View>
        </View>
      )}
      {reached.map(({ step, date }) => {
        const on = reachedDate(date, today);
        return (
          <View
            key={step}
            accessible
            accessibilityLabel={`${stepText(track, step)}, ${on.spoken}`}
            testID={`raggiunto-${track}-${step}`}
            style={styles.row}
          >
            <PlateMark milestone={{ track, step }} reached size={plateSize.row} />
            <TaraText variant="bodyStrong" style={styles.grow}>
              {stepText(track, step)}
            </TaraText>
            <TaraText variant="caption" color="textSecondary">
              {on.text}
            </TaraText>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.panel, borderWidth: 1, padding: space.l, gap: space.m },
  heading: { gap: space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  track: { gap: space.m },
  divided: { borderTopWidth: 1, paddingTop: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  next: { flex: 1, minWidth: 0, gap: space.xs },
  grow: { flex: 1, minWidth: 0 },
});
