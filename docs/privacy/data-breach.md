# Violazioni dei dati personali (data breach)

Ultima revisione: 19/12/2026 (sincronizzazione attiva)

> Bozza tecnica, non un parere legale. Riferimenti: artt. 33 e 34 GDPR; Linee guida EDPB 9/2022 sulla notifica; pagina del Garante sui data breach (www.garanteprivacy.it/regolamentoue/databreach).

Una violazione è qualsiasi evento che porta, per errore o per un attacco, alla distruzione, alla perdita, alla modifica, alla divulgazione o all'accesso non autorizzato a dati personali (art. 4, punto 12). Non serve che qualcuno li abbia davvero letti: basta che abbia potuto.

**Oggi.** I dati di salute stanno sui telefoni e, con la sincronizzazione, in copia nel database di Supabase. L'unico utente è lo sviluppatore: probabilmente vale l'esenzione domestica e non c'è nessuno da notificare. La procedura si segue comunque e ogni evento finisce nel registro, così è collaudata quando arrivano gli amici.

## Chi fa cosa

Decide e agisce il titolare, oggi Enrico: contiene, valuta, notifica, registra. Non ci sono altre persone con accesso ai dati di produzione.

## Come si scopre

- avvisi di GitHub (secret scanning, Dependabot) e di gitleaks in CI;
- advisor e log di Supabase (sicurezza, accessi anomali al database);
- email di Supabase Auth non richieste, accessi sconosciuti;
- errori o picchi di 401 e 5xx nei log di Render;
- segnalazione di un utente o di un fornitore (art. 33, paragrafo 2: il responsabile avvisa il titolare);
- una chiave o una password vista dove non doveva stare: chat, commit, issue, log pubblici di un workflow.

Da quel momento il titolare "ne è venuto a conoscenza" e partono le 72 ore.

## Procedura

### 1. Contenere (subito)

Prima si ferma la perdita, poi si indaga. Le azioni nei pannelli le fa Enrico.

| Che cosa è trapelato | Azione |
| --- | --- |
| Password del ruolo `tara_api` (quello dell'API) | `uv run python -m tara_api.db_role --role tara_api --verify-full` da `services/api` (sezione "Segreti" di `docs/processo.md`), poi il nuovo valore su Render |
| Password del ruolo `tara` (migrazioni, proprietario delle tabelle) | `uv run python -m tara_api.db_role`, che aggiorna il segreto di GitHub |
| Chiave segreta Supabase per la cancellazione (`TARA_SUPABASE_SECRET_KEY`) o quella e2e | Nuova chiave nel pannello di Supabase, cancellare la vecchia, aggiornare Render o la variabile del PC |
| Token di un utente | Revocare le sessioni dell'utente in Supabase Auth. **Da verificare** il modo più rapido dal pannello (logout globale o blocco dell'utente) |
| Chiave di firma dei token di Supabase | Ruotare la chiave di firma nel pannello e revocare quella vecchia. **Da verificare** l'effetto sulle sessioni già aperte |
| Deploy hook di Render o token di GHCR | Rigenerare su Render o su GitHub e aggiornare il segreto |
| Immagine o codice vulnerabile | Correggere, nuovo deploy; se serve, spegnere il servizio su Render finché non è corretto |
| Telefono perso dallo sviluppatore | Revocare le sessioni del suo account. I dati sincronizzati si ritrovano su un telefono nuovo; quelli sul telefono perso restano cifrati e Tara non li può cancellare da remoto |

Poi si conservano le prove: log, orari, commit, screenshot. Mai incollare segreti o dati personali nel registro.

**Con i dati sincronizzati, due scenari in più:**

