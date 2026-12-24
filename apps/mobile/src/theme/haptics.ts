import * as Haptics from 'expo-haptics';

/**
 * La vibrazione di "fatto" (docs/design.md, "Movimento e vibrazione"): la chiama la schermata a
 * scrittura riuscita, una volta per gesto. Mai per acqua, rimozioni, errori, interruttori, tab e
 * "Salva" di una quantità.
 */
export function successHaptic(): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

/** Un alimento si è sollevato e segue il dito: leggera, nello stesso istante in cui si vede. */
export function liftHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
