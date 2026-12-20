import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { FoodState } from '@/domain/food';
import { formatAmount } from '@/domain/format';
import { tareExceedsWeight } from '@/domain/gramEntry';
import { amountFor } from '@/domain/label';
import {
  type Amount,
  amountText,
  pieceWeightText,
  pieceWord,
  type PieceRule,
  type PieceWeight,
  reusableAmount,
  spokenAmount,
} from '@/domain/pieces';
import {
  amountOf,
  canConfirm,
  countText,
  openQuantity,
  pickLast,
  pickShortcut,
  pressCountKey,
  pressGramKey,
  type QuantityEntry,
  type QuantityUnit,
  startQuantity,
  switchUnit,
} from '@/domain/quantityEntry';
import { gramSheetCaption } from '@/domain/recipeSummary';
import { servingShortcuts } from '@/domain/serving';
import type { ColorToken } from '@/theme/colors';
import { radius, space, touch } from '@/theme/layout';
import { curves, durations } from '@/theme/motion';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

import { Icon } from './Icon';
import { Keypad } from './Keypad';
import { PieceForm } from './PieceForm';
import { PressableScale } from './PressableScale';
import { Segmented } from './Segmented';
import { StateTag } from './StateTag';
import { TaraText } from './TaraText';

export interface SheetFood {
  name: string;
  state: FoodState;
  per100: Readonly<Record<string, number | null | undefined>>;
  /**
   * Solo per una ricetta, che non si descrive per 100 g (RF-26): il suo peso intero, o null per
   * una voce già registrata, quando non si sa quanto pesava la ricetta.
   */
  recipeWeightG?: number | null;
}

interface Props {
  visible: boolean;
  food: SheetFood;
  /** Pasto a cui va la voce, mostrato in alto; senza (catalogo dei componenti) non c'è. */
  mealName?: string;
  /** L'ultima quantità registrata: la lettura parte da qui, e c'è la scorciatoia. */
  last?: Amount;
  /** Quantità da cui parte la lettura, senza "Ultima volta" (modifica di una voce). */
  start?: Amount;
  /** Come si conta a pezzi l'alimento (RF-41); senza, il foglio è solo in grammi. */
  piece?: PieceRule;
  /** Per una voce nuova: l'alimento l'ultima volta si è contato a pezzi. */
  openInPieces?: boolean;
  /** Il peso di un pezzo appena scritto, da ricordare, e quello che il foglio mostrava prima. */
  onPieceWeight?: (weight: PieceWeight, shown: PieceWeight | null) => void;
  /** Verbo del pulsante principale: "Aggiungi" per una voce nuova, "Salva" per modificarla. */
  confirmVerb?: string;
  onConfirm: (amount: Amount) => void;
  /** Senza, il pulsante "Aggiungi e continua" non c'è. */
  onConfirmAndContinue?: (amount: Amount) => void;
  onClose: () => void;
  /** Toglie la voce dal diario; senza, il pulsante "Elimina" non c'è. */
  onDelete?: () => void;
  /** Quantità pronte di una ricetta, come "1 porzione · 85 g" e "Tutta · 340 g" (RF-21). */
  shortcuts?: readonly { label: string; grams: number; count?: number }[];
  /** Unità della quantità: i prodotti liquidi si pesano in millilitri. */
  unit?: 'g' | 'ml';
}

const PREVIEW: readonly { code: string; label: string; color: ColorToken; kcal?: boolean }[] = [
  { code: 'protein_g', label: 'Proteine', color: 'protein' },
  { code: 'carbs_g', label: 'Carboidrati', color: 'carbs' },
  { code: 'fat_g', label: 'Grassi', color: 'fat' },
  { code: 'energy_kcal', label: 'Energia', color: 'text', kcal: true },
];

/**
 * Foglio della quantità (RF-41, RF-42): in grammi con la tara, o a pezzi con i decimali; lettura,
 * macro per la quantità e tastierino. Conferma sempre i grammi, e i pezzi se si è contato così.
 * Va messo come ultimo figlio della schermata: si apre sopra di lei e il tasto indietro lo chiude.
 */
