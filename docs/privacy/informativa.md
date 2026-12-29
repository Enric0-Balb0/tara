Versione: 2026-12-27

> Bozza scritta per un'app personale, non un parere legale: va riletta da un professionista prima di aprire Tara a persone diverse dallo sviluppatore o di pubblicarla sugli store.

# Informativa sul trattamento dei dati personali di Tara

Tara è un'app per tenere il diario alimentare, il peso, l'acqua, gli integratori e gli obiettivi di chi si allena. Questa informativa spiega quali dati tratta, perché, dove li tiene, per quanto tempo e quali diritti hai (artt. 13 e 14 del Regolamento UE 2016/679, "GDPR").

## 1. Titolare del trattamento

[TITOLARE: nome e contatto da completare prima della pubblicazione]

Per qualsiasi domanda sui tuoi dati, o per esercitare i tuoi diritti, scrivi al contatto qui sopra.

## 2. Quali dati trattiamo

**Dati relativi alla salute (art. 9 GDPR).** Per prudenza Tara tratta come dati di salute tutto ciò che inserisci nell'app:

- il diario alimentare, con alimenti, quantità, date e pasti;
- il peso e il suo andamento, comprese le proteine per chilo;
- l'acqua bevuta;
- gli integratori che scegli di inserire: nome, marca, dose, quando e per quanto tempo li prendi, la nota, i valori dell'etichetta e, giorno per giorno, se li hai presi. La nota è libera: non serve scriverci malattie o farmaci;
- l'obiettivo (Cut, Mantenimento o Bulk) e le misure che scegli di dare: sesso usato per il calcolo, anno di nascita (ricavato dall'età che scrivi), altezza e allenamenti a settimana;
- i tipi di giornata (per esempio Allenamento e Riposo), i target di calorie e macronutrienti e il piano alimentare;
- le ricette, i pasti salvati, gli alimenti personali e i preferiti, che possono rivelare abitudini o scelte alimentari legate alla salute o alle convinzioni;
- le impostazioni dell'app (per esempio gli incrementi dell'acqua, i pasti della giornata, gli orari dei promemoria e la fascia di silenzio).

**Il nome.** Puoi dire a Tara come ti chiami: è facoltativo, compare solo nell'app, mai nell'immagine della giornata che condividi, e si conserva come le altre impostazioni.

**Dati dell'account.** L'indirizzo email con cui accedi, un identificativo dell'utente (pseudonimo) con la data del primo accesso e i token della sessione, che restano sul telefono finché non esci. Se elimini l'account, sul server restano solo l'identificativo pseudonimo e la data dell'eliminazione (sezione 7).

**Fotocamera.** Serve solo a leggere i codici a barre, se lo permetti. Il riconoscimento avviene sul telefono: le immagini non vengono salvate né inviate.

**Dati tecnici.** I server dei fornitori (sezione 6) registrano l'indirizzo IP e l'ora delle richieste, per sicurezza e per far funzionare il servizio. I log del server di Tara registrano solo il tipo di richiesta (per esempio "ricerca di un prodotto per codice a barre", senza il codice), l'esito, la durata e un identificativo casuale della richiesta: niente codici a barre, ricerche, token, email né indirizzi IP.

**Il consenso.** Quando acconsenti, Tara registra la versione di questa informativa, la data e l'ora, la tua dichiarazione di avere almeno 18 anni e la versione dell'app. Se revochi, registra la data della revoca.

Tara **non** usa i tuoi dati per pubblicità o marketing, non li vende e non prende decisioni automatiche che abbiano effetti giuridici su di te: i suggerimenti dell'app sono proposte che confermi tu.

## 3. Perché li trattiamo (finalità)

- Far funzionare l'app: registrare quello che mangi e bevi, gli integratori, il peso e gli obiettivi, e mostrarti totali, andamenti e progressi.
- Proporti calorie e macronutrienti da cui partire, a partire dall'obiettivo e dalle misure. Il calcolo usa una formula pubblica (Mifflin-St Jeor) e si fa sul telefono: per farlo non inviamo dati a nessuno. È una stima, non una prescrizione, e vale solo se la confermi. Le domande si possono saltare, e dal Profilo si possono rifare.
- Ricordarti gli integratori agli orari che scegli, se attivi i promemoria. Sono spenti finché non li attivi, e si attivano su ogni telefono a parte.
- Gestire l'accesso al tuo account, con un codice via email.
- Proteggere il servizio e correggere i malfunzionamenti, senza leggere il contenuto dei tuoi dati di salute.

