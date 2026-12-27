/**
 * La riga di Oggi con i traguardi appena raggiunti (RF-163), senza React: quando compare, quando
 * si toglie e in che ordine si controlla. La disegna `components/traguardi/AchievementNotice.tsx`.
 */

import type { Milestone } from '@/domain/achievements';
import { toLocalDate } from '@/domain/diary';

export interface AchievementNoticeDeps {
  /** I traguardi nuovi (`newMilestones`): ognuno arriva una volta sola. */
  find: (dates: readonly string[], now: Date) => Promise<Milestone[]>;
  /** Quelli ancora raggiunti (`stillReached`). */
  still: (milestones: readonly Milestone[], now: Date) => Promise<Milestone[]>;
  onChange: (milestones: readonly Milestone[]) => void;
  onError: (error: unknown) => void;
}

export interface AchievementNoticeController {
  /** Dopo ogni lettura di Oggi, con i giorni che mostra. Da spenti ricorda, ma non mostra. */
  check: (dates: readonly string[], now: Date, enabled: boolean) => Promise<void>;
  dismiss: () => void;
}

export function createAchievementNotice(deps: AchievementNoticeDeps): AchievementNoticeController {
  let shown: readonly Milestone[] = [];
  let shownOn = '';
  // Uno alla volta: due controlli insieme direbbero due volte lo stesso traguardo.
  let queue: Promise<void> = Promise.resolve();

  function show(next: readonly Milestone[]) {
    // Chi non ha niente da cambiare non ridisegna Oggi.
    if (next.length === shown.length && next.every((item, index) => item === shown[index])) return;
    shown = next;
    deps.onChange(next);
  }

  async function run(dates: readonly string[], now: Date, enabled: boolean) {
    const found = await deps.find(dates, now);
    const today = toLocalDate(now);
    if (!enabled || shownOn !== today) show([]);
    if (!enabled) return;
    if (shown.length > 0) {
      const before = shown;
      const kept = await deps.still(before, now);
      if (shown === before) show(kept);
    }
    if (found.length > 0) {
      shownOn = today;
      show([...shown, ...found]);
    }
  }

  return {
    check(dates, now, enabled) {
      queue = queue.then(() => run(dates, now, enabled)).catch(deps.onError);
      return queue;
    },
    dismiss: () => show([]),
  };
}
