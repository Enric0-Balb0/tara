import type { SqlDatabase } from '../database/sql';
import { initialPullKey } from '../sync/syncRestore';

/**
 * Segna come già fatto il primo pull (il ripristino) degli utenti dati: gli store creano i
 * pasti e i tipi di giornata predefiniti come prima della sincronizzazione, e `runSync` fa
 * un giro normale. Per i test che non riguardano il ripristino (syncRestore.test.ts).
 */
export async function markRestored(db: SqlDatabase, ...userIds: string[]): Promise<void> {
  for (const userId of userIds) {
    await db.runAsync(
      `INSERT INTO sync_state (key, value) VALUES (?, '1')
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      initialPullKey(userId),
    );
  }
}
