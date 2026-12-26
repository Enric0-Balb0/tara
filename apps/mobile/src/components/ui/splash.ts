import * as SplashScreen from 'expo-splash-screen';

import { splashGate } from '@/domain/splashGate';
import { durations } from '@/theme/motion';

// All'avvio del bundle, prima che React disegni qualcosa: dopo sarebbe già sparita. Se il
// modulo nativo non risponde si parte senza.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
SplashScreen.setOptions({ duration: durations.quick, fade: true });

const gate = splashGate({
  hide: SplashScreen.hide,
  later: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
});

/**
 * Da `onLayout` della prima schermata (o dell'errore del database): toglie la schermata di
 * avvio. Due fotogrammi dopo, perché le schermate native si montano in quello seguente.
 */
export function firstScreenReady(): void {
  requestAnimationFrame(() => requestAnimationFrame(gate.open));
}
