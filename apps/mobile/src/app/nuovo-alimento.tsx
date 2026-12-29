import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { LabelForm } from '@/components/alimenti/LabelForm';
import { ProductRetryNotice } from '@/components/alimenti/ProductRetryNotice';
import { useProductRetry } from '@/components/alimenti/useProductRetry';
import { PressableScale } from '@/components/ui/PressableScale';
import { Segmented } from '@/components/ui/Segmented';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { useUnsavedGuard } from '@/components/ui/useUnsavedGuard';
import { emptyFormNotice, parseEmptyReason, replacePrompt } from '@/data/barcodeChain';
import { getFood } from '@/data/catalogStore';
import { useDatabase } from '@/providers/DatabaseProvider';
import { BarcodeTakenError, createFood, deleteFood, updateFood } from '@/data/foodsStore';
import { takePendingBarcode } from '@/data/pendingBarcode';
import { useSession } from '@/providers/SessionProvider';
import { pantryNotice, serializeAdded } from '@/domain/addedNotice';
import { addTarget, type SaveThen, saveActions } from '@/domain/addTarget';
import { normalizeBarcode } from '@/domain/barcode';
import type { BaseUnit, FoodState } from '@/domain/food';
import { formatNumber } from '@/domain/format';
import {
  emptyFoodTexts,
  type FoodTexts,
  foodTextsOf,
  kcalCheckText,
  readFoodForm,
  readServing,
} from '@/domain/foodForm';
import {
  type FieldBaseline,
  type OffProduct,
  parseProduct,
  type Prefill,
  prefillFromProduct,
  provenancesOf,
} from '@/domain/offProduct';
import { formChanged } from '@/domain/unsavedForm';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const UNITS: readonly { key: BaseUnit; label: string }[] = [
  { key: 'g', label: 'Per 100 g' },
  { key: 'ml', label: 'Per 100 ml' },
];

/**
 * Nuovo alimento a mano (RF-18), o la modifica di uno del catalogo personale con `id`.
 * Dalla ricerca arriva il nome già scritto, dallo scanner il prodotto. Da lì si sceglie se salvarlo
 * e basta, e si arriva in Dispensa, o se aprire anche la scheda con il foglio della quantità, per
 * registrarlo nel pasto da cui si era partiti (`saveActions`); dalla Dispensa si torna alla lista.
 * Uscendo con modifiche non salvate si chiede conferma.
 */
