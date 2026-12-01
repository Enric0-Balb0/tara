import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type ConsentRow, CURRENT_POLICY_VERSION, needsConsent } from './consent';

const valid: ConsentRow = {
  id: '0195f1a2-0000-7000-8000-0000000000c1',
  user_id: '0195f1a2-0000-7000-8000-000000000001',
  purpose: 'health_data',
  policy_version: CURRENT_POLICY_VERSION,
  app_version: '1.0.0',
  age_confirmed: 1,
  granted_at: '2026-11-28T09:30:00.000Z',
  revoked_at: null,
  created_at: '2026-11-28T09:30:00.000Z',
  updated_at: '2026-11-28T09:30:00.000Z',
  deleted_at: null,
};

describe('needsConsent', () => {
  it('chiede il consenso a chi non lo ha mai dato', () => {
    expect(needsConsent(null, CURRENT_POLICY_VERSION)).toBe(true);
  });

  it('chiede di nuovo il consenso dopo una revoca', () => {
    expect(
      needsConsent({ ...valid, revoked_at: '2026-11-29T10:00:00.000Z' }, CURRENT_POLICY_VERSION),
    ).toBe(true);
  });

  it("chiede di nuovo il consenso se l'informativa è cambiata", () => {
    expect(needsConsent({ ...valid, policy_version: '2026-01-01' }, CURRENT_POLICY_VERSION)).toBe(
      true,
    );
    expect(needsConsent(valid, '2027-01-01')).toBe(true);
  });

  it('non vale senza la conferma dei 18 anni o se eliminato', () => {
    expect(needsConsent({ ...valid, age_confirmed: 0 }, CURRENT_POLICY_VERSION)).toBe(true);
    expect(
      needsConsent({ ...valid, deleted_at: '2026-11-29T10:00:00.000Z' }, CURRENT_POLICY_VERSION),
    ).toBe(true);
  });

  it('lascia entrare con un consenso valido per la versione corrente', () => {
    expect(needsConsent(valid, CURRENT_POLICY_VERSION)).toBe(false);
  });
});

describe("versione dell'informativa", () => {
  // docs/privacy/informativa.md, dalla radice del repository: la prima riga dà la versione.
  const policy = readFileSync(
    new URL('../../../../docs/privacy/informativa.md', import.meta.url),
    'utf8',
  );

  it('CURRENT_POLICY_VERSION coincide con la riga Versione: di informativa.md', () => {
    const firstLine = policy.split(/\r?\n/, 1)[0];
    expect(firstLine).toBe(`Versione: ${CURRENT_POLICY_VERSION}`);
  });
});
