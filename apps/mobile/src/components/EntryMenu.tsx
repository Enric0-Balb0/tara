import { stepSpoken, stepText } from '@/domain/entryMenu';
import type { BaseUnit } from '@/domain/food';
import type { Amount } from '@/domain/pieces';

import { MenuBack, MenuButton, MenuLine, RowMenu } from './RowMenu';
import type { RowMenuControls } from './useRowMenu';

/** I secondi livelli: la scelta del pasto. */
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
  /** I pasti in cui la voce è già stata copiata da questo menù. */
  copied: ReadonlySet<string>;
  onStep: (direction: 'less' | 'more') => void;
  /** "Altra quantità": il foglio completo. */
  onEdit: () => void;
  onMove: (meal: Meal) => void;
  onCopy: (meal: Meal) => void;
  onRemove: () => void;
}

/**
 * Il menù di una voce registrata in Oggi (RF-44): la quantità un passo in meno o in più, il foglio
 * per un'altra, poi "Sposta", "Copia" e "Rimuovi". "−" e "+" si ripetono senza attese; ogni altra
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
}: Props<Meal>) {
  if (menu.level !== null) {
    const copying = menu.level === COPY;
    const title = copying ? 'Copia in' : 'Sposta in';
    return (
      <RowMenu menu={menu}>
        <MenuBack title={title} onPress={menu.back} />
        <MenuLine>
          {meals.map((meal) => {
            const done = copying && copied.has(meal.id);
            return (
              <MenuButton
                key={meal.id}
                kind="choice"
                label={meal.name}
                spoken={done ? `Copiato in ${meal.name}` : `${title} ${meal.name}`}
                done={done}
                onPress={() => menu.tap(() => (copying ? onCopy : onMove)(meal))}
              />
            );
          })}
        </MenuLine>
      </RowMenu>
    );
  }
  const { less, more } = steps;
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
        {meals.length > 0 ? (
          <>
            <MenuButton
              label="Sposta"
              spoken="Sposta in un altro pasto"
              opens="chevronDown"
              third
              onPress={() => menu.enter(MOVE)}
            />
            <MenuButton
              label="Copia"
              spoken="Copia in un altro pasto"
              opens="chevronDown"
              third
              onPress={() => menu.enter(COPY)}
            />
          </>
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
