/**
 * Le porte vere del benchmark di SQLCipher (`cipherBenchmark.ts`): file di prova di
 * expo-sqlite, byte casuali di expo-crypto e download dello snapshot. Solo sviluppo.
 * Colla di piattaforma, fuori dai test di Vitest: la logica è in `cipherBenchmark.ts`.
 */
import { getRandomBytesAsync } from "expo-crypto";
import { deleteDatabaseAsync, openDatabaseAsync } from "expo-sqlite";

import { API_URL } from "@/config";

import {
  type BenchDatabase,
  type BenchmarkResult,
  formatBenchmark,
  runCipherBenchmark,
} from "./cipherBenchmark";
import { keyPragma } from "./dbKey";
import { keyedDatabase } from "./keyedDatabase";

async function openBench(
  name: string,
  key: string | null,
): Promise<BenchDatabase> {
  const raw = await openDatabaseAsync(name, { useNewConnection: true });
  const db = keyedDatabase(raw, {
    keyPragma: key === null ? null : keyPragma(key),
    openConnection: () => openDatabaseAsync(name, { useNewConnection: true }),
  });
  return Object.assign(db, { close: () => raw.closeAsync() });
}

async function removeBench(name: string): Promise<void> {
  try {
    await deleteDatabaseAsync(name);
  } catch {
    // Il file non c'è ancora: niente da togliere.
  }
}

async function randomKeyHex(): Promise<string> {
  const bytes = await getRandomBytesAsync(32);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Scarica lo snapshot come la sincronizzazione del catalogo, esegue la misura e la riporta. */
export async function measureSqlcipher(): Promise<string> {
  const response = await fetch(`${API_URL.replace(/\/+$/, "")}/v1/catalog`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok)
    throw new Error(`Download del catalogo non riuscito (${response.status})`);
  const result: BenchmarkResult = await runCipherBenchmark({
    snapshotText: await response.text(),
    openBench,
    removeBench,
    randomKeyHex,
    now: () => performance.now(),
  });
  const line = formatBenchmark(result);
  console.info(line);
  return line;
}
