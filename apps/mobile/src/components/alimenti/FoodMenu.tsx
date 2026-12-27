import { Modal, StyleSheet, View } from 'react-native';

import { useCatalog } from '@/providers/CatalogProvider';
import { addSpoken, addTitle, menuAddedNotice, undoAddedLabel } from '@/domain/foodMenu';
import { lastAmountFor } from '@/domain/lastAmount';
import { recipeShortcuts } from '@/domain/recipe';
import { space, touch } from '@/theme/layout';

import { GramSheet } from './GramSheet';
import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { MenuBack, MenuButton, MenuLine, RowMenu } from '../ui/RowMenu';
import { TaraText } from '../ui/TaraText';
import type { FoodMenuControls } from './useFoodMenu';

/** Le pillole dei pasti sotto l'intestazione. */
const MEALS = 'meals';
/** Il secondo livello dell'esito: "Anche in un altro pasto". */
const ALSO = 'also';

interface MenuProps {
  controls: FoodMenuControls;
  /** In Dispensa si dice anche "oggi": in Oggi si potrebbe stare guardando un altro giorno. */
  sayToday?: boolean;
}

/**
 * Il menù di un alimento in Cerca e in Dispensa (RF-42), da mettere sotto ogni riga: si vede solo
 * sotto quella aperta, `rowKey`. Il pasto, le ultime quantità da aggiungere con un tocco, il foglio
 * e la scheda; dopo un'aggiunta al suo posto c'è l'esito, con "Annulla".
 */
export function FoodMenu({ rowKey, ...props }: MenuProps & { rowKey: string }) {
  return (
    <View style={styles.inset}>
      {props.controls.open?.key === rowKey ? <OpenMenu {...props} /> : null}
    </View>
  );
}

function OpenMenu({ controls, sayToday = false }: MenuProps) {
  const { menu, open, plan, added, add, undo, onMeal, onCard, setSheetOpen } = controls;
  const foodCount = useCatalog().info?.foodCount;
  if (open === null) return null;
  const { slot, slots, amounts, detail } = open;
  // Le righe sotto vanno a posto senza scorrere: il riquadro non deve muoversi da solo.
  const box = { attach: menu.attach, still: true };

  if (added !== null) {
    const { text, spoken } = menuAddedNotice(added);
    return (
      <RowMenu menu={box}>
        <View accessibilityLiveRegion="polite" style={styles.done} testID="alimento-aggiunto">
          <Icon name="check" color="text" size={20} />
          <TaraText variant="bodyStrong" accessibilityLabel={spoken} style={styles.label}>
            {text}
          </TaraText>
        </View>
        {menu.level === ALSO ? (
          <>
            <MenuBack title="Aggiungi anche a" onPress={menu.back} />
            <MenuLine>
              {slots.map((meal) => {
                const done = added.meals.some(({ id }) => id === meal.id);
                return (
                  <MenuButton
                    key={meal.id}
                    kind="choice"
                    label={meal.name}
                    spoken={`${done ? 'Aggiunto a' : 'Aggiungi anche a'} ${meal.name}`}
                    done={done}
                    onPress={() => menu.tap(() => add(added.amount, meal))}
                  />
                );
              })}
            </MenuLine>
          </>
        ) : (
          <MenuLine>
            <MenuButton
              label="Annulla"
              spoken={undoAddedLabel(added)}
              onPress={() => menu.tap(async () => void (await undo(added)))}
            />
            {slots.length > 1 ? (
              <MenuButton
                label="Anche in un altro pasto"
                opens="chevronDown"
                grow
                onPress={() => menu.enter(ALSO)}
              />
            ) : null}
          </MenuLine>
        )}
      </RowMenu>
    );
  }

  const card = (
    <PressableScale
      onPress={() => menu.tap(() => onCard(open.id, slot?.id))}
      style={styles.text}
      testID="menu-scheda"
    >
      <TaraText variant="bodyStrong" color="textSecondary">
        {open.recipe ? 'Scheda ricetta' : 'Scheda alimento'}
      </TaraText>
    </PressableScale>
  );
  if (detail === null || slot === undefined) {
    return (
      <RowMenu menu={box}>
        <TaraText color="textSecondary" style={styles.missing}>
          {foodCount === 0 ? 'Alimento non ancora scaricato' : 'Alimento non disponibile'}
        </TaraText>
        {card}
      </RowMenu>
    );
  }

  const to = { mealName: slot.name, plan };
  const choosing = menu.level === MEALS;
  return (
    <RowMenu menu={box}>
      <PressableScale
        onPress={() => (choosing ? menu.back() : menu.enter(MEALS))}
        accessibilityHint="Cambia pasto"
        accessibilityState={{ expanded: choosing }}
        style={styles.text}
        testID="menu-pasto"
      >
        <TaraText variant="bodyStrong" style={styles.label}>
          {addTitle(to, open.day ?? (sayToday ? 'oggi' : null))}
        </TaraText>
        <Icon name={choosing ? 'chevronUp' : 'chevronDown'} color="text" size={18} />
      </PressableScale>
      {choosing ? (
        <MenuLine>
          {slots.map((meal) => (
            <MenuButton
              key={meal.id}
              kind="choice"
              label={meal.name}
              onPress={() => {
                if (!menu.settled()) return;
                onMeal(meal.id);
                menu.back();
              }}
            />
          ))}
        </MenuLine>
      ) : null}
      <MenuLine>
        {amounts.map((ready) => (
          <MenuButton
            key={ready.amount.quantity}
            kind="amount"
            label={ready.label}
            spoken={addSpoken(ready, to)}
            onPress={() => menu.tap(() => add(ready.amount, slot))}
          />
        ))}
        <MenuButton
          label={open.lasts.length > 0 ? 'Altra quantità' : 'Scegli quantità'}
          grow
          onPress={() => menu.tap(() => setSheetOpen(true))}
          testID="menu-quantita"
        />
      </MenuLine>
      {card}
    </RowMenu>
  );
}

