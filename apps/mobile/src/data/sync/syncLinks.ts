/**
 * Le chiavi esterne tra le tabelle sincronizzate, lette dallo schema: chi punta a chi. Servono
 * alla pulizia dei tombstone (`syncEngine`) e all'unione per nome (`syncRestore`).
 */

import type { SqlDatabase } from '../database/sql';
import { SYNC_TABLES, syncKey } from './syncContract';

export interface ChildLink {
  table: string;
  column: string;
  parentColumn: string;
}

interface ForeignKey {
  parent: string;
  child_column: string;
  parent_column: string | null;
}

let childLinksCache: ReadonlyMap<string, readonly ChildLink[]> | null = null;

/** Per ogni tabella sincronizzata, i figli che la puntano con una chiave esterna. */
export async function childLinks(
  db: SqlDatabase,
): Promise<ReadonlyMap<string, readonly ChildLink[]>> {
  if (childLinksCache) return childLinksCache;
  const links = new Map<string, ChildLink[]>();
  for (const child of SYNC_TABLES) {
    const keys = await db.getAllAsync<ForeignKey>(
      `SELECT "table" AS parent, "from" AS child_column, "to" AS parent_column
       FROM pragma_foreign_key_list(?)`,
      child,
    );
    for (const key of keys) {
      if (!SYNC_TABLES.includes(key.parent)) continue;
      const found = links.get(key.parent) ?? [];
      found.push({
        table: child,
        column: key.child_column,
        parentColumn: key.parent_column ?? syncKey(key.parent)[0]!,
      });
      links.set(key.parent, found);
    }
  }
  childLinksCache = links;
  return links;
}
