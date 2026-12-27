import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buildInfo, versionCode } from './appVersion.js';

const json = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));

describe('versionCode', () => {
  it('comes from the version', () => {
    expect(versionCode('0.2.1')).toBe(201);
    expect(versionCode('0.2.10')).toBe(210);
    expect(versionCode('0.3.1')).toBe(301);
    expect(versionCode('1.0.0')).toBe(10000);
  });

  it('always grows along the numbering of docs/processo.md', () => {
    const codes = ['0.2.1', '0.2.2', '0.2.99', '0.3.1', '0.5.12', '1.0.0', '1.0.1', '1.1.0', '2.0.0'].map(
      versionCode,
    );
    expect(codes).toEqual([...codes].sort((a, b) => a - b));
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('rejects what would break the order or is not a version', () => {
    for (const version of ['0.2.100', '0.100.0', '0.2', '0.2.1-beta', '0.2.01', '', undefined]) {
      expect(() => versionCode(version)).toThrow('app.json');
    }
  });
});

describe('buildInfo', () => {
  it('is missing without the variables, as in development', () => {
    expect(buildInfo({})).toBeUndefined();
    expect(buildInfo({ TARA_BUILD_DATE: '', TARA_BUILD_COMMIT: '' })).toBeUndefined();
  });

  it('reads date and commit', () => {
    expect(buildInfo({ TARA_BUILD_DATE: '2026-12-27', TARA_BUILD_COMMIT: '9257f50' })).toEqual({
      date: '2026-12-27',
      commit: '9257f50',
      dirty: false,
    });
  });

  it('recognizes a worktree with unsaved changes', () => {
    const info = buildInfo({ TARA_BUILD_DATE: '2026-12-27', TARA_BUILD_COMMIT: '9257f50-dirty' });
    expect(info).toEqual({ date: '2026-12-27', commit: '9257f50', dirty: true });
  });

  it('stops the build on half or wrong values', () => {
    expect(() => buildInfo({ TARA_BUILD_DATE: '2026-12-27' })).toThrow('TARA_BUILD_COMMIT');
    expect(() => buildInfo({ TARA_BUILD_COMMIT: '9257f50' })).toThrow('TARA_BUILD_DATE');
    expect(() =>
      buildInfo({ TARA_BUILD_DATE: '27/12/2026', TARA_BUILD_COMMIT: '9257f50' }),
    ).toThrow('TARA_BUILD_DATE');
    expect(() =>
      buildInfo({ TARA_BUILD_DATE: '2026-12-27', TARA_BUILD_COMMIT: 'main' }),
    ).toThrow('TARA_BUILD_COMMIT');
  });
});

// Il numero si scrive in app.json; gli altri file lo ripetono e qui non possono restare indietro.
describe("numero di versione dell'app", () => {
  const { expo } = json('app.json');

  it('è lo stesso in app.json, package.json e package-lock.json', () => {
    const lock = json('package-lock.json');
    expect(json('package.json').version).toBe(expo.version);
    expect(lock.version).toBe(expo.version);
    expect(lock.packages[''].version).toBe(expo.version);
  });

  it('dà un versionCode più alto di 1, quello degli APK 0.1.0', () => {
    expect(versionCode(expo.version)).toBeGreaterThan(1);
  });

  it('non ha un versionCode scritto a mano', () => {
    expect(expo.android.versionCode).toBeUndefined();
    expect(expo.plugins).toContain('./plugins/withAppVersion');
  });
});
