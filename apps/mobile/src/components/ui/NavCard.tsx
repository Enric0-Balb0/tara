import { Children, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { radius, space, touch } from "@/theme/layout";
import { useTheme } from "@/theme/useTheme";

import { Icon } from "./Icon";
import { PressableScale } from "./PressableScale";
import { TaraText } from "./TaraText";

/** Una scheda di righe, divise da una linea; una riga che manca non lascia il segno. */
export function NavCard({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {/* `toArray` toglie null e false e dà a ogni riga la sua chiave. */}
      {Children.toArray(children).map((row, index) => (
        <View
          key={index}
          style={
            index > 0 ? [styles.divided, { borderColor: colors.border }] : null
          }
        >
          {row}
        </View>
      ))}
    </View>
  );
}

interface NavRowProps {
  title: string;
  /** Il valore di adesso, sotto il titolo: "Dati aggiornati · 18:20". */
  detail?: string;
  /** A destra, prima della freccia. */
  trailing?: ReactNode;
  onPress: () => void;
  /** Se il testo a vista non basta; altrimenti "titolo: valore". */
  accessibilityLabel?: string;
  testID: string;
}

/** Una riga che apre una pagina. */
export function NavRow({
  title,
  detail,
  trailing,
  onPress,
  accessibilityLabel,
  testID,
}: NavRowProps) {
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      accessibilityLabel={
        accessibilityLabel ??
        (detail === undefined ? title : `${title}: ${detail}`)
      }
      style={styles.row}
    >
      <View style={styles.text}>
        <TaraText>{title}</TaraText>
        {detail === undefined ? null : (
          <TaraText variant="caption" color="textSecondary">
            {detail}
          </TaraText>
        )}
      </View>
      {trailing}
      <Icon name="chevronRight" color="textSecondary" size={20} />
    </PressableScale>
  );
}

/** Un gruppo di schede con il suo titolo. */
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <TaraText
        variant="minimum"
        color="textSecondary"
        accessibilityRole="header"
      >
        {title}
      </TaraText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.panel, borderWidth: 1 },
  divided: { borderTopWidth: 1 },
  row: {
    minHeight: touch.primary,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  section: { gap: space.s },
});