/** Il foglio di "Altra quantità": fuori dalla lista, che con la tastiera aperta prende i tocchi. */
export function FoodMenuSheet({ controls }: { controls: FoodMenuControls }) {
  const { open, sheetOpen, setSheetOpen, add, onMeal, rememberPiece } = controls;
  const close = () => setSheetOpen(false);
  const last = open && lastAmountFor(open.lasts, open.slot?.id);
  return (
    <Modal
      visible={sheetOpen}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      {sheetOpen && open?.detail && open.slot ? (
        <GramSheet
          visible
          food={{
            name: open.detail.name,
            state: open.detail.state,
            per100: Object.fromEntries(
              open.detail.nutrients.map(({ code, amountPer100 }) => [code, amountPer100]),
            ),
            recipeWeightG: open.recipe?.totalWeightG,
          }}
          mealName={open.slot.name}
          mealChoice={{
            options: open.slots.map(({ id, name }) => ({ key: id, label: name })),
            selectedKey: open.slot.id,
            onSelect: onMeal,
          }}
          last={last?.amount}
          lastElsewhere={last?.sameMeal === false}
          piece={open.piece}
          openInPieces={open.openInPieces}
          onPieceWeight={(...weights) => rememberPiece(open.id, ...weights)}
          unit={open.detail.baseUnit}
          shortcuts={open.recipe ? recipeShortcuts(open.recipe) : undefined}
          onConfirm={(amount) => void add(amount, open.slot, true)}
          onConfirmAndContinue={(amount) => void add(amount, open.slot)}
          onClose={close}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  inset: { paddingHorizontal: space.l },
  text: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.xs,
  },
  label: { flexShrink: 1 },
  missing: { paddingHorizontal: space.xs, paddingTop: space.xs },
  done: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.xs,
    paddingTop: space.xs,
  },
});
