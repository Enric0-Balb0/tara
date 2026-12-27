# Guida ai testi

Vale per tutto ciò che si legge o si ascolta nell’app. Nata il 23/12/2026 da una segnalazione di Enrico dopo la prova sul telefono; chi scrive un testo nuovo parte da qui.

## Tono
Neutro, breve, chiaro anche letto da solo. L’app informa, non conversa. Il tu serve solo per un’azione («Inserisci il nome») o un possesso («I tuoi dati»); altrimenti forma nominale o impersonale. Mai l’app in prima persona («non riesco», «ti propongo»), mai telefono o server come persone («si sveglia»). Mai giudizi su cibo, peso o target, né lodi né colpe.

## Forme

| Elemento | Forma | Esempio |
| --- | --- | --- |
| Titolo | Nome comune, maiuscola solo iniziale, senza punto | Colori dei macronutrienti |
| Pulsante | Verbo, con oggetto se serve; mai oltre il 20% in più | Aggiungi pesata |
| Campo | Nome del dato, unità tra parentesi | Peso finale (g) |
| Descrizione | Una frase: che cosa contiene o a che cosa serve. Se il titolo basta, si toglie | Pulsanti in Oggi: da uno a tre valori, tra 50 e 2000 ml. |
| Conferma (domanda) | Infinito + oggetto; poi l’effetto; il pulsante ripete il verbo | Eliminare la ricetta? · Elimina |
| Esito positivo | Nome + participio, senza esclamativi | Pasto registrato |
| Errore in avviso | Titolo «Impossibile + verbo + oggetto»; testo: causa nota e rimedio, altrimenti «Riprova.» | Impossibile salvare il pasto · Riprova. |
| Errore in riga | Le stesse parole in una frase | Impossibile salvare il pasto. Riprova. |
| Campo non valido | «Inserisci…» + formato o limiti | Inserisci un’altezza tra 120 e 230 cm. |
| Stato vuoto | «Nessun…» + come iniziare, se non è già evidente | Nessuna ricetta |
| Attesa | Nome + «in corso…» | Download degli alimenti in corso… |
| Avviso o nota | Fatto, poi conseguenza. Niente «se lo spegni» | Gli alimenti restano salvati anche se l’opzione è disattivata. |

I limiti numerici vengono sempre dal codice, non da questi esempi.

**Lettore dello schermo:** stesse parole del testo visibile, più ciò che si vede soltanto (pasto, unità, stato). Unità per esteso.
**Segni:** ’ e « » nei testi nuovi; «…» solo per le attese. Segnaposto `${...}` e singolare/plurale restano identici; gli accordi si ricontrollano se cambia il nome («voce salvata» → «alimento salvato»).
**Testi legali** (consenso, privacy, esportazione, eliminazione, uscita): cambia la forma, mai un fatto. Restano «scegli di fornire», dove sono i dati, che cosa si perde e che cosa resta. I testi della schermata del consenso stanno anche in `docs/privacy/consenso.md`. I nomi dei pulsanti citati nell’informativa cambiano solo insieme all’informativa.

## Glossario

