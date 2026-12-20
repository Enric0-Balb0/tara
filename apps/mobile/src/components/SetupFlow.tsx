import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDatabase } from '@/data/DatabaseProvider';
import {
  loadSetup,
  sameDayType,
  saveSetup,
  type SetupData,
  skipSetup,
} from '@/data/profileStore';
import { useSession } from '@/data/SessionProvider';
import { useSync } from '@/data/SyncProvider';
import {
  type ProfileForm,
  profileFromForm,
  readMeasures,
  refreshWeight,
  startProfileForm,
  weightToSave,
} from '@/domain/profileForm';
import { startingTargets } from '@/domain/startingTargets';
import { stepSettled } from '@/domain/stepGuard';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Button } from './Button';
import { Icon } from './Icon';
import { KeyboardScreen } from './KeyboardScreen';
import { PressableScale } from './PressableScale';
import { GoalStep, MeasuresStep, ProposalStep } from './SetupSteps';
import { TaraText } from './TaraText';

const STEPS = [
  {
    title: 'Partiamo da te',
    subtitle: 'Serve a proporti target e pasti. Puoi cambiare tutto dopo.',
  },
  {
    title: 'Qualche misura',
    subtitle: 'Bastano per una stima. Restano nel tuo account, come il diario.',
  },
  {
    title: 'Ecco da dove partire',
    subtitle: 'Una stima, non una prescrizione: la correggi quando vuoi dal Piano.',
  },
] as const;

interface Props {
  /** Al primo accesso: "Salta, imposto io" al posto di "Chiudi", e la domanda sui pasti. */
  first?: boolean;
  /** La sincronizzazione ha portato altri dati e qui non si è ancora scritto niente. */
  onDataArrived?: () => void;
  /** Chiuso senza salvare i target. */
  onClose: () => void;
  /** Salvato; con `edit` l'utente vuole ritoccare i target nel Piano. */
  onSaved: (edit: boolean) => void;
}

/** Cosa si salva: i target, i target da ritoccare nel Piano, o solo nome e misure. */
type Save = 'use' | 'edit' | 'measures';

/**
 * Obiettivo, misure e target proposti (RF-160; docs/design.md, "Primo accesso"): le stesse tre
 * schermate al primo accesso e dal Profilo. Non si scrive niente finché non si conferma la
 * proposta; saltare segna solo che il questionario si è visto.
 */
