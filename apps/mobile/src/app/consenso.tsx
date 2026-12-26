import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { showPrompt } from '@/components/ui/showPrompt';
import { TaraText } from '@/components/ui/TaraText';
import { POLICY_URL } from '@/config';
import { useConsent } from '@/providers/ConsentProvider';
import { signOutFailure } from '@/data/account/session';
import { useSession } from '@/providers/SessionProvider';
import { REFUSE_PROMPT } from '@/domain/privacyPrompts';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Lato del quadratino della casella; il tocco è tutta la riga, alta almeno 44. */
const BOX = 24;

/**
 * Consenso esplicito ai dati di salute con la dichiarazione dei 18 anni (RNF-09a): dopo
 * l'accesso, finché manca, l'app mostra solo questa schermata. Testi in
 * docs/privacy/consenso.md. Quando il consenso è salvato, la guardia di `_layout.tsx` apre
 * l'app da sola. "Scarica o elimina i tuoi dati" c'è sempre: l'account esiste anche prima del
 * primo consenso, e dopo la revoca i dati sono ancora sul telefono e sul server.
 */
export default function ConsentScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const router = useRouter();
  const { grant } = useConsent();
  const { signOut } = useSession();
  const [health, setHealth] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Il ref ferma subito il secondo tocco: lo stato arriva solo al render successivo.
  const pressed = useRef(false);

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
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.l },
      ]}
      testID="schermata-consenso"
    >
      <View style={styles.intro}>
        <TaraText variant="title" accessibilityRole="header">
          I tuoi dati
        </TaraText>
        <TaraText>
          Tara conserva il tuo diario, il peso, l’acqua, gli integratori, i tuoi obiettivi e i dati che scegli di fornire: sesso, età, altezza e allenamenti.
        </TaraText>
        <TaraText>Sono dati relativi alla tua salute, usati solo per il funzionamento dell’app.</TaraText>
        <TaraText>
          Sono conservati sul tuo dispositivo e, con la sincronizzazione, su server nell’Unione europea.
        </TaraText>
        <View style={styles.link}>
          <Button
            kind="quiet"
            label="Leggi l’informativa"
            onPress={() => void Linking.openURL(POLICY_URL)}
          />
        </View>
      </View>

      <View style={styles.boxes}>
        <Checkbox
          testID="consenso-salute"
          label="Acconsento al trattamento dei miei dati di salute per usare Tara"
          checked={health}
          onChange={setHealth}
          disabled={busy}
        />
        <Checkbox
          testID="consenso-eta"
          label="Ho almeno 18 anni"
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

      <View style={styles.actions}>
        <Button
          label="Continua"
          testID="consenso-continua"
          onPress={() => void accept()}
          disabled={!health || !adult}
          loading={busy}
        />
        <Button kind="quiet" label="Rifiuto" onPress={refuse} disabled={busy} />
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
            : { borderColor: colors.borderStrong },
        ]}
      >
        {checked ? <Icon name="check" color="background" size={18} /> : null}
      </View>
      <TaraText style={styles.checkLabel}>{label}</TaraText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: space.l, gap: space.xxl },
  intro: { gap: space.m },
  link: { alignItems: 'flex-start', marginLeft: -space.s },
  boxes: { gap: space.s },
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
  actions: { gap: space.s },
});
