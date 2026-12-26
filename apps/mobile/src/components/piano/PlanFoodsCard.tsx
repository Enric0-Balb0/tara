import type { PlanFoods } from '@/data/planFoodsStore';

import { SwitchCard } from '../ui/SwitchCard';

interface Props {
  foods: PlanFoods;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}

/**
 * "Alimenti nel piano" (RF-130): l'interruttore che aggiunge gli alimenti ai pasti del piano.
 * Spegnerlo non elimina niente, e lo dice quando ci sono alimenti.
 */
export function PlanFoodsCard({ foods, disabled, onChange }: Props) {
  const { enabled, hasItems } = foods;
  const note = !hasItems
    ? null
    : enabled
      ? 'Gli alimenti restano salvati anche se l’opzione è disattivata.'
      : 'Gli alimenti già scelti restano salvati e tornano visibili riattivando l’opzione.';
  return (
    <SwitchCard
      testID="alimenti-nel-piano"
      title="Alimenti nel piano"
      purpose="Alimenti previsti per ogni pasto, da confermare in Oggi."
      note={note}
      on={enabled}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
