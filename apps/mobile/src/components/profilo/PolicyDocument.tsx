import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ExpandableRow } from '@/components/ui/ExpandableRow';
import { TaraText } from '@/components/ui/TaraText';
import { parsePolicy, type PolicyBlock, type PolicyRun } from '@/domain/policy';
import { POLICY_TEXT } from '@/domain/policyText';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const policy = parsePolicy(POLICY_TEXT);

/** La colonna del punto o del numero di un elenco, e il rientro delle voci interne. */
const MARKER = 20;

/**
 * L'informativa intera, nell'ordine e con le parole del documento (RNF-09a): versione,
 * avvertenza, titolo e introduzione in vista, le 12 sezioni chiuse. Sta nell'app, quindi si legge
 * senza rete ed è sempre la versione per cui si chiede il consenso. `children` va in fondo.
 */
export function PolicyDocument({ children }: { children?: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
      testID="schermata-informativa"
    >
      <View style={styles.intro}>
        <TaraText variant="caption" color="textSecondary">
          {policy.version}
        </TaraText>
        <TaraText variant="caption" color="textSecondary">
          <Runs runs={policy.note} />
        </TaraText>
      </View>
      <View style={styles.intro}>
        <TaraText variant="section" accessibilityRole="header">
          {policy.title}
        </TaraText>
        <Blocks blocks={policy.intro} />
      </View>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {policy.sections.map((section, index) => (
          <ExpandableRow
            key={section.title}
            title={section.title}
            divided={index > 0}
            testID={`informativa-${index + 1}`}
          >
            <Blocks blocks={section.blocks} />
          </ExpandableRow>
        ))}
      </View>
      {children}
    </ScrollView>
  );
}

function Blocks({ blocks }: { blocks: readonly PolicyBlock[] }) {
  // Il documento non cambia mentre si legge: l'indice basta come chiave.
  return blocks.map((block, index) => <Block key={index} block={block} />);
}

function Block({ block }: { block: PolicyBlock }) {
  const { colors } = useTheme();
  switch (block.kind) {
    case 'paragraph':
      return (
        <TaraText>
          <Runs runs={block.runs} />
        </TaraText>
      );
    case 'list':
      return (
        <View style={styles.list}>
          {block.items.map((item, index) => (
            <View
              key={index}
              accessible
              style={[styles.item, { paddingLeft: item.depth * MARKER }]}
            >
              <TaraText color="textSecondary" style={styles.marker}>
                {item.marker === '-' ? '•' : item.marker}
              </TaraText>
              <TaraText style={styles.itemText}>
                <Runs runs={item.runs} />
              </TaraText>
            </View>
          ))}
        </View>
      );
    case 'table':
      // Quattro colonne non stanno su un telefono: ogni riga diventa un riquadro, con il nome
      // della colonna sopra ogni valore.
      return (
        <View style={styles.list}>
          {block.rows.map((cells, row) => (
            <View key={row} style={[styles.record, { borderColor: colors.border }]}>
              {cells.map((cell, column) => (
                <View key={column} accessible>
                  <TaraText variant="caption" color="textSecondary">
                    <Runs runs={block.header[column] ?? []} />
                  </TaraText>
                  <TaraText variant={column === 0 ? 'bodyStrong' : 'body'}>
                    <Runs runs={cell} />
                  </TaraText>
                </View>
              ))}
            </View>
          ))}
        </View>
      );
  }
}

/** Le parole di una frase, dentro il testo che le contiene: solo il grassetto cambia aspetto. */
function Runs({ runs }: { runs: readonly PolicyRun[] }) {
  return runs.map(({ text, style }, index) =>
    style === 'strong' ? (
      <TaraText key={index} variant="bodyStrong">
        {text}
      </TaraText>
    ) : (
      text
    ),
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  intro: { gap: space.s },
  card: { borderRadius: radius.button, borderWidth: 1 },
  list: { gap: space.s },
  item: { flexDirection: 'row' },
  marker: { width: MARKER },
  itemText: { flex: 1 },
  record: { borderRadius: radius.key, borderWidth: 1, padding: space.m, gap: space.s },
});
