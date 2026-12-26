import { Link } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { avatarSize, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { ProfileAvatar } from './Avatar';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

interface Props {
  /** Il titolo grande della schermata: "Oggi", "Piano". */
  title: string;
  /** Sotto il titolo, in secondario: la data in Oggi. */
  subtitle?: string;
  /** A destra del titolo, prima del Profilo che c'è sempre: pulsanti da 44 (frecce dei giorni). */
  actions?: ReactNode;
  /** Accanto al sottotitolo: "Torna a oggi" quando in Oggi si guarda un altro giorno. */
  note?: ReactNode;
  /** A destra del sottotitolo: il selettore del tipo di giornata in Oggi. */
  aside?: ReactNode;
  /** Il contenuto sotto è scorso: una linea sottile separa l'intestazione da ciò che passa sotto. */
  scrolled?: boolean;
  /**
   * Titolo e sottotitolo si toccano insieme (in Oggi aprono il calendario): una freccia accanto
   * al sottotitolo lo dice, e il lettore dello schermo li legge come un pulsante solo.
   */
  onPressTitle?: { hint: string; expanded: boolean; onPress: () => void; testID: string };
}

/**
 * Intestazione delle quattro tab (docs/design.md, "Schermate"), al posto di quella nativa:
 * titolo grande a sinistra, azioni a destra, e sotto il sottotitolo con un eventuale
 * selettore, allineati in basso. Resta ferma sopra il contenuto che scorre, con una linea
 * sottile sotto quando il contenuto è scorso, e tiene conto della barra di stato.
 */
export function ScreenHeader({
  title,
  subtitle,
  actions,
  note,
  aside,
  scrolled = false,
  onPressTitle,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const titleText = (
    <TaraText
      variant="title"
      accessibilityRole={onPressTitle ? undefined : 'header'}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      style={onPressTitle ? undefined : styles.title}
    >
      {title}
    </TaraText>
  );
  const subtitleText =
    subtitle === undefined ? null : (
      <TaraText color="textSecondary" numberOfLines={1} style={styles.subtitle}>
        {subtitle}
      </TaraText>
    );
  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: insets.top + space.s,
          backgroundColor: colors.background,
          // La linea c'è sempre, trasparente finché non serve: niente salto di 1 px.
          borderColor: scrolled ? colors.border : 'transparent',
        },
      ]}
    >
      <View style={styles.titleRow}>
        {onPressTitle ? (
          <PressableScale
            testID={onPressTitle.testID}
            onPress={onPressTitle.onPress}
            accessibilityLabel={subtitle === undefined ? title : `${title}, ${subtitle}`}
            accessibilityHint={onPressTitle.hint}
            accessibilityState={{ expanded: onPressTitle.expanded }}
            style={styles.titleButton}
          >
            {titleText}
          </PressableScale>
        ) : (
          titleText
        )}
        <View style={styles.actions}>
          {actions}
          <Link href="/profilo" asChild>
            <PressableScale accessibilityLabel="Profilo" style={styles.profile}>
              <ProfileAvatar size={avatarSize.header} />
            </PressableScale>
          </Link>
        </View>
      </View>
      {subtitle !== undefined || aside ? (
        <View style={styles.subtitleRow}>
          {onPressTitle && subtitleText !== null ? (
            // Stesso tocco del titolo: il lettore dello schermo lo trova già lì sopra.
            <PressableScale
              onPress={onPressTitle.onPress}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              hitSlop={{ bottom: space.s }}
              style={styles.subtitleButton}
            >
              {subtitleText}
              <Icon
                name={onPressTitle.expanded ? 'chevronUp' : 'chevronDown'}
                color="textSecondary"
                size={18}
              />
            </PressableScale>
          ) : (
            subtitleText
          )}
          {note}
          {aside ? <View style={styles.aside}>{aside}</View> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: space.l,
    paddingBottom: space.s,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1 },
  titleButton: { flex: 1, minWidth: 0, minHeight: touch.min, justifyContent: 'center' },
  // Le icone hanno margini propri dentro i 44: l'ultima si allinea al bordo del contenuto.
  actions: { flexDirection: 'row', alignItems: 'center', marginRight: -space.s },
  profile: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    // La data sta in basso, sulla stessa linea delle pillole, come nella tavola.
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    columnGap: space.m,
    rowGap: space.xs,
  },
  subtitle: { flexShrink: 1 },
  subtitleButton: {
    flexShrink: 1,
    // Bassa, ma attaccata ai 44 del titolo, che fanno la stessa cosa.
    minHeight: space.xxl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  aside: { marginLeft: 'auto', maxWidth: '100%' },
});
