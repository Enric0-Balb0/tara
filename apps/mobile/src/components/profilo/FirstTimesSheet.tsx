import { StyleSheet, View } from 'react-native';

import type { ReminderSlot } from '@/domain/remindersPage';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

interface Props {
  slots: readonly ReminderSlot[];
  busy: boolean;
  onPick: (slot: ReminderSlot) => void;
  onStart: () => void;
  onClose: () => void;
}

/** Prima di accendere i promemoria: gli orari dei soli momenti in uso, poi la domanda di Android. */
export function FirstTimesSheet({ slots, busy, onPick, onStart, onClose }: Props) {
  const { colors } = useTheme();
  return (
    <BottomSheet
      testID="orari-promemoria"
      onClose={onClose}
      header={
        <View style={styles.header}>
          <TaraText variant="section" accessibilityRole="header">
            Orari dei promemoria
          </TaraText>
          <PressableScale onPress={onClose} accessibilityLabel="Chiudi" style={styles.close}>
            <Icon name="close" color="textSecondary" />
          </PressableScale>
        </View>
      }
    >
      <TaraText variant="caption" color="textSecondary">
        {slots.length === 0
          ? 'Nessun integratore in uso: i promemoria iniziano quando ne aggiungi uno.'
          : 'Un promemoria per ogni momento. Senza orario non arriva.'}
      </TaraText>
      <View>
        {slots.map((slot) => {
          const note = slot.source ?? slot.detail;
          return (
            <PressableScale
              key={slot.key}
              testID={`orario-di-${slot.name}`}
              onPress={() => onPick(slot)}
              accessibilityLabel={`${slot.name}, ${note}, ${slot.time ?? 'nessun orario'}`}
              accessibilityHint="Modifica l’orario"
              style={[styles.row, { borderColor: colors.border }]}
            >
              <View style={styles.text}>
                <TaraText>{slot.name}</TaraText>
                <TaraText variant="caption" color="textSecondary">
                  {note}
                </TaraText>
              </View>
              <View
                style={[
                  styles.time,
                  slot.time === null
                    ? { borderColor: colors.textSecondary }
                    : { borderColor: colors.raised, backgroundColor: colors.raised },
                ]}
              >
                <TaraText variant={slot.time === null ? 'bodyStrong' : 'figure'}>
                  {slot.time ?? 'Scegli'}
                </TaraText>
              </View>
            </PressableScale>
          );
        })}
      </View>
      <Button
        testID="attiva-promemoria"
        label="Attiva i promemoria"
        onPress={onStart}
        loading={busy}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
  row: {
    minHeight: touch.primary + space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.xs,
  },
  text: { flex: 1, minWidth: 0 },
  time: {
    minWidth: 92,
    minHeight: touch.min,
    borderRadius: radius.field,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.m,
  },
});
