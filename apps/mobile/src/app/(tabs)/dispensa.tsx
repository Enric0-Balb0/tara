import {
  type NativeStackNavigationProp,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, SectionList, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { CheckNotice } from '@/components/ui/CheckNotice';
import { GroupHeading } from '@/components/ui/GroupHeading';
import { FoodMenu, FoodMenuSheet } from '@/components/alimenti/FoodMenu';
import { PressableScale } from '@/components/ui/PressableScale';
import { menuRowProps } from '@/components/ui/RowMenu';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Segmented } from '@/components/ui/Segmented';
import { StateTag } from '@/components/alimenti/StateTag';
import { TaraText } from '@/components/ui/TaraText';
import { useFoodMenu } from '@/components/alimenti/useFoodMenu';
import { useCatalog } from '@/providers/CatalogProvider';
import { useDatabase } from '@/providers/DatabaseProvider';
import { type PantryFood, pantryFoods } from '@/data/pantryStore';
import { startDraft } from '@/data/recipeDraft';
import { type RecipeListItem, recipes } from '@/data/recipesStore';
import { type SavedMealSummary, savedMeals } from '@/data/savedMealsStore';
import { useSession } from '@/providers/SessionProvider';
import { parseAdded } from '@/domain/addedNotice';
import { stateLabel } from '@/domain/food';
import { groupFoods } from '@/domain/foodGroup';
import { formatAmount } from '@/domain/format';
import { newId } from '@/domain/ids';
import { amountFor } from '@/domain/label';
import { PANTRY_SECTIONS, type PantrySectionKey, savedMealContentLabel } from '@/domain/pantry';
import { recipeSizeText } from '@/domain/recipeSummary';
import { space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

interface Pantry {
  foods: PantryFood[];
  recipes: RecipeListItem[];
  meals: SavedMealSummary[];
}

type Item =
  | { kind: 'food'; food: PantryFood }
  | { kind: 'recipe'; recipe: RecipeListItem }
  | { kind: 'meal'; meal: SavedMealSummary };

interface Section {
  key: string;
  /** null: la sezione non è divisa, quindi non ha un titolo suo. */
  title: string | null;
  data: Item[];
}

function sectionsOf(pantry: Pantry, section: PantrySectionKey): Section[] {
  if (section === 'foods') {
    return groupFoods(pantry.foods).map(({ group, title, data }) => ({
      key: group,
      title,
      data: data.map((food) => ({ kind: 'food', food })),
    }));
  }
  const data: Item[] =
    section === 'recipes'
      ? pantry.recipes.map((recipe) => ({ kind: 'recipe', recipe }))
      : pantry.meals.map((meal) => ({ kind: 'meal', meal }));
  return data.length === 0 ? [] : [{ key: section, title: null, data }];
}

function idOf(item: Item): string {
  if (item.kind === 'food') return item.food.id;
  return item.kind === 'recipe' ? item.recipe.id : item.meal.id;
}

/**
 * Dispensa: gli alimenti che l'utente ha inserito o aggiunto dal catalogo (RF-02, RF-18, RF-44),
 * divisi per categoria (RF-05), le ricette (RF-20) e i pasti salvati (RF-30), una sezione alla
 * volta. Ogni sezione dice che cosa contiene e ha i suoi pulsanti, anche vuota. Un tocco su un
 * alimento o una ricetta ne apre il menù (`FoodMenu`), che aggiunge al diario di oggi; un pasto
 * salvato apre la sua schermata.
 */
export default function PantryScreen() {
  const db = useDatabase();
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const catalogVersion = useCatalog().info?.version;
  // undefined: si sta leggendo; null: non si è riusciti a leggere.
  const [pantry, setPantry] = useState<Pantry | null | undefined>(undefined);
  // La tab resta montata: la sezione scelta si ritrova finché l'app è aperta.
  const [selected, setSelected] = useState<PantrySectionKey>('foods');
  // Un alimento appena salvato dallo scanner o dalla ricerca: si vedono gli alimenti dall'alto, con
  // il suo avviso finché non si esce.
  const { aggiunto } = useLocalSearchParams<{ aggiunto?: string }>();
  const arrived = useMemo(() => parseAdded(aggiunto), [aggiunto]);
  const [seenId, setSeenId] = useState(arrived?.id);
  const [added, setAdded] = useState(arrived);
  if (arrived !== null && arrived.id !== seenId) {
    setSeenId(arrived.id);
    setAdded(arrived);
    setSelected('foods');
  }
  useFocusEffect(useCallback(() => () => setAdded(null), []));
  const list = useRef<SectionList<Item, Section>>(null);
  // Il pasto scelto nel menù vale finché non si esce: poi torna quello dell'ora.
  const [mealId, setMealId] = useState<string>();
  useFocusEffect(useCallback(() => () => setMealId(undefined), []));
  const foodMenu = useFoodMenu(list, {
    mealId,
    onMeal: setMealId,
    onCard: (id, slot) =>
      router.push({ pathname: '/alimento/[id]', params: { id, ...(slot ? { slot } : {}) } }),
  });
  // La lista di un arrivo è nuova e parte dall'alto: il menù non deve contare lo scorrimento di prima.
  const { restart } = foodMenu;
  const restartMenu = useRef(restart);
  useEffect(() => {
    restartMenu.current = restart;
  });
  useEffect(() => {
    if (seenId !== undefined) restartMenu.current();
  }, [seenId]);
  // A transizione in corso la live region dell'avviso non si sente. La transizione è dello stack che
  // contiene le tab.
  const navigation = useNavigation();
  const announcedId = useRef<string | null>(null);
  useEffect(() => {
    const stack = navigation.getParent<NativeStackNavigationProp<Record<string, undefined>>>();
    if (arrived === null || announcedId.current === arrived.id) return undefined;
    return stack?.addListener('transitionEnd', ({ data }) => {
      if (data.closing || announcedId.current === arrived.id) return;
      announcedId.current = arrived.id;
      AccessibilityInfo.announceForAccessibility(arrived.spoken);
    });
  }, [arrived, navigation]);
  const section = PANTRY_SECTIONS.find(({ key }) => key === selected) ?? PANTRY_SECTIONS[0]!;

  const read = useCallback(() => {
    if (userId === undefined) return undefined;
    let current = true;
    void Promise.all([pantryFoods(db, userId), recipes(db, userId), savedMeals(db, userId)])
      .then(([foods, recipeRows, meals]) => {
        if (current) setPantry({ foods, recipes: recipeRows, meals });
      })
      .catch((error: unknown) => {
        console.error('Dispensa non letta', error);
        if (current) setPantry(null);
      });
    return () => {
      current = false;
    };
  }, [db, userId]);
  useFocusEffect(read);
  // Quando il catalogo arriva o cambia, le kcal si aggiornano senza uscire e rientrare.
  useEffect(() => (catalogVersion ? read() : undefined), [catalogVersion, read]);

  function create() {
    if (selected === 'foods') router.push('/nuovo-alimento');
    else if (selected === 'recipes') {
      // La bozza riparte vuota qui, senza contare sulla pulizia dell'editor.
      startDraft();
      router.push('/ricetta');
    } else {
      // L'id c'è già, ma il pasto si salva con la sua prima voce (RF-33).
      router.push({ pathname: '/pasto/[id]', params: { id: newId(), nuovo: '1' } });
    }
  }

  return (
    <View
      style={[styles.screen, { backgroundColor: colors.background }]}
      {...foodMenu.outside}
    >
      <ScreenHeader title="Dispensa" />
      <View style={styles.sections}>
        <Segmented
          label="Sezione della Dispensa"
          options={PANTRY_SECTIONS.map(({ key, tab }) => ({ key, label: tab }))}
          selectedKey={selected}
          onSelect={(key) => {
            if (key !== selected) foodMenu.restart();
            setSelected(key as PantrySectionKey);
          }}
        />
      </View>
      <SectionList
        // Una lista per sezione e per ogni arrivo: si riparte dall'alto.
        key={`${selected}-${seenId ?? ''}`}
        ref={list}
        contentContainerStyle={{ paddingBottom: space.xl + foodMenu.bottomSpace }}
        onScroll={foodMenu.onScroll}
        scrollEventThrottle={16}
        sections={pantry ? sectionsOf(pantry, selected) : []}
        stickySectionHeadersEnabled={false}
        keyExtractor={idOf}
        testID="dispensa"
        ListHeaderComponent={
          <>
            {added && selected === 'foods' ? (
              <CheckNotice key={added.id} text={added.text} spoken={added.spoken} />
            ) : null}
            <View style={styles.intro}>
              <View style={styles.what}>
                <TaraText variant="section" accessibilityRole="header">
                  {section.title}
                </TaraText>
                <TaraText color="textSecondary">{section.text}</TaraText>
              </View>
              {selected === 'foods' ? (
                <Button
                  label="Cerca e aggiungi"
                  onPress={() => router.push({ pathname: '/cerca', params: { dispensa: '1' } })}
                  testID="aggiungi-dal-catalogo"
                />
              ) : null}
              <Button
                label={section.add}
                kind={selected === 'foods' ? 'secondary' : undefined}
                onPress={create}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          pantry === undefined ? undefined : (
            <TaraText color="textSecondary" style={styles.empty}>
              {pantry === null
                ? 'Impossibile caricare la Dispensa. Riapri la schermata per riprovare.'
                : section.empty}
            </TaraText>
          )
        }
        renderSectionHeader={({ section: { title } }) =>
          title === null ? null : <GroupHeading title={title} style={styles.group} />
        }
        renderItem={({ item }) => {
          const id = idOf(item);
          if (item.kind === 'meal') {
            return (
              <PantryRow
                item={item}
                onPress={() => router.push({ pathname: '/pasto/[id]', params: { id } })}
              />
            );
          }
          return (
            <>
              <PantryRow
                item={item}
                menu={foodMenu.state(id)}
                onPress={() => void foodMenu.press(id, id)}
              />
              <FoodMenu controls={foodMenu} rowKey={id} sayToday />
            </>
          );
        }}
      />
      <FoodMenuSheet controls={foodMenu} />
    </View>
  );
}

interface RowPress {
  onPress: () => void;
  /** Il tocco apre un menù sotto la riga; senza, un'altra schermata. */
  menu?: 'closed' | 'open';
}

function PantryRow({ item, ...press }: { item: Item } & RowPress) {
  if (item.kind === 'meal') {
    const { meal } = item;
    const content = savedMealContentLabel(meal);
    // Se manca il valore di una voce il numero non c'è: sarebbe un totale falso.
    const kcal = meal.kcal === null ? null : formatAmount(meal.kcal, 'kcal');
    return (
      <Row
        name={meal.name}
        detail={content}
        value={kcal}
        basis="kcal totali"
        spoken={`${meal.name}, pasto salvato, ${content}${kcal === null ? '' : `, ${kcal} kcal totali`}`}
        {...press}
      />
    );
  }
  if (item.kind === 'recipe') {
    const { recipe } = item;
    // Di una ricetta il totale, lo stesso numero della sua scheda; di un alimento i valori per
    // 100 g.
    const kcal = formatAmount(amountFor(recipe.kcalPer100, recipe.totalWeightG), 'kcal');
    const size = recipeSizeText(recipe);
    return (
      <Row
        name={recipe.name}
        detail={size.text}
        value={kcal}
        basis="kcal totali"
        spoken={`${recipe.name}, ricetta, ${kcal} kcal totali, ${size.spoken}`}
        {...press}
      />
    );
  }
  const { food } = item;
  const kcal = formatAmount(food.kcal, 'kcal');
  const label = stateLabel(food.state, food.cooking);
  return (
    <Row
      name={food.name}
      tag={<StateTag state={food.state} />}
      detail={[food.brand, food.cooking].filter((text) => text !== null).join(' · ')}
      value={kcal}
      basis={`kcal/100 ${food.baseUnit}`}
      spoken={`${food.name}${food.brand ? `, ${food.brand}` : ''}${label ? `, ${label}` : ''}, ${kcal} kcal per 100 ${food.baseUnit === 'ml' ? 'millilitri' : 'grammi'}`}
      {...press}
    />
  );
}

/** Una riga della Dispensa: nome e dettaglio a sinistra, le kcal e a cosa si riferiscono a destra. */
function Row({
  name,
  tag,
  detail,
  value,
  basis,
  spoken,
  onPress,
  menu,
}: {
  name: string;
  tag?: ReactNode;
  detail: string | null;
  /** null: il valore non si conosce e la riga non ha numero. */
  value: string | null;
  basis: string;
  spoken: string;
} & RowPress) {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      accessibilityLabel={spoken}
      {...menuRowProps(menu)}
      style={[styles.row, { borderBottomColor: colors.border }]}
    >
      <View style={styles.text}>
        <View style={styles.name}>
          <TaraText numberOfLines={2} style={styles.shrink}>
            {name}
          </TaraText>
          {tag}
        </View>
        {detail ? (
          <TaraText variant="minimum" color="textSecondary" numberOfLines={2}>
            {detail}
          </TaraText>
        ) : null}
      </View>
      {value === null ? null : (
        <View style={styles.value}>
          <TaraText variant="number">{value}</TaraText>
          <TaraText variant="minimum" color="textSecondary">
            {basis}
          </TaraText>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  sections: { paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.m },
  intro: { paddingHorizontal: space.l, paddingBottom: space.m, gap: space.m },
  what: { gap: space.xs },
  empty: { paddingHorizontal: space.l },
  // Più dello spazio tra le righe: scorrendo in fretta si vede dove comincia un'altra categoria.
  group: { paddingTop: space.xxl },
  row: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  shrink: { flexShrink: 1 },
  value: { alignItems: 'flex-end' },
});
