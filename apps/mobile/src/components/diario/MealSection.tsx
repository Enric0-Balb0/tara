import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { formatTotal, type Total } from '@/domain/diary';
import { columns, radius, space, touch } from '@/theme/layout';
import { durations, ROW_PRESS_DELAY_MS } from '@/theme/motion';
import { useTheme } from '@/theme/useTheme';

import { Icon } from '../ui/Icon';
import { MealLegend, MealTotals } from './MealColumns';
import { type PlannedItem, PlannedLine, PlannedRow } from './PlannedRow';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';
import { useEntryLayout } from '../ui/useEntryLayout';

// Azioni secondarie del pasto: icona piccola accanto al testo normale, tocco sempre da 44.
const ACTION_ICON = 18;

interface Props {
  name: string;
  kcal: Total;
  /** Il totale del macro della seconda colonna (`useFoodColumn`). */
  macro: Total;
  /** Le voci registrate con la loro chiave (l'id) e, sotto quella aperta, il suo menù. */
  entries: readonly { key: string; row: ReactNode; menu?: ReactNode }[];
  /** Le voci previste dal piano non ancora confermate (RF-130). */
  planned?: readonly PlannedItem[];
  /** "2 di 3": le voci del piano confermate; null senza piano per il pasto. */
  progress?: string | null;
  /** Conferma tutte le voci previste del pasto con i grammi del piano. */
  onConfirmAll?: () => void;
  /** Pasto completo come da piano: si mostra in una riga, che si riapre con un tocco. */
  collapsed?: boolean;
  onToggle?: () => void;
  /** Senza, niente "Aggiungi": un pasto archiviato si modifica ma non si riempie (RF-40). */
  onAdd?: () => void;
  /** Il menù di "Aggiungi", in fondo al pasto: chiuso o aperto; senza, si apre la ricerca. */
  addMenu?: 'closed' | 'open';
  /** `<AddMenu>`, quando è aperto. */
  menu?: ReactNode;
  /** Con un menù tenuto fermo il pasto cambia misura di colpo (`useRowMenu`). */
  still?: boolean;
  /** Dietro a tutto il pasto: `<DropTarget>`, che lo evidenzia sotto una voce trascinata. */
  backdrop?: ReactNode;
  /** Copia il pasto da un altro giorno (RF-44), es. "Copia da ieri"; senza, niente pulsante. */
  copy?: { label: string; onPress: () => void };
  /** Salva le voci del pasto come pasto salvato (RF-30); senza, niente pulsante. */
  onSave?: () => void;
}

/**
 * Un pasto (docs/design.md, "Intestazione del pasto"): nome e avanzamento sul piano con la
 * legenda delle colonne a destra, le voci in griglia con separatori sottili, le voci previste
 * tratteggiate, con due o più voci la riga "Totale" nelle colonne di kcal e macro, e in
 * fondo le azioni con "Aggiungi" sempre a destra. Un pasto vuoto sta in una riga (con il testo
 * grande le azioni vanno sotto, il nome resta intero); uno tutto da piano in un contenitore
 * tratteggiato con "Conferma tutto"; uno completo come da piano si chiude in una riga. Quando una
 * voce entra o esce, totale e azioni si spostano insieme alle righe.
 */
