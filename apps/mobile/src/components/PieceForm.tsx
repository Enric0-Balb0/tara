import { type ComponentRef, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  type TextInput,
  View,
} from 'react-native';

import type { BaseUnit } from '@/domain/food';
import {
  MAX_PIECE_GRAMS,
  type PieceWeight,
  pieceWeightField,
  readPieceForm,
  suggestedPieceName,
} from '@/domain/pieces';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { Button } from './Button';
import { TaraText } from './TaraText';
import { TextField } from './TextField';

interface Props {
  foodName: string;
  unit: BaseUnit;
  /** Il peso da cambiare; null la prima volta. */
  weight: PieceWeight | null;
  /** Se non è cambiato niente riceve proprio `weight`. */
  onSave: (weight: PieceWeight) => void;
  onClose: () => void;
}

/**
 * Quanto pesa un pezzo (RF-41): la prima volta che si sceglie "Pezzi", e con "cambia". In un
 * Modal suo, sopra il foglio, perché la tastiera del telefono non copra i campi.
 */
export function PieceForm({ foodName, unit, weight, onSave, onClose }: Props) {
  const { colors } = useTheme();
  const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [weightText, setWeightText] = useState(() => pieceWeightField(weight));
  const [nameText, setNameText] = useState(
    () => (weight ? weight.name : suggestedPieceName(foodName)) ?? '',
  );
  const [tried, setTried] = useState(false);
  const read = readPieceForm(weightText, nameText, weight);
  const invalid = tried && read === null;

  function save() {
    if (read === null) setTried(true);
    else onSave(read);
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.dialog}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          ]}
        >
          <View style={styles.heading}>
            <TaraText variant="section" accessibilityRole="header">
              Quanto pesa un pezzo?
            </TaraText>
            <TaraText variant="caption" color="textSecondary" numberOfLines={2}>
              {foodName}
            </TaraText>
          </View>
          <View style={styles.field}>
            <TextField
              label={`Peso di un pezzo (${unit})`}
              value={weightText}
              onChangeText={setWeightText}
              keyboardType="decimal-pad"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => nameInput.current?.focus()}
              invalid={invalid}
              autoFocus
              selectTextOnFocus
              testID="campo-peso-pezzo"
            />
            {invalid ? (
              <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
                Scrivi un numero maggiore di zero, al massimo {MAX_PIECE_GRAMS}.
              </TaraText>
            ) : null}
          </View>
          <TextField
            ref={nameInput}
            label="Nome al singolare, se vuoi"
            value={nameText}
            onChangeText={setNameText}
            placeholder="pezzo"
            autoCapitalize="none"
            returnKeyType="done"
            onSubmitEditing={save}
            testID="campo-nome-pezzo"
          />
          <Button
            label="Salva"
            accessibilityLabel="Salva il peso del pezzo"
            onPress={save}
            testID="salva-pezzo"
          />
          <Button label="Annulla" kind="quiet" onPress={onClose} testID="annulla-pezzo" />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dialog: { flex: 1, justifyContent: 'center', padding: space.l },
  card: { borderRadius: radius.field, borderWidth: 1, padding: space.l, gap: space.m },
  heading: { gap: space.xs },
  field: { gap: space.xs },
});
