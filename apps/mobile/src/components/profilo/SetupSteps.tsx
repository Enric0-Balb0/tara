import { StyleSheet, useWindowDimensions, View } from 'react-native';

import type { SetupDayType } from '@/data/profileStore';
import { formatAmount } from '@/domain/format';
import { calorieShares } from '@/domain/nutrition';
import { ACTIVITIES, type Activity, type Goal, GOALS, MAX_NAME, SEXES } from '@/domain/profile';
import {
  MEAL_COUNTS,
  type MealCount,
  type MeasureField,
  mealsFor,
  type ProfileForm,
  weightNote,
} from '@/domain/profileForm';
import { SUMMARY_MACROS, type SummaryMacro } from '@/domain/recipeSummary';
import {
  currentTargetText,
  explainStartingTargets,
  type StartingTargets,
} from '@/domain/startingTargets';
import type { WeightPoint } from '@/domain/weight';
import type { MacroToken } from '@/theme/colors';
import { radius, space, targetFieldWidth, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { CalorieShareBar } from '../ui/CalorieShareBar';
import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { Segmented } from '../ui/Segmented';
import { TaraText } from '../ui/TaraText';
import { TextField } from '../ui/TextField';
import { UnitField } from '../ui/UnitField';

const TOKENS: Record<SummaryMacro, MacroToken> = {
  protein_g: 'protein',
  carbs_g: 'carbs',
  fat_g: 'fat',
};

interface StepProps {
  form: ProfileForm;
  onChange: (change: Partial<ProfileForm>) => void;
}

/** Che cosa non va in un campo, letto appena compare. */
function FieldError({ text }: { text: string | undefined }) {
  return text === undefined ? null : (
    <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
      {text}
    </TaraText>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  options: readonly { key: T; label: string }[];
  selected: T | null;
  onSelect: (key: T) => void;
  error?: string | undefined;
}

/** Una domanda con poche risposte tutte in vista: nessuna già scelta al posto dell'utente. */
function Choice<T extends string>({ label, options, selected, onSelect, error }: ChoiceProps<T>) {
  return (
    <View style={styles.group}>
      <TaraText
        variant="caption"
        color="textSecondary"
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {label}
      </TaraText>
      <Segmented
        label={label}
        options={options}
        selectedKey={selected ?? undefined}
        onSelect={(key) => onSelect(key as T)}
      />
      <FieldError text={error} />
    </View>
  );
}

/** Nome facoltativo e obiettivo. */
export function GoalStep({ form, onChange, missing }: StepProps & { missing: boolean }) {
  const { colors } = useTheme();
  return (
    <>
      <TextField
        label="Nome (facoltativo)"
        testID="campo-nome"
        value={form.name}
        onChangeText={(name) => onChange({ name })}
        maxLength={MAX_NAME}
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="done"
      />
      <View style={styles.group}>
        <TaraText
          variant="caption"
          color="textSecondary"
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          Obiettivo
        </TaraText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Obiettivo"
          style={styles.group}
        >
          {GOALS.map(({ key, label, description }) => {
            const selected = form.goal === key;
            return (
              <PressableScale
                key={key}
                testID={`obiettivo-${key}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`${label}. ${description}`}
                onPress={() => onChange({ goal: key })}
                style={[
                  styles.option,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  selected ? [styles.selected, { borderColor: colors.text }] : null,
                ]}
              >
                <View style={styles.optionText}>
                  <TaraText variant="bodyStrong">{label}</TaraText>
                  <TaraText variant="caption" color="textSecondary">
                    {description}
                  </TaraText>
                </View>
                {selected ? <Icon name="check" color="text" size={20} /> : null}
              </PressableScale>
            );
          })}
        </View>
        <FieldError text={missing && form.goal === null ? 'Scegli un obiettivo.' : undefined} />
      </View>
    </>
  );
}

interface MeasuresProps extends StepProps {
  errors: Partial<Record<MeasureField, string>>;
  recentWeight: WeightPoint | null;
  /** Solo al primo accesso, se i pasti sono ancora i predefiniti. */
  askMeals: boolean;
}

/** Sesso per il calcolo, età, altezza, peso, allenamenti e pasti. */
export function MeasuresStep({ form, onChange, errors, recentWeight, askMeals }: MeasuresProps) {
  const { fontScale } = useWindowDimensions();
  const cell = [styles.cell, { flexBasis: targetFieldWidth(fontScale) }];
  return (
    <>
      <Choice
        label="Sesso usato per il calcolo"
        options={SEXES}
        selected={form.sex}
        onSelect={(sex) => onChange({ sex })}
        error={errors.sex}
      />
      <View style={styles.group}>
        <View style={styles.row}>
          <View style={cell}>
            <UnitField
              label="Età"
              unit="anni"
              spokenUnit="in anni"
              testID="campo-eta"
              value={form.age}
              onChangeText={(age) => onChange({ age })}
              invalid={errors.age !== undefined}
            />
          </View>
          <View style={cell}>
            <UnitField
              label="Altezza"
              unit="cm"
              spokenUnit="in centimetri"
              testID="campo-altezza"
              value={form.height}
              onChangeText={(height) => onChange({ height })}
              invalid={errors.height !== undefined}
            />
          </View>
          <View style={cell}>
            <UnitField
              label="Peso"
              unit="kg"
              spokenUnit="in chili"
              testID="campo-peso"
              value={form.weight}
              onChangeText={(weight) => onChange({ weight })}
              invalid={errors.weight !== undefined}
            />
          </View>
        </View>
        <FieldError text={errors.age} />
        <FieldError text={errors.height} />
        <FieldError text={errors.weight} />
        {errors.weight === undefined ? (
          <TaraText variant="caption" color="textSecondary">
            {weightNote(form, recentWeight)}
          </TaraText>
        ) : null}
      </View>
      <Choice
        label="Allenamenti a settimana"
        options={ACTIVITIES}
        selected={form.activity}
        onSelect={(activity) => onChange({ activity })}
        error={errors.activity}
      />
      {askMeals ? (
        <Choice
          label="Pasti al giorno"
          options={MEAL_COUNTS.map((count) => ({ key: String(count), label: String(count) }))}
          selected={String(form.meals)}
          onSelect={(key) =>
            onChange({ meals: MEAL_COUNTS.find((count) => String(count) === key) ?? form.meals })
          }
        />
      ) : null}
    </>
  );
}

interface ProposalProps {
  goal: Goal;
  activity: Activity;
  proposal: StartingTargets;
  dayTypes: readonly SetupDayType[];
  dayType: SetupDayType;
  onDayType: (id: string) => void;
  /** Quanti pasti si avranno; null se la domanda non c'era. */
  meals: MealCount | null;
}

/** I target proposti, come sono calcolati, a quale giornata vanno e i pasti. */
export function ProposalStep({
  goal,
  activity,
  proposal,
  dayTypes,
  dayType,
  onDayType,
  meals,
}: ProposalProps) {
  const { colors } = useTheme();
  const { target } = proposal;
  const shares = calorieShares(target);
  const current = currentTargetText(dayType.target);
  const mealNames =
    meals === null
      ? ''
      : mealsFor(meals)
          .map(({ name }) => name)
          .join(', ');
  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  return (
    <>
      {dayTypes.length > 1 ? (
        <Choice
          label="Tipo di giornata per i nuovi target"
          options={dayTypes.map(({ id, name }) => ({ key: id, label: name }))}
          selected={dayType.id}
          onSelect={onDayType}
        />
      ) : null}
      <View style={card} testID="proposta">
        <View
          accessible
          accessibilityLabel={`${formatAmount(target.kcal, 'kcal')} kcal al giorno`}
          style={styles.kcal}
        >
          <TaraText variant="total">{formatAmount(target.kcal, 'kcal')}</TaraText>
          <TaraText color="textSecondary">kcal al giorno</TaraText>
        </View>
        {shares ? <CalorieShareBar shares={shares} /> : null}
        <View style={styles.columns}>
          {SUMMARY_MACROS.map(({ code, label }) => (
            <View
              key={code}
              accessible
              accessibilityLabel={`${label} ${target[code]} grammi`}
              style={styles.column}
            >
              <TaraText variant="figure">
                {target[code]}
                <TaraText variant="caption" color="textSecondary">
                  {' g'}
                </TaraText>
              </TaraText>
              <TaraText
                variant="bodyStrong"
                color={TOKENS[code]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {label}
              </TaraText>
            </View>
          ))}
        </View>
        <View style={[styles.explanation, { borderColor: colors.border }]}>
          {explainStartingTargets(goal, activity, proposal).map((line) => (
            <TaraText key={line} variant="caption" color="textSecondary">
              {line}
            </TaraText>
          ))}
        </View>
      </View>
      {current !== null ? (
        <TaraText variant="caption" color="textSecondary" testID="target-di-adesso">
          {current} I nuovi target valgono da oggi.
        </TaraText>
      ) : null}
      <TaraText variant="caption" color="textSecondary">
        In caso di gravidanza, allattamento o malattia, consulta un medico.
      </TaraText>
      {meals !== null ? (
        <View
          accessible
          accessibilityLabel={`${meals} pasti: ${mealNames}`}
          style={[card, styles.meals]}
        >
          <TaraText variant="bodyStrong">{meals} pasti</TaraText>
          <TaraText color="textSecondary">{mealNames}</TaraText>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.s },
  option: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
  },
  // Il bordo più spesso entra nel margine: il testo non si sposta.
  selected: { borderWidth: 2, paddingHorizontal: space.l - 1, paddingVertical: space.m - 1 },
  optionText: { flex: 1, gap: space.xs },
  // Con poco spazio o il testo grande i campi vanno a capo invece di tagliare i numeri.
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.m },
  cell: { flexGrow: 1, flexShrink: 1 },
  card: { borderRadius: radius.panel, borderWidth: 1, padding: space.l, gap: space.m },
  meals: { gap: space.xs },
  kcal: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.s },
  columns: { flexDirection: 'row', gap: space.m },
  column: { flex: 1, minWidth: 0 },
  explanation: { borderTopWidth: 1, paddingTop: space.m, gap: space.s },
});
