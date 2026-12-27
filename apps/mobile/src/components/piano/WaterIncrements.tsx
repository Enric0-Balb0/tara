import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatTargetInput } from '@/domain/targets';
import { MAX_INCREMENT, MAX_INCREMENTS, MIN_INCREMENT, parseIncrements } from '@/domain/water';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';
import { TextField } from '../ui/TextField';

interface Props {
  /** Prefisso dei testID dei campi (es. "incrementi" dà "incrementi-0"), per i flussi Maestro. */
  testID: string;
  increments: readonly number[];
  onSave: (values: number[]) => Promise<void>;
}

/**
 * Gli incrementi dei pulsanti dell'acqua in Oggi (RF-60): fino a tre valori in ml. Un campo
 * vuoto si salta; ne serve almeno uno. Si cambiano di rado: in fondo al Piano c'è solo una riga
 * con i valori, che si apre con un tocco; dopo il salvataggio chi la usa la rimonta, chiusa.
 */
export function WaterIncrements({ testID, increments, onSave }: Props) {
  const { colors } = useTheme();
  const [texts, setTexts] = useState<string[]>(() =>
    Array.from({ length: MAX_INCREMENTS }, (_, i) => formatTargetInput(increments[i] ?? null)),
  );
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const parsed = parseIncrements(texts);
  const changed = parsed === undefined || parsed.join(',') !== increments.join(',');

  async function save() {
    if (parsed === undefined) return;
    setSaving(true);
    try {
      await onSave(parsed);
    } finally {
      setSaving(false);
    }
  }

  const values = increments.map((value) => `+${value}`).join(' · ');
  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <PressableScale
        testID={`${testID}-apri`}
        onPress={() => setOpen((current) => !current)}
        accessibilityLabel={`Pulsanti dell’acqua: ${increments.join(', ')} millilitri`}
        accessibilityState={{ expanded: open }}
        style={styles.header}
      >
        <TaraText numberOfLines={1} style={styles.title}>
          Pulsanti dell’acqua
        </TaraText>
        <TaraText color="textSecondary">{values} ml</TaraText>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} color="textSecondary" size={20} />
      </PressableScale>
      {open ? (
        <View style={styles.body}>
          <TaraText variant="caption" color="textSecondary">
            Pulsanti in Oggi: da uno a tre valori, tra {MIN_INCREMENT} e {MAX_INCREMENT} ml.
          </TaraText>
          <View style={styles.row}>
            {texts.map((text, index) => (
              <View key={index} style={styles.cell}>
                <TextField
                  label={`Pulsante ${index + 1}`}
                  accessibilityLabel={`Pulsante ${index + 1} in millilitri`}
                  testID={`${testID}-${index}`}
                  value={text}
                  onChangeText={(next) =>
                    setTexts((current) => current.map((value, i) => (i === index ? next : value)))
                  }
                  keyboardType="number-pad"
                  invalid={text.trim() !== '' && parseIncrements([text]) === undefined}
                  placeholder="–"
                />
              </View>
            ))}
          </View>
          {parsed === undefined ? (
            <TaraText variant="caption" color="error">
              Inserisci almeno un numero intero tra {MIN_INCREMENT} e {MAX_INCREMENT}.
            </TaraText>
          ) : null}
          <PressableScale
            onPress={() => void save()}
            disabled={parsed === undefined || !changed || saving}
            accessibilityLabel="Salva i pulsanti dell’acqua"
            style={[styles.button, { backgroundColor: colors.action }]}
          >
            <TaraText variant="bodyStrong" color="background">
              Salva
            </TaraText>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  header: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  title: { flex: 1, minWidth: 0 },
  body: { gap: space.m, paddingBottom: space.l },
  row: { flexDirection: 'row', gap: space.m },
  cell: { flex: 1 },
  button: {
    minHeight: touch.min,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