## 4. Base giuridica

- **Dati di salute:** il tuo **consenso esplicito** (art. 9, paragrafo 2, lettera a, GDPR), che dai nella schermata "I tuoi dati" dopo il primo accesso, separato dall'accesso stesso e mai già selezionato.
- **Account e funzionamento del servizio:** l'esecuzione del servizio che hai chiesto (art. 6, paragrafo 1, lettera b, GDPR).
- **Sicurezza:** il legittimo interesse a tenere il servizio sicuro (art. 6, paragrafo 1, lettera f, GDPR), limitato ai dati tecnici.

Senza il consenso ai dati di salute Tara non può funzionare: puoi rifiutarlo, ma allora non puoi usare l'app.

## 5. Dove stanno i dati

- **Sul tuo telefono.** Tutti i dati che inserisci stanno nel database dell'app sul telefono. Il database è cifrato (SQLCipher) con una chiave tenuta nel portachiavi del telefono (Android Keystore, iOS Keychain), e la sessione di accesso è cifrata con AES-256-GCM, con una chiave nello stesso portachiavi. Se hai usato una versione di Tara senza cifratura e il passaggio al database cifrato non riesce, Tara usa per quella volta il database in chiaro e riprova a ogni avvio: in Profilo → Privacy e consensi la riga "Dati sul telefono" ti dice se i dati sono cifrati. Se la chiave va persa, Tara ti avvisa, mette da parte il vecchio file (che senza la chiave non si legge) e riparte da vuoto; "Esci e cancella i dati dal dispositivo" cancella anche quel file.
- **Sul server di Tara, nell'Unione europea.** Dopo il tuo consenso Tara sincronizza da sola: una copia dei tuoi dati, comprese le registrazioni del consenso, va nel database di Supabase nella regione `eu-central-1` (Francoforte, Germania), protetta in modo che ogni utente veda solo i propri dati. Serve a ritrovarli su un telefono nuovo. Il server dell'app (Render, Francoforte) li riceve solo in transito. Nello stesso database ci sono l'identificativo del tuo account con la data del primo accesso e, se elimini l'account, la traccia dell'eliminazione (sezione 7).
- **Solo sul telefono** resta il codice a barre che associ a un alimento personale: non viene sincronizzato, quindi su un telefono nuovo va inserito di nuovo. Ci restano anche la nota di quali traguardi Tara ti ha già segnalato, che si ricava dagli altri dati e serve a non ripetersi, se i promemoria sono attivi su questo telefono e quali sono stati programmati.
- **Nelle notifiche del telefono, se attivi i promemoria.** I promemoria nascono sul telefono: nessun server li invia e non serve la connessione. Per mostrarli all'ora giusta, Tara affida ad Android quelli dei prossimi 14 giorni:
  - **che cosa contengono:** il momento (per esempio "Colazione", con il nome che hai dato al pasto) e quanti integratori sono previsti. I nomi degli integratori compaiono solo se attivi "Nomi degli integratori". La scelta vale su tutti i telefoni con i promemoria attivi: se la cambi su un altro, qui si aggiorna quando Tara si apre e lo viene a sapere. Le dosi non compaiono mai;
  - **dove stanno:** in un file dell'app fuori dal database cifrato. Le altre app non possono aprirlo e non entra nel backup Google;
  - **chi può leggerli:** chi vede lo schermo, anche bloccato se le impostazioni di Android lo permettono, e le app o gli orologi a cui hai dato accesso alle notifiche. Se hai attivato la cronologia delle notifiche di Android, ne resta una copia anche lì, e Tara non può cancellarla;
  - **quando si cancellano:** se disattivi i promemoria, esci dall'account, cancelli i dati, elimini l'account o revochi il consenso. Se la revoca o l'eliminazione avviene su un altro telefono, qui si cancellano quando Tara si apre e lo viene a sapere.
