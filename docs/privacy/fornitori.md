# Fornitori

Ultima revisione: 19/12/2026 (servizio email, sincronizzazione e ML Kit; il resto è del 02/12/2026)

> Bozza tecnica, non un parere legale. I fatti sui fornitori vengono dall'audit del 28/11/2026, che cita le fonti in fondo al documento. Non sono stati ricontrollati alla fonte in questa revisione: tutto quello che l'audit non ha confermato è segnato **da verificare**, e prima della F5 va ricontrollato tutto, con la data.

Per ogni fornitore: che ruolo ha rispetto ai dati degli utenti di Tara (responsabile del trattamento, art. 28, oppure nessuno), che dati vede, dove, con quale contratto e con quali trasferimenti fuori dall'UE.

## Riepilogo

| Fornitore | Ruolo | Dati degli utenti | Regione | Stato |
| --- | --- | --- | --- | --- |
| Supabase | Responsabile | Email, IP, tutti i dati di salute sincronizzati | UE, `eu-central-1` (Francoforte) | Attivo |
| Render | Responsabile | Dati in transito, IP, log tecnici | UE (Francoforte) | Attivo |
| Brevo | Responsabile | Email e codice di accesso | UE secondo Brevo | Attivo dal 19/12/2026 |
| Servizio email di Supabase | Sub-responsabile di Supabase | Nessuno dal 19/12/2026 | Da verificare | Sostituito da Brevo |
| GitHub | Nessuno, per regola | Nessuno | Stati Uniti | Attivo (codice, CI, immagini) |
| Expo (EAS) | Nessuno oggi | Nessuno oggi | Stati Uniti | Attivo solo per le build |
| Open Food Facts | Nessuno | Nessuno | Francia | Attivo |
| Google (ML Kit) | Da verificare | Metriche tecniche con un identificativo dell'installazione | Da verificare | Attivo con lo scanner |
| Google (Gemini API) | Nessuno oggi | Nessuno | — | Solo per tradurre il catalogo |
| Fornitori AI per gli utenti | Responsabile | Foto e testo dei pasti | Da scegliere | Previsto (F3, F4) |
| Assistenti AI di sviluppo | Nessuno, per regola | Nessuno | — | Attivo |
| Google (backup di Android) | Titolare autonomo per il servizio scelto dall'utente (da verificare) | Dati dell'app nel backup Google dell'utente | — | Spento (`allowBackup: false`); può restare una copia vecchia |

## Schede

### Supabase (Supabase Inc., Stati Uniti)

