import { beforeEach, describe, expect, it } from 'vitest';

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { consentGate, syncConsent } from './consentGate';
import { grantConsent, latestConsent } from './consentStore';
import { wipePersonalData } from './privacyStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { openTestDatabase } from './testing/nodeDatabase';

const A = '0195f1a2-0000-7000-8000-00000000000a';
const B = '0195f1a2-0000-7000-8000-00000000000b';
const NOW = new Date('2026-11-29T09:00:00.000Z');

let db: SqlDatabase;
const read = (userId: string) => latestConsent(db, userId);
/** La schermata che la guardia apre per uno stato del consenso. */
const screen = (state: ReturnType<typeof syncConsent>) =>
  consentGate(state.userId !== null, needsConsent(state.latest, CURRENT_POLICY_VERSION));

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

describe('consentGate', () => {
  it('fuori dall’accesso, poi consenso, poi app', () => {
    expect(consentGate(false, true)).toBe('accesso');
    expect(consentGate(false, false)).toBe('accesso');
    expect(consentGate(true, true)).toBe('consenso');
    expect(consentGate(true, false)).toBe('app');
  });
});

describe('syncConsent', () => {
  it('con lo stesso utente tiene lo stato, senza rileggere', () => {
    const state = { userId: A, latest: null };
    let reads = 0;
    const next = syncConsent(state, A, () => {
      reads++;
      return null;
    });
    expect(next).toBe(state);
    expect(reads).toBe(0);
  });

  it('utente A con consenso, poi utente B senza: B vede solo il consenso', async () => {
    await grantConsent(db, A, NOW, null);
    const asA = syncConsent({ userId: null, latest: null }, A, read);
    expect(asA.latest?.user_id).toBe(A);
    expect(screen(asA)).toBe('app');

    // A esce, B entra sullo stesso telefono.
    const out = syncConsent(asA, null, read);
    expect(out).toEqual({ userId: null, latest: null });
    expect(screen(out)).toBe('accesso');
    const asB = syncConsent(out, B, read);
    expect(asB).toEqual({ userId: B, latest: null });
    expect(screen(asB)).toBe('consenso');

    // Anche passando direttamente da A a B il consenso di A non vale per B.
    expect(screen(syncConsent(asA, B, read))).toBe('consenso');
  });

  it('dopo "Esci e cancella" il consenso si chiede di nuovo al rientro', async () => {
    await grantConsent(db, A, NOW, null);
    const asA = syncConsent({ userId: null, latest: null }, A, read);
    expect(screen(asA)).toBe('app');
    await wipePersonalData(db, A);
    const out = syncConsent(asA, null, read);
    expect(screen(syncConsent(out, A, read))).toBe('consenso');
  });
});