- L'email dell'account sta in Supabase Auth, nella stessa regione.
- **Backup automatico di Android.** Il backup automatico di Android è disattivato per i dati di Tara: il database e la sessione non entrano nel backup Google del tuo account. Se hai installato una versione precedente, una copia fatta allora può essere ancora nel tuo backup Google: "Esci e cancella i dati dal dispositivo" non la tocca, la puoi eliminare dalle impostazioni di backup del tuo account Google.

## 6. Fornitori (responsabili del trattamento)

| Fornitore | Che cosa fa | Dati | Dove |
|---|---|---|---|
| Supabase Inc. | Accesso (Supabase Auth) e database dei dati sincronizzati | Email, IP, dati sincronizzati (compresi quelli di salute) | UE (Francoforte); assistenza dagli Stati Uniti con le clausole contrattuali tipo (SCC) |
| Render Services Inc. | Server dell'app | Dati in transito, IP, log tecnici | UE (Francoforte); certificazione EU-US Data Privacy Framework da verificare |
| Brevo (Francia) | Invio del codice di accesso | Email e codice; aperture dell'email contate in forma anonima | UE secondo Brevo; il contratto ammette trattamenti fuori dall'UE con garanzie (SCC o Data Privacy Framework) |

**Google (ML Kit).** Il lettore di codici a barre usa una libreria di Google che lavora sul telefono. Secondo Google le immagini e i codici letti non vengono inviati, ma la libreria manda a Google metriche tecniche: modello del telefono e versione di Android, nome e versione dell'app, un identificativo dell'installazione non pensato per identificare te o il telefono, tempi ed errori. Il ruolo di Google e il luogo in cui tiene queste metriche sono da verificare. Se non usi lo scanner puoi scrivere il codice a mano.

**Open Food Facts** non riceve dati personali: quando cerchi un codice a barre, o quando Tara aggiorna la categoria di un prodotto che hai già salvato, il server di Tara chiede il prodotto inviando solo il codice a barre, senza la tua email, il tuo identificativo o il tuo IP.

Le funzioni con intelligenza artificiale non sono ancora attive. Prima di attivarle questa informativa verrà aggiornata e ti verrà chiesto un consenso separato.

## 7. Per quanto tempo li conserviamo

| Dato | Conservazione |
|---|---|
| Dati di salute e dell'account | Finché tieni l'account. Con "Esci e cancella i dati dal dispositivo" spariscono dal telefono, ma la copia già sincronizzata resta sul server e torna al prossimo accesso; con "Elimina l'account" spariscono subito dal server, email compresa, e poi dal telefono (sezione 8). |
| Registrazioni del consenso | Come prova del consenso dato e revocato: sul telefono (e in una copia vecchia del backup di Android, se esiste: sezione 5) fino a "Esci e cancella i dati dal dispositivo" o a "Elimina l'account"; sul server finché tieni l'account. |
| Righe eliminate, tenute per la sincronizzazione | 30 giorni da quando arrivano al server, poi si tolgono alla prima sincronizzazione utile. Se smetti di usare l'app restano fino al tuo prossimo utilizzo o all'eliminazione dell'account. |
| Backup dei server | Oggi Tara non ne fa. Quando ci saranno, al massimo 30 giorni. |
| Log tecnici | Secondo i fornitori (durata da verificare). I log del server di Tara non contengono il contenuto dei tuoi dati (codici a barre, ricerche, token, email) né il tuo indirizzo IP. |
| Registro degli accessi di Supabase Auth | Secondo il piano di Supabase. |
| Email con il codice di accesso | Brevo tiene per 1 mese il registro degli invii (indirizzo, data, oggetto), non il testo con il codice. |
| Traccia dell'eliminazione dell'account | Solo l'identificativo pseudonimo dell'account e la data dell'eliminazione, senza email né dati di salute. Senza scadenza, per due motivi: se un giorno si ripristina un backup del server fatto prima dell'eliminazione, l'eliminazione si applica di nuovo e i tuoi dati non tornano; e un token di accesso emesso prima dell'eliminazione, che resta valido fino alla sua scadenza, viene rifiutato dalle funzioni che leggono o scrivono dati personali (oggi la lettura del tuo account). |

