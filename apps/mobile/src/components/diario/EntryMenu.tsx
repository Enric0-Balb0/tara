import { stepSpoken, stepText } from '@/domain/entryMenu';
import type { BaseUnit } from '@/domain/food';
import type { Amount } from '@/domain/pieces';

import { MenuBack, MenuButton, MenuLine, RowMenu } from '../ui/RowMenu';
import { TaraText } from '../ui/TaraText';
import type { RowMenuControls } from '../ui/useRowMenu';

/** I secondi livelli: la scelta del pasto o, nel Piano, anche del tipo di giornata. */
const MOVE = 'move';
const COPY = 'copy';

interface Props<Meal> {
  menu: RowMenuControls;
  /** La quantità della voce adesso. */
  amount: Amount;
  unit: BaseUnit;
  /** Le quantità di arrivo di "−" e "+"; null se oltre non si può andare. */
  steps: { less: Amount | null; more: Amount | null };
  /** Gli altri pasti attivi: senza, "Sposta" e "Copia" non ci sono. */
  meals: readonly Meal[];
  /** I pasti con la spunta: dove la voce è stata copiata da qui o, nel Piano, dove l'alimento c'è già. */
  copied: ReadonlySet<string>;
  onStep: (direction: 'less' | 'more') => void;
  /** "Altra quantità": il foglio completo. */
  onEdit: () => void;
  /** Assente nel Piano: lì "Sposta" non c'è. */
  onMove?: (meal: Meal) => void;
  onCopy: (meal: Meal) => void;
  onRemove: () => void;
  /** Solo nel Piano: "Copia" propone anche gli altri tipi di giornata, nello stesso pasto. */
  plan?: {
    mealName: string;
    types: readonly Meal[];
    /** I tipi che hanno già l'alimento in questo pasto; null finché si leggono. */
    copied: ReadonlySet<string> | null;
    /** Si apre "Copia": solo allora si leggono gli altri tipi. */
    onOpenCopy: () => void;
    onCopy: (type: Meal) => void;
  };
}

/**
 * Il menù di una voce, registrata in Oggi (RF-44) o nel Piano (RF-130): la quantità un passo in
 * meno o in più, il foglio per un'altra, poi "Sposta", "Copia" e "Rimuovi". "−" e "+" si ripetono senza attese; ogni altra
 * azione vale una volta per tocco.
 */
export function EntryMenu<Meal extends { id: string; name: string }>({
  menu,
  amount,
  unit,
  steps,
  meals,
  copied,
  onStep,
  onEdit,
  onMove,
  onCopy,
  onRemove,
  plan,
}: Props<Meal>) {
  if (menu.level !== null) {
    const copying = menu.level === COPY;
    const title = copying ? 'Copia in' : 'Sposta in';
    const choices = (
      options: readonly Meal[],
      checked: ReadonlySet<string> | null,
      onPick: ((option: Meal) => void) | undefined,
      place = (name: string) => name,
    ) => (
      <MenuLine>
        {options.map((option) => {
          const done = copying && checked !== null && checked.has(option.id);
          const verb = done ? (plan ? 'Già in' : 'Copiato in') : title;
          return (
            <MenuButton
              key={option.id}
              kind="choice"
              label={option.name}
              spoken={`${verb} ${place(option.name)}`}
              done={done}
              disabled={checked === null}
              onPress={() => menu.tap(() => onPick?.(option))}
            />
          );
        })}
      </MenuLine>
    );
    const heading = (text: string) => (
      <TaraText variant="caption" color="textSecondary" accessibilityRole="header">
        {text}
      </TaraText>
    );
    return (
      <RowMenu menu={menu}>
        <MenuBack title={title} onPress={menu.back} />
        {plan && meals.length > 0 ? heading('Pasti') : null}
        {meals.length > 0 ? choices(meals, copied, copying ? onCopy : onMove) : null}
        {plan && plan.types.length > 0 ? (
          <>
            {heading('Tipi di giornata')}
            {choices(plan.types, plan.copied, plan.onCopy, (type) => `${type}, ${plan.mealName}`)}
          </>
        ) : null}
      </RowMenu>
    );
  }
  const { less, more } = steps;
  const withTypes = plan !== undefined && plan.types.length > 0;
  // Si ripetono in fretta: non vale solo il doppio tocco che ha aperto il menù.
  const step = (direction: 'less' | 'more') => {
    if (menu.settled()) onStep(direction);
  };
  return (
    <RowMenu menu={menu}>
      <MenuLine>
        <MenuButton
          kind="amount"
          icon="minus"
          label={stepText(less ?? amount)}
          spoken={less ? stepSpoken(less, unit) : 'Quantità minima'}
          disabled={less === null}
          onPress={() => step('less')}
          testID="voce-meno"
        />
        <MenuButton
          kind="amount"
          icon="plus"
          label={stepText(more ?? amount)}
          spoken={more ? stepSpoken(more, unit) : 'Quantità massima'}
          disabled={more === null}
          onPress={() => step('more')}
          testID="voce-piu"
        />
        <MenuButton label="Altra quantità" grow onPress={() => menu.tap(onEdit)} />
      </MenuLine>
      <MenuLine>
        {onMove && meals.length > 0 ? (
          <MenuButton
            label="Sposta"
            spoken="Sposta in un altro pasto"
            opens="chevronDown"
            third
            onPress={() => menu.enter(MOVE)}
          />
        ) : null}
        {meals.length > 0 || withTypes ? (
          <MenuButton
            label="Copia"
            spoken={`Copia in un altro pasto${withTypes ? ' o tipo di giornata' : ''}`}
            opens="chevronDown"
            third
            onPress={() => {
              plan?.onOpenCopy();
              menu.enter(COPY);
            }}
          />
        ) : null}
        <MenuButton
          kind="danger"
          label="Rimuovi"
          spoken="Rimuovi alimento"
          third
          onPress={() => menu.tap(onRemove)}
        />
      </MenuLine>
    </RowMenu>
  );
}