- **Che cosa fa:** accesso (Supabase Auth) e database Postgres, che dal 19/12/2026 contiene anche i dati di salute sincronizzati.
- **Dati oggi:** email e registro degli accessi con IP in Supabase Auth; nel database le tabelle sincronizzate (elenco in `docs/processo.md`, "Accesso ai dati personali"), `app_user` (id e data del primo accesso) e `account_deletion` (id e data dell'eliminazione).
- **Regione:** `eu-central-1` (AWS, Francoforte).
- **DPA:** pubblico, accettato con i termini del servizio, con le clausole contrattuali tipo (SCC), secondo l'audit; elenco dei sub-responsabili dell'01/06/2026 (audit). Versione del DPA non verificata: **da verificare** la versione in vigore e l'elenco aggiornato dei sub-responsabili.
- **Trasferimenti:** assistenza e alcuni sub-responsabili dagli Stati Uniti, con le SCC. Supabase pubblica una valutazione d'impatto del trasferimento (TIA), secondo l'audit.
- **Conservazione presso il fornitore:** durata del registro degli accessi di Supabase Auth sul piano Free **da verificare**. Backup automatici non promessi sul piano Free.
- **Sicurezza:** cifratura AES-256 a riposo dichiarata da Supabase. Data API spenta nel progetto di Tara.
- **Note:** la chiave segreta usata per cancellare gli utenti (`TARA_SUPABASE_SECRET_KEY`) sta solo su Render.

### Render (Render Services Inc., Stati Uniti)

- **Che cosa fa:** esegue l'API di Tara (piano Free).
- **Dati:** richieste in transito, compresi i dati di salute sincronizzati, IP nei log del proprio bordo, log dell'applicazione senza dati personali.
- **Regione:** Francoforte.
- **DPA:** sì (render.com/dpa), secondo l'audit.
- **Trasferimenti:** il changelog di Render annuncia la certificazione EU-US Data Privacy Framework dal 06/01/2025. **Da verificare** sulla lista ufficiale (dataprivacyframework.gov) e se il DPA contiene anche le SCC.
- **Conservazione presso il fornitore:** durata dei log sul piano Free **da verificare**.
- **Note:** il DPF è stato confermato dal Tribunale dell'UE (T-553/23, 03/09/2025), ma l'appello è pendente (C-703/25 P). Se cadesse, servirebbero le SCC.

### Brevo (Francia)

- **Che cosa fa:** SMTP per il codice di accesso, configurato nel pannello di Supabase dal 19/12/2026. Piano gratuito.
- **Dati:** email e codice.
- **Regione:** Brevo dichiara server nell'UE (OVH in Francia e Germania, Google Cloud in Belgio: brevo.com/facts, al 19/12/2026; **da verificare** nel DPA).
- **DPA:** nei termini d'uso. **Da verificare** la versione in vigore e l'elenco completo dei sub-responsabili.
- **Trasferimenti:** il DPA ammette trattamenti fuori dal SEE, con SCC o DPF. **Da verificare** se riguardano le email transazionali.
- **Tracciamento:** impostato come **anonimo**. Aperture e clic si contano ancora, senza legarli al destinatario. Spegnerlo del tutto non è possibile con questo account, quindi il pixel di apertura può restare nell'email. L'audit (L23) chiedeva il tracciamento spento: lo scostamento è accettato finché l'unico utente è lo sviluppatore e va risolto prima della F5, con un altro piano o un altro fornitore. Il testo dell'email non contiene link.
- **Conservazione:** log di invio per 1 mese; anteprime delle email non salvate, perché contengono il codice. L'email di prova del 19/12 è partita prima di questa impostazione.
- **Contatti:** nessuno creato da Tara.
- **Mittente:** una casella gratuita senza dominio proprio, che Brevo sostituisce con un indirizzo `brevosend.com`. Un dominio va valutato prima di invitare altre persone.

### Servizio email di Supabase (fino al 19/12/2026)

- **Che cosa faceva:** mandava il codice di accesso con il server SMTP predefinito di Supabase.
- **Dati:** email e codice.
- **Sub-responsabile:** secondo l'audit passava da Postmark, nell'elenco dei sub-responsabili di Supabase. **Da verificare**, con la regione.

### GitHub (Microsoft, Stati Uniti)

- **Che cosa fa:** codice, CI e CD, registro delle immagini (GHCR, immagine privata).
- **Dati degli utenti:** nessuno, e deve restare così. Il repository è pubblico, quindi i log dei workflow sono pubblici. Visibilità degli artefatti dei repository pubblici **da verificare**: per prudenza si considerano scaricabili da chiunque.
- **Regola:** mai dati degli utenti nel repository, nei log o negli artefatti; mai backup su GitHub.
- **Note:** il repository contiene dati dello sviluppatore (per esempio gli alimenti della sua dieta in `pipelines/catalog/data/revisioni.csv`). È una scelta su dati propri, mai da estendere ai dati di altri.

### Expo / EAS (650 Industries, Stati Uniti)

- **Che cosa fa oggi:** le build dell'app (EAS Build). Nessun dato degli utenti.
- **In futuro:** EAS Update vede un id casuale dell'installazione e l'IP; EAS Observe vedrebbe gli eventi di crash. In quel caso Expo diventa responsabile.
- **DPA:** secondo la pagina trust di Expo, solo per i clienti enterprise. **Da verificare** per il piano Free. Expo dichiara di aderire al DPF.
- **Decisione:** niente EAS Update né crash reporting remoto con dati degli utenti senza un DPA. In alternativa un fornitore con DPA self-service (Sentry, **da verificare**).

### Open Food Facts (associazione, Francia)

- **Ruolo:** nessuno. Tara riceve dati aperti e non comunica dati degli utenti.
- **Che cosa riceve:** solo il codice a barre, dal server di Tara su Render, con lo User-Agent `Tara/0.1 (+https://github.com/Enric0-Balb0/tara)`. Vede l'IP di Render, non quello dell'utente.
- **Note:** le condizioni d'uso dell'API chiedono uno User-Agent con un'email di contatto. Tara indica l'indirizzo del repository, per non pubblicare un'email personale; mai quello di un utente (lacuna L24 dell'audit). Licenza ODbL: attribuzione (RNF-10).

