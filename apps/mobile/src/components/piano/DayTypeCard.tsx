import { StyleSheet, useWindowDimensions, View } from 'react-native';

import {
  dayTypeForm,
  type DayTypeDraft,
  type DayTypeField,
  type DayTypeValues,
  readDayTypeForm,
} from '@/domain/dayTypeForm';
import { calorieShares } from '@/domain/nutrition';
import { macroBalance, macroBalanceText } from '@/domain/targets';
import { radius, space, targetFieldWidth, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { CalorieShareBar } from '../ui/CalorieShareBar';
import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';
import { TextField } from '../ui/TextField';
import { UnitField } from '../ui/UnitField';

interface FieldSpec {
  field: Exclude<DayTypeField, 'name'>;
  label: string;
  unit: string;
  spokenUnit: string;
  testID: string;
}

const ROWS: readonly (readonly FieldSpec[])[] = [
  [
    { field: 'kcal', label: 'Calorie', unit: 'kcal', spokenUnit: 'in kcal', testID: 'kcal' },
    { field: 'water', label: 'Acqua', unit: 'l', spokenUnit: 'in litri', testID: 'acqua' },
  ],
  [
    {
      field: 'protein_g',
      label: 'Proteine',
      unit: 'g',
      spokenUnit: 'in grammi',
      testID: 'protein_g',
    },
    {
      field: 'carbs_g',
      label: 'Carboidrati',
      unit: 'g',
      spokenUnit: 'in grammi',
      testID: 'carbs_g',
    },
    { field: 'fat_g', label: 'Grassi', unit: 'g', spokenUnit: 'in grammi', testID: 'fat_g' },
  ],
];

interface Props {
  /** Prefisso dei testID dei campi (es. "tipo-0" dà "tipo-0-kcal"), per i flussi Maestro. */
  testID: string;
  saved: DayTypeValues;
  /** Ciò che si è scritto e non ancora salvato: lo tiene la schermata, che può rileggere. */
  draft: DayTypeDraft;
  onDraft: (change: DayTypeDraft) => void;
  saving: boolean;
  /** I valori scritti, e quelli salvati che la scheda mostrava: si scrive solo la differenza. */
  onSave: (values: DayTypeValues, shown: DayTypeValues) => void;
  /** Con più tipi di giornata: il nome si cambia qui e il tipo si elimina. */
  onDelete?: () => void;
}

/**
 * Un tipo di giornata nel Piano (RF-50, RF-61): calorie, acqua e macro in una scheda sola, da
 * dove vengono le calorie e se i macro tornano con loro. Un campo vuoto è un target non
 * impostato. Il nome compare solo quando i tipi sono più di uno.
 */
export function DayTypeCard({ testID, saved, draft, onDraft, saving, onSave, onDelete }: Props) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const minWidth = targetFieldWidth(fontScale);
  const form = dayTypeForm(saved, draft, onDelete !== undefined);
  const { values, invalid, error, changed } = readDayTypeForm(form, saved);
  const shares = calorieShares(values.target);
  const balance = macroBalance(values.target);

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {onDelete ? (
        <TextField
          label="Nome del tipo di giornata"
          testID={`${testID}-nome`}
          value={form.name}
          onChangeText={(name) => onDraft({ name })}
          invalid={invalid.has('name')}
          variant="bodyStrong"
          maxLength={30}
        />
      ) : null}
      {ROWS.map((row) => (
        <View key={row[0]!.field} style={styles.row}>
          {row.map((spec) => (
            <View key={spec.field} style={[styles.cell, { flexBasis: minWidth }]}>
              <UnitField
                label={spec.label}
                unit={spec.unit}
                spokenUnit={spec.spokenUnit}
                testID={`${testID}-${spec.testID}`}
                value={form[spec.field]}
                onChangeText={(text) => onDraft({ [spec.field]: text })}
                invalid={invalid.has(spec.field)}
              />
            </View>
          ))}
        </View>
      ))}
      {shares ? <CalorieShareBar shares={shares} thin /> : null}
      {error !== null ? (
        <TaraText variant="caption" color="error">
          {error}
        </TaraText>
      ) : balance !== null ? (
        <View style={styles.balance}>
          {balance.ok ? <Icon name="check" color="textSecondary" size={18} /> : null}
          <TaraText variant="caption" color="textSecondary" style={styles.balanceText}>
            {macroBalanceText(balance)}
          </TaraText>
        </View>
      ) : null}
      <View style={styles.actions}>
        {onDelete ? (
          <PressableScale
            onPress={onDelete}
            accessibilityLabel={`Elimina ${saved.name}`}
            style={[styles.button, { borderColor: colors.error, borderWidth: 1 }]}
          >
            <TaraText variant="bodyStrong" color="error">
              Elimina
            </TaraText>
          </PressableScale>
        ) : null}
        <PressableScale
          onPress={() => onSave(values, saved)}
          disabled={!changed || error !== null || saving}
          accessibilityLabel={`Salva ${form.name.trim() || saved.name}`}
          style={[styles.button, { backgroundColor: colors.action }]}
        >
          <TaraText variant="bodyStrong" color="background">
            Salva
          </TaraText>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.panel,
    borderWidth: 1,
    padding: space.l,
    gap: space.m,
  },
  // Con poco spazio o il testo grande i campi vanno a capo invece di tagliare i numeri.
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.m },
  cell: { flexGrow: 1, flexShrink: 1 },
  balance: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  balanceText: { flexShrink: 1 },
  actions: { flexDirection: 'row', gap: space.s },
  button: {
    flex: 1,
    minHeight: touch.min,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
