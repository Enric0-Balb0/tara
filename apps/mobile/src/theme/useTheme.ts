import { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { schemeFor } from '@/domain/appearance';

import { AppearanceContext } from './AppearanceProvider';
import type { ColorToken, Scheme } from './colors';
import { themeColors } from './macroColors';
import { MacroColorsContext } from './MacroColorsProvider';

export interface Theme {
  scheme: Scheme;
  colors: Record<ColorToken, string>;
  /** Movimento ridotto chiesto dal telefono: solo dissolvenze. */
  reduceMotion: boolean;
}

/** Il tema fisso di ciò che esce dall'app (l'immagine della giornata); null: quello dell'app. */
export const SchemeContext = createContext<Scheme | null>(null);

/**
 * Tema corrente: quello scelto in "Personalizza" (RF-162), o come il telefono, che dà il chiaro
 * solo se il telefono lo chiede. I colori dei macro sono quelli scelti dall'utente (RF-59), già corretti per la leggibilità: è l'unico
 * punto in cui si applicano.
 */
export function useTheme(): Theme {
  const system = useColorScheme();
  const chosen = useContext(AppearanceContext)?.appearance.theme ?? 'system';
  const scheme = useContext(SchemeContext) ?? schemeFor(chosen, system);
  const choice = useContext(MacroColorsContext)?.choice;
  const palette = useMemo(() => themeColors(scheme, choice ?? {}), [scheme, choice]);
  return { scheme, colors: palette, reduceMotion: useReducedMotion() };
}
