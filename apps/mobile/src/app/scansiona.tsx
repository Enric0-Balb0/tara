import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, StyleSheet, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ProgressTrack } from '@/components/ui/ProgressTrack';
import { TaraText } from '@/components/ui/TaraText';
import { TextField } from '@/components/ui/TextField';
import { freshAccessToken } from '@/data/account/accountDeletion';
import { resolveBarcode } from '@/data/barcodeChain';
import { useDatabase } from '@/providers/DatabaseProvider';
import { setPendingBarcode } from '@/data/pendingBarcode';
import { lookupProduct, MANUAL_ENTRY_AFTER_MS, type LookupResult } from '@/data/productLookup';
import { useSession } from '@/providers/SessionProvider';
import { supabase } from '@/data/account/supabase';
import { API_URL } from '@/config';
import { type AddTarget, addTarget } from '@/domain/addTarget';
import { normalizeBarcode } from '@/domain/barcode';
import { serializeProduct } from '@/domain/offProduct';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

const INVALID_CODE = 'Inserisci un codice a barre da 8 a 14 cifre.';
const WAITING = 'Ricerca del prodotto in corso…';

/** Per la scheda dell'integratore: nome e marca, o perché vanno scritti a mano. */
function supplementParams(result: LookupResult): Record<string, string> {
  if (result.kind === 'found' && result.product.name) {
    return { nome: result.product.name, marca: result.product.brand ?? '' };
  }
  const answered = result.kind === 'found' || result.kind === 'not_found';
  return { esito: answered ? 'vuoto' : 'errore' };
}

/**
 * Scanner del codice a barre (RF-10). Legge un codice (EAN-13, EAN-8, UPC-A, UPC-E) e segue la
 * catena di `resolveBarcode`: scheda dell'alimento personale con il foglio della quantità già
 * aperto (tranne scegliendo per la Dispensa), form precompilato da Open Food Facts, oppure form vuoto con il codice già scritto. Se la
 * ricerca si fa aspettare, il form vuoto si apre anche con "Compila a mano". Il codice si può anche
 * scrivere a mano, senza fotocamera. Con `collega` (dal form del nuovo alimento) non cerca niente:
 * restituisce il codice al form. La destinazione (`addTarget`) passa alla scheda e al form: il
 * giorno in vista in Oggi, il pasto da cui si è partiti, il piano, la ricetta o la Dispensa.
 * Con `integratore` (RF-80) il prodotto trovato apre la scheda dell'integratore, solo con nome e
 * marca: i valori per 100 g di una capsula non servono, e la dose la scrive chi usa l'app.
 * Unica schermata che importa expo-camera.
 */
