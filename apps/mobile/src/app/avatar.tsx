import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { BackHeader } from '@/components/ui/BackHeader';
import { Icon } from '@/components/ui/Icon';
import { KeyboardScreen } from '@/components/ui/KeyboardScreen';
import { PressableScale } from '@/components/ui/PressableScale';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import {
  AVATAR_COLOR_NAMES,
  type AvatarColorId,
  type AvatarId,
  AVATARS,
  avatarName,
} from '@/domain/appearance';
import { MAX_NAME } from '@/domain/profile';
import { useAppearance } from '@/providers/AppearanceProvider';
import { avatarSize, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

// Anello di 2 e 4 di aria attorno all'avatar: quattro per riga anche a 320 dp.
const RING = 2;
const OPTION = avatarSize.option + 2 * (RING + space.xs);
const BADGE = 20;

const SUBJECTS: readonly { key: AvatarId | null; id: string }[] = [
  { key: null, id: 'iniziali' },
  ...AVATARS.map(({ key }) => ({ key, id: key })),
];

/**
 * "Avatar e nome" (RF-161): il nome, i dodici soggetti o le iniziali, e il fondo. Ogni scelta si
 * salva subito e si vede grande in alto.
 */
export default function AvatarScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { appearance, name, change, rename, saveName } = useAppearance();
  const { avatar, avatar_color: color } = appearance;
  // Ciò che si sta scrivendo, spazi compresi; null con il campo non in uso, che allora mostra il
  // nome salvato, anche se arriva da un altro telefono.
  const [text, setText] = useState<string | null>(null);
  // Uscendo dalla schermata il nome si salva subito, senza aspettare.
  useFocusEffect(useCallback(() => saveName, [saveName]));
  const colorName = AVATAR_COLOR_NAMES.find(({ key }) => key === color)?.label;

  return (
    <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <BackHeader title="Avatar e nome" testID="avatar-indietro" />
      <KeyboardScreen>
        <ScrollView
          testID="avatar"
          style={styles.fill}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: space.xxxl + insets.bottom }]}
        >
          <View style={styles.preview}>
            <Avatar avatar={avatar} color={color} name={name} size={avatarSize.preview} />
          </View>
          <TextField
            label="Nome (facoltativo)"
            testID="campo-nome"
            value={text ?? name ?? ''}
            onFocus={() => setText(name ?? '')}
            onChangeText={(next) => {
              setText(next);
              rename(next);
            }}
            onBlur={() => {
              saveName();
              setText(null);
            }}
            maxLength={MAX_NAME}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
          />
          <Choices label="Avatar" current={avatarName(avatar)} testID="avatar-scelto">
            {SUBJECTS.map(({ key, id }) => (
              <Option
                key={id}
                testID={`avatar-${id}`}
                label={avatarName(key)}
                selected={key === avatar}
                onPress={() => change({ avatar: key })}
                avatar={key}
                color={color}
                name={name}
              />
            ))}
          </Choices>
          <Choices label="Sfondo" current={colorName ?? ''} testID="fondo-scelto">
            {AVATAR_COLOR_NAMES.map(({ key, label }) => (
              <Option
                key={key}
                testID={`fondo-${key}`}
                label={label}
                selected={key === color}
                onPress={() => change({ avatar_color: key })}
                avatar={avatar}
                color={key}
                name={name}
              />
            ))}
          </Choices>
          <TaraText variant="caption" color="textSecondary">
            Nome e avatar sono visibili solo nell’app e non compaiono mai nell’immagine della giornata condivisa.
          </TaraText>
        </ScrollView>
      </KeyboardScreen>
    </View>
  );
}

/** Un gruppo di opzioni con la scelta scritta accanto al titolo. */
function Choices({
  label,
  current,
  testID,
  children,
}: {
  label: string;
  current: string;
  testID: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.group}>
      <View style={styles.heading}>
        <TaraText variant="section" accessibilityRole="header">
          {label}
        </TaraText>
        <TaraText testID={testID} variant="caption" color="textSecondary">
          {current}
        </TaraText>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.options}>
        {children}
      </View>
    </View>
  );
}

interface OptionProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  avatar: AvatarId | null;
  color: AvatarColorId;
  name: string | null;
}

/** Un avatar da scegliere: la scelta si riconosce dall'anello e dalla spunta. */
function Option({ label, selected, onPress, testID, ...avatar }: OptionProps) {
  const { colors } = useTheme();
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={[styles.option, { borderColor: selected ? colors.text : 'transparent' }]}
    >
      <Avatar {...avatar} size={avatarSize.option} />
      {selected ? (
        <View
          style={[styles.badge, { backgroundColor: colors.text, borderColor: colors.background }]}
        >
          <Icon name="check" color="background" size={BADGE - 2 * RING - 2} />
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.xl },
  preview: { alignItems: 'center' },
  group: { gap: space.s },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  option: {
    width: OPTION,
    height: OPTION,
    borderRadius: OPTION / 2,
    borderWidth: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    right: -RING,
    bottom: -RING,
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    borderWidth: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
