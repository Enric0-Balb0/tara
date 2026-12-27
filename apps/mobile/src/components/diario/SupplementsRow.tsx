import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { type DayDose, type DayGroup, daySummary, doseText } from '@/domain/supplements';
import { radius, space, touch } from '@/theme/layout';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

import { Icon } from '../ui/Icon';
import { PressableScale } from '../ui/PressableScale';
import { TaraText } from '../ui/TaraText';

const BOX = 28;

interface Props {
  /** Una linea la separa dalla riga sopra, quella dell'acqua. */
  divided: boolean;
  groups: readonly DayGroup[];
  /** Un giorno a venire: le dosi si vedono ma non si segnano. */
  future: boolean;
  /** Le spunte appena messe da «Tutti presi» si possono ancora togliere. */
  canUndo: boolean;
  onTakeAll: () => void;
  onUndo: () => void;
  /** Un tocco su una dose: la schermata decide lo stato che segue. */
  onToggle: (dose: DayDose) => void;
  onManage: () => void;
}

/**
 * Gli integratori del giorno (RF-82), in fondo alla scheda degli obiettivi: una riga con quanti
 * ne restano e una spunta sola per tutti. Aperta, l'elenco per pasto dove segnare l'eccezione.
 */
export function SupplementsRow({
  divided,
  groups,
  future,
  canUndo,
  onTakeAll,
  onUndo,
  onToggle,
  onManage,
}: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const { text, action } = daySummary(groups, future);
  return (
    <View
      testID="integratori"
      style={divided ? [styles.divided, { borderColor: colors.border }] : null}
    >
      <View style={styles.head}>
        <PressableScale
          testID="integratori-apri"
          onPress={() => setOpen(!open)}
          accessibilityLabel={`Integratori, ${text}`}
          accessibilityHint={open ? 'Chiude l’elenco' : 'Apre l’elenco per pasto'}
          accessibilityState={{ expanded: open }}
          style={styles.title}
        >
          <View style={styles.name}>
            <TaraText variant="bodyStrong">Integratori</TaraText>
            <Icon name={open ? 'chevronUp' : 'chevronDown'} color="textSecondary" size={18} />
          </View>
          <TaraText
            testID="integratori-riepilogo"
            variant="caption"
            color="textSecondary"
            accessibilityLiveRegion="polite"
          >
            {text}
          </TaraText>
        </PressableScale>
        {canUndo && action === null ? (
          <PressableScale
            testID="integratori-annulla"
            onPress={onUndo}
            accessibilityLabel="Annulla la spunta degli integratori"
            style={[styles.action, { borderWidth: 1, borderColor: colors.borderStrong }]}
          >
            <TaraText variant="bodyStrong">Annulla</TaraText>
          </PressableScale>
        ) : action !== null ? (
          <PressableScale
            testID="integratori-tutti"
            onPress={onTakeAll}
            accessibilityLabel={
              action === 'Tutti presi'
                ? 'Segna tutti gli integratori come presi'
                : 'Segna come presi gli altri integratori'
            }
            style={[styles.action, { backgroundColor: colors.action }]}
          >
            <Icon name="check" color="background" size={18} />
            <TaraText variant="bodyStrong" color="background">
              {action}
            </TaraText>
          </PressableScale>
        ) : null}
      </View>
      {open ? (
        <View style={styles.list}>
          {groups.map((group) => (
            <View key={group.place}>
              <TaraText variant="caption" color="textSecondary" accessibilityRole="header">
                {group.place}
              </TaraText>
              {group.doses.map((dose) => (
                <DoseRow
                  key={dose.doseId}
                  dose={dose}
                  disabled={future}
                  onPress={() => onToggle(dose)}
                />
              ))}
            </View>
          ))}
          <PressableScale
            testID="integratori-gestisci"
            onPress={onManage}
            style={[styles.manage, { borderColor: colors.border }]}
          >
            <TaraText color="textSecondary">Gestisci integratori</TaraText>
            <Icon name="chevronRight" color="textSecondary" size={20} />
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

interface DoseRowProps {
  dose: DayDose;
  disabled: boolean;
  onPress: () => void;
}

function DoseRow({ dose, disabled, onPress }: DoseRowProps) {
  const { colors } = useTheme();
  const taken = dose.status === 'taken';
  const amount = doseText(dose.dose, dose.unit);
  const state = taken ? 'preso' : dose.status === 'skipped' ? 'non preso' : 'da segnare';
  return (
    <PressableScale
      testID={`integratore-${dose.name}`}
      onPress={onPress}
      disabled={disabled}
      readable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: taken, disabled }}
      accessibilityLabel={`${dose.name}, ${amount}, ${dose.place}${disabled ? '' : `, ${state}`}`}
      style={styles.dose}
    >
      <View style={styles.doseText}>
        <TaraText numberOfLines={2}>{dose.name}</TaraText>
        <TaraText variant="caption" color="textSecondary">
          {amount}
          {dose.status === 'skipped' ? (
            <TaraText variant="caption" style={styles.strong}>
              {' · non preso'}
            </TaraText>
          ) : null}
        </TaraText>
      </View>
      {disabled ? null : (
        <View
          style={[
            styles.box,
            taken
              ? { backgroundColor: colors.action, borderColor: colors.action }
              : { borderColor: colors.borderStrong },
          ]}
        >
          {taken ? <Icon name="check" color="background" size={18} /> : null}
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  divided: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.s },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s,
  },
  title: { minHeight: touch.min, flexGrow: 1, justifyContent: 'center' },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  action: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    borderRadius: radius.key,
    paddingHorizontal: space.m,
  },
  list: { gap: space.s, paddingTop: space.s },
  dose: { minHeight: touch.primary, flexDirection: 'row', alignItems: 'center', gap: space.m },
  doseText: { flex: 1, minWidth: 0 },
  strong: { fontFamily: textStyles.bodyStrong.fontFamily },
  box: {
    width: BOX,
    height: BOX,
    borderRadius: space.s,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manage: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