export default function NewFoodScreen() {
  const params = useLocalSearchParams<{
    id?: string;
    name?: string;
    from?: string;
    dispensa?: string;
    slot?: string;
    date?: string;
    plan?: string;
    ricetta?: string;
    /** Per un pasto salvato (RF-33): il suo id e, se è ancora da creare, il nome. */
    pasto?: string;
    nomePasto?: string;
    /** Dallo scanner (RF-10): il barcode letto, il prodotto di Open Food Facts (JSON) o l'esito. */
    barcode?: string;
    prodotto?: string;
    esito?: string;
  }>();
  const editing = params.id;
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;

  // Il prodotto di Open Food Facts letto dallo scanner (RF-11): precompila il form.
  const prefill = useMemo(() => {
    if (params.prodotto === undefined) return null;
    try {
      const product = parseProduct(JSON.parse(params.prodotto) as unknown);
      return product === null ? null : prefillFromProduct(product);
    } catch {
      return null;
    }
  }, [params.prodotto]);

  // Dalla ricerca il nome arriva com'è scritto, di solito minuscolo: si alza la prima lettera.
  const [name, setName] = useState(() => {
    if (prefill !== null) return prefill.name;
    const typed = params.name?.trim() ?? '';
    return typed.charAt(0).toUpperCase() + typed.slice(1);
  });
  const [brand, setBrand] = useState(prefill?.brand ?? '');
  // Un alimento nuovo si pesa così com'è (n.a., RF-04) e il form non lo chiede: la variante
  // cotta di un prodotto è un altro alimento. In modifica resta lo stato che ha già.
  const [state, setState] = useState<FoodState>('not_applicable');
  const [unit, setUnit] = useState<BaseUnit>(prefill?.unit ?? 'g');
  const [servingName, setServingName] = useState(prefill?.servingName ?? '');
  const [servingGrams, setServingGrams] = useState(prefill?.servingGrams ?? '');
  const [texts, setTexts] = useState<FoodTexts>(() => prefill?.texts ?? emptyFoodTexts());
  // I campi ancora com'erano in Open Food Facts hanno quella provenienza, gli altri `manual`.
  const [baseline, setBaseline] = useState<FieldBaseline>(prefill?.baseline ?? {});
  const [barcode, setBarcode] = useState(params.barcode ?? '');
  const [barcodeOpen, setBarcodeOpen] = useState(params.barcode !== undefined);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  // In modifica il form si mostra quando l'alimento è letto, per non sovrascriverlo vuoto;
  // 'missing' se non c'è più (eliminato altrove) o non si legge.
  const [loaded, setLoaded] = useState<boolean | 'missing'>(editing === undefined);
  // I campi obbligatori si segnalano dopo il primo "Salva", non mentre si inizia a scrivere.
  // Con valori mancanti il form si apre già con quei campi evidenziati (RF-12).
  const [tried, setTried] = useState((prefill?.missing.length ?? 0) > 0);
  // Il pulsante che sta salvando.
  const [saving, setSaving] = useState<SaveThen | null>(null);
  const busy = useRef(false);
  // Com'era all'apertura, o appena letto: uscendo si chiede solo se da allora è cambiato qualcosa.
  const current = { name, brand, unit, servingName, servingGrams, texts, barcode };
  const [opened, setOpened] = useState(current);
  const changed = formChanged(opened, current);
  const allowLeaving = useUnsavedGuard(changed, saving !== null);

  // Se la ricerca dello scanner non è riuscita si ripete da qui, con lo stesso codice.
  const [refill, setRefill] = useState<Prefill | null>(null);
  const filled = prefill ?? refill;
  const notice = filled?.notice ?? null;
  const search = useProductRetry(params.barcode, parseEmptyReason(params.esito), {
    onFound: (product) => {
      if (!changed) {
        fill(product);
        return;
      }
      const { title, message } = replacePrompt(product.name, 'I dati inseriti');
      Alert.alert(title, message, [
        { text: 'Mantieni', style: 'cancel' },
        { text: 'Sostituisci', onPress: () => fill(product) },
      ]);
    },
  });

  function fill(product: OffProduct) {
    const next = prefillFromProduct(product);
    const code = params.barcode ?? product.barcode;
    setName(next.name);
    setBrand(next.brand);
    setUnit(next.unit);
    setServingName(next.servingName);
    setServingGrams(next.servingGrams);
    setTexts(next.texts);
    setBaseline(next.baseline);
    setBarcode(code);
    setBarcodeError(null);
    setTried(next.missing.length > 0);
    // Come se lo scanner l'avesse trovato subito: uscendo conta ciò che si cambia da qui.
    setOpened({
      name: next.name,
      brand: next.brand,
      unit: next.unit,
      servingName: next.servingName,
      servingGrams: next.servingGrams,
      texts: next.texts,
      barcode: code,
    });
    setRefill(next);
  }

  useEffect(() => {
    if (editing === undefined) return undefined;
    let current = true;
    void getFood(db, editing)
      .then((food) => {
        if (!current) return;
        if (food === null || !food.personal) {
          setLoaded('missing');
          return;
        }
        const read = {
          name: food.name,
          brand: food.brand ?? '',
          unit: food.baseUnit,
          servingName: food.serving?.name ?? '',
          servingGrams: food.serving
            ? formatNumber(
                food.serving.grams,
                Number.isInteger(food.serving.grams)
                  ? 0
                  : Number.isInteger(food.serving.grams * 10)
                    ? 1
                    : 2,
              )
            : '',
          barcode: food.barcode ?? '',
        };
        setName(read.name);
        setBrand(read.brand);
        setState(food.state);
        setUnit(read.unit);
        setServingName(read.servingName);
        setServingGrams(read.servingGrams);
        const loadedTexts = foodTextsOf(
          Object.fromEntries(food.nutrients.map((n) => [n.code, n.amountPer100])),
          food.nutrients.filter((n) => n.provenance === 'estimated').map((n) => n.code),
        );
        setTexts(loadedTexts);
        setOpened({ ...read, texts: loadedTexts });
        // Un valore di Open Food Facts non corretto resta tale anche modificando il resto.
        setBaseline(
          Object.fromEntries(
            food.nutrients
              .filter(
                (n) => n.provenance === 'open_food_facts' && (loadedTexts[n.code] ?? '') !== '',
              )
              .map((n) => [
                n.code,
                { text: loadedTexts[n.code] ?? '', provenance: 'open_food_facts' as const },
              ]),
          ),
        );
        setBarcode(read.barcode);
        setBarcodeOpen(food.barcode !== null);
        setLoaded(true);
      })
      .catch((error: unknown) => {
        console.error('Alimento non letto', error);
        if (current) setLoaded('missing');
      });
    return () => {
      current = false;
    };
  }, [db, editing]);

  // Il barcode letto dallo scanner aperto da qui ("Aggiungi il codice a barre").
  useFocusEffect(
    useCallback(() => {
      const scanned = takePendingBarcode();
      if (scanned !== null) {
        setBarcode(scanned);
        setBarcodeOpen(true);
        setBarcodeError(null);
      }
    }, []),
  );

  const actions = saveActions({ ...params, editing: editing !== undefined });
  const form = readFoodForm(name, texts);
  const serving = readServing(servingName, servingGrams);
  const showServingError =
    serving.errors.grams !== undefined && (tried || servingGrams.trim() !== '');
  const check = kcalCheckText(form.values);
  // Prima del primo tentativo solo gli errori dei valori scritti (un numero non valido, un
  // "di cui" troppo grande); dopo, anche ciò che manca.
  const shown = tried
    ? form.errors
    : Object.fromEntries(
        Object.entries(form.errors).filter(
          ([code]) => code === 'total' || (texts[code] ?? '').trim() !== '',
        ),
      );

  async function save(then: SaveThen) {
    setTried(true);
    if (!form.ok || !serving.ok || userId === undefined || busy.current) return;
    const typedBarcode = barcode.trim();
    const normalized = typedBarcode === '' ? null : normalizeBarcode(typedBarcode);
    if (typedBarcode !== '' && normalized === null) {
      setBarcodeError('Inserisci un codice a barre da 8 a 14 cifre.');
      return;
    }
    busy.current = true;
    search.stop();
    setSaving(then);
    const input = {
      name,
      brand,
      state,
      baseUnit: unit,
      values: form.values,
      derived: form.derived,
      serving: serving.serving,
      provenances: provenancesOf(texts, baseline),
      // In modifica `null` toglie il barcode; in creazione non c'è se non è scritto.
      ...(normalized !== null || editing !== undefined ? { barcode: normalized } : {}),
      // La categoria è del prodotto trovato: con un altro codice non vale più.
      ...(filled?.group !== undefined && normalized === filled.barcode
        ? { productGroup: filled.group }
        : {}),
    };
    try {
      if (editing !== undefined) {
        if (!(await updateFood(db, userId, editing, input, new Date()))) {
          Alert.alert('Impossibile salvare le modifiche', "L’alimento non è più disponibile.");
          allowLeaving();
          router.dismiss(2);
          return;
        }
        allowLeaving();
        router.back();
        return;
      }
      const id = await createFood(db, userId, input, new Date());
      allowLeaving();
      if (then === 'sheet') {
        // Si va alla scheda, con pasto e giorno da cui si era partiti e il foglio della quantità
        // già aperto.
        router.replace({
          pathname: '/alimento/[id]',
          params: { id, foglio: '1', ...addTarget(params) },
        });
      } else if (params.from !== undefined) {
        // Dalla ricerca o dallo scanner: si arriva dove l'alimento è finito, con l'avviso.
        router.dismissTo({
          pathname: '/dispensa',
          params: { aggiunto: serializeAdded(pantryNotice(id, name)) },
        });
      } else router.back();
    } catch (error: unknown) {
      busy.current = false;
      setSaving(null);
      if (error instanceof BarcodeTakenError) {
        const message = 'Il codice a barre è già associato a un altro alimento della Dispensa.';
        setBarcodeError(message);
        Alert.alert('Codice a barre già in uso', message);
        return;
      }
      console.error('Impossibile salvare l’alimento', error);
      Alert.alert('Alimento non salvato', 'Riprova.');
    }
  }

  function confirmDelete() {
    if (editing === undefined || userId === undefined) return;
    Alert.alert(
      `Eliminare «${name.trim()}»?`,
      'Le registrazioni già nel diario restano, con i valori originali.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () => {
            void deleteFood(db, userId, editing, new Date())
              // Via la modifica e la scheda dell'alimento che non c'è più.
              .then(() => {
                allowLeaving();
                router.dismiss(2);
              })
              .catch((error: unknown) => {
                console.error('Impossibile eliminare l’alimento', error);
                Alert.alert('Alimento non eliminato', 'Riprova.');
              });
          },
        },
      ],
    );
  }

  return (
    // Con l'edge-to-edge di Android la finestra non si ridimensiona per la tastiera: senza
    // padding le righe in basso dell'etichetta resterebbero sotto i tasti, irraggiungibili.
    // L'intestazione è della schermata, così il calcolo del padding parte da 0.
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
          {editing ? 'Modifica alimento' : 'Nuovo alimento'}
        </TaraText>
      </View>
      {loaded === 'missing' ? (
        <View style={styles.missing}>
          <TaraText variant="section">Alimento non trovato</TaraText>
          <Button label="Torna indietro" kind="secondary" onPress={() => router.back()} />
        </View>
      ) : loaded ? (
        <>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            testID="nuovo-alimento"
          >
            <ProductRetryNotice
              state={search.state}
              text={emptyFormNotice}
              onRetry={search.retry}
              filled={refill !== null && notice === null}
              testID="esito-ricerca"
            />
            {notice ? (
              <View style={styles.check} accessibilityLiveRegion="polite" testID="avviso-prodotto">
                <Icon name="alert" color="review" size={20} />
                <TaraText color="review" style={styles.checkText}>
                  {notice}
                </TaraText>
              </View>
            ) : null}
            <View style={styles.names}>
              <View style={styles.name}>
                <TextField
                  label="Nome"
                  value={name}
                  onChangeText={setName}
                  invalid={shown.name !== undefined}
                  autoCapitalize="sentences"
                  autoFocus={editing === undefined && params.name === undefined}
                  testID="campo-nome"
                />
                {shown.name ? (
                  <TaraText variant="caption" color="error">
                    {shown.name}
                  </TaraText>
                ) : null}
              </View>
              <View style={styles.brand}>
                <TextField
                  label="Marca"
                  value={brand}
                  onChangeText={setBrand}
                  autoCapitalize="words"
                  placeholder="facoltativa"
                  testID="campo-marca"
                />
              </View>
            </View>

            <Segmented
              label="Valori nutrizionali"
              options={UNITS}
              selectedKey={unit}
              onSelect={(key) => setUnit(key as BaseUnit)}
            />

            <LabelForm
              unit={unit}
              texts={texts}
              errors={shown}
              values={form.values}
              onChange={(code, text) => setTexts((previous) => ({ ...previous, [code]: text }))}
            />

            {shown.total ? (
              <TaraText color="error" accessibilityLiveRegion="polite">
                {shown.total}
              </TaraText>
            ) : check ? (
              <View style={styles.check} accessibilityLiveRegion="polite">
                <Icon
                  name={check.ok ? 'check' : 'alert'}
                  color={check.ok ? 'text' : 'review'}
                  size={20}
                />
                <TaraText color={check.ok ? 'textSecondary' : 'review'} style={styles.checkText}>
                  {check.text}
                </TaraText>
              </View>
            ) : null}
            {form.values.sodium_mg !== undefined ? (
              <TaraText variant="caption" color="textSecondary">
                Sodio {formatNumber(form.values.sodium_mg, 0)} mg, calcolato dal sale.
              </TaraText>
            ) : null}

            <View style={styles.serving}>
              <TaraText variant="section">Porzione (facoltativa)</TaraText>
              <TaraText variant="caption" color="textSecondary">
                Scelta rapida della quantità, ad esempio «1 vasetto · 150 g».
              </TaraText>
              <View style={styles.names}>
                <View style={styles.name}>
                  <TextField
                    label="Nome"
                    value={servingName}
                    onChangeText={setServingName}
                    placeholder="vasetto, uovo, fetta"
                    autoCapitalize="none"
                    testID="campo-porzione-nome"
                  />
                </View>
                <View style={styles.brand}>
                  <TextField
                    label={unit === 'ml' ? 'Millilitri' : 'Grammi'}
                    value={servingGrams}
                    onChangeText={setServingGrams}
                    keyboardType="decimal-pad"
                    invalid={showServingError}
                    testID="campo-porzione-grammi"
                  />
                </View>
              </View>
              {showServingError ? (
                <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
                  {serving.errors.grams}
                </TaraText>
              ) : null}
            </View>

            <View style={styles.serving}>
              {barcodeOpen ? (
                <>
                  <TaraText variant="section">Codice a barre</TaraText>
                  <View style={styles.names}>
                    <View style={styles.name}>
                      <TextField
                        label="Codice"
                        value={barcode}
                        onChangeText={(text) => {
                          setBarcode(text);
                          setBarcodeError(null);
                        }}
                        keyboardType="number-pad"
                        invalid={barcodeError !== null}
                        testID="campo-barcode"
                      />
                    </View>
                    <PressableScale
                      onPress={() =>
                        router.push({ pathname: '/scansiona', params: { collega: '1' } })
                      }
                      accessibilityLabel="Scansiona il codice a barre"
                      style={[styles.scan, { backgroundColor: colors.action }]}
                    >
                      <Icon name="scan" color="background" />
                    </PressableScale>
                  </View>
                  {barcodeError ? (
                    <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
                      {barcodeError}
                    </TaraText>
                  ) : null}
                </>
              ) : (
                <Button
                  label="Aggiungi il codice a barre"
                  kind="secondary"
                  onPress={() => setBarcodeOpen(true)}
                  testID="aggiungi-barcode"
                />
              )}
            </View>

            {editing !== undefined ? (
              <Button label="Elimina alimento" kind="quiet" onPress={confirmDelete} />
            ) : null}
          </ScrollView>
          <View
            style={[
              styles.actions,
              { paddingBottom: space.l + insets.bottom, borderTopColor: colors.border },
            ]}
          >
            {actions.map(({ then, label }, index) => (
              <Button
                key={then}
                label={label}
                kind={index === actions.length - 1 ? 'primary' : 'secondary'}
                onPress={() => void save(then)}
                disabled={saving !== null}
                loading={saving === then}
                wrap
                fill
                testID={`salva-${then}`}
              />
            ))}
          </View>
        </>
      ) : null}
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
  names: { flexDirection: 'row', gap: space.m },
  name: { flex: 3, gap: space.xs },
  brand: { flex: 2 },
  serving: { gap: space.s },
  scan: {
    width: touch.primary,
    height: touch.primary,
    alignSelf: 'flex-end',
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { flexDirection: 'row', gap: space.s, alignItems: 'flex-start' },
  checkText: { flex: 1 },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.l },
  actions: {
    flexDirection: 'row',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingTop: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
