import type { PlanFoods } from '@/data/planFoodsStore';

import { SwitchCard } from './SwitchCard';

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
      ? 'Se lo spegni gli alimenti restano salvati.'
      : 'Gli alimenti già scelti sono salvati: tornano quando lo riaccendi.';
  return (
    <SwitchCard
      testID="alimenti-nel-piano"
      title="Alimenti nel piano"
      purpose="Prepari cosa mangi in ogni pasto: in Oggi lo confermi con un tocco."
      note={note}
      on={enabled}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
