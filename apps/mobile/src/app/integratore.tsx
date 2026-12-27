import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProductRetryNotice } from '@/components/alimenti/ProductRetryNotice';
import { useProductRetry } from '@/components/alimenti/useProductRetry';
import { BackHeader } from '@/components/ui/BackHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { ChoiceChips } from '@/components/ui/ChoiceChips';
import { DateSheet } from '@/components/ui/DateSheet';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ReadNotice } from '@/components/ui/ReadNotice';
import { Segmented } from '@/components/ui/Segmented';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { UnitField } from '@/components/ui/UnitField';
import { useReadView } from '@/components/ui/useReadView';
import { useUnsavedGuard } from '@/components/ui/useUnsavedGuard';
import { useDatabase } from '@/providers/DatabaseProvider';
import { parseEmptyReason, replacePrompt, supplementNotice } from '@/data/barcodeChain';
import { ensureMealSlots } from '@/data/diaryStore';
import { useSession } from '@/providers/SessionProvider';
import {
  deleteSupplement,
  effectiveDay,
  resumeSupplement,
  saveSupplement,
  type Supplement,
  supplement,
  SupplementMissingError,
  SupplementUnreadableError,
  suspendSupplement,
} from '@/data/supplementsStore';
import { ensureDayTypes } from '@/data/targetsStore';
import { toLocalDate } from '@/domain/diary';
import {
  canMoveStart,
  checkDraft,
  type DraftField,
  draftKey,
  draftOf,
  newDraft,
  placeOptions,
  type SupplementDraft,
  toggled,
} from '@/domain/supplementDraft';
import { FOOD_INSTEAD, isFoodInstead, kindOf, LABEL_VALUES } from '@/domain/supplementKinds';
import {
  DAY_TYPE_GONE,
  DOSE_UNITS,
  lastChoice,
  MEAL_GONE,
  scheduleGaps,
  shortDate,
  supplementState,
  unitName,
} from '@/domain/supplements';
import { WEEKDAYS } from '@/domain/weekPlan';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

interface Loaded {
  /** null per uno nuovo. */
  saved: Supplement | null;
  meals: { id: string; name: string }[];
  types: { id: string; name: string }[];
  today: string;
  /** Da quando valgono le modifiche: domani, se oggi è già segnato. */
  effective: string;
  initial: SupplementDraft;
}

const READ = 'integratore';
const SPOKEN_UNITS: Readonly<Record<string, string>> = {
  mg: 'in milligrammi',
  g: 'in grammi',
  µg: 'in microgrammi',
};

/**
 * La scheda di un integratore (RF-80, RF-81): dose, quando, in quali giorni, per quanto tempo e,
 * se si vuole, i valori dell'etichetta. Con `id` apre quello salvato; senza, uno nuovo con il
 * tipo (`tipo`) o il nome (`nome`, `marca`) già scritto. La dose non è mai proposta.
 */
