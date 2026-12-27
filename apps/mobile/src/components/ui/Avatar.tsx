import { StyleSheet, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';

import { type AvatarColorId, type AvatarId, initials } from '@/domain/appearance';
import { useAppearance } from '@/providers/AppearanceProvider';
import { AVATAR_COLORS, AVATAR_DRAWINGS, AVATAR_GRID, AVATAR_INK } from '@/theme/avatars';
import { textStyles } from '@/theme/typography';

import { Icon } from './Icon';
import { TaraText } from './TaraText';

const CENTER = AVATAR_GRID / 2;

interface Props {
  /** Il soggetto; null: le iniziali del nome, o la sagoma del profilo senza un nome. */
  avatar: AvatarId | null;
  color: AvatarColorId;
  name: string | null;
  size: number;
}

/**
 * Avatar (RF-161; docs/design.md, "Avatar"): un disco di colore spento con il soggetto, o le
 * iniziali. Decorativo: chi lo usa dà il nome al pulsante. Le lettere non crescono con il testo
 * del telefono, perché il disco non cresce.
 */
export function Avatar({ avatar, color, name, size }: Props) {
  const { fill, shade } = AVATAR_COLORS[color];
  const letters = avatar === null ? initials(name) : null;
  const drawing = avatar === null ? null : AVATAR_DRAWINGS[avatar];
  const tones = { main: AVATAR_INK, shade, cut: fill };
  // Due lettere larghe ("MW") nel carattere largo uscirebbero dal disco da 28.
  const pair = letters !== null && letters.length > 1;
  const { fontFamily } = pair ? textStyles.section : textStyles.figure;
  const fontSize = Math.max(textStyles.minimum.fontSize, Math.round(size * (pair ? 0.4 : 0.42)));
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.disc,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: fill },
      ]}
    >
      {drawing ? (
        <Svg width={size} height={size} viewBox={`0 0 ${AVATAR_GRID} ${AVATAR_GRID}`}>
          <G transform={`rotate(${drawing.rotate ?? 0} ${CENTER} ${CENTER})`}>
            {drawing.shapes.map((shape, index) => (
              <Path key={index} d={shape.d} fill={tones[shape.tone]} />
            ))}
          </G>
        </Svg>
      ) : letters !== null ? (
        <TaraText
          allowFontScaling={false}
          numberOfLines={1}
          style={{
            fontFamily,
            fontSize,
            lineHeight: Math.round(fontSize * 1.3),
            color: AVATAR_INK,
          }}
        >
          {letters}
        </TaraText>
      ) : (
        <Icon name="profile" color="avatarInk" size={Math.round(size * 0.58)} />
      )}
    </View>
  );
}

/** L'avatar scelto, nell'intestazione di Oggi; senza scelta né nome, l'icona del Profilo. */
export function ProfileAvatar({ size }: { size: number }) {
  const { appearance, name } = useAppearance();
  if (appearance.avatar === null && initials(name) === null) {
    return <Icon name="profile" color="text" />;
  }
  return (
    <Avatar avatar={appearance.avatar} color={appearance.avatar_color} name={name} size={size} />
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
