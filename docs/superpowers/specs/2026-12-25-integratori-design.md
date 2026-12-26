# Integratori: progetto

Requisiti: RF-80, RF-81, RF-82, RF-84 (solo i dati). Proposta approvata da Enrico il 25/12/2026.

## Perché

Enrico prende integratori a orari diversi e solo in certi giorni. Vuole dire una volta che cosa prende, quando e per quanto, e nel diario mettere **una spunta** per dire che li ha presi tutti, senza inserirli a mano.

## Obiettivi

1. Una pagina «Integratori»: dose, pasti o momenti, giorni, durata.
2. In Oggi una riga sola con «Tutti presi»; l'eccezione si segna aprendo la riga.
3. Cambiare o sospendere non riscrive i giorni passati.
4. Funziona con più telefoni e con telefoni non ancora aggiornati.

**Fuori da questa versione:** notifiche (RF-150), scorta e riordino (RF-83, RF-156), cicli con pause, storico dell'aderenza, somma dei nutrienti e limiti EFSA, lettura dell'etichetta da foto, condivisione con il coach.

**Anti-obiettivi:** proporre dosi o dare consigli medici; far sembrare «non preso» un giorno semplicemente non segnato; contare due volte proteine o calorie.

## Approcci

| Approccio | Pro | Contro |
|---|---|---|
| **Tabelle proprie, spunta per la giornata** (scelto) | un tocco al giorno; i pasti restano puliti; niente doppi conteggi | la spunta non ricorda il pasto giusto |
| Spunta per pasto | la riga sta dove serve | da 2 a 5 tocchi al giorno |
| Integratori come alimenti del Piano (RF-80 com'era) | riusa voci previste e «Conferma» | capsule senza grammi, pasti affollati, la spunta scriverebbe calorie |

Le proteine in polvere e tutto ciò che ha calorie da contare **restano alimenti** (scelta di Enrico).

## Dati

Due tabelle sincronizzate, senza chiavi esterne fra loro, come `diary_entry.food_id`.

**`supplement`**: `id, user_id, name, brand, kind, note, schedule, label_values, created_at, updated_at, deleted_at`

- `kind`: codice dell'elenco dei tipi, vuoto per un nome libero.
- `schedule` (JSON): `{ "versions": [ { from, to, dose, unit, times: [{ id, moment, meal }], days } ] }`.
  - Per una data vale l'ultima versione con `from` ≤ data, se la data non supera `to`. `to` vuoto: sempre. Un `to` prima di `from`: mai in vigore (sospeso il giorno stesso).
  - `moment`: `wake`, `meal` (con `meal`, l'id del pasto), `pre_workout`, `post_workout`, `bedtime`.
  - `days`: `{kind:"all"}`, `{kind:"week",days:[0..6]}` (0 = lunedì, come `weekdayOf`) o `{kind:"types",ids:[…]}`.
  - L'`id` di un momento resta lo stesso da una versione all'altra finché il posto è lo stesso.
- `label_values` (JSON o vuoto): `{ per, values: { codice: quantità } }`, copiati dall'etichetta per `per` unità di dose. La provenienza è sempre l'etichetta.

La storia sta in una riga sola, come i giorni della settimana (RF-164): vince l'ultima scrittura per intero, quindi due telefoni senza rete non creano mai due programmi dello stesso integratore.

**`supplement_intake`**: `id, user_id, date, supplement_id, dose_id, status, supplement_name, place, dose, unit, created_at, updated_at, deleted_at`

- Una riga viva per `(user_id, date, dose_id)`, dove `dose_id` è l'`id` del momento. È la chiave naturale della sincronizzazione.
- `status`: `taken` o `skipped`. Nessuna riga: non segnato.
- Nome, posto, dose e unità sono una copia del momento (principio 7).

## Regole

- **Modifica e sospensione** valgono da oggi, o da domani se oggi quell'integratore ha già un segno. «Riprendi» riparte con l'ultima configurazione scelta, senza fine; se non era ancora cominciato tiene l'inizio scelto. La scheda riapre sempre l'ultima scelta, anche se vale da domani, e risalvarla non tocca il programma. Uno sospeso con oggi già segnato sta subito tra i sospesi.
- **Un programma scritto da un'app più recente** si legge come vuoto ma non si riscrive: la scheda chiede di aggiornare l'app.
- **Inizio** modificabile solo finché l'integratore non è iniziato; la fine, sempre.
- **«Tutti presi»** segna i non segnati; se qualcuno è «non preso» il pulsante diventa «Segna gli altri» e non lo tocca. Subito dopo c'è «Annulla», come per l'acqua, finché non si cambia giorno o schermata.
- Un tocco su una voce: non segnata → presa → non presa → presa.
- **Giorni futuri:** l'elenco si vede, non si segna. **Giorni passati:** si segnano.
- **Tipo di giornata:** la regola di RF-51 e RF-164. Se cambia, le assunzioni già segnate restano in elenco. Un tipo eliminato non corrisponde più a niente e la pagina lo dice. Con un tipo solo la scelta «Per tipo» non c'è.
- **Pasti:** il legame è l'id, quindi la rinomina segue. Un pasto archiviato o eliminato porta l'integratore in «Da assegnare», in Oggi e nella pagina. Un pasto usato solo da un integratore si archivia, non si elimina.
- **Eliminare** un integratore toglie anche le proposte; i giorni già segnati restano.
- **Calorie, macro, immagine della giornata, calendario e traguardi** non cambiano.
- Cercando proteine in polvere, gainer o maltodestrine l'app spiega che si registrano come alimento.

## Elenco dei tipi

Circa 120 voci nell'app, con nome, sinonimi, categoria e forma più comune, **senza dosi**. I nomi vengono dall'elenco ministeriale «Altri nutrienti e altre sostanze ad effetto nutritivo o fisiologico» (ottobre 2022) e dalle vitamine e dai minerali ammessi negli integratori (direttiva 2002/46/CE). Un prodotto qualsiasi si aggiunge con il nome o con il codice a barre (Open Food Facts: solo nome e marca).

Scartati: il registro dei prodotti notificati (oltre 150.000, nessun file né licenza trovati), Open Food Facts come elenco (1.358 in Italia, in gran parte barrette e bevande) e DSLD (CC0, ma prodotti degli USA).

## Sincronizzazione

- Un telefono non aggiornato ignora le tabelle che non conosce ma fa avanzare il cursore: dopo l’aggiornamento non le riceverebbe più. La migrazione 22 chiede quindi un pull completo (`resync`, lo stesso di una modifica scartata), non un cursore azzerato: così non tornano righe eliminate altrove e già purgate dal server.
- Al primo ripristino l'unione per nome cambia gli id di pasti e tipi anche dentro `schedule`, come per la settimana.
- Il server va pubblicato prima dell'app.

## Privacy

Gli integratori sono dati di salute, già coperti dalla finalità del consenso, ma l'informativa va aggiornata: versione nuova, consenso richiesto una volta. Tutti i telefoni si aggiornano insieme. Export, uscita e cancellazione dell'account coprono le due tabelle.
