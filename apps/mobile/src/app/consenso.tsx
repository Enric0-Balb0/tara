import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { ExpandableRow } from '@/components/ui/ExpandableRow';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { showPrompt } from '@/components/ui/showPrompt';
import { TaraText } from '@/components/ui/TaraText';
import { lastConsent } from '@/data/account/consentStore';
import { signOutFailure } from '@/data/account/session';
import {
  CHECKS,
  CONSENT_INTRO,
  CONSENT_POINTS,
  consentPage,
  POLICY_DATE,
} from '@/domain/consentPage';
import { REFUSE_PROMPT } from '@/domain/privacyPrompts';
import { useConsent } from '@/providers/ConsentProvider';
import { useDatabase } from '@/providers/DatabaseProvider';
import { useSession } from '@/providers/SessionProvider';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Lato del quadratino della casella; il tocco è tutta la riga, alta almeno 44. */
const BOX = 24;

/**
 * Consenso esplicito ai dati di salute con la dichiarazione dei 18 anni (RNF-09a): dopo
 * l'accesso, finché manca, l'app mostra solo questa schermata. Testi in `consentPage.ts` e in
 * docs/privacy/consenso.md. Chi aveva accettato una versione precedente dell'informativa vede
 * prima che cosa è cambiato. Quando il consenso è salvato, la guardia di `_layout.tsx` apre
 * l'app da sola. "Scarica o elimina i tuoi dati" c'è sempre: l'account esiste anche prima del
 * primo consenso, e dopo la revoca i dati sono ancora sul telefono e sul server.
 */
