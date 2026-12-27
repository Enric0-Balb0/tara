/// <reference types="node" />

import { Worker } from 'node:worker_threads';

import type { KeyedConnection } from '../database/keyedDatabase';

/** Il thread della connessione: esegue una richiesta alla volta, nell'ordine in cui arrivano. */
const WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const sqlite = new DatabaseSync(workerData);
const run = {
  exec: (source) => sqlite.exec(source),
  run: (source, params) => ({ changes: Number(sqlite.prepare(source).run(...params).changes) }),
  all: (source, params) => sqlite.prepare(source).all(...params),
  first: (source, params) => sqlite.prepare(source).get(...params) ?? null,
  close: () => sqlite.close(),
};
parentPort.on('message', ({ id, kind, source, params }) => {
  try {
    parentPort.postMessage({ id, value: run[kind](source, params) });
  } catch (error) {
    parentPort.postMessage({ id, error: error.message });
  }
});
`;

type Reply = { id: number; value?: unknown; error?: string };

/**
 * Una connessione a un file SQLite in un thread suo, come fa expo-sqlite sul telefono
 * (`Dispatchers.IO`): mentre aspetta un blocco (`busy_timeout`) il JavaScript va avanti, e chi
 * tiene il blocco può finire. Con `node:sqlite` nello stesso thread l'attesa fermerebbe tutto.
 */
export function openThreadConnection(path: string): KeyedConnection {
  const worker = new Worker(WORKER, { eval: true, workerData: path });
  const waiting = new Map<number, (reply: Reply) => void>();
  let lastId = 0;
  worker.on('message', (reply: Reply) => {
    waiting.get(reply.id)?.(reply);
    waiting.delete(reply.id);
  });

  function ask<T>(kind: string, source = '', params: unknown[] = []): Promise<T> {
    const id = ++lastId;
    return new Promise<T>((resolve, reject) => {
      waiting.set(id, ({ value, error }) => {
        if (error === undefined) resolve(value as T);
        else reject(new Error(error));
      });
      worker.postMessage({ id, kind, source, params });
    });
  }

  return {
    execAsync: async (source) => {
      await ask('exec', source);
    },
    runAsync: (source, ...params) => ask('run', source, params),
    getAllAsync: (source, ...params) => ask('all', source, params),
    getFirstAsync: (source, ...params) => ask('first', source, params),
    getFirstSync: () => {
      throw new Error('Lettura sincrona non disponibile in un altro thread');
    },
    closeAsync: async () => {
      try {
        await ask('close');
      } finally {
        await worker.terminate();
      }
    },
  };
}