- **Fuga dal database di Supabase:** ruotare le password dei due ruoli e la chiave segreta, controllare log e advisor nel pannello. Ci sono dati di salute leggibili: rischio elevato.
- **Un utente vede i dati di un altro:** spegnere il servizio su Render finché non è corretto (l'app continua a funzionare offline), poi un test che riproduca il caso in `tests/test_rls.py`. Rischio elevato anche per una sola riga.

### 2. Valutare il rischio (entro 24 ore)

Domande, per ogni evento:

- quali dati: dati di salute, email, identificativi, solo dati tecnici;
- quanti utenti e quali;
- i dati erano cifrati o comunque illeggibili per chi vi ha avuto accesso;
- l'accesso è certo, probabile o solo possibile;
- che conseguenze possono avere per le persone (imbarazzo, discriminazione, furto d'identità, phishing).

Esito:

| Livello | Esempio | Notifica al Garante | Comunicazione agli utenti |
| --- | --- | --- | --- |
| Rischio improbabile | Una chiave trapelata e revocata prima di qualsiasi uso, verificato dai log; dati cifrati con la chiave al sicuro | No, ma va nel registro | No |
| Rischio | Email degli utenti esposte | Sì, entro 72 ore | Valutare |
| Rischio elevato | Dati di salute leggibili da altri, anche di un solo utente | Sì, entro 72 ore | Sì, senza ingiustificato ritardo |

Con i dati di salute il rischio elevato è il caso normale, non l'eccezione.

### 3. Notificare al Garante (entro 72 ore)

Con la procedura online del Garante (www.garanteprivacy.it/regolamentoue/databreach). Se alcune informazioni mancano si notifica comunque entro le 72 ore e si integra dopo (art. 33, paragrafo 4). Oltre le 72 ore, la notifica spiega il ritardo.

Contenuto minimo (art. 33, paragrafo 3):

1. la natura della violazione, le categorie e il numero approssimativo di interessati e di registrazioni;
2. il nome e il contatto del titolare;
3. le probabili conseguenze;
4. le misure adottate o proposte, anche per attenuare gli effetti.

### 4. Comunicare agli utenti (se il rischio è elevato)

Per email, con un linguaggio semplice (art. 34). Non serve se i dati erano illeggibili (per esempio cifrati) o se le misure successive hanno eliminato il rischio elevato.

Modello:

> **Oggetto:** Tara: un problema di sicurezza che riguarda i tuoi dati
>
> Ciao,
>
> il [data] abbiamo scoperto che [che cosa è successo, in una frase]. Riguarda [quali dati: per esempio il tuo diario alimentare e il peso dal … al …].
>
> Cosa può succedere: [conseguenze probabili].
>
> Cosa abbiamo fatto: [misure: per esempio password cambiate, accesso chiuso, sessioni revocate].
>
> Cosa ti consigliamo: [per esempio accedi di nuovo; diffida di email che chiedono il tuo codice di accesso].
>
> Per qualsiasi domanda scrivi a [contatto del titolare].

### 5. Registrare (sempre)

Ogni violazione va nel registro, anche quella non notificata (art. 33, paragrafo 5).

Il registro **non sta nel repository**, che è pubblico: descriverebbe falle forse non ancora chiuse e gli utenti coinvolti. Lo tiene Enrico in un file privato, fuori dal repository, con una copia di sicurezza. Formato:

| Campo | Contenuto |
| --- | --- |
| N. | Progressivo |
| Scoperta | Data e ora; come |
| Evento | Che cosa è successo, quando è iniziato e quando è finito |
| Dati e interessati | Categorie, numero di utenti e di righe |
| Valutazione | Livello di rischio e perché |
| Contenimento | Azioni con data e ora |
| Notifica al Garante | Data e numero di protocollo, oppure perché non serve |
| Comunicazione agli utenti | Data e testo, oppure perché non serve |
| Lezioni | Che cosa cambia nel codice o nel processo, con il link alla PR |

### 6. Dopo

- una PR che corregge la causa, con un test se possibile;
- aggiornare la DPIA se il rischio era sottovalutato;
- rileggere questa procedura se un passo non ha funzionato.

## Scenari da aggiungere

- **Con i backup:** backup cifrato esposto (rischio improbabile se la chiave privata è al sicuro) o chiave privata persa.
- **Con le funzioni AI:** incidente presso il fornitore AI.
