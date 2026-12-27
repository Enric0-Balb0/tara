import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { GramSheet } from '@/components/alimenti/GramSheet';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { SavedMealItemName } from '@/components/alimenti/SavedMealItemName';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { usePieceRules } from '@/components/alimenti/usePieceRules';
import { useDatabase } from '@/providers/DatabaseProvider';
import {
  deleteSavedMeal,
  removeSavedMealItem,
  renameSavedMeal,
  type SavedMealItem,
  savedMealItems,
  savedMeals,
  updateSavedMealItem,
} from '@/data/savedMealsStore';
import { ingredientValues } from '@/data/recipesStore';
import { useSession } from '@/providers/SessionProvider';
import { SAVED_MEAL_TEXT, spokenItemName } from '@/domain/pantry';
import { entryPieceRule, fullAmountText, spokenAmount } from '@/domain/pieces';
import { space, touch } from '@/theme/layout';
import { ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

/**
 * Un pasto salvato (RF-32): nome modificabile, voci con i grammi modificabili e rimovibili, voci
 * nuove dalla ricerca, eliminazione con conferma. Le modifiche valgono per le registrazioni
 * future: le voci già nel diario restano come sono (snapshot).
 *
 * Con `nuovo` il pasto è da creare (RF-33): `id` è già il suo, ma nel database nasce con la
 * prima voce, quindi tornando indietro prima non resta un pasto vuoto.
 */
export default function SavedMealScreen() {
  const { id, nuovo } = useLocalSearchParams<{ id: string; nuovo?: string }>();
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  // undefined: si sta leggendo; null: il pasto non c'è.
  const [savedName, setSavedName] = useState<string | null | undefined>(undefined);
  // Letto almeno una volta: se poi sparisce è stato eliminato, non è da creare.
  const [existed, setExisted] = useState(false);
  const isNew = nuovo !== undefined && savedName === null && !existed;
  // Il nome di un pasto nuovo si chiede dopo il primo tentativo, non mentre si inizia.
  const [tried, setTried] = useState(false);
  const [name, setName] = useState('');
  const [items, setItems] = useState<SavedMealItem[]>([]);
  // Valori per 100 degli alimenti, per l'anteprima dei macro nel foglio dei grammi.
  const [values, setValues] = useState<Record<string, Record<string, number>>>({});
  // Peso intero delle ricette tra gli alimenti: il foglio ne dice il totale.
  const [recipeWeights, setRecipeWeights] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<SavedMealItem | null>(null);
  const { rules: pieceRules, remember: rememberPiece } = usePieceRules(
    items.map((item) => item.foodId),
  );
  // Una scrittura alla volta: un doppio tocco non la ripete.
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (userId === undefined || id === undefined) return;
    try {
      const [all, rows] = await Promise.all([
        savedMeals(db, userId),
        savedMealItems(db, userId, id),
      ]);
      const meal = all.find((candidate) => candidate.id === id);
      const read = await ingredientValues(
        db,
        rows.map((row) => row.foodId),
      );
      setSavedName(meal?.name ?? null);
      setItems(rows);
      setValues(read.values);
      setRecipeWeights(read.recipeWeights);
      // Il nome che si sta scrivendo non si sovrascrive rileggendo dopo una modifica delle voci.
      if (meal) {
        setExisted(true);
        setName((current) => (current === '' ? meal.name : current));
      }
    } catch (error: unknown) {
      console.error('Pasto salvato non letto', error);
      setSavedName(null);
    }
  }, [db, userId, id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function write(
    change: (owner: string, mealId: string) => Promise<void>,
    failed: string,
  ): Promise<boolean> {
    if (userId === undefined || id === undefined || busy.current) return false;
    busy.current = true;
    try {
      await change(userId, id);
    } catch (error: unknown) {
      console.error(failed, error);
      Alert.alert(failed, 'Riprova.');
      return false;
    } finally {
      busy.current = false;
    }
    await load();
    return true;
  }

  const trimmed = name.trim();
  const nameMissing = trimmed === '' && (!isNew || tried);
  const renamed = savedName != null && trimmed !== '' && trimmed !== savedName;

  function addItem() {
    if (id === undefined) return;
    if (isNew && trimmed === '') {
      setTried(true);
      return;
    }
    // Senza, tornando dalla ricerca il nome riprenderebbe il fuoco e aprirebbe la tastiera.
    Keyboard.dismiss();
    router.push({
      pathname: '/cerca',
      params: { pasto: id, ...(isNew ? { nomePasto: trimmed } : {}) },
    });
  }

  function confirmDelete() {
    if (savedName == null) return;
    Alert.alert(
      `Eliminare «${savedName}»?`,
      'Le registrazioni già nel diario restano, con i valori originali.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            void write(
              (owner, mealId) => deleteSavedMeal(db, owner, mealId, new Date()),
              'Impossibile eliminare il pasto salvato',
            ).then((done) => {
              if (done) router.back();
            });
          },
        },
      ],
    );
  }

  // Togliere una voce non si annulla: si chiede conferma. Il doppio tocco è già coperto da `busy`.
  function confirmRemove(item: SavedMealItem) {
    Alert.alert(`Rimuovere «${item.foodName}» dal pasto salvato?`, 'L’operazione non può essere annullata.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Rimuovi',
        style: 'destructive',
        onPress: () => {
          void write(
            (owner) => removeSavedMealItem(db, owner, item.id, new Date()),
            'Impossibile rimuovere l’alimento',
          );
        },
      },
    ]);
  }

  return (
    // Come in ricetta: intestazione propria e padding per la tastiera su Android.
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}
      behavior="padding"
    >
      <View style={styles.topBar}>
        <PressableScale
          onPress={() => router.back()}
          accessibilityLabel="Indietro"
          style={styles.back}
        >
          <Icon name="chevronLeft" color="text" />
        </PressableScale>
        <TaraText variant="section" accessibilityRole="header">
          {isNew ? 'Nuovo pasto salvato' : 'Pasto salvato'}
        </TaraText>
      </View>
      {savedName === null && !isNew ? (
        <View style={styles.missing}>
          <TaraText variant="section">Pasto salvato non trovato</TaraText>
          <Button label="Torna indietro" kind="secondary" onPress={() => router.back()} />
        </View>
      ) : savedName === undefined ? null : (
        <>
          <ScrollView
            contentContainerStyle={[styles.content, { paddingBottom: space.xl + insets.bottom }]}
            keyboardShouldPersistTaps="handled"
            testID="pasto-salvato"
          >
            {isNew ? <TaraText color="textSecondary">{SAVED_MEAL_TEXT}</TaraText> : null}
            <View style={styles.field}>
              <TextField
                label="Nome"
                value={name}
                onChangeText={setName}
                invalid={nameMissing}
                autoCapitalize="sentences"
                autoFocus={isNew}
                testID="campo-nome-pasto"
              />
              {nameMissing ? (
                <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
                  Inserisci il nome del pasto salvato.
                </TaraText>
              ) : null}
              {renamed ? (
                <Button
                  label="Salva nome"
                  kind="secondary"
                  testID="salva-nome-pasto"
                  onPress={() =>
                    void write(
                      (owner, mealId) => renameSavedMeal(db, owner, mealId, trimmed, new Date()),
                      'Impossibile salvare il nome',
                    )
                  }
                />
              ) : null}
            </View>

            <View style={styles.field}>
              <TaraText variant="bodyStrong" accessibilityRole="header">
                Alimenti e ricette
              </TaraText>
              {items.length === 0 ? (
                <TaraText color="textSecondary">
                  {isNew
                    ? 'Il pasto viene salvato quando aggiungi il primo alimento.'
                    : 'Nessun alimento'}
                </TaraText>
              ) : null}
              {items.map((item) => {
                return (
                  <View key={item.id} style={[styles.item, { borderBottomColor: colors.border }]}>
                    <PressableScale
                      onPress={() => setEditing(item)}
                      unstable_pressDelay={ROW_PRESS_DELAY_MS}
                      accessibilityLabel={`${spokenItemName(item)}, ${spokenAmount(item, item.unit)}. Modifica`}
                      style={styles.itemMain}
                    >
                      <SavedMealItemName item={item} />
                      <TaraText variant="bodyStrong" style={styles.itemAmount}>
                        {fullAmountText(item, item.unit)}
                      </TaraText>
                    </PressableScale>
                    <PressableScale
                      onPress={() => confirmRemove(item)}
                      accessibilityLabel={`Rimuovi ${item.foodName} dal pasto salvato`}
                      style={styles.remove}
                    >
                      <Icon name="close" color="textSecondary" />
                    </PressableScale>
                  </View>
                );
              })}
              <View style={styles.add}>
                <Button
                  label="Aggiungi alimento o ricetta"
                  kind={isNew ? 'primary' : 'secondary'}
                  wrap
                  onPress={addItem}
                  testID="aggiungi-al-pasto"
                />
              </View>
            </View>

            {isNew ? null : (
              <Button
                label="Elimina pasto salvato"
                kind="quiet"
                onPress={confirmDelete}
                testID="elimina-pasto-salvato"
              />
            )}
          </ScrollView>
          {editing ? (
            <GramSheet
              visible
              food={{
                name: editing.foodName,
                state: editing.foodState,
                per100: values[editing.foodId] ?? {},
                recipeWeightG: recipeWeights[editing.foodId],
              }}
              start={editing}
              piece={entryPieceRule(pieceRules[editing.foodId], editing)}
              onPieceWeight={(...weights) => rememberPiece(editing.foodId, ...weights)}
              unit={editing.unit}
              confirmVerb="Salva"
              onConfirm={(amount) => {
                const item = editing;
                void write(
                  (owner) => updateSavedMealItem(db, owner, item.id, amount, new Date()),
                  'Impossibile salvare la quantità',
                ).then((done) => {
                  if (done) setEditing(null);
                });
              }}
              onClose={() => setEditing(null)}
            />
          ) : null}
        </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  back: {
    width: touch.min,
    height: touch.min,
    marginLeft: space.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: space.l, gap: space.l },
  field: { gap: space.xs },
  add: { marginTop: space.s },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemMain: {
    flex: 1,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  itemAmount: { flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  remove: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.l },
});