export function GramSheet(props: Props) {
  const { visible, onClose } = props;

  useEffect(() => {
    if (!visible) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [visible, onClose]);

  // Il foglio esiste solo da aperto: ogni apertura riparte dall'ultima quantità usata, e
  // l'animazione di uscita la fa Reanimated quando il foglio si smonta.
  return visible ? <OpenSheet {...props} /> : null;
}

function OpenSheet({
  food,
  mealName,
  last,
  start,
  piece,
  openInPieces = false,
  onPieceWeight,
  confirmVerb = 'Aggiungi',
  onConfirm,
  onConfirmAndContinue,
  onClose,
  onDelete,
  shortcuts: recipeShortcuts,
  unit = 'g',
}: Props) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  // Il peso scritto adesso vince su quello ricordato, anche prima che sia salvato.
  const [written, setWritten] = useState<PieceWeight | null>(null);
  const weight = written ?? piece?.weight ?? null;
  const [askingWeight, setAskingWeight] = useState(false);
  const [entry, setEntry] = useState<QuantityEntry>(() =>
    // Se il pezzo è cambiato dall'ultima volta, in grammi con i grammi di allora.
    openQuantity({ start, last, openInPieces, weight }),
  );

  const fadeIn = FadeIn.duration(durations.quick);
  const fadeOut = FadeOut.duration(durations.quick);
  const sheetIn = reduceMotion
    ? fadeIn
    : SlideInDown.duration(durations.sheetIn).easing(Easing.bezier(...curves.standard));
  const sheetOut = reduceMotion
    ? fadeOut
    : SlideOutDown.duration(durations.sheetOut).easing(Easing.bezier(...curves.exit));

  const inPieces = entry.unit === 'pieces' && weight !== null;
  const amount = amountOf(entry, weight);
  const tare = entry.grams.tare;
  const onTare = entry.grams.editing === 'tare';
  const tooMuchTare = !inPieces && tareExceedsWeight(entry.grams);
  const addable = canConfirm(entry, weight);
  const spoken = spokenAmount(amount, unit);
  const unitWord = unit === 'ml' ? 'millilitri' : 'grammi';
  const caption = gramSheetCaption(food.per100, unit, food.recipeWeightG);
  const lastLabel = mealName ? `Ultima volta a ${mealName.toLowerCase()}:` : 'Ultima volta:';

  // Si legge quello che la scorciatoia registra: se il pezzo è cambiato, i grammi di allora.
  const lastShown = last && reusableAmount(last, weight);
  // Di una ricetta le sue; degli altri alimenti, in grammi, uno e due pezzi per una voce nuova.
  const shortcuts =
    recipeShortcuts ??
    (piece?.kind === 'free' && weight !== null && !inPieces && start === undefined
      ? servingShortcuts(weight.grams, weight.name ?? 'pezzo', unit)
      : []);

  function chooseUnit(next: QuantityUnit) {
    if (next === 'pieces' && weight === null) setAskingWeight(true);
    else setEntry((current) => switchUnit(current, next, weight));
  }

  function saveWeight(next: PieceWeight) {
    setAskingWeight(false);
    if (next === weight) return;
    setWritten(next);
    // La prima volta si passa a pezzi; con "cambia" i pezzi restano e cambiano i grammi.
    setEntry((current) => switchUnit(current, 'pieces', next));
    onPieceWeight?.(next, weight);
  }

  function confirm(andContinue: boolean) {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (andContinue && onConfirmAndContinue) {
      onConfirmAndContinue(amount);
      setEntry(startQuantity(undefined, entry.unit, weight));
    } else {
      onConfirm(amount);
    }
  }

  return (
    <>
      <Animated.View entering={fadeIn} exiting={fadeOut} style={StyleSheet.absoluteFill}>
        {/* Lo sfondo chiude al tocco ma non è un controllo per il lettore dello schermo: c'è
            già il pulsante "Chiudi", e due controlli con lo stesso nome confonderebbero. */}
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
      </Animated.View>
      <Animated.View
        entering={sheetIn}
        exiting={sheetOut}
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            borderColor: colors.borderStrong,
            paddingBottom: space.l + insets.bottom,
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
        <View style={styles.headerRow}>
          {mealName ? (
            <View style={[styles.meal, { backgroundColor: colors.raised }]}>
              <TaraText variant="bodyStrong">{mealName}</TaraText>
            </View>
          ) : (
            <View />
          )}
          <PressableScale onPress={onClose} accessibilityLabel="Chiudi" style={styles.close}>
            <Icon name="close" color="textSecondary" />
          </PressableScale>
        </View>

        <ScrollView
          style={styles.middle}
          contentContainerStyle={styles.middleContent}
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.food}>
            {/* Crudo o cotto si sceglie nella ricerca (RF-04): qui si vede solo cosa si pesa. */}
            <View style={styles.name}>
              <TaraText variant="title" numberOfLines={2} style={styles.nameText}>
                {food.name}
              </TaraText>
              <StateTag state={food.state} />
            </View>
            {caption ? (
              <TaraText
                variant="caption"
                color="textSecondary"
                accessibilityLabel={caption.spoken}
              >
                {caption.text}
              </TaraText>
            ) : null}
          </View>

          <View
            style={[
              styles.readoutPanel,
              { backgroundColor: colors.background, borderColor: colors.border },
            ]}
          >
            {piece && piece.kind !== 'none' ? (
              <Segmented
                label="Unità"
                options={[
                  { key: 'grams', label: unit === 'ml' ? 'Millilitri' : 'Grammi' },
                  { key: 'pieces', label: 'Pezzi' },
                ]}
                selectedKey={inPieces ? 'pieces' : 'grams'}
                onSelect={(key) => chooseUnit(key as QuantityUnit)}
              />
            ) : null}
            {inPieces ? null : (
              <View style={styles.readoutTop}>
                <TaraText variant="minimum" color="textSecondary">
                  Netto
                </TaraText>
                {tare !== '' || onTare ? (
                  <TaraText variant="minimum" color={onTare ? 'text' : 'textSecondary'}>
                    tara {formatAmount(Number(tare || '0'), 'grams')} {unit}
                  </TaraText>
                ) : null}
              </View>
            )}
            <View style={styles.readoutRow}>
              <TaraText
                variant="readout"
                color={addable ? 'text' : 'textSecondary'}
                accessibilityLabel={spoken}
                accessibilityLiveRegion="polite"
                adjustsFontSizeToFit
                numberOfLines={1}
                maxFontSizeMultiplier={1}
                style={styles.readout}
              >
                {inPieces ? countText(entry) || '0' : formatAmount(amount.quantity, 'grams')}
              </TaraText>
              <TaraText
                variant="section"
                color="textSecondary"
                numberOfLines={1}
                style={styles.unit}
                // Già nella lettura qui accanto: "2 uova, 120 grammi".
                accessibilityElementsHidden={inPieces}
                importantForAccessibility={inPieces ? 'no' : 'auto'}
              >
                {inPieces ? pieceWord(amount.pieces?.count ?? 2, weight.name) : unit}
              </TaraText>
            </View>
            {inPieces ? (
              <View style={styles.pieceRow}>
                <TaraText
                  variant="caption"
                  color="textSecondary"
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  {addable
                    ? `pari a ${formatAmount(amount.quantity, 'grams')} ${unit}`
                    : amount.pieces
                      ? `meno di 1 ${unit}`
                      : ''}
                </TaraText>
                {piece?.kind === 'fixed' ? (
                  <TaraText variant="caption" color="textSecondary">
                    {/* Grammi interi, come la scorciatoia "1 porzione · 33 g". */}
                    {pieceWeightText({ ...weight, grams: Math.round(weight.grams) }, unit)}
                  </TaraText>
                ) : (
                  <PressableScale
                    onPress={() => setAskingWeight(true)}
                    accessibilityLabel={`${pieceWeightText(weight, unit).replace(/ (g|ml)$/, ` ${unitWord}`)}, cambia`}
                    testID="cambia-pezzo"
                    style={styles.pieceWeight}
                  >
                    <TaraText variant="caption" style={styles.link}>
                      {pieceWeightText(weight, unit)}, cambia
                    </TaraText>
                  </PressableScale>
                )}
              </View>
            ) : null}
            {tooMuchTare ? (
              <View style={styles.error}>
                <Icon name="alert" color="error" size={18} />
                <TaraText variant="caption" color="error">
                  La tara supera il peso
                </TaraText>
              </View>
            ) : lastShown !== undefined || shortcuts.length > 0 ? (
              <View style={styles.chips}>
                {lastShown !== undefined ? (
                  <PressableScale
                    onPress={() => setEntry(pickLast(lastShown, weight))}
                    accessibilityLabel={`${lastLabel} ${spokenAmount(lastShown, unit)}`}
                    style={[styles.lastUsed, { borderColor: colors.borderStrong }]}
                  >
                    <TaraText variant="caption">
                      {lastLabel} {amountText(lastShown, unit)}
                    </TaraText>
                  </PressableScale>
                ) : null}
                {shortcuts.map((shortcut) => (
                  <PressableScale
                    key={shortcut.label}
                    onPress={() => setEntry((current) => pickShortcut(current, shortcut, weight))}
                    accessibilityLabel={shortcut.label.replace(/ (g|ml)$/, ` ${unitWord}`)}
                    style={[styles.lastUsed, { borderColor: colors.borderStrong }]}
                  >
                    <TaraText variant="caption">{shortcut.label}</TaraText>
                  </PressableScale>
                ))}
              </View>
            ) : null}
          </View>

          <View style={styles.preview}>
            {PREVIEW.map((item) => (
              <View key={item.code} style={styles.previewCell}>
                <TaraText variant="minimum" color={item.color}>
                  {item.label}
                </TaraText>
                <TaraText variant="number" numberOfLines={1} adjustsFontSizeToFit>
                  {formatAmount(
                    amountFor(food.per100[item.code] ?? null, amount.quantity),
                    item.kcal ? 'kcal' : 'macro',
                  )}
                  {item.kcal ? ' kcal' : ' g'}
                </TaraText>
              </View>
            ))}
          </View>
        </ScrollView>

        {inPieces ? (
          <Keypad decimal onKey={(key) => setEntry((current) => pressCountKey(current, key))} />
        ) : (
          <Keypad
            tareActive={onTare}
            onKey={(key) => setEntry((current) => pressGramKey(current, key))}
          />
        )}

        <View style={styles.actions}>
          {onDelete ? (
            <PressableScale
              onPress={onDelete}
              accessibilityLabel="Elimina dal diario"
              style={[styles.action, { borderColor: colors.error, borderWidth: 1 }]}
            >
              <TaraText variant="bodyStrong" color="error" style={styles.actionLabel}>
                Elimina
              </TaraText>
            </PressableScale>
          ) : null}
          {onConfirmAndContinue ? (
            <PressableScale
              disabled={!addable}
              onPress={() => confirm(true)}
              style={[styles.action, { borderColor: colors.borderStrong, borderWidth: 1 }]}
            >
              <TaraText
                variant="bodyStrong"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.actionLabel}
              >
                {confirmVerb} e continua
              </TaraText>
            </PressableScale>
          ) : null}
          <PressableScale
            disabled={!addable}
            onPress={() => confirm(false)}
            accessibilityLabel={addable ? `${confirmVerb} ${spoken}` : confirmVerb}
            style={[styles.action, { backgroundColor: colors.action }]}
          >
            <TaraText
              variant="bodyStrong"
              color="background"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={styles.actionLabel}
            >
              {addable ? `${confirmVerb} ${amountText(amount, unit)}` : confirmVerb}
            </TaraText>
          </PressableScale>
        </View>
      </Animated.View>
      {askingWeight ? (
        <PieceForm
          foodName={food.name}
          unit={unit}
          weight={weight}
          onSave={saveWeight}
          onClose={() => setAskingWeight(false)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    // Mai più alto dello spazio della schermata: in caso scorre la parte centrale.
    maxHeight: '100%',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    paddingHorizontal: space.l,
    paddingTop: space.s,
    gap: space.m,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  meal: { borderRadius: radius.field, paddingHorizontal: space.m, paddingVertical: space.xs },
  close: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: { flexShrink: 1 },
  middleContent: { gap: space.m },
  readout: { flexShrink: 1 },
  food: { gap: space.xs },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  nameText: { flexShrink: 1 },
  readoutPanel: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    gap: space.xs,
  },
  readoutTop: { flexDirection: 'row', justifyContent: 'space-between' },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    gap: space.s,
  },
  // Il nome di un pezzo può essere lungo: si accorcia lui, non il numero.
  unit: { flexShrink: 2 },
  pieceRow: {
    minHeight: touch.min,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.m,
  },
  pieceWeight: { minHeight: touch.min, justifyContent: 'center', marginLeft: 'auto' },
  link: { fontFamily: textStyles.bodyStrong.fontFamily, textDecorationLine: 'underline' },
  error: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  lastUsed: {
    alignSelf: 'flex-start',
    minHeight: touch.min,
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingHorizontal: space.m,
  },
  preview: { flexDirection: 'row', gap: space.s },
  previewCell: { flex: 1, gap: 2 },
  actions: { flexDirection: 'row', gap: space.s },
  // Larghezza vincolata, così il testo si rimpicciolisce invece di perdere la fine.
  actionLabel: { alignSelf: 'stretch', textAlign: 'center' },
  action: {
    flex: 1,
    paddingHorizontal: space.s,
    height: touch.primary,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
