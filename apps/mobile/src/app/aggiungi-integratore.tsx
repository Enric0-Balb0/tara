import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader } from '@/components/ui/BackHeader';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { SearchField } from '@/components/alimenti/SearchField';
import { TaraText } from '@/components/ui/TaraText';
import {
  FOOD_INSTEAD,
  isFoodInstead,
  KIND_GROUPS,
  type KindGroup,
  kindGroupLabel,
  searchKinds,
  SUPPLEMENT_KINDS,
  type SupplementKind,
} from '@/domain/supplementKinds';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Aggiungere un integratore (RF-80): dall'elenco dei tipi, senza dosi proposte, dal codice a
 * barre, o con un nome qualsiasi. Ciò che ha calorie da contare si registra come alimento.
 */
export default function AddSupplementScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<KindGroup | null>(null);
  const name = query.trim();
  const results = searchKinds(query);

  // Al posto di questa schermata, così «Indietro» torna all'elenco. Dallo scanner invece si
  // torna qui, dove cercare per nome.
  const choose = (kind: SupplementKind) =>
    router.replace({ pathname: '/integratore', params: { tipo: kind.key } });

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}
      behavior="padding"
    >
      <BackHeader title="Aggiungi integratore" testID="aggiungi-integratore-indietro" />
      <View style={styles.search}>
        <SearchField
          value={query}
          onChangeText={setQuery}
          label="Cerca un integratore"
          onScan={() => router.push({ pathname: '/scansiona', params: { integratore: '1' } })}
        />
      </View>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: space.l + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        {isFoodInstead(query) ? (
          <TaraText testID="meglio-alimento" accessibilityLiveRegion="polite">
            {FOOD_INSTEAD}
          </TaraText>
        ) : null}
        {results.length > 0 ? (
          <View style={card}>
            {results.map((kind, index) => (
              <KindRow
                key={kind.key}
                kind={kind}
                detail={kindGroupLabel(kind.group)}
                divided={index > 0}
                onPress={() => choose(kind)}
              />
            ))}
          </View>
        ) : null}
        {name !== '' ? (
          <Button
            kind="secondary"
            wrap
            label={`Usa il nome «${name}»`}
            onPress={() => router.replace({ pathname: '/integratore', params: { nome: name } })}
            testID="usa-nome"
          />
        ) : (
          <View style={card}>
            {KIND_GROUPS.map((group, index) => (
              <View key={group.key}>
                <PressableScale
                  testID={`categoria-${group.key}`}
                  onPress={() => setOpen(open === group.key ? null : group.key)}
                  accessibilityState={{ expanded: open === group.key }}
                  style={[
                    styles.row,
                    index > 0 ? [styles.divided, { borderColor: colors.border }] : null,
                  ]}
                >
                  <TaraText variant="bodyStrong" style={styles.text}>
                    {group.label}
                  </TaraText>
                  <Icon
                    name={open === group.key ? 'chevronUp' : 'chevronDown'}
                    color="text"
                    size={20}
                  />
                </PressableScale>
                {open === group.key
                  ? SUPPLEMENT_KINDS.filter((kind) => kind.group === group.key).map((kind) => (
                      <KindRow key={kind.key} kind={kind} divided onPress={() => choose(kind)} />
                    ))
                  : null}
              </View>
            ))}
          </View>
        )}
        <TaraText variant="caption" color="textSecondary">
          L’elenco serve a trovare il nome e non è un consiglio. Per dose e durata segui l’etichetta
          o chi ti segue.
        </TaraText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

interface KindRowProps {
  kind: SupplementKind;
  detail?: string;
  divided: boolean;
  onPress: () => void;
}

function KindRow({ kind, detail, divided, onPress }: KindRowProps) {
  const { colors } = useTheme();
  return (
    <PressableScale
      testID={`tipo-${kind.key}`}
      onPress={onPress}
      accessibilityLabel={detail === undefined ? kind.name : `${kind.name}, ${detail}`}
      style={[styles.row, divided ? [styles.divided, { borderColor: colors.border }] : null]}
    >
      <View style={styles.text}>
        <TaraText>{kind.name}</TaraText>
        {detail === undefined ? null : (
          <TaraText variant="caption" color="textSecondary">
            {detail}
          </TaraText>
        )}
      </View>
      <Icon name="chevronRight" color="text" size={20} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  search: { paddingHorizontal: space.l, paddingTop: space.s },
  content: { padding: space.l, gap: space.m },
  card: { borderRadius: radius.panel, borderWidth: 1, paddingHorizontal: space.l },
  row: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingVertical: space.s,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  text: { flex: 1, minWidth: 0 },
});
