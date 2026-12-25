import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { colors } from './colors';

interface SplashConfig {
  backgroundColor: string;
  dark: { backgroundColor: string };
}

describe('schermata di avvio', () => {
  it('ha il fondo del tema, chiaro e scuro: passando alla prima schermata non lampeggia', () => {
    const app = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8')) as {
      expo: { plugins: (string | [string, unknown])[] };
    };
    const plugin = app.expo.plugins.find(
      (entry): entry is [string, SplashConfig] => entry[0] === 'expo-splash-screen',
    );
    expect(plugin?.[1].backgroundColor).toBe(colors.light.background);
    expect(plugin?.[1].dark.backgroundColor).toBe(colors.dark.background);
  });
});