export function SetupFlow({ first = false, onDataArrived, onClose, onSaved }: Props) {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const { lastSuccessAt } = useSync().state;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<SetupData | null>(null);
  const [form, setForm] = useState<ProfileForm>(() =>
    startProfileForm(null, null, new Date().getFullYear()),
  );
  const [step, setStep] = useState(0);
  // Gli errori compaiono solo dopo un "Continua" andato a vuoto, schermata per schermata.
  const [tried, setTried] = useState<ReadonlySet<number>>(new Set());
  const [chosenTypeId, setChosenTypeId] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<Save | 'skip' | null>(null);
  // Una scrittura alla volta: lo stato arriva solo al render successivo.
  const writing = useRef(false);
  // Da quando si scrive qualcosa, i dati in arrivo non cambiano più i campi sotto le dita.
  const touched = useRef(false);
  const latest = useRef(0);
  // Quando è cambiata la schermata: un doppio tocco su "Continua" non conferma la successiva.
  const changedAt = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (userId === undefined) return;
    const request = ++latest.current;
    const now = new Date();
    try {
      const loaded = await loadSetup(db, userId, now);
      if (request !== latest.current || touched.current) return;
      setData(loaded);
      setForm(startProfileForm(loaded.profile, loaded.weight?.kg ?? null, now.getFullYear()));
      setFailed(false);
    } catch (error: unknown) {
      console.error('Profilo non letto', error);
      if (request === latest.current && !touched.current) setFailed(true);
    }
  }, [db, userId]);

  const dataArrived = useRef(onDataArrived);
  useEffect(() => {
    dataArrived.current = onDataArrived;
  }, [onDataArrived]);

  // All'apertura, e dopo ogni giro di sincronizzazione: può portare il profilo o i target di un
  // altro telefono, e se qui non si è ancora scritto niente valgono quelli. Altrimenti se ne
  // accorge il salvataggio.
  useEffect(() => {
    if (touched.current) return;
    if (lastSuccessAt !== null) dataArrived.current?.();
    void load();
  }, [lastSuccessAt, load]);

  const goTo = useCallback((next: number) => {
    changedAt.current = Date.now();
    setStep(next);
    AccessibilityInfo.announceForAccessibility(
      `Passo ${next + 1} di ${STEPS.length}, ${STEPS[next]?.title ?? ''}`,
    );
  }, []);

  // Si riparte da quando la schermata nuova è davvero montata: disegnarla può richiedere tempo.
  useEffect(() => {
    changedAt.current = Date.now();
  }, [step]);

  // Il tasto indietro di Android torna alla schermata prima; dalla prima fa quello di sempre.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (writing.current) return true;
        if (step === 0) return false;
        goTo(step - 1);
        return true;
      });
      return () => subscription.remove();
    }, [goTo, step]),
  );

  function change(next: Partial<ProfileForm>) {
    touched.current = true;
    setForm((current) => ({ ...current, ...next }));
  }

  const recentKg = data?.weight?.kg ?? null;
  const { measures, errors } = readMeasures(form, recentKg);
  const proposal =
    form.goal !== null && measures !== null ? startingTargets(form.goal, measures) : null;
  const dayType =
    data?.dayTypes.find((type) => type.id === chosenTypeId) ?? data?.dayTypes[0] ?? null;
  const ready = data !== null && data.dayTypes.length > 0;
  const meals = first && data?.mealsFree ? form.meals : null;

  function next() {
    if (!stepSettled(changedAt.current, Date.now())) return;
    if (step === 0 ? form.goal !== null : measures !== null) goTo(step + 1);
    else setTried((current) => new Set(current).add(step));
  }

  async function write(kind: Save | 'skip', task: (owner: string) => Promise<void>) {
    if (userId === undefined || writing.current) return;
    writing.current = true;
    setSaving(kind);
    try {
      await task(userId);
    } catch (error: unknown) {
      console.error('Profilo non salvato', error);
      Alert.alert('Modifica non salvata', 'Il telefono non è riuscito a salvarla. Riprova.');
    } finally {
      writing.current = false;
      setSaving(null);
    }
  }

  /** Al primo accesso resta il segno che si è visto; dal Profilo non si scrive niente. */
  function close() {
    if (!first) {
      onClose();
      return;
    }
    void write('skip', async (owner) => {
      await skipSetup(db, owner, new Date());
      onClose();
    });
  }

  function save(kind: Save) {
    const { goal } = form;
    if (!stepSettled(changedAt.current, Date.now())) return;
    if (data === null || dayType === null || goal === null) return;
    if (measures === null || proposal === null) return;
    void write(kind, async (owner) => {
      const now = new Date();
      const result = await saveSetup(
        db,
        owner,
        {
          profile: profileFromForm(form, goal, measures, now.getFullYear()),
          weightKg: weightToSave(form, recentKg),
          dayTypeId: dayType.id,
          target: kind === 'measures' ? null : proposal.target,
          meals,
        },
        data,
        now,
      );
      if (result === 'saved') {
        onSaved(kind === 'edit');
        return;
      }
      // Sono cambiati i dati sotto: si mostrano quelli di adesso, e decide l'utente.
      touched.current = true;
      const loaded = await loadSetup(db, owner, now);
      setData(loaded);
      setChosenTypeId(sameDayType(loaded.dayTypes, dayType)?.id);
      setForm((current) => refreshWeight(current, recentKg, loaded.weight?.kg ?? null));
      Alert.alert(
        'Sono arrivati altri dati',
        'La sincronizzazione ha portato novità da un altro telefono: profilo, peso, target o tipi di giornata. Ricontrolla la proposta: se la confermi, le sostituisce. Se tieni quelle arrivate, ciò che hai scritto qui si perde.',
        [
          { text: 'Ricontrolla', style: 'cancel' },
          { text: 'Tieni quelle arrivate', onPress: close },
        ],
      );
    });
  }

  const { title, subtitle } = STEPS[step]!;
  const shortStep = `${step + 1} di ${STEPS.length}`;
  const busy = saving !== null;
  const leaveLabel = first ? 'Salta, imposto io' : 'Chiudi';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View style={styles.topBar}>
          {step === 0 ? (
            <TaraText
              variant="caption"
              color="textSecondary"
              accessibilityLabel={`Passo ${shortStep}`}
            >
              {shortStep}
            </TaraText>
          ) : (
            <PressableScale
              testID="passo-indietro"
              onPress={() => goTo(step - 1)}
              disabled={busy}
              accessibilityLabel={`Passo ${shortStep}, torna indietro`}
              style={styles.back}
            >
              <Icon name="chevronLeft" color="text" size={20} />
              <TaraText variant="caption" color="textSecondary">
                {shortStep}
              </TaraText>
            </PressableScale>
          )}
          <PressableScale
            testID={first ? 'salta-primo-accesso' : 'chiudi-obiettivo'}
            onPress={close}
            disabled={busy}
            accessibilityLabel={leaveLabel}
            style={styles.leave}
          >
            <TaraText variant="bodyStrong">{leaveLabel}</TaraText>
          </PressableScale>
        </View>
        {/* Il passo lo dice già il testo sopra. */}
        <View
          style={styles.progress}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {STEPS.map((item, index) => (
            <View
              key={item.title}
              style={[
                styles.segment,
                { backgroundColor: index <= step ? colors.text : colors.border },
              ]}
            />
          ))}
        </View>
      </View>
      <KeyboardScreen>
        <ScrollView
          // Ogni schermata riparte dall'alto.
          key={step}
          testID={`obiettivo-passo-${step + 1}`}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.intro}>
            <TaraText variant="title" accessibilityRole="header">
              {title}
            </TaraText>
            <TaraText color="textSecondary">{subtitle}</TaraText>
          </View>

          {failed ? (
            <View style={styles.failed} accessibilityLiveRegion="polite">
              <TaraText color="error">Non sono riuscito a leggere i tuoi dati.</TaraText>
              <Button kind="secondary" label="Riprova" onPress={() => void load()} />
            </View>
          ) : null}
          {data !== null && !ready ? (
            <TaraText>I tuoi dati stanno ancora arrivando: riprova tra poco.</TaraText>
          ) : null}
          {ready && step === 0 ? (
            <GoalStep form={form} onChange={change} missing={tried.has(0)} />
          ) : null}
          {ready && step === 1 ? (
            <MeasuresStep
              form={form}
              onChange={change}
              errors={tried.has(1) ? errors : {}}
              recentWeight={data.weight}
              askMeals={meals !== null}
            />
          ) : null}
          {ready && step === 2 && form.goal && measures && proposal && dayType ? (
            <ProposalStep
              goal={form.goal}
              activity={measures.activity}
              proposal={proposal}
              dayTypes={data.dayTypes}
              dayType={dayType}
              onDayType={setChosenTypeId}
              meals={meals}
            />
          ) : null}

          <View style={styles.spacer} />

          {ready && step < 2 ? (
            <Button label="Continua" testID="obiettivo-continua" onPress={next} disabled={busy} />
          ) : null}
          {ready && step === 2 ? (
            <View style={styles.actions}>
              {first ? null : (
                <Button
                  kind="quiet"
                  label="Salva solo le misure"
                  accessibilityLabel="Salva solo le misure, senza cambiare i target"
                  testID="salva-misure"
                  onPress={() => save('measures')}
                  disabled={busy}
                  loading={saving === 'measures'}
                />
              )}
              <Button
                kind="secondary"
                label={first ? 'Modifica prima di iniziare' : 'Usa e modifica nel Piano'}
                testID="modifica-target"
                onPress={() => save('edit')}
                disabled={busy || proposal === null}
                loading={saving === 'edit'}
              />
              <Button
                label="Usa questi target"
                testID="usa-target"
                onPress={() => save('use')}
                disabled={busy || proposal === null}
                loading={saving === 'use'}
              />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.s },
  topBar: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
  },
  back: {
    minHeight: touch.min,
    minWidth: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    // La freccia ha un margine suo: così si allinea al bordo del contenuto.
    marginLeft: -space.xs,
    paddingRight: space.s,
  },
  leave: { minHeight: touch.min, justifyContent: 'center', paddingLeft: space.s },
  progress: { flexDirection: 'row', gap: space.s },
  segment: { flex: 1, height: space.xs, borderRadius: radius.label },
  content: { flexGrow: 1, paddingHorizontal: space.l, paddingTop: space.xl, gap: space.xl },
  intro: { gap: space.s },
  failed: { gap: space.m },
  spacer: { flexGrow: 1 },
  actions: { gap: space.s },
});
