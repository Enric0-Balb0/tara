import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppearancePreview } from '@/components/AppearancePreview';
import { Avatar } from '@/components/Avatar';
import { BackHeader } from '@/components/BackHeader';
import { Icon } from '@/components/Icon';
import { PressableScale } from '@/components/PressableScale';
import { Segmented } from '@/components/Segmented';
import { SwitchCard } from '@/components/SwitchCard';
import { TaraText } from '@/components/TaraText';
import {
  type Appearance,
  avatarName,
  FOOD_COLUMNS,
  GOAL_DISPLAYS,
  isShown,
  THEMES,
  withRow,
} from '@/domain/appearance';
import { useAppearance } from '@/theme/AppearanceProvider';
import { MACRO_TOKENS } from '@/theme/colors';
import { avatarSize, radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const DOT = space.m;
// Sotto questa altezza l'anteprima ferma lascerebbe poco posto alle scelte: scorre con loro.
const PINNED_MIN_HEIGHT = 640;

const THEME_NOTES: Record<Appearance['theme'], string> = {
  system: 'Chiaro o scuro come il telefono.',
  dark: 'Sempre scuro, anche se il telefono è chiaro.',
  light: 'Sempre chiaro, anche se il telefono è scuro.',
};

const GOAL_NOTES: Record<Appearance['goals'], string> = {
  logged: 'Quanto hai registrato e il target, es. 49 / 240.',
  remaining: 'Quanto manca al target, es. 191 g rimasti. Oltre il target, di quanto: +12 g.',
};

/**
 * "Personalizza" (RF-162): avatar, tema, colori dei macro e che cosa mostra Oggi. Ogni scelta si
 * salva subito e si vede nell'anteprima in alto, fatta con i componenti veri.
 */
export default function PersonalizeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const pinned = useWindowDimensions().height >= PINNED_MIN_HEIGHT;
  const { appearance, name, change } = useAppearance();
  const rowStyle = [styles.row, { backgroundColor: colors.surface, borderColor: colors.border }];
  const avatarText = [name, avatarName(appearance.avatar)].filter(Boolean).join(' · ');
  const water = isShown(appearance.hidden, 'water');

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <BackHeader title="Personalizza" testID="personalizza-indietro" />
      {/* L'anteprima resta ferma in alto: le scelte in fondo si vedono senza tornare su. */}
      {pinned ? (
        <View style={styles.preview}>
          <AppearancePreview />
        </View>
      ) : null}
      <ScrollView
        testID="personalizza-scelte"
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingBottom: space.xxxl + insets.bottom }]}
      >
        {pinned ? null : <AppearancePreview />}
        <Group title="Aspetto">
          <PressableScale
            testID="avatar-e-nome"
            onPress={() => router.push('/avatar')}
            accessibilityLabel={`Avatar e nome: ${avatarText}`}
            style={rowStyle}
          >
            <Avatar
              avatar={appearance.avatar}
              color={appearance.avatar_color}
              name={name}
              size={avatarSize.header}
            />
            <View style={styles.rowText}>
              <TaraText>Avatar e nome</TaraText>
              <TaraText variant="caption" color="textSecondary" numberOfLines={1}>
                {avatarText}
              </TaraText>
            </View>
            <Icon name="chevronRight" color="textSecondary" />
          </PressableScale>
          <PressableScale
            testID="colori-macro"
            onPress={() => router.push('/colori')}
            accessibilityLabel="Colori dei macro"
            style={rowStyle}
          >
            <TaraText style={styles.rowLabel}>Colori dei macro</TaraText>
            <View style={styles.dots}>
              {MACRO_TOKENS.map((macro) => (
                <View key={macro} style={[styles.dot, { backgroundColor: colors[macro] }]} />
              ))}
            </View>
            <Icon name="chevronRight" color="textSecondary" />
          </PressableScale>
        </Group>

        <Group title="Tema" note={THEME_NOTES[appearance.theme]}>
          <Segmented
            label="Tema"
            options={THEMES}
            selectedKey={appearance.theme}
            onSelect={(theme) => change({ theme })}
          />
        </Group>

        <Group title="Oggi, obiettivi" note={GOAL_NOTES[appearance.goals]}>
          <Segmented
            label="Obiettivi in Oggi"
            options={GOAL_DISPLAYS}
            selectedKey={appearance.goals}
            onSelect={(goals) => change({ goals })}
          />
        </Group>

        <Group title="Oggi, righe da mostrare">
          <SwitchCard
            testID="mostra-acqua"
            title="Acqua"
            purpose="La riga dell’acqua sotto gli obiettivi, con i pulsanti per aggiungerla."
            note={water ? null : 'È solo nascosta: acqua registrata e obiettivo restano.'}
            on={water}
            onChange={(shown) => change({ hidden: withRow(appearance.hidden, 'water', shown) })}
          />
          <TaraText variant="caption" color="textSecondary">
            Kcal, proteine, carboidrati e grassi ci sono sempre.
          </TaraText>
        </Group>

        <Group
          title="Seconda colonna degli alimenti"
          note="Il valore accanto alle kcal, in Oggi e nel Piano."
        >
          <Segmented
            label="Seconda colonna degli alimenti"
            options={FOOD_COLUMNS}
            selectedKey={appearance.column}
            onSelect={(column) => change({ column })}
          />
        </Group>

        <Group title="Traguardi">
          <SwitchCard
            testID="mostra-traguardi"
            title="Mostra i traguardi"
            purpose="Quante giornate, pesate e ricette hai registrato: nel Profilo e, quando ne raggiungi uno, in Oggi."
            note={appearance.achievements ? null : 'Sono solo nascosti: i conteggi vanno avanti.'}
            on={appearance.achievements}
            onChange={(achievements) => change({ achievements })}
          />
        </Group>
      </ScrollView>
    </View>
  );
}

/** Un gruppo di scelte: il titolo, i controlli e, sotto, che cosa cambia. */
function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <TaraText variant="minimum" color="textSecondary" accessibilityRole="header">
        {title}
      </TaraText>
      {children}
      {note === undefined ? null : (
        <TaraText variant="caption" color="textSecondary">
          {note}
        </TaraText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  preview: { paddingHorizontal: space.l, paddingVertical: space.s },
  content: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.xl },
  group: { gap: space.s },
  row: {
    minHeight: touch.primary,
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  rowText: { flex: 1, minWidth: 0, gap: space.xs },
  rowLabel: { flex: 1, minWidth: 0 },
  dots: { flexDirection: 'row', gap: space.xs },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
});
