import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { createAchievementNotice } from '@/data/achievementNotice';
import { newMilestones, stillReached } from '@/data/achievementsStore';
import { useDatabase } from '@/providers/DatabaseProvider';
import type { Milestone } from '@/domain/achievements';
import { toLocalDate } from '@/domain/diary';

/**
 * I traguardi appena raggiunti da dire in Oggi (RF-163). `check` si chiama dopo ogni lettura
 * della giornata, con i giorni in vista; con i traguardi spenti (`enabled`) non mostra niente.
 */
export function useAchievementNotice(userId: string | undefined, enabled: boolean) {
  const db = useDatabase();
  const [milestones, setMilestones] = useState<readonly Milestone[]>([]);
  const on = useRef(enabled);
  useEffect(() => {
    on.current = enabled;
  }, [enabled]);
  const notice = useMemo(
    () =>
      userId === undefined
        ? null
        : createAchievementNotice({
            find: (dates, now) => newMilestones(db, userId, dates, now),
            still: (shown, now) => stillReached(db, userId, shown, toLocalDate(now)),
            onChange: setMilestones,
            onError: (error) => console.error('Traguardi non letti', error),
          }),
    [db, userId],
  );
  const check = useCallback(
    (dates: readonly string[]) => void notice?.check(dates, new Date(), on.current),
    [notice],
  );
  const dismiss = useCallback(() => notice?.dismiss(), [notice]);
  return { milestones: enabled ? milestones : [], check, dismiss };
}
