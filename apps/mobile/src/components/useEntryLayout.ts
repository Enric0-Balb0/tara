import { Easing, LinearTransition } from 'react-native-reanimated';

import { curves, durations } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

/**
 * "voce" (docs/design.md): quando una riga compare o sparisce le altre si spostano. Con il
 * movimento ridotto niente spostamento, solo la dissolvenza della riga; nemmeno con `still`, quando
 * la lista scorre insieme alla riga nuova per tenere fermo il menù aperto (`useRowMenu`).
 */
export function useEntryLayout(still = false) {
  const { reduceMotion } = useTheme();
  return reduceMotion || still
    ? undefined
    : LinearTransition.duration(durations.entry).easing(Easing.bezier(...curves.standard));
}