export default function ConsentScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const router = useRouter();
  const db = useDatabase();
  const { grant } = useConsent();
  const { session, signOut } = useSession();
  const userId = session?.user.id;
  // La forma si sceglie all'apertura: se la sincronizzazione porta un consenso vecchio mentre si
  // legge, la pagina non cambia sotto le dita.
  const [page] = useState(() =>
    consentPage(userId === undefined ? null : lastConsent(db, userId)),
  );
  const [health, setHealth] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Il ref ferma subito il secondo tocco: lo stato arriva solo al render successivo.
  const pressed = useRef(false);

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  const divider = [styles.divided, { borderColor: colors.border }];

  async function accept() {
    if (!health || !adult || pressed.current) return;
    pressed.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await grant();
    } catch (error) {
      console.error('Consenso non salvato', error);
      setFailed(true);
    } finally {
      // Di solito la guardia smonta la schermata; se resta, si può toccare di nuovo.
      pressed.current = false;
      setBusy(false);
    }
  }

  // Si esce tenendo i dati sul telefono, oppure cancellandoli (RNF-09b): senza consenso
  // il Profilo non è raggiungibile, quindi la pulizia si offre qui.
  const leave = (wipe: boolean) => () =>
    void signOut({ wipe }).catch((error: unknown) => {
      console.error('Uscita non riuscita', error);
      const { title, message } = signOutFailure(error);
      Alert.alert(title, message);
    });
  const refuse = () =>
    showPrompt(REFUSE_PROMPT, { signOut: leave(false), signOutAndWipe: leave(true) });

  return (
    <ScrollView
      // Il margine sta fuori da ciò che scorre: con il testo grande passerebbe sotto l'orologio.
      style={{ backgroundColor: colors.background, marginTop: insets.top }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]}
      testID="schermata-consenso"
    >
      <View style={styles.intro}>
        <TaraText variant="title" accessibilityRole="header">
          I tuoi dati
        </TaraText>
        {page.notice === null ? null : (
          <TaraText testID="consenso-avviso">{page.notice}</TaraText>
        )}
        {page.kind === 'first' ? <TaraText color="textSecondary">{CONSENT_INTRO}</TaraText> : null}
      </View>

      {page.kind === 'changed' ? (
        <View style={styles.group}>
          <TaraText variant="section" accessibilityRole="header">
            Che cosa è cambiato
          </TaraText>
          <View style={card} testID="consenso-modifiche">
            {page.changes.map(({ title, detail }, index) => (
              <View key={title} accessible style={[styles.change, index > 0 ? divider : null]}>
                <TaraText variant="bodyStrong">{title}</TaraText>
                <TaraText variant="caption" color="textSecondary">
                  {detail}
                </TaraText>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={card}>
        {page.kind === 'first' ? (
          CONSENT_POINTS.map(({ icon, title, detail, paragraphs }, index) => (
            <ExpandableRow
              key={title}
              icon={icon}
              title={title}
              detail={detail}
              divided={index > 0}
              testID={`consenso-punto-${index + 1}`}
            >
              {paragraphs.map((text) => (
                <TaraText key={text}>{text}</TaraText>
              ))}
            </ExpandableRow>
          ))
        ) : (
          <ExpandableRow
            title="Il resto in breve"
            detail="Quali dati, a che cosa servono, dove stanno, come cambiare idea"
            divided={false}
            testID="consenso-resto"
          >
            {CONSENT_POINTS.map(({ title, paragraphs }) => (
              <View key={title} style={styles.rest}>
                <TaraText variant="bodyStrong">{title}</TaraText>
                {paragraphs.map((text) => (
                  <TaraText key={text}>{text}</TaraText>
                ))}
              </View>
            ))}
          </ExpandableRow>
        )}
        <PressableScale
          testID="leggi-informativa"
          onPress={() => router.push('/leggi-informativa')}
          accessibilityLabel={`Leggi l’informativa. ${POLICY_DATE}`}
          style={[styles.policy, divider]}
        >
          <Icon name="plan" color="text" />
          <View style={styles.policyText}>
            <TaraText variant="bodyStrong">Leggi l’informativa</TaraText>
            <TaraText variant="caption" color="textSecondary">
              {POLICY_DATE}
            </TaraText>
          </View>
          <Icon name="chevronRight" color="textSecondary" size={20} />
        </PressableScale>
      </View>

      <View style={styles.group}>
        <Checkbox
          testID="consenso-salute"
          label={CHECKS.health}
          checked={health}
          onChange={setHealth}
          disabled={busy}
        />
        <Checkbox
          testID="consenso-eta"
          label={CHECKS.adult}
          checked={adult}
          onChange={setAdult}
          disabled={busy}
        />
      </View>

      {failed ? (
        <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.error}>
          <Icon name="alert" color="error" size={20} />
          <TaraText color="error" style={styles.errorText}>
            Impossibile salvare il consenso. Riprova.
          </TaraText>
        </View>
      ) : null}

      <View style={styles.spacer} />

      <View style={styles.group}>
        {/* Rifiutare è facile quanto accettare: stessa riga, stessa misura. */}
        <View style={styles.pair}>
          <Button fill kind="secondary" label="Rifiuto" onPress={refuse} disabled={busy} />
          <Button
            fill
            label="Continua"
            testID="consenso-continua"
            onPress={() => void accept()}
            disabled={!health || !adult}
            loading={busy}
          />
        </View>
        <Button
          kind="quiet"
          label="Scarica o elimina i tuoi dati"
          testID="consenso-i-tuoi-dati"
          onPress={() => router.push('/i-tuoi-dati')}
          disabled={busy}
        />
      </View>
    </ScrollView>
  );
}

interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
  testID: string;
}

/** Casella da spuntare: mai già selezionata, il tocco cambia lo stato, letto come casella. */
function Checkbox({ label, checked, onChange, disabled, testID }: CheckboxProps) {
  const { colors } = useTheme();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={label}
      onPress={() => onChange(!checked)}
      disabled={disabled}
      style={[styles.checkRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View
        style={[
          styles.box,
          checked
            ? { backgroundColor: colors.action, borderColor: colors.action }
            : { borderColor: colors.textSecondary },
        ]}
      >
        {checked ? <Icon name="check" color="background" size={18} /> : null}
      </View>
      <TaraText style={styles.checkLabel}>{label}</TaraText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingTop: space.xxl, paddingHorizontal: space.l, gap: space.l },
  intro: { gap: space.s },
  group: { gap: space.s },
  card: { borderRadius: radius.panel, borderWidth: 1 },
  divided: { borderTopWidth: 1 },
  change: { paddingHorizontal: space.l, paddingVertical: space.m, gap: 2 },
  rest: { gap: space.xs },
  policy: {
    minHeight: touch.primary,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  policyText: { flex: 1, gap: 2 },
  checkRow: {
    minHeight: touch.primary,
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  box: {
    width: BOX,
    height: BOX,
    borderRadius: radius.label,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkLabel: { flex: 1 },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s },
  errorText: { flex: 1 },
  spacer: { flexGrow: 1 },
  pair: { flexDirection: 'row', gap: space.s },
});