## 8. I tuoi diritti

Puoi chiedere in qualsiasi momento (artt. 15-22 GDPR):

- l'**accesso** ai tuoi dati e una copia;
- la **rettifica** dei dati sbagliati: quasi tutto si corregge direttamente nell'app;
- la **cancellazione** dei dati e dell'account;
- la **limitazione** del trattamento;
- la **portabilità**: una copia dei tuoi dati in un formato leggibile da una macchina (JSON);
- l'**opposizione**, nei casi previsti dalla legge.

Nell'app, in Profilo → Privacy e consensi, trovi lo stato del tuo consenso, la revoca e l'eliminazione dell'account. Per accesso e portabilità: **Profilo → Privacy e consensi → Scarica i miei dati**. Senza un consenso valido (mai dato, revocato o dato a una versione precedente di questa informativa) il Profilo non si apre: "Scarica i miei dati" ed "Elimina l'account" si raggiungono dalla schermata del consenso, con **Scarica o elimina i tuoi dati**. Con "Scarica i miei dati" Tara crea un file JSON (`tara-export`, versione 1) con tutti i tuoi dati che stanno su questo telefono, senza le righe eliminate, e lo passa al foglio di condivisione del telefono perché tu lo salvi o lo invii dove vuoi; il file temporaneo resta nella memoria temporanea dell'app (non visibile alle altre app) fino al prossimo export o finché non esci ("Esci" o "Esci e cancella i dati"), perché l'app che scegli per salvarlo o inviarlo può leggerlo anche dopo che il foglio di condivisione si è chiuso. Per ciò che non sta sul telefono scrivi al contatto della sezione 1.

**Eliminare l'account.** Profilo → Privacy e consensi → Elimina l'account oppure, senza consenso, schermata del consenso → Scarica o elimina i tuoi dati → Elimina l'account. Tara chiede due conferme: la seconda è scrivere ELIMINA. Poi:

1. il server cancella in un colpo solo il tuo account e tutti i dati collegati che tiene, e registra la traccia dell'eliminazione (sezione 7);
2. il server cancella il tuo utente da Supabase Auth, con l'email;
3. solo dopo la conferma del server, Tara cancella i tuoi dati dal telefono ed esce.

Se il secondo passo non riesce, i dati sul server restano cancellati e Tara ti chiede di riprovare; se non hai connessione, sul server e sul telefono non cambia niente. L'eliminazione non si può annullare. Non tocca una eventuale copia vecchia nel backup Google del tuo telefono (sezione 5), che puoi eliminare dalle impostazioni del tuo account Google.

## 9. Revoca del consenso

Puoi revocare il consenso quando vuoi, con la stessa facilità con cui l'hai dato: Profilo → Privacy e consensi → Revoca il consenso. Dopo la revoca Tara si ferma e ti chiede di nuovo il consenso al prossimo uso; i promemoria programmati si cancellano, la sincronizzazione si ferma e il server riceve solo la revoca. I dati già inseriti restano sul telefono e sul server finché non li cancelli. Per scaricarli o cancellarli non devi dare di nuovo il consenso: dalla schermata del consenso, "Scarica o elimina i tuoi dati" ti dà "Scarica i miei dati", per quelli che stanno su questo telefono, ed "Elimina l'account", che li toglie dal server e dal telefono (sezione 8). Se vuoi toglierli solo dal telefono: "Rifiuto" → "Esci e cancella i dati"; la copia già sincronizzata resta sul server. La revoca non rende illecito quello che è stato fatto prima (art. 7, paragrafo 3, GDPR).

## 10. Reclamo al Garante

Se pensi che il trattamento dei tuoi dati violi il GDPR puoi presentare un reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it) o all'autorità del Paese europeo in cui vivi o lavori.

## 11. Minori

Tara è solo per chi ha **almeno 18 anni**: lo dichiari quando dai il consenso. I contenuti su dieta, peso e obiettivi corporei non sono adatti ai minori.

## 12. Modifiche a questa informativa

La versione è nella prima riga di questo documento. Se cambiano le finalità o i dati trattati, Tara ti chiede di nuovo il consenso alla nuova versione prima di continuare; per le modifiche minori ti avvisa nell'app.