export default function ScanScreen() {
  const params = useLocalSearchParams<
    AddTarget & { collega?: string; integratore?: string }
  >();
  const collega = params.collega === '1';
  const forSupplement = params.integratore === '1';
  const target = addTarget(params);
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const [permission, requestPermission] = useCameraPermissions();
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Il codice che si sta cercando; null quando non si cerca.
  const [searching, setSearching] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  // Una sola lettura per volta: la fotocamera ripete lo stesso codice a ogni fotogramma.
  const busy = useRef(false);
  // La ricerca in corso: uscendo o compilando a mano si interrompe, e una risposta arrivata lo
  // stesso non cambia la schermata dopo.
  const search = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      search.current?.abort();
      search.current = null;
    },
    [],
  );
  useEffect(() => {
    if (searching === null) return undefined;
    const timer = setTimeout(() => setSlow(true), MANUAL_ENTRY_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [searching]);
  // Il permesso si chiede una volta, all'apertura, se si può ancora chiedere.
  const asked = useRef(false);
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && !asked.current) {
      asked.current = true;
      void requestPermission();
    }
  }, [permission, requestPermission]);

  async function handle(raw: string) {
    if (busy.current) return;
    busy.current = true;
    const barcode = normalizeBarcode(raw);
    if (barcode === null) {
      setError(INVALID_CODE);
      busy.current = false;
      return;
    }
    Vibration.vibrate(30);
    setError(null);
    if (collega) {
      setPendingBarcode(barcode);
      router.back();
      return;
    }
    if (userId === undefined) {
      setError('Accedi per cercare il prodotto.');
      busy.current = false;
      return;
    }
    const running = new AbortController();
    search.current = running;
    setSearching(barcode);
    const lookup = (code: string) =>
      lookupProduct(code, {
        apiUrl: API_URL,
        getToken: () => freshAccessToken(() => supabase.auth.getSession()),
        signal: running.signal,
      });
    try {
      if (forSupplement) {
        const result = await lookup(barcode);
        if (running.signal.aborted) return;
        search.current = null;
        router.replace({ pathname: '/integratore', params: supplementParams(result) });
        return;
      }
      const outcome = await resolveBarcode(db, userId, barcode, lookup);
      if (running.signal.aborted) return;
      // Da qui la schermata cambia da sola: "Compila a mano" non vale più.
      search.current = null;
      if (outcome.kind === 'own') {
        router.replace({
          pathname: '/alimento/[id]',
          params: {
            id: outcome.foodId,
            // Per la Dispensa non serve una quantità: la scheda dice che c'è già.
            ...(target.dispensa ? {} : { foglio: '1' }),
            ...target,
          },
        });
      } else if (outcome.kind === 'product') {
        router.replace({
          pathname: '/nuovo-alimento',
          params: {
            from: 'scansiona',
            barcode: outcome.barcode,
            prodotto: serializeProduct(outcome.product),
            ...target,
          },
        });
      } else if (outcome.kind === 'empty') {
        router.replace({
          pathname: '/nuovo-alimento',
          params: {
            from: 'scansiona',
            barcode: outcome.barcode,
            esito: outcome.reason,
            ...target,
          },
        });
      } else {
        setError(INVALID_CODE);
        busy.current = false;
        setSearching(null);
      }
    } catch (cause: unknown) {
      if (running.signal.aborted) return;
      console.error('Barcode non risolto', cause);
      setError('Impossibile cercare il codice. Riprova.');
      busy.current = false;
      setSearching(null);
    }
  }

  /** Il form vuoto con il codice già scritto, senza aspettare la risposta. */
  function compileByHand() {
    if (search.current === null || searching === null) return;
    search.current.abort();
    search.current = null;
    if (forSupplement) {
      router.replace('/integratore');
      return;
    }
    router.replace({
      pathname: '/nuovo-alimento',
      params: { from: 'scansiona', barcode: searching, ...target },
    });
  }

  const granted = permission?.granted === true;
  const denied = permission !== null && !granted;
  const manualVisible = manual || denied;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior="padding"
    >
      {granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a'] }}
          onBarcodeScanned={
            searching !== null || manualVisible
              ? undefined
              : ({ data }) => {
                  void handle(data);
                }
          }
        />
      ) : null}
      {granted ? (
        <View style={styles.reticleWrap} pointerEvents="none">
          <View style={[styles.reticle, { borderColor: colors.background }]} />
        </View>
      ) : null}

      <View style={[styles.topBar, { paddingTop: insets.top }]}>
        <PressableScale
          onPress={() => router.back()}
          accessibilityLabel="Indietro"
          style={[styles.back, { backgroundColor: colors.background }]}
        >
          <Icon name="chevronLeft" color="text" />
        </PressableScale>
      </View>

      {denied ? (
        <View style={styles.denied}>
          <Icon name="scan" color="text" size={40} />
          <TaraText variant="section" style={styles.center}>
            Accesso alla fotocamera necessario
          </TaraText>
          <TaraText color="textSecondary" style={styles.center}>
            {permission.canAskAgain
              ? 'Consenti l’accesso per scansionare i codici a barre oppure inserisci il codice a mano.'
              : "Consenti l’accesso dalle impostazioni per scansionare i codici a barre oppure inserisci il codice a mano."}
          </TaraText>
          {permission.canAskAgain ? (
            <Button label="Consenti l’accesso" onPress={() => void requestPermission()} />
          ) : (
            <Button label="Apri le impostazioni" onPress={() => void Linking.openSettings()} />
          )}
        </View>
      ) : null}

      <View
        style={[
          styles.panel,
          {
            backgroundColor: colors.background,
            borderTopColor: colors.border,
            paddingBottom: space.l + insets.bottom,
          },
        ]}
      >
        {searching !== null ? (
          <View style={styles.searching} accessibilityLiveRegion="polite" testID="cerco-prodotto">
            <ProgressTrack fraction={null} accessibilityLabel={WAITING} />
            <TaraText variant="bodyStrong" style={styles.center}>
              {WAITING}
            </TaraText>
            {slow ? (
              <Button
                label="Compila a mano"
                kind="secondary"
                onPress={compileByHand}
                testID="compila-a-mano"
              />
            ) : null}
          </View>
        ) : manualVisible ? (
          <>
            <TextField
              label="Codice a barre"
              value={code}
              onChangeText={(text) => {
                setCode(text);
                setError(null);
              }}
              keyboardType="number-pad"
              invalid={error !== null}
              autoFocus={manual}
              testID="campo-codice"
            />
            {error ? (
              <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
                {error}
              </TaraText>
            ) : null}
            <Button
              label={collega ? 'Usa questo codice' : 'Cerca il prodotto'}
              onPress={() => void handle(code)}
              testID="cerca-codice"
            />
            {granted ? (
              <Button label="Usa la fotocamera" kind="quiet" onPress={() => setManual(false)} />
            ) : null}
          </>
        ) : (
          <>
            <TaraText color="textSecondary" style={styles.center}>
              Inquadra il codice a barre del prodotto
            </TaraText>
            {error ? (
              <TaraText variant="caption" color="error" accessibilityLiveRegion="polite">
                {error}
              </TaraText>
            ) : null}
            <Button
              label="Inserisci il codice a mano"
              kind="secondary"
              onPress={() => setManual(true)}
              testID="codice-a-mano"
            />
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: space.l },
  back: {
    width: touch.min,
    height: touch.min,
    marginTop: space.s,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  reticle: { width: 280, height: 160, borderWidth: 2, borderRadius: radius.panel },
  denied: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.l,
    padding: space.xxl,
  },
  center: { textAlign: 'center' },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.m,
    padding: space.l,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  searching: { gap: space.m },
});