export default function SupplementScreen() {
  const params = useLocalSearchParams<{
    id?: string;
    tipo?: string;
    nome?: string;
    marca?: string;
    /** Dallo scanner, senza un nome: il perché e, se la ricerca si può ripetere, il codice. */
    esito?: string;
    codice?: string;
  }>();
  const { id, tipo, nome, marca } = params;
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<SupplementDraft | null>(null);
  // Eliminato qui o su un altro telefono: riprovare non serve.
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<{ field: DraftField; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const [sheet, setSheet] = useState<'unit' | 'start' | 'end' | null>(null);
  const [showValues, setShowValues] = useState(false);
  const { view, succeed, fail, retry } = useReadView(READ);

  const read = useCallback(
    async (owner: string): Promise<Loaded> => {
      const now = new Date();
      const today = toLocalDate(now);
      const [meals, types, saved] = await Promise.all([
        ensureMealSlots(db, owner, now),
        ensureDayTypes(db, owner, now),
        id === undefined ? null : supplement(db, owner, id),
      ]);
      if (id !== undefined && saved === null) throw new SupplementMissingError();
      const effective = saved === null ? today : await effectiveDay(db, owner, saved.id, today);
      const kind = kindOf(tipo ?? null);
      const initial =
        saved === null
          ? newDraft(
              {
                name: nome ?? kind?.name ?? '',
                brand: marca ?? '',
                kind: kind?.key ?? null,
                unit: kind?.unit ?? 'capsule',
              },
              today,
            )
          : draftOf(saved, today, meals, types);
      return { saved, meals, types, today, effective, initial };
    },
    [db, id, tipo, nome, marca],
  );
  const load = useCallback(async () => {
    if (userId === undefined) return;
    await read(userId)
      .then((next) => {
        setLoaded(next);
        setDraft(next.initial);
        succeed(READ);
      })
      .catch((cause: unknown) => {
        if (cause instanceof SupplementMissingError) {
          setMissing(true);
          return;
        }
        console.error('Integratore non letto', cause);
        fail(READ);
      });
  }, [read, userId, succeed, fail]);

  // Una volta: rileggere mentre si scrive butterebbe via ciò che è nei campi.
  useEffect(() => {
    void load();
  }, [load]);

  const changed = loaded !== null && draft !== null && draftKey(draft) !== draftKey(loaded.initial);
  const release = useUnsavedGuard(changed, saving);

  // Se la ricerca dello scanner non è riuscita si ripete da qui: cambiano solo nome e marca.
  const [named, setNamed] = useState(false);
  const search = useProductRetry(params.codice, parseEmptyReason(params.esito), {
    // Senza un nome non c'è niente da scrivere: vale come non trovato, come dallo scanner.
    accepts: (product) => product.name !== null,
    onFound: (product) => {
      const identity = { name: product.name ?? '', brand: product.brand ?? '' };
      const fill = () => {
        setDraft((current) => current && { ...current, ...identity });
        setLoaded((current) => current && { ...current, initial: { ...current.initial, ...identity } });
        setError(null);
        setNamed(true);
      };
      if (draft === null || (draft.name.trim() === '' && draft.brand.trim() === '')) {
        fill();
        return;
      }
      const { title, message } = replacePrompt(product.name, 'Nome e marca inseriti');
      Alert.alert(title, message, [
        { text: 'Mantieni', style: 'cancel' },
        { text: 'Sostituisci', onPress: fill },
      ]);
    },
  });

  /** Una scrittura alla volta; riuscita, si torna all'elenco. */
  async function write(title: string, task: (owner: string, now: Date) => Promise<unknown>) {
    if (userId === undefined || writing.current) return;
    writing.current = true;
    search.stop();
    setSaving(true);
    try {
      await task(userId, new Date());
      release();
      router.dismissTo('/integratori');
    } catch (cause: unknown) {
      if (cause instanceof SupplementMissingError) {
        Alert.alert(title, cause.message);
        release();
        router.dismissTo('/integratori');
        return;
      }
      if (cause instanceof SupplementUnreadableError) {
        Alert.alert(title, cause.message);
        return;
      }
      console.error(title, cause);
      Alert.alert(title, 'Riprova.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  if (loaded === null || draft === null) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <BackHeader title="Integratore" testID="integratore-indietro" />
        <View style={styles.content}>
          {missing ? (
            <TaraText testID="integratore-assente">
              Questo integratore non c’è più: è stato eliminato, forse da un altro telefono.
            </TaraText>
          ) : (
            <ReadNotice
              view={view}
              waiting="Caricamento dell’integratore in corso…"
              error="Impossibile caricare l’integratore."
              onRetry={() => void retry(load)}
            />
          )}
        </View>
      </View>
    );
  }

  const { saved, meals, types, today, effective } = loaded;
  const state = saved === null ? null : supplementState(saved.schedule, effective);
  const stopped = state === 'stopped';
  // L'ultimo giorno è oggi, già segnato: da domani è fermo, ma il periodo si può ancora allungare.
  const over = stopped && supplementState(saved!.schedule, today) === 'stopped';
  const choice = saved && lastChoice(saved.schedule);
  const gaps = choice ? scheduleGaps(choice, meals, types) : { places: false, days: false };
  const startOpen = canMoveStart(saved, today);
  const savedEnd = loaded.initial.end;
  const set = (change: Partial<SupplementDraft>) => {
    setDraft((current) => current && { ...current, ...change });
    setError(null);
  };
  const problem = (field: DraftField) =>
    error?.field === field ? (
      <TaraText
        variant="caption"
        color="error"
        accessibilityLiveRegion="polite"
        testID={`errore-${field}`}
      >
        {error.message}
      </TaraText>
    ) : null;

  function save() {
    if (draft === null) return;
    // Già iniziato, `start` può essere il domani di una modifica: non limita l'ultimo giorno.
    const dated = startOpen ? draft : { ...draft, start: effective };
    const checked = checkDraft(dated, meals, savedEnd, effective);
    if (!checked.ok) {
      setError({ field: checked.field, message: checked.message });
      if (checked.field === 'values') setShowValues(true);
      return;
    }
    void write('Impossibile salvare l’integratore', (owner, now) =>
      saveSupplement(db, owner, { id: saved?.id ?? null, ...checked.value }, today, now),
    );
  }

  function confirmDelete(one: Supplement) {
    Alert.alert(
      `Eliminare «${one.name}»?`,
      'Non comparirà più in Oggi. I giorni già segnati restano. Se vuoi solo fermarti, puoi sospenderlo.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: () =>
            void write('Impossibile eliminare l’integratore', (owner, now) =>
              deleteSupplement(db, owner, one.id, now),
            ),
        },
      ],
    );
  }

  const dayOptions = [
    { key: 'all' as const, label: 'Tutti' },
    { key: 'week' as const, label: 'Settimana', spoken: 'Giorni della settimana' },
    ...(types.length > 1
      ? [{ key: 'types' as const, label: 'Per tipo', spoken: 'Per tipo di giornata' }]
      : []),
  ];
  const doseNumber = Number(draft.dose.replace(',', '.'));
  const perNumber = Number(draft.per.replace(',', '.'));
  const filled = Object.values(draft.values).filter((text) => text.trim() !== '').length;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}
      behavior="padding"
    >
      <BackHeader
        title={saved === null ? 'Nuovo integratore' : saved.name}
        testID="integratore-indietro"
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID="integratore"
      >
        <ProductRetryNotice
          state={search.state}
          text={supplementNotice}
          onRetry={search.retry}
          filled={named}
          testID="integratore-esito"
        />
        {isFoodInstead(draft.name) ? (
          <TaraText accessibilityLiveRegion="polite">{FOOD_INSTEAD}</TaraText>
        ) : null}
        <TextField
          label="Nome"
          value={draft.name}
          onChangeText={(name) => set({ name })}
          invalid={error?.field === 'name'}
          autoCapitalize="sentences"
          testID="integratore-nome"
        />
        {problem('name')}
        <TextField
          label="Marca (facoltativa)"
          value={draft.brand}
          onChangeText={(brand) => set({ brand })}
          autoCapitalize="words"
          testID="integratore-marca"
        />

        <Section title="Dose ogni volta">
          <View style={styles.pair}>
            <View style={styles.half}>
              <TextField
                compact
                label="Dose ogni volta"
                value={draft.dose}
                onChangeText={(dose) => set({ dose })}
                placeholder="–"
                keyboardType="decimal-pad"
                invalid={error?.field === 'dose'}
                testID="integratore-dose"
              />
            </View>
            <Picker
              testID="integratore-unita"
              label={`Unità, ${unitName(draft.unit, doseNumber)}`}
              value={unitName(draft.unit, doseNumber)}
              onPress={() => setSheet('unit')}
            />
          </View>
          {problem('dose')}
        </Section>

        <Section title="Quando">
          <ChoiceChips
            testID="quando"
            label="Quando"
            options={placeOptions(meals)}
            selected={draft.places}
            onToggle={(key) => set({ places: toggled(draft.places, key) })}
          />
          {gaps.places ? <Gap text={MEAL_GONE} /> : null}
          {problem('places')}
        </Section>

        <Section title="In quali giorni">
          <Segmented
            testID="giorni"
            label="In quali giorni"
            options={dayOptions}
            selectedKey={draft.daysMode}
            onSelect={(daysMode) => set({ daysMode })}
          />
          {draft.daysMode === 'week' ? (
            <ChoiceChips
              testID="giorno"
              label="Giorni della settimana"
              options={WEEKDAYS.map((name, day) => ({
                key: String(day),
                label: name.slice(0, 3),
                spoken: name,
              }))}
              selected={draft.week.map(String)}
              onToggle={(key) => set({ week: toggled(draft.week, Number(key)) })}
            />
          ) : draft.daysMode === 'types' && types.length > 0 ? (
            <ChoiceChips
              testID="tipo-giornata"
              label="Tipi di giornata"
              options={types.map((type) => ({ key: type.id, label: type.name }))}
              selected={draft.types}
              onToggle={(key) => set({ types: toggled(draft.types, key) })}
            />
          ) : null}
          {gaps.days ? <Gap text={DAY_TYPE_GONE} /> : null}
          {problem('days')}
        </Section>

        {over ? null : (
          <Section title="Per quanto tempo">
            <Segmented
              testID="durata"
              label="Per quanto tempo"
              options={[
                { key: 'always', label: 'Sempre' },
                { key: 'period', label: 'Per un periodo' },
              ]}
              selectedKey={draft.end === null ? 'always' : 'period'}
              onSelect={(key) => {
                if (key === 'always') set({ end: null });
                else if (draft.end === null) setSheet('end');
              }}
            />
            <View style={styles.pair}>
              {startOpen ? (
                <Picker
                  testID="integratore-inizio"
                  prefix="dal"
                  label={`Dal ${shortDate(draft.start, today)}`}
                  value={shortDate(draft.start, today)}
                  onPress={() => setSheet('start')}
                />
              ) : (
                <TaraText variant="caption" color="textSecondary" style={styles.since}>
                  In corso dal {shortDate(saved!.schedule.versions[0]!.from, today)}
                </TaraText>
              )}
              {draft.end === null ? null : (
                <Picker
                  testID="integratore-fine"
                  prefix="al"
                  label={`Fino al ${shortDate(draft.end, today)}`}
                  value={shortDate(draft.end, today)}
                  onPress={() => setSheet('end')}
                />
              )}
            </View>
            {problem('end')}
          </Section>
        )}

        <TextField
          label="Nota (facoltativa)"
          value={draft.note}
          onChangeText={(note) => set({ note })}
          placeholder="Per esempio: lontano dal caffè"
          autoCapitalize="sentences"
          multiline
          testID="integratore-nota"
        />

        <View
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <PressableScale
            testID="valori-etichetta"
            onPress={() => setShowValues(!showValues)}
            accessibilityState={{ expanded: showValues }}
            style={styles.cardHead}
          >
            <View style={styles.fill}>
              <TaraText variant="bodyStrong">Valori dall’etichetta</TaraText>
              <TaraText variant="caption" color="textSecondary">
                {filled === 0
                  ? 'Facoltativi, non contano nei macro'
                  : `${filled} ${filled === 1 ? 'valore inserito' : 'valori inseriti'}`}
              </TaraText>
            </View>
            <Icon name={showValues ? 'chevronUp' : 'chevronDown'} color="text" size={20} />
          </PressableScale>
          {showValues ? (
            <View style={styles.values}>
              <UnitField
                label="Valori riferiti a"
                unit={unitName(draft.unit, perNumber)}
                spokenUnit={unitName(draft.unit, perNumber)}
                value={draft.per}
                onChangeText={(per) => set({ per })}
                testID="valori-per"
              />
              <View style={styles.grid}>
                {LABEL_VALUES.map(({ code, label, unit }) => (
                  <View key={code} style={styles.value}>
                    <UnitField
                      label={label}
                      unit={unit}
                      spokenUnit={SPOKEN_UNITS[unit]!}
                      value={draft.values[code] ?? ''}
                      onChangeText={(text) => set({ values: { ...draft.values, [code]: text } })}
                      testID={`valore-${code}`}
                    />
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          {problem('values')}
        </View>

        {saved === null ? null : (
          <View style={styles.actions}>
            {changed ? (
              <TaraText variant="caption" color="textSecondary">
                Salva le modifiche prima di sospendere o riprendere.
              </TaraText>
            ) : null}
            <Button
              kind="secondary"
              label={stopped ? 'Riprendi' : 'Sospendi'}
              disabled={changed || saving}
              onPress={() =>
                void write(
                  stopped
                    ? 'Impossibile riprendere l’integratore'
                    : 'Impossibile sospendere l’integratore',
                  (owner, now) =>
                    (stopped ? resumeSupplement : suspendSupplement)(
                      db,
                      owner,
                      saved.id,
                      today,
                      now,
                    ),
                )
              }
              testID={stopped ? 'riprendi' : 'sospendi'}
            />
            <Button
              kind="quiet"
              label="Elimina"
              disabled={saving}
              onPress={() => confirmDelete(saved)}
              testID="elimina-integratore"
            />
          </View>
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: space.l + insets.bottom }]}>
        {saved !== null && effective !== today ? (
          <TaraText variant="caption" color="textSecondary" testID="vale-da-domani">
            Oggi è già segnato: le modifiche valgono da domani.
          </TaraText>
        ) : null}
        {error === null ? null : (
          // Il campo può essere fuori vista: il motivo si legge anche accanto al pulsante.
          <TaraText variant="caption" color="error" testID="errore-salva">
            {error.message}
          </TaraText>
        )}
        <Button label="Salva" onPress={save} loading={saving} testID="salva-integratore" />
      </View>

      {sheet === 'unit' ? (
        <Modal
          visible
          transparent
          animationType="none"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => setSheet(null)}
        >
          <BottomSheet
            onClose={() => setSheet(null)}
            header={
              <TaraText variant="section" accessibilityRole="header">
                Unità della dose
              </TaraText>
            }
          >
            <ChoiceChips
              single
              testID="unita"
              label="Unità della dose"
              options={DOSE_UNITS.map((unit) => ({ key: unit.key, label: unit.many }))}
              selected={[draft.unit]}
              onToggle={(unit) => {
                set({ unit });
                setSheet(null);
              }}
            />
            <Button label="Chiudi" kind="quiet" onPress={() => setSheet(null)} />
          </BottomSheet>
        </Modal>
      ) : null}
      {sheet === 'start' ? (
        <DateSheet
          title="Primo giorno"
          selected={draft.start}
          today={today}
          onSelect={(start) => {
            set({ start });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'end' ? (
        <DateSheet
          title="Ultimo giorno"
          selected={draft.end ?? (draft.start > today ? draft.start : today)}
          today={today}
          min={draft.start > effective ? draft.start : effective}
          onSelect={(end) => {
            set({ end });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <TaraText variant="bodyStrong" accessibilityRole="header">
        {title}
      </TaraText>
      {children}
    </View>
  );
}

interface PickerProps {
  /** "dal", "al" davanti al valore. */
  prefix?: string;
  value: string;
  label: string;
  onPress: () => void;
  testID: string;
}

/** Un valore che si sceglie in un foglio: l'unità, una data. */
function Picker({ prefix, value, label, onPress, testID }: PickerProps) {
  const { colors } = useTheme();
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityHint="Apre la scelta"
      style={[styles.picker, { backgroundColor: colors.raised, borderColor: colors.borderStrong }]}
    >
      <TaraText style={styles.fill}>
        {prefix === undefined ? null : <TaraText color="textSecondary">{prefix} </TaraText>}
        {value}
      </TaraText>
      <Icon name="chevronDown" color="text" size={18} />
    </PressableScale>
  );
}

/** Una scelta salvata che non c'è più: salvando se ne andrebbe senza dirlo. */
function Gap({ text }: { text: string }) {
  return (
    <View style={styles.gap}>
      <Icon name="alert" color="error" size={16} />
      <TaraText variant="caption" color="error" style={styles.fill} testID="scelta-assente">
        {text}
      </TaraText>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { flexDirection: 'row', gap: space.xs },
  screen: { flex: 1 },
  content: { padding: space.l, gap: space.l },
  section: { gap: space.s },
  // A 320 dp o con il testo grande i due campi vanno uno sotto l'altro.
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  half: { flexGrow: 1, flexBasis: 104 },
  since: { paddingVertical: space.s },
  picker: {
    flexGrow: 1,
    flexBasis: 136,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.field,
    borderWidth: 1,
    paddingHorizontal: space.m,
  },
  fill: { flex: 1, minWidth: 0 },
  card: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    gap: space.s,
  },
  cardHead: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  values: { gap: space.m, paddingBottom: space.s },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  value: { flexGrow: 1, flexBasis: 120 },
  actions: { gap: space.s },
  footer: { paddingHorizontal: space.l, paddingTop: space.m, gap: space.s },
});