export function MealSection({
  name,
  kcal,
  macro,
  entries,
  planned = [],
  progress = null,
  onConfirmAll,
  collapsed = false,
  onToggle,
  onAdd,
  addMenu,
  menu,
  still = false,
  backdrop,
  copy,
  onSave,
}: Props) {
  const { colors } = useTheme();
  const layout = useEntryLayout(still);

  if (collapsed) {
    return (
      <Animated.View layout={layout}>
        {backdrop}
        <PressableScale
          onPress={onToggle}
          unstable_pressDelay={ROW_PRESS_DELAY_MS}
          accessibilityLabel={`${name}, ${progress ?? ''}, ${formatTotal(kcal, 'kcal')} kcal`}
          accessibilityHint="Mostra gli alimenti del pasto"
          style={[
            styles.collapsed,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Icon name="check" color="text" size={20} />
          <TaraText variant="section" numberOfLines={1} style={styles.name}>
            {name}{' '}
            <TaraText variant="caption" color="textSecondary">
              {progress}
            </TaraText>
          </TaraText>
          <TaraText color="textSecondary">
            <TaraText variant="number">{formatTotal(kcal, 'kcal')}</TaraText> kcal
          </TaraText>
        </PressableScale>
      </Animated.View>
    );
  }

  const renderTitle = (style: typeof styles.name | typeof styles.emptyName) => (
    <TaraText variant="section" accessibilityRole="header" numberOfLines={1} style={style}>
      {name}
      {progress ? (
        <TaraText variant="caption" color="textSecondary">
          {' '}
          {progress}
        </TaraText>
      ) : null}
    </TaraText>
  );
  const title = renderTitle(styles.name);
  const isOpen = addMenu === 'open';
  const addButton = onAdd ? (
    <PressableScale
      onPress={onAdd}
      accessibilityLabel={isOpen ? `Chiudi il menù di ${name}` : `Aggiungi a ${name}`}
      accessibilityState={addMenu ? { expanded: isOpen } : undefined}
      accessibilityHint={addMenu === 'closed' ? 'Mostra le azioni' : undefined}
      style={styles.action}
    >
      <Icon
        name={isOpen ? 'close' : 'plus'}
        color={isOpen ? 'text' : 'textSecondary'}
        size={ACTION_ICON}
      />
      <TaraText
        variant={isOpen ? 'bodyStrong' : 'body'}
        color={isOpen ? 'text' : 'textSecondary'}
      >
        {isOpen ? 'Chiudi' : 'Aggiungi'}
      </TaraText>
    </PressableScale>
  ) : null;
  const copyButton = copy ? (
    <PressableScale
      onPress={copy.onPress}
      accessibilityLabel={`${copy.label}: ${name}`}
      style={styles.action}
    >
      <TaraText color="textSecondary">{copy.label}</TaraText>
    </PressableScale>
  ) : null;

  // Un pasto senza voci né previste: nome e azioni nella stessa riga; se il nome non ci sta,
  // le azioni vanno a capo a destra invece di tagliarlo.
  if (entries.length === 0 && planned.length === 0) {
    return (
      <Animated.View layout={layout}>
        {backdrop}
        <View style={styles.emptyRow}>
          {renderTitle(styles.emptyName)}
          <View style={styles.emptyActions}>
            {copyButton}
            {addButton}
          </View>
        </View>
        {/* Fuori dal contenuto, qui e sotto: resta montato quando arriva la prima voce. */}
        {menu}
      </Animated.View>
    );
  }

  const allPlanned = entries.length === 0 && planned.length > 1 && onConfirmAll !== undefined;
  const legend = entries.length > 0 || allPlanned ? <MealLegend /> : null;
  const confirmAll =
    planned.length > 1 && onConfirmAll ? (
      <Animated.View
        entering={FadeIn.duration(durations.entry)}
        exiting={FadeOut.duration(durations.quick)}
        layout={layout}
      >
        <PressableScale
          onPress={onConfirmAll}
          accessibilityLabel={`Conferma tutto: ${name}`}
          style={[styles.confirmAll, { backgroundColor: colors.raised }]}
        >
          <TaraText variant="bodyStrong">Conferma tutto</TaraText>
        </PressableScale>
      </Animated.View>
    ) : null;

  return (
    <Animated.View layout={layout}>
      {backdrop}
      <>
        {/* Si tocca solo un pasto completo, per richiuderlo; altrimenti è un'intestazione. */}
        {onToggle ? (
          <PressableScale
            onPress={onToggle}
            unstable_pressDelay={ROW_PRESS_DELAY_MS}
            accessibilityHint="Nasconde gli alimenti del pasto"
            style={styles.header}
          >
            {title}
            {legend}
          </PressableScale>
        ) : (
          <View style={styles.header}>
            {title}
            {legend}
          </View>
        )}

        {entries.map(({ key, row, menu: entryMenu }) => (
          <Fragment key={key}>
            <Animated.View
              entering={FadeIn.duration(durations.entry)}
              exiting={FadeOut.duration(durations.quick)}
              layout={layout}
              style={[styles.divider, { borderColor: colors.border }]}
            >
              {row}
            </Animated.View>
            {entryMenu}
          </Fragment>
        ))}

        {/* Con una voce sola il totale ripeterebbe la riga: compare da due voci in su,
            subito sotto le voci che somma (le previste non contano). */}
        {entries.length > 1 ? (
          <Animated.View
            entering={FadeIn.duration(durations.entry)}
            exiting={FadeOut.duration(durations.quick)}
            layout={layout}
          >
            <MealTotals name={name} kcal={kcal} macro={macro} />
          </Animated.View>
        ) : null}

        {allPlanned ? (
          <Animated.View
            layout={layout}
            style={[styles.plannedBox, { borderColor: colors.borderStrong }]}
          >
            {planned.map((item) => (
              <Animated.View
                key={item.key}
                entering={FadeIn.duration(durations.entry)}
                exiting={FadeOut.duration(durations.quick)}
                layout={layout}
                style={styles.plannedLine}
              >
                <PlannedLine item={item} />
              </Animated.View>
            ))}
            {confirmAll}
          </Animated.View>
        ) : (
          <>
            {planned.map((item) => (
              <Animated.View
                key={item.key}
                entering={FadeIn.duration(durations.entry)}
                exiting={FadeOut.duration(durations.quick)}
                layout={layout}
                style={styles.planned}
              >
                <PlannedRow item={item} />
              </Animated.View>
            ))}
            {confirmAll}
          </>
        )}

        {/* "Aggiungi" sempre a destra, come nei pasti vuoti; le altre azioni a sinistra. */}
        <Animated.View layout={layout} style={styles.footer}>
          {copyButton}
          {onSave ? (
            <PressableScale
              onPress={onSave}
              accessibilityLabel={`Crea pasto salvato: ${name}`}
              testID={`salva-pasto-${name.toLowerCase()}`}
              style={styles.action}
            >
              <TaraText color="textSecondary">Crea pasto salvato</TaraText>
            </PressableScale>
          ) : null}
          <View style={styles.footerEnd}>{addButton}</View>
        </Animated.View>
      </>
      {menu}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: columns.gap,
    paddingHorizontal: space.m,
    paddingBottom: space.xs,
  },
  name: { flex: 1, minWidth: 0 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth },
  planned: { marginTop: space.s },
  // Il bordo tratteggiato è largo 1: le righe dentro rientrano di 1 per restare in colonna.
  plannedBox: {
    marginTop: space.s,
    borderRadius: radius.key,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingBottom: space.s,
  },
  plannedLine: { marginHorizontal: -1 },
  confirmAll: {
    minHeight: touch.min,
    marginTop: space.s,
    marginHorizontal: space.s,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: space.xs },
  footerEnd: { marginLeft: 'auto' },
  action: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.m,
  },
  // Un pasto vuoto è una riga sola; se nome e azioni non ci stanno, le azioni vanno a capo.
  emptyRow: {
    minHeight: touch.min,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.xs,
    paddingLeft: space.m,
  },
  // Larga quanto il nome, che non si taglia per far posto alle azioni.
  emptyName: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  emptyActions: {
    marginLeft: 'auto',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  collapsed: {
    minHeight: touch.min + space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.key,
    borderWidth: 1,
  },
});