### Google (ML Kit)

- **Che cosa fa:** riconosce i codici a barre nello scanner (`expo-camera`). Il modello è dentro l'app e lavora sul telefono.
- **Che cosa riceve:** secondo la pagina di Google (developers.google.com/ml-kit/android-data-disclosure, aggiornata al 14/05/2025, letta il 19/12/2026) metriche di diagnostica e d'uso: modello del telefono e versione di Android, nome e versione dell'app, identificativi dell'installazione non pensati per identificare l'utente, tempi, configurazione, errori. Viaggiano su HTTPS. Secondo i termini di ML Kit immagini e risultati non vengono inviati. Il traffico reale di Tara non è stato osservato.
- **Obblighi:** i termini chiedono a chi sviluppa di informare gli utenti.
- **Da verificare prima della F5:** ruolo di Google, luogo e durata di conservazione, e se serve un consenso separato, come chiede l'audit per la telemetria con un identificativo. Le pagine di Google non dicono come spegnere l'invio: le alternative sono togliere i servizi di invio dal manifest, da provare con la fotocamera vera, o un'altra libreria.

### Google (Gemini API)

- **Uso oggi:** solo la pipeline del catalogo, che traduce i nomi dei generici. Nessun dato personale.
- **Vincolo per le funzioni AI:** secondo i termini aggiuntivi in vigore dal 23/03/2026, citati nell'audit, solo i servizi a pagamento si possono usare per client offerti a utenti nello SEE, e sui servizi gratuiti input e output possono essere letti da revisori umani. Quindi il piano gratuito non va mai usato con i dati degli utenti. **Da verificare** sui termini al momento della scelta.

### Fornitori AI per gli utenti (previsti, F3 e F4)

Nessuno scelto. Criteri per entrare in questo elenco:

- DPA firmato o accettato, con SCC o DPF per i trasferimenti;
- nessun addestramento sui dati inviati;
- conservazione zero o minima, dichiarata;
- regione UE se disponibile;
- piano a pagamento quando i termini del piano gratuito lo escludono.

Cosa non esce mai verso questi fornitori: email, `user_id`, token, metadati EXIF delle foto, foto progressi, storico del diario e del peso.

### Assistenti AI di sviluppo

- **Uso:** lo sviluppo di Tara usa assistenti AI di programmazione, anche collegati a Supabase tramite il server MCP.
- **Regola:** nessun dato personale di produzione passa da questi strumenti. Dettagli in `docs/processo.md`, sezione "Accesso ai dati personali". Così il fornitore dell'assistente non riceve dati degli utenti e non serve un DPA.

### Google (backup automatico di Android)

- **Situazione:** `allowBackup` è spento (RNF-15). Una copia fatta da una versione precedente può restare nel Google Drive dell'utente, se aveva il backup attivo. È un servizio che l'utente ha scelto con Google, non un fornitore di Tara: il ruolo di Google come titolare autonomo è **da verificare**.
- **L'informativa** lo dichiara e spiega come eliminarla.

## Da verificare prima della F5

1. Supabase: versione del DPA in vigore, sub-responsabili, durata del registro di Supabase Auth sul piano Free.
2. Render: certificazione DPF attiva sulla lista ufficiale; SCC nel DPA; durata dei log sul piano Free.
3. Servizio email di Supabase, per il periodo fino al 19/12/2026: sub-responsabile e regione.
4. Brevo: versione del DPA, sub-responsabili, trasferimenti; tracciamento ancora anonimo e non spento.
5. Expo: DPA per il piano Free, se si attiva EAS Update o Observe.
6. GitHub: visibilità degli artefatti nei repository pubblici.
7. Gemini e altri fornitori AI: termini al momento della scelta.
8. Google, backup automatico di Android: ruolo (titolare autonomo) e luogo dei dati.
9. Google ML Kit: ruolo, luogo e durata delle metriche, base giuridica.
