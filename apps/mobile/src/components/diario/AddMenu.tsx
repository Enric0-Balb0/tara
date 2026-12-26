import { StyleSheet, View } from 'react-native';

import type { Habit, MealMenu } from '@/data/mealMenuStore';
import { addedNotice } from '@/domain/addedNotice';
import {
  habitLabel,
  habitNameLabel,
  habitsTitle,
  habitValues,
  pastDayFoods,
  pastDayLabel,
  pastDayTitle,
  pastDayTotal,
} from '@/domain/mealMenu';
import { type Amount, amountText } from '@/domain/pieces';
import { useFoodColumn } from '@/providers/AppearanceProvider';
import { radius, space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { PressableScale } from '../ui/PressableScale';
import { MenuBack, MenuButton, MenuLine, RowMenu } from '../ui/RowMenu';
import { StateTag } from '../alimenti/StateTag';
import { TaraText } from '../ui/TaraText';
import type { RowMenuControls } from '../ui/useRowMenu';

/** Il secondo livello: "Da un altro giorno". */
const DAYS = 'days';

interface Props {
  menu: RowMenuControls;
  mealName: string;
  today: string;
  /** Le proposte di quando si è aperto: non cambiano ordine sotto il dito. */
  habits: readonly Habit[];
  /** Quanto se n'è già registrato nel pasto; null se non c'è. */
  added: (foodId: string) => Amount | null;
  days: MealMenu['days'];
  /** Il nome di un tipo di giornata, se sono più di uno. */
  typeName: (typeId: string | undefined) => string | undefined;
  onAdd: (habit: Habit) => void;
  /** Tocco sul nome: il foglio della quantità. */
  onPick: (habit: Habit) => void;
  onDay: (day: MealMenu['days'][number]) => void;
  onSearch: () => void;
  onScan: () => void;
}

/**
 * Il menù di "Aggiungi" in un pasto di Oggi (RF-44): gli alimenti abituali di quel pasto, che si
 * registrano con un tocco sulla quantità, poi "Da un altro giorno", "Cerca" e "Scansiona".
 */
export function AddMenu(props: Props) {
  const { menu, mealName, habits, days, onSearch, onScan } = props;
  return (
    <RowMenu menu={menu}>
      {menu.level === DAYS ? (
        <PastDays {...props} />
      ) : (
        <>
          {habits.length > 0 ? (
            <View>
              <TaraText
                variant="caption"
                color="textSecondary"
                accessibilityRole="header"
                style={styles.title}
              >
                {habitsTitle(mealName)}
              </TaraText>
              {habits.map((habit) => (
                <HabitRow key={habit.foodId} habit={habit} {...props} />
              ))}
            </View>
          ) : null}
          {days.length > 0 ? (
            <MenuLine>
              <MenuButton
                label="Da un altro giorno"
                opens="chevronRight"
                grow
                onPress={() => menu.enter(DAYS)}
                testID="menu-altro-giorno"
              />
            </MenuLine>
          ) : null}
          <MenuLine>
            <MenuButton
              label="Cerca"
              icon="search"
              grow
              onPress={() => menu.tap(onSearch)}
              testID="menu-cerca"
            />
            <MenuButton
              label="Scansiona"
              spoken="Scansiona un codice a barre"
              icon="scan"
              grow
              onPress={() => menu.tap(onScan)}
              testID="menu-scansiona"
            />
          </MenuLine>
        </>
      )}
    </RowMenu>
  );
}

function HabitRow({ habit, menu, mealName, added, onAdd, onPick }: Props & { habit: Habit }) {
  const { colors } = useTheme();
  const column = useFoodColumn();
  const done = added(habit.foodId);
  const value = (code: string) => {
    const per100 = habit.per100[code];
    return per100 === undefined ? null : (per100 * habit.quantity) / 100;
  };
  const kcal = value('energy_kcal');
  const food = { name: habit.foodName, state: habit.foodState, unit: habit.unit };
  return (
    <View style={[styles.habit, { borderColor: colors.border }]}>
      <PressableScale
        onPress={() => menu.tap(() => onPick(habit))}
        unstable_pressDelay={ROW_PRESS_DELAY_MS}
        accessibilityLabel={habitNameLabel(food)}
        style={styles.food}
      >
        <View style={styles.name}>
          <TaraText numberOfLines={2} style={styles.nameText}>
            {habit.foodName}
          </TaraText>
          <StateTag state={habit.foodState} />
        </View>
        <TaraText variant="caption" color="textSecondary">
          {habitValues(habit, habit.unit, { kcal, macro: value(column.code) }, column)}
        </TaraText>
      </PressableScale>
      <MenuButton
        kind="amount"
        half
        label={amountText(done ?? habit, habit.unit)}
        spoken={
          done
            ? addedNotice({ kind: 'meal', name: mealName }, food, done, habit.unit).spoken
            : habitLabel(food, habit, kcal, mealName)
        }
        done={done !== null}
        onPress={() => menu.tap(() => onAdd(habit))}
      />
    </View>
  );
}

function PastDays({ menu, mealName, today, days, typeName, onDay }: Props) {
  const { colors } = useTheme();
  return (
    <>
      <MenuBack title="Da un altro giorno" onPress={menu.back} />
      {days.map((day) => (
        <PressableScale
          key={day.date}
          onPress={() => menu.tap(() => onDay(day))}
          unstable_pressDelay={ROW_PRESS_DELAY_MS}
          accessibilityLabel={pastDayLabel(mealName, day.date, today, day.entries)}
          style={[styles.day, { backgroundColor: colors.raised }]}
        >
          <TaraText variant="bodyStrong">
            {pastDayTitle(day.date, today, pastDayTotal(day.entries), typeName(day.typeId))}
          </TaraText>
          <TaraText variant="caption" color="textSecondary">
            {pastDayFoods(day.entries)}
          </TaraText>
        </PressableScale>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.xs, paddingTop: space.xs },
  habit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  food: {
    flex: 1,
    minWidth: 0,
    minHeight: touch.primary,
    justifyContent: 'center',
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
  },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  nameText: { flexShrink: 1 },
  day: {
    minHeight: touch.primary,
    justifyContent: 'center',
    borderRadius: radius.field,
    padding: space.m,
    gap: space.xs,
  },
});
