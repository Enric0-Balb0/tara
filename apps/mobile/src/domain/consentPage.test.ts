import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type ConsentRow, CURRENT_POLICY_VERSION } from './consent';
import {
  CHECKS,
  CONSENT_INTRO,
  CONSENT_POINTS,
  consentPage,
  POLICY_CHANGES,
  policyChangesSince,
} from './consentPage';
import { parsePolicy } from './policy';
import { POLICY_TEXT } from './policyText';

const row = (over: Partial<ConsentRow>): ConsentRow => ({
  id: '0195f1a2-0000-7000-8000-0000000000c1',
  user_id: '0195f1a2-0000-7000-8000-000000000001',
  purpose: 'health_data',
  policy_version: CURRENT_POLICY_VERSION,
  app_version: '0.2.1',
  age_confirmed: 1,
  granted_at: '2026-12-25T11:30:00.000Z',
  revoked_at: null,
  created_at: '2026-12-25T11:30:00.000Z',
  updated_at: '2026-12-25T11:30:00.000Z',
  deleted_at: null,
  ...over,
});
const titles = (changes: readonly { title: string }[]) => changes.map(({ title }) => title);

describe('consentPage: quale forma ha la schermata', () => {
  it('chi non ha mai acconsentito vede la pagina normale', () => {
    expect(consentPage(null)).toEqual({ kind: 'first', notice: null });
  });

  it('dopo una revoca torna la pagina normale, con la data della revoca', () => {
    const revoked = { revoked_at: '2026-12-28T11:00:00.000Z' };
    const page = { kind: 'first', notice: 'Consenso revocato il 28/12/2026.' };
    expect(consentPage(row(revoked))).toEqual(page);
    // Anche se era per una versione vecchia: chi ha revocato rilegge tutto da capo.
    expect(consentPage(row({ ...revoked, policy_version: '2026-12-25' }))).toEqual(page);
  });

  it('chi aveva accettato una versione precedente vede che cosa è cambiato', () => {
    const page = consentPage(row({ policy_version: '2026-12-25' }));
    expect(page).toMatchObject({
      kind: 'changed',
      notice:
        'L’informativa è cambiata. Per continuare serve di nuovo il consenso. L’ultimo è del 25 dicembre 2026.',
    });
    expect(page.kind === 'changed' && titles(page.changes)).toEqual([
      'Promemoria degli integratori',
      'Dove stanno i promemoria',
      'Chi può leggerli',
    ]);
  });

  it('un consenso a una versione più nuova, dato altrove, non inventa modifiche', () => {
    expect(consentPage(row({ policy_version: '2099-01-01' }))).toEqual({
      kind: 'first',
      notice: null,
    });
  });

  it('un consenso senza i 18 anni o eliminato si chiede come la prima volta', () => {
    expect(consentPage(row({ age_confirmed: 0 })).kind).toBe('first');
    expect(consentPage(row({ deleted_at: '2026-12-26T10:00:00.000Z' })).kind).toBe('first');
  });
});

describe('le modifiche dell’informativa', () => {
  // Una versione nuova senza il suo elenco chiederebbe il consenso senza dire perché.
  it('arrivano fino alla versione di adesso, in ordine e senza voci vuote', () => {
    const versions = POLICY_CHANGES.map(({ version }) => version);
    expect(versions[0]).toBe(CURRENT_POLICY_VERSION);
    expect(versions).toEqual([...new Set(versions)].sort().reverse());
    for (const { version, changes } of POLICY_CHANGES) {
      expect(changes.length, version).toBeGreaterThan(0);
    }
  });

  it('chi ha saltato più versioni le vede tutte, dalla più recente', () => {
    const all = POLICY_CHANGES.flatMap(({ changes }) => titles(changes));
    expect(titles(policyChangesSince('2026-11-28'))).toEqual(all);
    const since = titles(policyChangesSince('2026-12-22'));
    expect(since).toContain('Integratori');
    expect(since[0]).toBe('Promemoria degli integratori');
    expect(since).not.toContain('Nome');
    expect(policyChangesSince(CURRENT_POLICY_VERSION)).toEqual([]);
  });
});

describe('i testi della schermata', () => {
  it('le due conferme sono quelle di sempre, parola per parola', () => {
    expect(CHECKS).toEqual({
      health: 'Acconsento al trattamento dei miei dati di salute per usare Tara',
      adult: 'Ho almeno 18 anni',
    });
  });

  it('dicono quali dati, perché, dove e come si revoca, prima di accettare', () => {
    expect(titles(CONSENT_POINTS)).toEqual([
      'Quali dati',
      'A che cosa servono',
      'Dove stanno',
      'Come cambiare idea',
    ]);
    const text = CONSENT_POINTS.flatMap(({ detail, paragraphs }) => [detail, ...paragraphs]).join(' ');
    for (const fact of [
      'che scegli di fornire: sesso, età, altezza e allenamenti',
      'integratori',
      'database cifrato',
      'promemoria, se li attivi, sono affidati ad Android, fuori dal database cifrato',
      'Unione europea',
      'Francoforte',
      'Niente pubblicità',
      'si revoca il consenso',
      'si elimina l’account',
      'anche senza consenso',
    ]) {
      expect(text).toContain(fact);
    }
  });

  // docs/privacy/consenso.md è la prova di che cosa si leggeva prima di accettare.
  it('stanno tutti in docs/privacy/consenso.md', () => {
    const document = readFileSync(
      new URL('../../../../docs/privacy/consenso.md', import.meta.url),
      'utf8',
    );
    const shown = [
      CONSENT_INTRO,
      ...Object.values(CHECKS),
      ...CONSENT_POINTS.flatMap(({ title, detail, paragraphs }) => [title, detail, ...paragraphs]),
      ...POLICY_CHANGES.flatMap(({ version, changes }) => [
        version,
        ...changes.flatMap(({ title, detail }) => [title, detail]),
      ]),
    ];
    expect(shown.filter((text) => !document.includes(text))).toEqual([]);
  });

  it('i percorsi citati sono quelli dell’informativa', () => {
    const policy = JSON.stringify(parsePolicy(POLICY_TEXT));
    expect(policy).toContain('Profilo → Privacy e consensi');
    expect(CONSENT_POINTS[3]?.paragraphs[0]).toContain('Profilo → Privacy e consensi');
    // Il percorso esiste: la riga sta nel Profilo, e non solo in Impostazioni.
    const profile = readFileSync(new URL('../app/profilo.tsx', import.meta.url), 'utf8');
    expect(profile).toMatch(/title="Privacy e consensi"\s+onPress=\{\(\) => router\.push\('\/privacy'\)\}/);
  });
});
