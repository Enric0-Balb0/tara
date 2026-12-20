import { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import type { ColorToken, Scheme } from './colors';
import { themeColors } from './macroColors';
import { MacroColorsContext } from './MacroColorsProvider';

export interface Theme {
  scheme: Scheme;
  colors: Record<ColorToken, string>;
  /** Movimento ridotto chiesto dal telefono: solo dissolvenze. */
  reduceMotion: boolean;
}

/** Il tema fisso di ciò che esce dall'app (l'immagine della giornata); null: quello del telefono. */
export const SchemeContext = createContext<Scheme | null>(null);

/**
 * Tema corrente: il chiaro solo se il telefono lo chiede, altrimenti lo scuro. I colori dei
 * macro sono quelli scelti dall'utente (RF-59), già corretti per la leggibilità: è l'unico
 * punto in cui si applicano.
 */
export function useTheme(): Theme {
  const system: Scheme = useColorScheme() === 'light' ? 'light' : 'dark';
  const scheme = useContext(SchemeContext) ?? system;
  const choice = useContext(MacroColorsContext)?.choice;
  const palette = useMemo(() => themeColors(scheme, choice ?? {}), [scheme, choice]);
  return { scheme, colors: palette, reduceMotion: useReducedMotion() };
}
