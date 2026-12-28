import { readFileSync } from 'node:fs';

import type { RouteNode } from 'expo-router/build/Route';
import { sortRoutes } from 'expo-router/build/sortRoutes.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { consentGate, type GateScreen, refreshConsent, syncConsent } from './consentGate';
import { grantConsent, latestConsent, revokeConsent } from './consentStore';
import { wipePersonalData } from './privacyStore';
import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import { openTestDatabase } from '../testing/nodeDatabase';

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

  it('il primo accesso guidato viene dopo il consenso, e solo se serve (RF-160)', () => {
    expect(consentGate(true, false, true)).toBe('primo-accesso');
    expect(consentGate(true, true, true)).toBe('consenso');
    expect(consentGate(false, false, true)).toBe('accesso');
  });
});

// Quando la guardia cambia, expo-router apre la prima route libera secondo il suo ordinamento
// (`GuardContext`: i gruppi, poi il nome più corto), non secondo l'ordine di `_layout.tsx`.
// Una route nuova con un nome più corto di "consenso" prenderebbe il suo posto.
describe('prima schermata di ogni gruppo di _layout.tsx', () => {
  const layout = readFileSync(new URL('../../app/_layout.tsx', import.meta.url), 'utf8');
  const screensOf = (gate: GateScreen): string[] => {
    const block = layout.split(`guard={gate === '${gate}'}`)[1] ?? '';
    const screens = block.split('</Stack.Protected>')[0] ?? '';
    return [...screens.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g)].map((match) => match[1]!);
  };

  it.each([
    ['app', '(tabs)'],
    ['primo-accesso', 'primo-accesso'],
    ['consenso', 'consenso'],
    ['accesso', 'accesso'],
  ] as const)('con la guardia su %s si apre %s', (gate, first) => {
    const routes = screensOf(gate).map((route) => ({ route }) as RouteNode);
    expect(routes.sort(sortRoutes)[0]?.route).toBe(first);
  });

  it('senza consenso si raggiungono solo il consenso, "I tuoi dati" e l’informativa', () => {
    expect(screensOf('consenso')).toEqual(['consenso', 'i-tuoi-dati', 'leggi-informativa']);
    expect(screensOf('app')).not.toContain('i-tuoi-dati');
    expect(screensOf('primo-accesso')).toEqual(['primo-accesso']);
    expect(screensOf('accesso')).toEqual(['accesso']);
    // Con il consenso l'informativa è un'altra route: due gruppi non possono averne una uguale.
    expect(screensOf('app')).toContain('informativa');
    expect(screensOf('app')).not.toContain('leggi-informativa');
  });
});

describe('refreshConsent', () => {
  it('una revoca arrivata con la sincronizzazione riporta alla schermata del consenso', async () => {
    await grantConsent(db, A, NOW, null);
    const before = syncConsent({ userId: null, latest: null }, A, read);
    expect(screen(before)).toBe('app');
    await revokeConsent(db, A, NOW);
    expect(screen(refreshConsent(before, read))).toBe('consenso');
  });

  it('se il consenso è lo stesso tiene lo stesso stato: un giro fermo non si riavvia da solo', async () => {
    await grantConsent(db, A, NOW, null);
    const given = syncConsent({ userId: null, latest: null }, A, read);
    expect(refreshConsent(given, read)).toBe(given);
    const none = { userId: B, latest: null };
    expect(refreshConsent(none, read)).toBe(none);
  });

  it('senza utente non legge niente', () => {
    const out = { userId: null, latest: null };
    const fail = () => {
      throw new Error('lettura');
    };
    expect(refreshConsent(out, fail)).toBe(out);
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