| Si usa | Per | Non si usa |
| --- | --- | --- |
| **Obiettivo e dati personali** | La schermata con obiettivo, età, altezza, peso, attività, nome. Nel testo: «dati», «dati personali» | Obiettivo e misure, misure |
| **obiettivo** | Solo Cut, Mantenimento, Bulk | obiettivo per kcal, macro o acqua |
| **target** | I valori giornalieri di kcal, macro e acqua | obiettivi della giornata |
| **tipo di giornata** | Allenamento, Riposo: sempre per esteso | giornata, tipo |
| **giornata / giorno** | Giornata: ciò che è registrato in una data. Giorno: la data | |
| **alimento** | Ogni elemento di pasto, piano o pasto salvato, ricette comprese | voce |
| **registrazione** | Un elemento del diario in generale (calendario, conferme di eliminazione) | voce del diario, qualcosa |
| **aggiungere** | Inserire in un elenco: pasto, piano, ricetta, Dispensa | mettere |
| **registrare** | Segnare come consumato o misurato: pasto salvato, peso, acqua. Stato: «registrato» | scrivere, segnare |
| **previsto / confermare** | Previsto: alimento del piano non ancora registrato. Confermare: registrarlo («Conferma», «Conferma tutto») | pianificato, registra come da piano |
| **abituale** | Alimento registrato in quel pasto nei 14 giorni prima: «Abituali a pranzo» | frequente, suggerito, consigliato |
| **copiare** | Ripetere un pasto o una giornata interi: «Copia da ieri»; o un alimento in un altro pasto: «Copia in Cena»; nel Piano anche in un altro tipo di giornata. Gli alimenti scelti con «Da un altro giorno» si aggiungono | duplicare (resta per le ricette) |
| **pasto / pasto salvato** | Pasto: Colazione, Pranzo… Pasto salvato: gruppo riutilizzabile, sempre per esteso fuori dalla sua sezione | |
| **Dispensa** | La raccolta personale: alimenti, ricette, pasti salvati | il mio catalogo, database |
| **preferito** | Alimento personale o ricetta con la stella, in cima alla ricerca vuota. Per un alimento trovato con la ricerca si dice «Aggiungi alla Dispensa» | |
| **peso finale** | Peso della ricetta pronta, con o senza cottura. «Crudo» e «cotto» restano solo come stato dell’alimento | peso da cotto, resa |
| **pesata** | Una misurazione del peso. Azione: «Registra peso» | pesati |
| **totale / totali** | Somme: «kcal totali» | in tutto, tutta |
| **parziale** | Totale a cui manca qualche valore (≥) | è un minimo |
| **rimuovere** | Togliere da un elenco | togliere |
| **eliminare** | Distruggere un elemento o l’account | sparire, cancellazione dell’account |
| **cancellare** | Solo i dati dal dispositivo e il testo di un campo | |
| **non disponibile** | Elemento eliminato altrove | non c’è più |
| **dispositivo** | Solo se conta dove sono i dati. Nel tema: «Sistema» | questo telefono |
| **promemoria** | La notifica di Tara e la sua pagina. «Attiva i promemoria», «Non arrivano» | avviso, allarme, reminder |
| **fascia di silenzio** | Le ore in cui i promemoria arrivano senza suono né vibrazione | non disturbare |
| **sincronizzazione** | L’invio e la ricezione dei dati. «Nuovo tentativo automatico» | giro, riprovo da solo |
| **inserire** | Compilare un campo | scrivere (tranne la parola di conferma ELIMINA) |
| **spostare** | Passare un alimento da un pasto a un altro: «Sposta in Cena», «Alimento spostato a Cena» | cambiare pasto |

Invariati: Oggi, Piano, Dispensa, Andamento, Cut, Bulk, Grammi, Pezzi, Età, unità e numeri.

## Prima e dopo

| | Prima | Dopo |
| --- | --- | --- |
| 1 | Obiettivo e misure | Obiettivo e dati personali |
| 2 | Calcola i target dalle tue misure | Dati per il calcolo dei target |
| 3 | Tutto salvato · 18:20 | Dati aggiornati · 18:20 |
| 4 | Esci e cancella i dati da questo telefono | Esci e cancella i dati dal dispositivo |
| 5 | Prepari cosa mangi in ogni pasto: in Oggi lo confermi con un tocco. | Alimenti previsti per ogni pasto, da confermare in Oggi. |
| 6 | Alimenti con i loro grammi, uniti in un piatto solo. | Piatti con più ingredienti e valori nutrizionali calcolati. |
| 7 | Alimenti e ricette che mangi insieme, da registrare con un tocco. | Gruppi di alimenti e ricette da registrare insieme. |
| 8 | Voce non salvata · Il telefono non è riuscito a salvarla. Riprova. | Impossibile aggiungere l’alimento · Riprova. |
| 9 | Le voci già nel diario restano, con i valori di quando le hai registrate. | Le registrazioni già nel diario restano, con i valori originali. |
| 10 | Peso da cotto (g) | Peso finale (g) |
| 11 | Pesati | Registra peso |
| 12 | Partiamo da te / Qualche misura / Ecco da dove partire | Nome e obiettivo / Dati personali / Target proposti |
| 13 | Il server non risponde o sei offline. Riprovo da solo. | Server non raggiungibile o connessione assente. Nuovo tentativo automatico. |
| 14 | ≥: alcune voci non hanno questo valore, il totale è un minimo. | ≥ indica un totale parziale: il valore manca in alcuni alimenti. |
| 15 | La barretta dice quanto del target di calorie hai registrato. | La barra indica la quota registrata del target di calorie. |
