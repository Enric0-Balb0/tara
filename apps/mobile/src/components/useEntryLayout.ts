import { Easing, LinearTransition } from 'react-native-reanimated';

import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

/**
 * "voce" (docs/design.md): quando una riga compare o sparisce le altre si spostano. Con il
 * movimento ridotto niente spostamento, solo la dissolvenza della riga.
 */
export function useEntryLayout() {
  const { reduceMotion } = useTheme();
  return reduceMotion
    ? undefined
    : LinearTransition.duration(durations.entry).easing(Easing.bezier(...curves.standard));
}
