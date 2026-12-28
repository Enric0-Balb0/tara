import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { pressTimeKey, shownTime, startTimeInput, timeFromInput } from '@/domain/timeEntry';
import { space, touch } from '@/theme/layout';

import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Keypad } from '../ui/Keypad';
import { PressableScale } from '../ui/PressableScale';
import { Segmented } from '../ui/Segmented';
import { TaraText } from '../ui/TaraText';

interface Props {
  title: string;
  /** Sotto l'orario: dove altro vale. */
  note: string;
  /** Un orario, o due (inizio e fine) tra cui si passa con il selettore. */
  fields: readonly { label: string; start: string | null }[];
  onSave: (times: string[]) => void;
  /** «Rimuovi l'orario»; senza, il pulsante non c'è. */
  onRemove?: () => void;
  onClose: () => void;
}

/** Il foglio di un orario (RF-150): lo stesso tastierino di grammi e peso. */
export function TimeSheet({ title, note, fields, onSave, onRemove, onClose }: Props) {
  const [inputs, setInputs] = useState(() => fields.map(({ start }) => startTimeInput(start)));
  const [current, setCurrent] = useState(0);
  const input = inputs[current]!;
  const times = inputs.map(timeFromInput);
  const ready = times.every((time) => time !== null);
  const shown = shownTime(input);
  return (
    <BottomSheet
      testID="foglio-orario"
      onClose={onClose}
      header={
        <View style={styles.header}>
          <TaraText variant="section" accessibilityRole="header" style={styles.title}>
            {title}
          </TaraText>
          <PressableScale onPress={onClose} accessibilityLabel="Chiudi" style={styles.close}>
            <Icon name="close" color="textSecondary" />
          </PressableScale>
        </View>
      }
    >
      {fields.length > 1 ? (
        <Segmented
          label={title}
          options={fields.map(({ label }, index) => ({ key: String(index), label }))}
          selectedKey={String(current)}
          onSelect={(key) => setCurrent(Number(key))}
          testID="orario"
        />
      ) : null}
      <View style={styles.readout}>
        <TaraText
          testID="orario-inserito"
          variant="readout"
          accessibilityLabel={
            input.digits === '' ? 'Nessun orario inserito' : shown.replaceAll('-', '')
          }
          accessibilityLiveRegion="polite"
          adjustsFontSizeToFit
          numberOfLines={1}
          maxFontSizeMultiplier={1}
        >
          {shown}
        </TaraText>
        <TaraText variant="caption" color="textSecondary" style={styles.note}>
          {note}
        </TaraText>
      </View>
      <Keypad
        time
        onKey={(key) =>
          setInputs((all) =>
            all.map((one, index) => (index === current ? pressTimeKey(one, key) : one)),
          )
        }
      />
      <Button
        testID="salva-orario"
        label={ready ? `Salva ${times.join('–')}` : 'Salva'}
        disabled={!ready}
        onPress={() => {
          if (ready) onSave(times.filter((time) => time !== null));
        }}
      />
      {onRemove ? (
        <Button
          kind="quiet"
          testID="rimuovi-orario"
          label="Rimuovi l’orario"
          onPress={onRemove}
        />
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { flex: 1, minWidth: 0 },
  close: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
  readout: { alignItems: 'center', gap: space.xs },
  note: { textAlign: 'center' },
});
