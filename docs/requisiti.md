# Tara — Documento dei requisiti

Nato il 22 ottobre 2026, aggiornato con ogni PR che cambia un requisito · Enrico

> Copia nel repository del documento vivo su Claude Docs:
> https://claude.ai/artifact/Ks8ELqYdsPiqUY8gtM2tGg
> Se le due versioni divergono, aggiorna questa copia nello stesso commit della modifica che la rende necessaria.

## Scopo e principi

L'app sostituisce la versione gratuita di FatSecret per il tracciamento della dieta di un bodybuilder. È interamente in italiano, include di base lettura etichette, ricette, pasti salvati e contatore acqua, e usa l'AI solo dove toglie lavoro.

**Utente target.** Chi pesa gli alimenti e conosce le grammature di ciò che mangia. Nella prima fase l'utente è uno solo; in seguito una cerchia ristretta di amici.

**Principi di prodotto**

1. Velocità d'inserimento prima di tutto: registrare un alimento noto richiede meno passaggi che su FatSecret.
2. I valori nutrizionali arrivano sempre da una fonte tabellare (etichetta, Open Food Facts, tabelle di composizione). L'AI trascrive, riconosce e stima quantità, ma non genera valori nutrizionali.
3. Ogni valore nutrizionale ha provenienza e confidenza; un dato mancante non vale zero.
4. L'AI propone, l'utente conferma: nessuna scrittura nel diario senza conferma.
5. Predisposizione multi-utente dal primo giorno, anche con un solo utente.

**Fuori scopo per ora:** funzioni social, piani alimentari generati, tracciamento degli allenamenti, pagamenti, invio di dati a Open Food Facts.

**Notazione.** Ogni requisito ha un ID, una priorità (M indispensabile, S importante, C desiderabile) e la fase della roadmap in cui entra (F0–F5).

## Glossario

| Termine | Definizione |
| --- | --- |
| Alimento generico | Alimento senza marca preso da una tabella di composizione, es. "albume d'uovo crudo". |
| Prodotto di marca | Alimento confezionato, da barcode o etichetta, collegato al suo alimento generico. |
| Ricetta | Alimento composto da ingredienti con grammature a crudo, es. "pancake1". |
| Pasto salvato | Alimenti e ricette che si mangiano insieme, da registrare con un tocco, es. "colazione solita". |
| Voce di diario | Un alimento registrato con quantità, data e slot pasto. |
| Slot pasto | Posizione nella giornata (pasto 1…n), con numero e nomi configurabili. |
| Piano | Per ogni tipo di giornata, i pasti con alimenti e grammi decisi dall'utente o dal suo coach; il diario del giorno parte da qui. |
| Voce prevista | Voce del piano non ancora confermata nel diario; diventa registrata con un tocco. |
| Dispensa | Gli alimenti che l'utente ha inserito o aggiunto dal catalogo, divisi per categoria, con ricette e pasti salvati. |
| Tipo di giornata | Profilo di target nutrizionali e di attività: ON, OFF, High o altri definiti dall'utente. |
| Fase della dieta | Periodo con obiettivo e tasso di variazione del peso: bulk, cut, mantenimento, reverse, mini-cut, diet break. |
| Stack integratori | Integratori in uso, ciascuno con dose, momento della giornata e giorni di assunzione. |
| NEAT | Dispendio da attività non legata all'allenamento, misurato tramite i passi giornalieri. |
| Biofeedback | Valutazione soggettiva giornaliera (1–5) di fame, energia, sonno, digestione, pump e stress. |
| Check-in | Riepilogo settimanale di peso, aderenza, attività, biofeedback, misure e foto. |
| Provenienza | Origine di un valore nutrizionale: etichetta, Open Food Facts, riferimento, stimato, manuale. |
| Copertura | Quota delle kcal registrate per cui un nutriente ha un valore noto. |

## Catalogo alimenti e inserimento prodotti

Un nuovo prodotto entra nel catalogo da barcode, foto dell'etichetta o inserimento manuale, sempre attraverso un form precompilato da confermare.

### Catalogo

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-01 | Catalogo di alimenti generici importato da CIQUAL 2025 con nomi in italiano. Gli alimenti comuni che CIQUAL non ha, i minerali che non pubblica e i valori che due tabelle smentiscono arrivano da BLS 4.0 (USDA FoodData Central per ciò che manca anche lì), scelti uno per uno: mai una seconda tabella intera (decisione del 25/12/2026). | M | F0 |
| RF-02 | Prodotti di marca con nome, marca, categoria, barcode, unità base (g o ml), porzione dichiarata e alimento generico di riferimento. Fatti: nome, marca, unità, porzione (grammi o ml e nome facoltativo, che nel foglio della quantità è il peso di un pezzo, RF-41, e la scorciatoia «1 vasetto · 150 g»); la categoria è quella di RF-05; resta da fare il generico di riferimento (RF-17). | M | F1 |
| RF-03 | Valori nutrizionali salvati per 100 g o 100 ml, un record per nutriente con provenienza e confidenza. | M | F0 |
| RF-04 | Varianti crudo e cotto come alimenti distinti, etichettate nella ricerca; il crudo è la variante predefinita. Un alimento personale nuovo, a mano o dal barcode, si pesa così com'è (n.a.) e il form non chiede lo stato: la variante cotta di un prodotto è un altro alimento; uno già salvato come crudo o cotto tiene il suo stato anche dopo una modifica. Si registra l'alimento scelto nella ricerca: aggiungendolo a un pasto non si cambia tra crudo e cotto, che restano due risultati, prima il crudo (deciso da Enrico il 19/12/2026 dopo la prova sul telefono). | M | F1 |
| RF-05 | Categoria scelta da una tassonomia fissa, non testo libero. Fatta sul telefono per la Dispensa: quindici categorie, ricavate dal nome dell'alimento e modificabili dalla sua scheda (la scelta si sincronizza); sui 3484 alimenti del catalogo coincide con il gruppo ufficiale di CIQUAL nell'89% dei casi, e gran parte del resto sono piatti composti (23/12/2026, segnalazione di Enrico dalla prova sul telefono). Dal 29/12/2026 regge meglio i nomi commerciali letti con lo scanner («85% Cacao Fondente»): gusti, ingredienti e tagli cedono alla parola che dice che cos'è l'alimento. Un prodotto trovato con il codice a barre prende la categoria di Open Food Facts, tradotta dal server; se manca vale il nome, e la scelta a mano vince sempre. Vale quando si aggiunge il prodotto: per quelli già salvati Tara non chiede niente da sola (deciso da Enrico il 29/12/2026). | M | F1 |
| RF-06 | Correzione di qualsiasi valore; la correzione resta nel catalogo personale e prevale sulla fonte esterna. | M | F1 |
| RF-07 | Ricerca con in testa le marche usate di recente, poi l'alimento generico. Gli alimenti di nicchia del catalogo stanno dopo tutti gli altri (cavallo e struzzo, uova di quaglia e simili, selvaggina, salumi e formaggi regionali francesi) o non compaiono (rane e lumache, frattaglie come trippa e cervella, varietà di Martinica e Réunion, acque minerali non italiane, prodotti per neonati): l'elenco, riletto a mano, è `pipelines/catalog/data/ricerca.csv`. Nessuno si cancella: diario, piani, ricette e preferiti che li citano continuano a funzionare (25/12/2026, scelta di Enrico). | M | F1 |
| RF-08 | Densità opzionale per convertire grammi e millilitri. | C | F1 |

### Barcode

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-10 | Scansione barcode con catena di ricerca: catalogo personale → Open Food Facts → foto etichetta → inserimento manuale. Fatto il 13/12 (#103) senza il passo della foto dell'etichetta, che arriva con l'AI (RF-13). Il barcode di un alimento personale per ora resta sul telefono: nel contratto della sync è `local_only`, perché il server lo accetta solo per il catalogo (decisione provvisoria). Se la risposta tarda più di 3 secondi, «Compila a mano» apre il modulo con il codice già scritto. La ricerca aspetta al massimo 75 secondi, perché il server fermo impiega circa un minuto, e ritenta una volta da sola dopo un errore; se non riesce, nel modulo «Riprova» la ripete con lo stesso codice (27/12/2026). | M | F1 |
| RF-11 | I dati di Open Food Facts arrivano in un form precompilato; alla conferma se ne salva una copia nel catalogo personale. | M | F1 |
| RF-12 | Se mancano kcal, proteine, carboidrati o grassi, l'app apre direttamente l'acquisizione dell'etichetta. L'energia conta come presente anche se Open Food Facts dà solo i kJ: il proxy non converte, l'app ricava i kcal e li segna come stimati. Finché non c'è l'AI (F3), il form si apre con quei campi evidenziati e il messaggio "Open Food Facts non ha tutti i valori: copiali dall'etichetta". | M | F1 |

### Etichetta e inserimento manuale

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-13 | Acquisizione di due foto (fronte e tabella nutrizionale) con estrazione strutturata di nome, marca, categoria proposta, valori per 100, porzione dichiarata e barcode se visibile. | M | F1 |
| RF-14 | Form precompilato con i campi a bassa confidenza evidenziati; ogni campo è modificabile a mano. | M | F1 |
| RF-15 | Controllo di coerenza: kcal dichiarate confrontate con 4 kcal/g per proteine e carboidrati, 9 per i grassi, 2 per le fibre; avviso oltre una tolleranza da tarare (proposta 10%). | M | F1 |
| RF-16 | Conversione del sale in sodio (sodio = sale ÷ 2,5). | M | F1 |
| RF-17 | Proposta automatica dell'alimento generico di riferimento, da confermare. | S | F1 |
| RF-18 | Inserimento manuale completo con gli stessi campi e controlli dell'etichetta, nella forma della tabella nutrizionale; con le voci facoltative dell'etichetta (monoinsaturi, polinsaturi, trans, colesterolo, polioli, amido, lattosio, vitamine e minerali, caffeina, creatina), che richiedono nuovi nutrienti. Prima parte fatta il 21/11: le righe obbligatorie dell'etichetta UE (energia, grassi, saturi, carboidrati, zuccheri, fibre, proteine, sale); le voci facoltative restano da fare. | M | F1 |

## Ricette e pasti salvati

Sono due cose diverse, dette con le stesse parole in tutta l'app (chiesto da Enrico il 21/12/2026):

- **Ricetta**: alimenti con i loro grammi, uniti in un piatto solo. Le sue voci si chiamano ingredienti. È un alimento composto e si registra come qualsiasi altro alimento.
- **Pasto salvato**: alimenti e ricette che si mangiano insieme, da registrare con un tocco. Le sue voci sono alimenti e ricette, mai altri pasti salvati.

### Ricette

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-20 | Creazione di una ricetta con nome e ingredienti, ciascuno con grammatura a crudo e riferito a un prodotto specifico del catalogo (marca inclusa). | M | F1 |
| RF-21 | Resa per numero di porzioni (es. pancake1 = 4 pancake) o per peso finale (es. teglia di meal prep), da cotta se la ricetta si cuoce. | M | F1 |
| RF-22 | Valori della ricetta calcolati dagli ingredienti: una correzione su un ingrediente aggiorna la ricetta. | M | F1 |
| RF-23 | Aggiornamento del peso da cotto prima di registrare, perché ogni preparazione cala in modo diverso. | S | F1 |
| RF-24 | Duplica e modifica: pancake2 nasce da pancake1 cambiando un ingrediente. | M | F1 |
| RF-25 | Sostituzione di un ingrediente con un altro prodotto collegato allo stesso alimento generico. | S | F1 |
| RF-26 | Scheda ricetta con i valori di tutta la ricetta e di una porzione: peso, kcal, macro, da dove vengono le calorie e, con un tocco, fibre, zuccheri, saturi e sale. Niente valori per 100 g né etichetta nutrizionale, che resta ai singoli alimenti: di una ricetta interessa il totale, anche in Dispensa, nella ricerca e nel foglio dei grammi (deciso da Enrico il 19/12/2026 dopo la prova sul telefono). Un valore che manca a un ingrediente si mostra come mancante, mai come zero. | M | F1 |

Un ingrediente liquido si inserisce in ml e la ricetta lo somma come se 1 ml pesasse 1 g: peso totale, porzioni e valori per 100 g della ricetta usano questa approssimazione, che per acqua, latte e albume liquido sbaglia di pochi punti percentuali. Gli ingredienti sono generici del catalogo condiviso o alimenti dell'utente, mai di un altro utente. Se un catalogo nuovo non ha più un generico usato da una ricetta, la ricetta conserva i valori di prima e lo segnala: resa e copia aspettano che l'ingrediente sia sostituito.

### Pasti salvati

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-30 | Pasto salvato con nome e lista di voci (alimenti o ricette con quantità). | M | F1 |
| RF-31 | Registrazione con un tap, con quantità modificabili prima di confermare. | M | F1 |
| RF-32 | Creazione di un pasto salvato a partire da un pasto già registrato nel diario. | S | F1 |
| RF-33 | Creazione di un pasto salvato da zero, dalla Dispensa: nome, poi alimenti e ricette scelti dalla ricerca, in grammi o a pezzi (RF-41). Alimenti e ricette si aggiungono anche a un pasto salvato che c'è già. | M | F1 |

Scelte: le voci del pasto salvato tengono alimento, stato, quantità (con i pezzi, se si è contato così) e unità, non i valori nutrizionali, che si leggono dall'alimento nel momento della registrazione (poi la voce di diario ha il suo snapshot). Un alimento che non c'è più o è stato eliminato si salta: il foglio lo segna "non disponibile" e, a registrazione fatta, si dice quante voci sono state saltate; se non ne resta nessuna non si registra niente. Cambiare la quantità nel foglio vale solo per quella registrazione e non modifica il pasto salvato (si modifica dalla Dispensa). Dalla ricerca vuota i pasti salvati si offrono solo arrivando da un pasto di Oggi, non dal piano né dalla scelta di un ingrediente o di una voce di un altro pasto.

Un pasto creato da zero (RF-33) si salva con la sua prima voce: se si torna indietro prima, non resta un pasto vuoto. Poi ogni voce si salva appena aggiunta. Un pasto salvato dice sempre che cosa contiene, "2 alimenti e 1 ricetta", e in Dispensa le kcal di tutto il pasto con i valori di adesso; se a una voce manca il valore, o l'alimento non c'è più, il totale non si mostra.

## Diario, obiettivi, acqua e integratori

Il diario è pensato per chi conosce già le grammature: un alimento noto si registra in pochi tap, e copiare conta più che digitare.

### Diario

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-40 | Voci organizzate per data e slot pasto; numero e nomi degli slot configurabili. Un pasto con voci non si elimina: si archivia (sparisce dai pasti futuri e Oggi lo mostra solo nei giorni in cui ha voci) e si ripristina. I nomi dei pasti attivi sono unici. I pasti si gestiscono dal Piano: aggiunta, nome, orario, ordine, archivio e ripristino; un pasto con un orario, anche ripristinato, si mette da solo prima del primo che viene più tardi, l'ordine si cambia anche a mano, e l'orario si scrive anche con le sole ore («22»); la voce del Profilo che portava alla stessa schermata non c'è più (deciso da Enrico il 20/12/2026 dopo la prova sul telefono). | M | F1 |
| RF-41 | Quantità in grammi o ml con tastierino numerico in primo piano, o a pezzi: una scelta «Grammi / Pezzi» uguale per ogni alimento, con il nome del pezzo accanto al numero («2 uova», plurale italiano) e i decimali («1,5 uova»), nel diario, nel piano, nei pasti salvati e negli ingredienti delle ricette (deciso da Enrico il 20/12/2026 dopo la prova sul telefono). Il peso di un pezzo si chiede la prima volta e si ricorda. Di una ricetta a porzioni il pezzo è la porzione, calcolata; per ogni ricetta anche la scorciatoia «Tutta» con il peso intero. Regole sotto la tabella. | M | F1 |
| RF-42 | Quantità proposta = ultima registrata per quell'alimento nello stesso pasto («Ultima volta a pranzo: 200 g») o, se lì non c'è mai stato, in un altro («Ultima volta: 200 g», senza pasto); la prima cifra la sostituisce. Contano solo le registrazioni, non piano, pasti salvati e ingredienti. Dopo un codice a barre già in Dispensa la scheda si apre con il foglio della quantità già aperto, tranne scegliendo un alimento per la Dispensa. Un alimento nuovo, dallo scanner o dalla ricerca, si può solo salvare («Salva nella Dispensa», che porta lì con l’avviso) o anche registrare («Aggiungi a un pasto», che apre lo stesso foglio): la quantità non è obbligatoria. Partendo da un pasto, dal piano, da una ricetta o da un pasto salvato invece serve: c’è solo «Salva e continua». Lo scanner si apre anche dal menù di «Aggiungi» di un pasto e dal campo di Cerca, e tiene quella destinazione (chiesto da Enrico il 25/12/2026). Quando si aggiunge, il pasto si cambia anche dal foglio: la quantità segue il pasto finché non la si tocca (deciso da Enrico il 24/12/2026). Per registrare un alimento dopo l'altro, dopo «Aggiungi e continua» la ricerca riparte vuota, con preferiti e recenti, e dice che cosa è entrato e in quale pasto. Ricerca e scanner aperti da Oggi registrano nel giorno in vista, dalle altre tab oggi; la scheda scrive il giorno quando non è oggi (deciso da Enrico il 23/12/2026). In Cerca, aggiungendo al diario o al piano, e in Dispensa (al diario di oggi, nel pasto dell'ora) un tocco su un alimento o una ricetta apre un menù: il pasto, fino a 2 quantità già usate (di una ricetta anche una porzione o la ricetta intera) che si aggiungono con un tocco, «Altra quantità» e «Scheda alimento». Dopo un'aggiunta si resta lì, con «Annulla» e «Anche in un altro pasto». «Aggiungi e continua» c'è anche per gli ingredienti di una ricetta (deciso da Enrico il 24/12/2026). | M | F1 |
| RF-43 | Snapshot dei valori nutrizionali al momento della registrazione: modifiche successive ad alimenti o ricette non alterano il passato. | M | F1 |
| RF-44 | Preferiti (per un alimento del catalogo: «Aggiungi alla Dispensa», che lo mostra anche lì), recenti, copia di un pasto da un altro giorno, copia di una giornata intera. In Oggi una copia, «Conferma tutto» (RF-130) e la rimozione di un alimento si annullano da un avviso breve, senza chiedere conferma prima: «Annulla» riporta l'alimento rimosso, o toglie solo gli alimenti appena creati, tutti o nessuno. Se nel frattempo sono stati modificati o riconfermati da un altro dispositivo non cambia niente e l'app lo dice (deciso da Enrico il 23/12/2026). In Oggi «Aggiungi» propone sul posto fino a 4 alimenti abituali di quel pasto, cioè quelli registrati lì nei 14 giorni prima del giorno in vista, dal più frequente e poi dal più recente, con l'ultima quantità e i valori di adesso: un tocco li registra; restano fuori quelli già nel pasto, previsti, eliminati o non scaricati. «Da un altro giorno» aggiunge gli alimenti che mancano da uno di 3 giorni (quello prima, l'ultimo con lo stesso tipo di giornata, il più recente) con i valori di allora, tutti o nessuno, con «Annulla». Senza niente da proporre si apre subito la ricerca (deciso da Enrico il 24/12/2026). Un tocco su un alimento registrato in Oggi apre un menù: la quantità un passo in meno o in più, «Altra quantità», «Sposta» e «Copia» in un altro pasto attivo dello stesso giorno, «Rimuovi». Un alimento si sposta anche tenendolo premuto e trascinandolo su un altro pasto. Spostamento e copia si annullano come gli altri: «Annulla» riporta l'alimento al pasto di prima, con la quantità che ha adesso, se non è stato rimosso o spostato ancora (deciso da Enrico il 24/12/2026). | M | F1 |
| RF-45 | Riepilogo di kcal e macro consumati, target e residuo, per pasto e per giornata. | M | F1 |
| RF-46 | Inserimento testuale rapido ("riso 80 pollo 200 olio 10") con parser deterministico sul catalogo personale; voci ambigue risolte con una scelta. | S | F2 |
| RF-47 | Immagine della giornata da condividere, nello stile dell'app e non più come etichetta (deciso da Enrico il 19/12/2026 dopo la prova sul telefono): data e tipo di giornata, kcal, macro e acqua contro i target con le barre, una scheda per pasto con kcal, proteine e voci con la quantità in grammi o a pezzi (RF-41), attribuzione delle fonti per intero. Sempre nel tema chiaro, senza dati personali. Fatto: su main con #103 il 13/12; il PNG passa da `cache/tara-share`, che si cancella all'uscita. | S | F1 |
| RF-48 | Calendario in Oggi: toccare la data apre il mese, da lunedì a domenica, con mese precedente e successivo e «Oggi»; ogni giorno con voci mostra quanto del suo target di calorie è registrato (al massimo pieno, senza giudizi), un giorno con voci ma senza target un segno diverso, e sotto c'è il riepilogo del giorno in vista. Scegliere un giorno, anche futuro, lo apre; le frecce di un giorno restano. Chiesto da Enrico il 20/12/2026 dopo la prova sul telefono. | M | F1 |
| RF-130 | Piano alimentare per tipo di giornata: pasti con alimenti e grammi; il diario del giorno parte dal piano con voci previste, confermabili una per una o per pasto, modificabili e sostituibili. Gli alimenti nel piano sono facoltativi: il piano di base ha solo target, acqua e pasti, e un interruttore nel Piano aggiunge gli alimenti (spento di base, acceso per chi ne aveva già). Spento, Piano e Oggi non li mostrano, ma restano salvati, sincronizzati e nell'export (deciso da Enrico il 20/12/2026 dopo la prova sul telefono). Un alimento previsto resta confermato anche se poi si sposta in un altro pasto. Un tocco su un alimento del Piano apre lo stesso menù di Oggi (RF-44), senza «Sposta»: «Copia» lo aggiunge, con la sua quantità e i suoi valori, in altri pasti dello stesso tipo di giornata o nello stesso pasto di altri tipi, e segna quelli in cui c'è già (deciso da Enrico il 24/12/2026). Nel Piano copia e rimozione non hanno «Annulla». | M | F1 |

**Quantità a pezzi (RF-41).** I grammi restano la verità: si salvano sempre e tutti i calcoli usano solo quelli. I pezzi e il loro nome si salvano accanto, come una fotografia:
- Cambiare dopo il peso di un uovo non tocca le voci già registrate. Riaprendo una voce a pezzi il peso di un pezzo è quello ricordato, se dà ancora gli stessi grammi, altrimenti quello di allora (grammi diviso pezzi).
- Ogni copia (conferma dal piano, pasto salvato, copia da ieri, ricetta duplicata) porta con sé i pezzi. Cambiare la quantità in grammi li toglie.
- Il peso ricordato di un alimento personale è la sua porzione dichiarata (RF-02); quello di un generico è un'impostazione dell'utente. Una ricetta con la resa a peso si registra solo in grammi.
- Il foglio si apre nell'unità usata l'ultima volta per l'alimento. «Ultima volta» ripropone i pezzi solo se il pezzo ha ancora lo stesso nome e lo stesso peso; altrimenti i grammi di allora, e il foglio si apre a pezzi ma vuoto. Cambiare unità converte il valore; i grammi sono sempre interi.

### Target, tipi di giornata e fasi della dieta

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-50 | Target di kcal, proteine, carboidrati e grassi per tipo di giornata (es. OFF, ON Upper, ON Lower, High), con nomi e numero di tipi liberi; fibre opzionali. Un account nuovo parte con un solo tipo, «Ogni giorno»; gli altri si aggiungono a mano nel Piano e, finché il tipo è uno, il selettore non compare né lì né in Oggi. Chi ha già i suoi tipi li tiene (deciso da Enrico il 20/12/2026 dopo la prova sul telefono). | M | F1 |
| RF-51 | Assegnazione manuale del tipo di giornata a ogni data. | M | F1 |
| RF-52 | Ciclo ricorrente configurabile di tipi di giornata (es. un High ogni N giorni di allenamento), con modifica dei singoli giorni. | S | F1 |
| RF-164 | Tipi di giornata assegnati ai giorni della settimana (es. ON il lunedì, OFF la domenica), facoltativo e spento di base, con almeno due tipi: ogni giorno nuovo del diario parte con il tipo del suo giorno. La scelta a mano in Oggi vince sempre per quel giorno. Cambiare o spegnere la settimana modifiche valide da oggi: i giorni passati, anche vuoti, restano com'erano (come RF-53) e un giorno già iniziato tiene il suo tipo. Il ciclo ogni N giorni resta in RF-52 (chiesto da Enrico il 21/12/2026). | S | F1 |
| RF-53 | Storico dei target: cambiare un target non riscrive le giornate passate. | M | F1 |
| RF-54 | Fasi della dieta (bulk, cut, mantenimento, reverse, mini-cut, diet break) con date, peso obiettivo e tasso obiettivo in kg o % a settimana. | S | F2 |
| RF-55 | Progressione pianificata dei target dentro una fase (es. taper o reverse di N kcal ogni N settimane), applicata solo dopo conferma. | C | F2 |
| RF-56 | Suggerimento settimanale di aggiustamento del target in base al tasso reale rispetto a quello della fase (usa RF-71). | S | F2 |
| RF-57 | Proteine mostrate anche in g/kg di peso corporeo (sulla media mobile) e per pasto. Fatto il 23/11 solo il g/kg del giorno sulla media mobile a 7 giorni; il valore per pasto è rimandato. | S | F1 |
| RF-58 | Limiti giornalieri opzionali per sodio, potassio e caffeina; caffeina tracciata come nutriente, anche da integratori e bevande. | S | F2 |
| RF-59 | Colori dei macro personalizzabili, scelti per ogni macro da una tavolozza (sei tinte più il predefinito, niente colore libero; tinte di macro diversi distanti almeno ΔE 15, e nel tema scuro anche per luminosità); una tinta sotto 4,5:1 di contrasto viene corretta e lo si dice. Fatto il 28/11. | C | F1 |

**Tipo di un giorno (RF-51, RF-164).** Una regola sola, uguale in Oggi, nelle voci previste e nel calendario:

1. il tipo assegnato a quella data (scelto a mano, o fissato quando il giorno ha la prima voce), se esiste ancora;
2. altrimenti, se quel giorno la settimana era accesa, il tipo del suo giorno della settimana, secondo la versione in vigore quella data;
3. altrimenti il primo tipo. Vale anche per un giorno della settimana senza tipo o con un tipo eliminato.

La settimana sta in una sola impostazione (`user_setting`, chiave `week_plan`) in JSON: `versions`, ognuna con `from` e i sette id da lunedì a domenica (`days`, null se spenta), e `last`, i giorni con cui si riaccende. Più modifiche nello stesso giorno correggono la stessa versione; un valore illeggibile vale spenta. Al ripristino gli id dei tipi uniti per nome cambiano anche lì dentro. Come ogni impostazione vince l'ultima scrittura per intero: se due telefoni senza rete cambiano la settimana, resta quella più recente, con la sua storia.

### Profilo e primo accesso

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-160 | Primo accesso guidato in tre schermate, saltabili: obiettivo (Cut, Mantenimento, Bulk) e nome facoltativo; sesso per il calcolo, età, altezza, peso, allenamenti a settimana e pasti al giorno; target proposti, da usare o da modificare nel Piano. Compare una volta sola, a chi non ha ancora un target, e solo dopo che il primo ripristino è riuscito: chi parte senza rete lo vede al primo avvio successivo. Si rifà dal Profilo, «Obiettivo e dati personali», dove si possono anche salvare solo le misure senza toccare i target (approvato da Enrico il 20/12/2026). | M | F1 |
| RF-161 | Avatar: dodici soggetti disegnati (disco, bilanciere, manubrio, kettlebell, bilancia, peso, shaker, fiamma, pancake, uovo, banana, avocado) o le iniziali del nome, su sei fondi. Niente foto. Sta nel Profilo e in Oggi al posto dell'icona del Profilo; senza una scelta ci sono le iniziali, e senza nome l'icona. Il nome è quello del primo accesso (RF-160) e si cambia anche qui. Mai nell'immagine della giornata (RF-47). | S | F1 |
| RF-162 | «Impostazioni», dal Profilo, in quattro gruppi: Aspetto, Notifiche, Dati e account, Informazioni. Ogni riga mostra il valore in uso e apre la sua pagina. Il tema si cambia lì: di sistema (predefinito), scuro o chiaro. «Colori dei macronutrienti» è RF-59. «Oggi e Piano» raccoglie: Target in Oggi come «Registrato» (predefinito) o «Rimanente», riga dell'acqua nascosta o no (dati e obiettivo restano), macro accanto alle kcal negli elenchi di alimenti (proteine, carboidrati o grassi) e traguardi mostrati o no (RF-163); un'anteprima con i componenti veri mostra subito l'effetto. Avatar e nome si scelgono dal Profilo. Le scelte di aspetto seguono l'account e si sincronizzano. | S | F1 · F2 |
| RF-163 | Traguardi: conteggi che crescono e basta, mai serie che si azzerano, punti, confronti o notifiche, e mai premi per il peso, i chili persi o l'aver mangiato meno. Giornate registrate 1, 7, 30, 100, 365; giornate con il target di proteine 5, 25, 100; giornate con il target d'acqua 5, 25, 100; pesate 1, 10, 50, 200; ricette create 1, 5, 20; pasti salvati 1, 5. «Traguardi», dal Profilo, mostra il prossimo passo e quelli raggiunti con la data. Quando un gesto appena fatto ne raggiunge uno, Oggi lo dice in una riga che si chiude, una volta sola. Si spengono in Impostazioni → «Oggi e Piano» (accesi di base). | C | F1 |
| RF-165 | In fondo a Impostazioni, la versione dell'app con il giorno della build e il commit: guardandola si sa quale APK è installato. Numerazione per fase in `docs/processo.md`, "Versioni" (deciso da Enrico il 27/12/2026). | S | F2 |

**Calcolo dei target proposti (RF-160).** È una stima fatta sul telefono, che l'utente conferma o cambia:

- Metabolismo basale con Mifflin-St Jeor: 10 × kg + 6,25 × cm − 5 × anni, + 5 (uomo) o − 161 (donna). Moltiplicato per gli allenamenti a settimana: 0–1 → 1,2; 2–3 → 1,375; 4–5 → 1,55; 6+ → 1,725.
- Cut −20%, mai sotto il più alto tra il metabolismo basale e un minimo di 1200 kcal (donna) o 1500 kcal (uomo), e mai sopra il mantenimento *(scelta di progetto)*; Mantenimento 0; Bulk +10%. Con un BMI sotto 18,5 il Cut propone il mantenimento e lo dice.
- Proteine 2 g/kg, grassi 0,9 g/kg, il resto carboidrati, almeno 100 g *(scelta di progetto)*. Sotto i 100 g si riducono, solo di quanto basta, prima i grassi, fino a 0,6 g/kg, poi le proteine, fino a 1,6; se non basta ancora, i carboidrati sono quelli che restano. Sopra un BMI di 30 si contano sul peso a BMI 30.
- Calorie alla decina e macro interi. Niente proposta per l'acqua.
- Limiti: età 18–100 anni, altezza 120–230 cm, peso 30–300 kg.

**Dati del profilo (RF-160).** Nome, obiettivo, sesso, anno di nascita (ricavato dall'età), altezza e allenamenti stanno in una sola impostazione (`user_setting`, chiave `profile`); il peso è la pesata di oggi (RF-70). Chi salta ha solo la data. I pasti si cambiano solo al primo accesso, se sono ancora i predefiniti e nessuno è stato usato; quelli in meno si archiviano (RF-40).

**Dati dell'aspetto (RF-161, RF-162, RF-163).** Una sola impostazione (`user_setting`, chiave `appearance`) in JSON: `{avatar, avatar_color, theme, goals, hidden, column, achievements}`. Un valore sconosciuto vale il predefinito e un campo sconosciuto si conserva, così convivono versioni diverse dell'app. Il nome resta in `profile`: cambiarlo non fa saltare né tornare il primo accesso.

**Come si contano i traguardi (RF-163).** Si ricavano ogni volta dai dati sul telefono: niente tabelle, niente server, e se si eliminano i dati tornano indietro.

- Una giornata è registrata con almeno una voce, anche non di fila; un giorno futuro conta quando arriva.
- Proteine: vale il target di quel giorno per il suo tipo (RF-53), raggiunto quando "Rimanente" scrive 0, cioè quando manca meno di mezzo grammo. Se una voce non ha il valore il totale è un minimo: conta se basta. Senza target la giornata non conta.
- Acqua: vale ciò che mostra Oggi, ai 10 ml come si scrivono i litri (sei bicchieri da 333 ml fanno 2 l), quindi anche nei giorni senza voci, con il tipo che Oggi dà a quel giorno e il target attuale di quel tipo (RF-61): cambiare il target dell'acqua può cambiare il conteggio.
- La data è quella della giornata o della pesata che ha raggiunto la soglia; per ricette e pasti, il giorno in cui sono nati.
- Oggi segnala solo la soglia superata grazie a righe nate su questo telefono e guardate per la prima volta: scritte dopo l'ultimo controllo, o di un giorno preparato prima che nel frattempo è arrivato. Mai ciò che c'era già, che arriva dal ripristino o da un altro telefono, o che dipende da un target o da un tipo di giornata cambiato. Limite accettato: una riga di un altro telefono corretta qui conta come di qui dopo l'invio. Il promemoria di ciò che è già stato detto resta sul telefono (`sync_state`).

### Acqua

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-60 | Contatore acqua con incrementi rapidi configurabili (es. 250 ml, 500 ml, la propria borraccia) e target giornaliero. | M | F1 |
| RF-61 | Target acqua per tipo di giornata (es. più alto nei giorni ON). | S | F1 |
| RF-62 | Opzione per conteggiare nell'acqua le bevande registrate nel diario. | C | F2 |

Nota su RF-61 *(scelta MVP)*: il target dell'acqua per tipo di giornata non ha storico; i giorni passati mostrano il target attuale del loro tipo.

### Integratori

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-80 | Integratori con nome (da un elenco di tipi, da un codice a barre o libero), marca, dose, unità (capsule, compresse, misurini, g, ml…), nota e, se si vuole, i valori copiati dall’etichetta. Tara non propone mai una dose. Non contano in calorie e macro: ciò che ha calorie da contare, come le proteine in polvere, resta un alimento del diario (deciso da Enrico il 25/12/2026). | M | F2 |
| RF-81 | Pagina «Integratori», dal Piano e da Oggi: per ciascuno uno o più pasti o momenti (risveglio, prima e dopo l’allenamento, prima di dormire), i giorni (tutti, della settimana, per tipo di giornata) e la durata (sempre o per un periodo). Si sospende e si riprende. Una modifica vale da oggi, o da domani se oggi è già segnato: i giorni passati non cambiano (deciso da Enrico il 25/12/2026). | M | F2 |
| RF-82 | In Oggi una riga sola con «Tutti presi» per tutta la giornata; aprendola si vede l’elenco per pasto e si toglie la spunta a chi non è stato preso. Un giorno senza spunta è «non segnato», mai «non preso» (deciso da Enrico il 25/12/2026, al posto delle voci singole da confermare). La conferma dalla notifica arriva con RF-150. | M | F2 |
| RF-83 | Inventario delle confezioni con consumo calcolato dallo stack e data stimata di esaurimento. | C | F2 |
| RF-84 | Storico dello stack: cosa era in uso in un dato periodo. I dati ci sono da RF-81 (ogni integratore conserva le sue versioni); manca la schermata. | C | F2 |

## Fisico, attività e check-in

Peso, misure, attività e sensazioni soggettive stanno insieme perché servono a decidere quando cambiare il target calorico.

### Peso e composizione corporea

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-70 | Peso giornaliero a digiuno con media mobile a 7 giorni e variazione settimanale in kg e in % del peso. | M | F1 |
| RF-71 | Stima del dispendio di mantenimento (TDEE adattivo) dal trend del peso e dalle kcal registrate. | S | F2 |
| RF-72 | Misure corporee (vita, fianchi, petto, braccia, cosce, polpacci) con frequenza configurabile e grafici. | S | F2 |
| RF-73 | Foto progressi con pose standard (fronte, lato, retro), sagoma guida e confronto affiancato tra due date. | S | F2 |
| RF-74 | Percentuale di grasso opzionale, sempre associata al metodo di misura (plicometria, bilancia, DEXA). | C | F2 |

Nota su RF-70 *(scelta MVP)*: le pesate passate si inseriscono fino a 13 giorni prima di oggi (oggi compreso, 14 giorni in tutto), mai in un giorno futuro; oltre, la pesata non si può aggiungere dall'app.

### Cardio e NEAT

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-110 | Registrazione del cardio: tipo (LISS, HIIT, altro), attrezzo, durata, FC media opzionale, momento (post-workout, a digiuno, sessione separata). | M | F2 |
| RF-111 | Target settimanale di cardio (sessioni e minuti) per fase della dieta, con avanzamento visibile. | S | F2 |
| RF-112 | Passi giornalieri con target per tipo di giornata; inserimento manuale. | M | F2 |
| RF-113 | Lettura automatica di passi, peso e sonno da Apple Health o Health Connect. | S | F2 |
| RF-114 | Calorie di cardio e passi mostrate a parte; per impostazione non si aggiungono al budget del giorno. | S | F2 |

### Biofeedback e check-in

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-120 | Biofeedback giornaliero rapido (1–5): fame, energia, qualità del sonno, digestione, pump, stress; ore di sonno. | S | F2 |
| RF-121 | Check-in settimanale automatico: peso medio e variazione, aderenza a kcal e macro, passi e cardio, biofeedback medio, misure e foto della settimana. | M | F2 |
| RF-122 | Export del check-in in PDF o testo da inviare a un coach. | C | F2 |

### Pianificazione e meal prep

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-131 | Pianificazione del meal prep: dalle ricette della settimana, quantità totali da cucinare e lista della spesa. | C | F2 |
| RF-132 | Etichetta di sessione sui giorni ON (es. Upper A, Lower B) per collegare target e allenamento, senza tracciare l'allenamento. | C | F2 |

### Preparazione gara

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-140 | Data della gara con conto alla rovescia in settimane e tasso di perdita necessario per arrivare al peso obiettivo. | C | F3 |
| RF-141 | Peak week come sequenza di tipi di giornata dedicati, con target giornalieri di carboidrati, sodio e acqua. | C | F3 |

## Notifiche e promemoria

Le notifiche sono locali e programmate, attivabili una per una, con una fascia di silenzio.

| ID | Notifica | Quando | Priorità | Fase |
| --- | --- | --- | --- | --- |
| RF-150 | Integratori | Al momento previsto dallo stack, solo nei giorni previsti; azioni "preso" e "posticipa" dalla notifica | M | F2 |
| RF-151 | Acqua | Se si è indietro rispetto al target agli orari configurati | S | F2 |
| RF-152 | Pesata | Al risveglio, nei giorni configurati | S | F2 |
| RF-153 | Pasto non registrato | Se uno slot resta vuoto oltre l'orario previsto | S | F2 |
| RF-154 | Check-in e foto | Nel giorno del check-in settimanale | S | F2 |
| RF-155 | Passi | In serata, se il target non è raggiunto | C | F2 |
| RF-156 | Riordino integratori | Alcuni giorni prima dell'esaurimento stimato (RF-83) | C | F2 |
| RF-157 | Fascia di silenzio e raggruppamento | Notifiche ravvicinate raccolte in una sola | M | F2 |

Regole dei promemoria degli integratori (RF-150, RF-157), confermate da Enrico il 26/12/2026 salvo dove indicato. Si regolano da Profilo → Impostazioni → «Promemoria»; le azioni «Preso» e «Posticipa» arrivano dopo.

- **Dosi:** le stesse di Oggi ancora senza segno, un promemoria per pasto o momento, per 14 giorni.
- **Orari:** quello di «Pasti della giornata»; risveglio 07:00 e prima di dormire 22:30, proposti; prima e dopo l'allenamento li sceglie l'utente. Senza orario non c'è promemoria.
- **Silenzio**, dalle 23:00 alle 07:00: il promemoria arriva alla sua ora, senza suono né vibrazione. Inizio e fine uguali vogliono dire nessun silenzio.
- **Raggruppamento:** quelli entro 15 minuti dal primo arrivano con lui. Uno che deve suonare non si unisce a uno muto, perché non si sentirebbe (proposta tecnica, da confermare). Le dosi già segnate restano nel conto del gruppo, così segnarne una non sposta le altre. Una dose già arrivata con il suo gruppo non torna al suo orario; una che non era in un promemoria arrivato invece sì, anche se è vicina a uno passato.
- **Ritardi:** Android può consegnare anche un'ora dopo. Una notifica scaduta e non ancora arrivata resta in programma finché le rimane una dose da prendere. «Orario preciso», facoltativo, usa il permesso «Sveglie e promemoria»: su Android 12 e 13 è già concesso all'installazione, da Android 14 nelle nuove installazioni parte spento e si accende dalle impostazioni. La pagina mostra lo stato vero.
- **Notifica:** momenti e numero di dosi; i nomi solo se scelti, le quantità mai. Spenti i nomi, una notifica che li ha già sullo schermo si toglie e una in ritardo arriva subito senza. Il tocco apre Oggi. Niente promemoria senza accesso, senza un consenso valido o senza il permesso di Android; se toglierli non riesce, ci riprova il ricalcolo dopo.
- **Dopo mezzanotte:** un orario di «Prima di dormire» che viene prima del risveglio è della notte dopo; il promemoria resta del giorno della dose (proposta tecnica, da confermare). Pasti e allenamento dopo mezzanotte seguono invece la data, come il diario.
- **Dove stanno:** orari, silenzio e nomi in `user_setting`, chiave `reminders`; «accesi su questo telefono» e l'elenco di ciò che è stato programmato solo in locale, in `sync_state`, così due telefoni non suonano insieme senza volerlo.

## Micronutrienti e funzioni AI

Quando l'etichetta non li riporta, i micronutrienti arrivano dall'alimento generico collegato. L'AI resta confinata a trascrizione, comandi vocali e stima dei pasti senza etichetta.

### Micronutrienti

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-90 | Per i prodotti di marca senza micronutrienti in etichetta, valori ereditati dal generico collegato, con provenienza "riferimento". | M | F3 |
| RF-91 | Verifica di coerenza tra i macro del prodotto e quelli del generico; oltre la soglia, confidenza ridotta e segnalazione. | M | F3 |
| RF-92 | Proposta del generico tramite ricerca semantica (embedding + riordino con LLM), confermata dall'utente. | S | F3 |
| RF-93 | Metrica di copertura per nutriente su base settimanale. | M | F3 |
| RF-94 | Dashboard settimanale dei micronutrienti rispetto ai LARN (V revisione) per sesso ed età dell'utente. | M | F3 |
| RF-95 | Avviso di possibile carenza o eccesso sulla media mobile a 7 giorni, solo con copertura sopra soglia (proposta 80% delle kcal). | S | F3 |

### Funzioni AI

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RF-100 | Comando vocale: trascrizione, interpretazione con riferimento a pasti salvati, ricette e catalogo, bozza da confermare (stessa pipeline di RF-46). | S | F3 |
| RF-101 | Stima di un pasto da una o più foto, con descrizione testuale o vocale opzionale: componenti, grammature stimate e range; valori nutrizionali dal catalogo. | S | F4 |
| RF-102 | Correzione delle grammature stimate prima della registrazione; la voce resta marcata come stimata. | M | F4 |
| RF-103 | Server MCP dell'app per registrare e consultare il diario da un assistente esterno. | C | F5 |

## Requisiti non funzionali

I valori di tempo sono obiettivi proposti, da confermare dopo i primi test sul dispositivo.

| ID | Requisito | Priorità | Fase |
| --- | --- | --- | --- |
| RNF-01 | Interfaccia e nomi degli alimenti interamente in italiano. | M | F0 |
| RNF-02 | Alimento noto registrato in ≤ 3 tap; ricerca nel catalogo < 200 ms; barcode già in catalogo → form in < 1 s; estrazione etichetta < 10 s. | M | F1 |
| RNF-03 | Consultazione del catalogo personale e registrazione nel diario anche senza rete (es. sui mezzi), con sincronizzazione al ritorno della connessione: ogni modifica personale entra in una coda sul telefono e parte in sottofondo, senza mai bloccare l'interfaccia; un telefono nuovo o reinstallato ripristina i dati dal server prima di creare pasti e tipi di giornata predefiniti, e unisce per nome quelli che aveva già; "Esci e cancella i dati" avvisa se ci sono modifiche non ancora inviate. Design: `docs/progetti/sincronizzazione.md`. | M | F1 |
| RNF-04 | `user_id` su ogni entità personale e autenticazione attiva anche con un solo utente: tutta l'app richiede l'accesso con un codice di 6 cifre via email, mentre gli endpoint del catalogo dei generici restano pubblici. Iscrizioni chiuse fino agli amici (F5). | M | F0 |
| RNF-05 | Layer AI indipendente dal provider: output strutturati validati da schema, prompt versionati nel repository. | M | F1 |
| RNF-06 | Costo registrato per ogni chiamata AI; tetto di spesa mensile configurabile per utente. | S | F1 |
| RNF-07 | CI con test automatici; eval set per l'estrazione etichette (accuratezza per campo) e per la stima da foto (errore % su kcal e proteine), eseguiti a ogni cambio di modello o prompt. | M | F1 |
| RNF-08 | Backup giornaliero del database, cifrato con `age` (chiave privata solo di Enrico), scritto ogni notte da GitHub Actions in un bucket S3 compatibile nell'UE e conservato 30 giorni; ripristino provato ogni tre mesi, con la riapplicazione delle cancellazioni degli account. Export completo dei dati dell'utente in JSON, dal telefono e dal server (`GET /v1/me/export`). | M | F1 |
| RNF-09a | Consenso esplicito al trattamento dei dati di salute (dieta, peso, acqua, target, ricette e pasti, trattati tutti come dati dell'art. 9 del GDPR) con dichiarazione di età ≥ 18, versionato con l'informativa e revocabile dal Profilo; la revoca blocca l'uso finché non si riconcede e propone export ed eliminazione. L'informativa si legge dentro l'app, anche senza rete, prima e dopo il consenso, nella stessa versione per cui lo si chiede. Se l'informativa cambia, chi aveva già acconsentito legge prima che cosa è cambiato. Il consenso si registra anche sul server, solo in aggiunta; senza un consenso attivo il server rifiuta la sincronizzazione (403), manda agli altri telefoni solo le righe del consenso, perché sappiano della revoca, e tiene intatti i dati già salvati finché l'utente riconcede o elimina l'account. | M | F1 (architettura) · F5 (testi) |
| RNF-09b | Cancellazione dell'account e dei dati, dal telefono (elenco unico `PERSONAL_TABLES`, anche con "Esci e cancella i dati dal dispositivo") e dal server. "Esci e cancella" toglie i dati solo dal telefono e lo dice: quelli sincronizzati tornano al prossimo accesso. "Elimina l'account" si apre da Impostazioni → Account, oltre che da Privacy e consensi. In Account ognuna delle tre azioni dice prima che cosa succede. | M | F1 (architettura) · F5 (testi) |
| RNF-09c | Export completo dei dati dell'utente in JSON (formato `tara-export`, versione 1), senza righe eliminate né di altri utenti; in app da Profilo > Privacy e consensi > Scarica i miei dati, con il foglio di condivisione di sistema. | M | F1 (architettura) · F5 (testi) |
| RNF-10 | Rispetto di licenze e attribuzioni delle fonti dati (vedi Fonti dati). In app le attribuzioni stanno in Impostazioni → Fonti dei dati. | M | F0 |
| RNF-11 | Notifiche programmate sul dispositivo, consegnate anche senza rete e senza dipendere dal backend. | M | F2 |
| RNF-12 | Foto progressi cifrate a riposo, visibili solo all'utente e mai inviate a un modello AI. | M | F2 |
| RNF-13 | Processo da team anche con un solo sviluppatore: ogni modifica passa da PR con CI verde (lint, format, type check `strict`, test con coverage ≥ 80%, scansione dei segreti), Conventional Commits verificati, dipendenze bloccate da lockfile e aggiornate da Dependabot; dettagli in `docs/processo.md`. | M | F0 |
| RNF-14 | Delivery continua: ogni merge su `main` con CI verde produce artefatti versionati e riproducibili (immagine del backend dalla F0; build e aggiornamenti OTA dell'app con EAS dalla F1) e il deploy parte dalla stessa pipeline. | M | F0 |
| RNF-15 | Database SQLite cifrato con SQLCipher e sessione cifrata con AES-256-GCM, chiavi casuali in SecureStore (Keystore, Keychain); migrazione verificata dal database in chiaro (se non riesce, il database resta in chiaro per quell'avvio, si riprova al successivo e lo stato è visibile in Privacy e consensi); `allowBackup: false`, niente backup Android dei dati dell'app; i file condivisi con dati personali si cancellano a ogni uscita. | M | F1 |
| RNF-16 | I log del backend non contengono dati personali (barcode, query, token, email) né indirizzi IP. | M | F1 |

## Architettura

Tara è un'app Expo local-first con un backend FastAPI. Il catalogo dei generici e le sue traduzioni si preparano una volta, in una pipeline offline, e arrivano sul telefono come snapshot.

```
Pipeline del catalogo (offline):
  Fonti (CIQUAL, BLS, USDA) → Traduzione (LLM + glossario) → Validazione (regole + revisione) → Snapshot versionato
                                                                                                        │ import
                                                                                                        ▼
App Expo (telefono)  ── sync ──▶  API FastAPI  ◀──▶  Postgres + pgvector (catalogo e dati utente)
  interfaccia in italiano  ── AI, barcode ─▶  sincronizzazione      ──▶  Object storage (foto delle etichette)
  SQLite: catalogo e diario                   gateway AI (chiavi server) ──▶ Provider modelli AI
  coda di sync, anche offline                 proxy Open Food Facts      ──▶ Open Food Facts
  notifiche locali                            autenticazione
        ▲
        │ passi, peso, sonno
Health Connect · HealthKit (sul telefono)
```

Lo schema è l'architettura d'arrivo. Al 26/12/2026 mancano il gateway AI, le foto in object storage, l'uso di pgvector e la lettura di Health Connect.

Il telefono non chiama mai direttamente i provider AI né Open Food Facts: passa sempre dal backend, che tiene le chiavi e mette in cache i prodotti. Lo snapshot del catalogo arriva sul telefono con la sincronizzazione.

### Decisioni

| Ambito | Scelta | Motivo | Scartata |
| --- | --- | --- | --- |
| Nome | Tara | Il tasto della bilancia: richiama il peso a crudo; corto e leggibile anche in inglese | — (disponibilità su store e dominio da verificare prima della pubblicazione) |
| Client | Expo (React Native) + TypeScript | Health Connect e HealthKit con librerie mature, aggiornamenti OTA con EAS Update, una sola codebase | PWA: niente dati salute; Flutter: niente OTA, Dart |
| Dati salute | Interfaccia `HealthSource`: Health Connect ora, HealthKit con il primo utente iPhone | Le API di Google Fit sono supportate solo fino a fine 2026; Google Fit scrive comunque in Health Connect | Google Fit REST API |
| Dati sul telefono | SQLite locale (cifrato con SQLCipher, RNF-15) con catalogo, diario e impostazioni; coda di sincronizzazione con UUIDv7 e last-write-wins per riga | Ricerca istantanea e uso offline sui mezzi | Solo online |
| Backend | FastAPI (Python) | Sincronizzazione, gateway AI con chiavi lato server, proxy Open Food Facts con cache; stesso linguaggio di pipeline ed eval | Logica AI sul client |
| Database | Postgres + pgvector, foto in object storage | Catalogo, dati utente e matching dei generici in un solo posto | Database vettoriale separato |
| Hosting | Servizio gestito con Postgres, autenticazione e storage (es. Supabase); tutto containerizzato | Avvio rapido, migrazione su AWS possibile | Infrastruttura gestita a mano |
| Accesso | Supabase Auth con un codice di 6 cifre via email. Tutta l'app è chiusa finché non si accede; gli endpoint del catalogo restano pubblici e il download del catalogo parte già mentre è aperta la schermata di accesso, così intanto il backend su Render si sveglia. Iscrizioni chiuse: gli utenti li crea Enrico a mano dal pannello di Supabase finché non entrano gli amici (F5), e la richiesta del codice non crea mai un account. Conta la sessione salvata sul telefono: si esce solo con "Esci" o quando il server rifiuta il rinnovo, mai per un rinnovo fallito offline. I test E2E entrano con un codice generato dall'amministratore, mai con una scorciatoia nell'app | Niente password da ricordare; nessun account sconosciuto finché l'app è personale; uso offline sui mezzi (RNF-03) | Password; link magico (si apre nel browser, non nell'app); iscrizione libera; accesso saltato nelle build di sviluppo |
| Notifiche | Locali, programmate dall'app dallo stack integratori | Funzionano offline, nessun server di push | Push da backend |
| Distribuzione Android | APK, poi test interno di Google Play | La verifica sviluppatori per il sideloading parte il 30/09/2026 in alcuni Paesi e si estende nel 2027 | — |
| Catalogo dei generici | CIQUAL 2025 in XML; proteine ed energia secondo il Reg. UE 1169/2011 (azoto × 6,25); "traces" e "< x" = 0 con confidenza dimezzata; `-` = nessun valore; confidenza dai codici A–D (energia: dal macronutriente misurato meno affidabile) | Coerenza con le etichette (RF-91) e con il principio "un dato mancante non vale zero"; regole in `pipelines/catalog/data/mappatura_ciqual.toml` | CALNUT (solo versione 2020, allineata alla tabella precedente); proteine N × fattore di Jones |
| Stato e cottura | Lo stato (crudo, cotto, n.a.) è il dato che conta per registrare: si pesa a crudo. "n.a." vale per tutto ciò che si pesa come venduto, compresi i prodotti pronti da scaldare e i surgelati precotti, anche se il nome originale cita una cottura. Il metodo di cottura è un dettaglio secondario, facoltativo, mai controllato e mostrato in secondo piano, nella riga di risultato e nella scheda (campo cooking, solo per i cotti; "cotto" come cottura si scarta). Nel catalogo condiviso due alimenti con stessi nome e cottura, entrambi cotti o entrambi no, sembrerebbero uguali con valori diversi (crudo e n.a. non hanno etichetta): l'export si ferma e il database li rifiuta; nel nome restano vietati solo "crudo" e "cotto" ("Patatine fritte" è il nome del prodotto), tranne nei nomi di prodotto ("Prosciutto cotto", "a latte crudo", "verdure crude"). Se il nome ripete lo stato già nel campo ("Riso thai, cotto" con stato cotto), la pipeline lo toglie da sola; va in revisione solo se lo contraddice o se lo stato è n.a. Nell'app lo stato si vede ma non si sceglie: crudo e cotto sono due alimenti, un alimento personale nuovo è n.a. (deciso da Enrico il 19/12/2026 dopo la prova sul telefono). | Un bodybuilder pesa a crudo e non usa il metodo di cottura; segnalare la cottura produceva quasi solo falsi allarmi, e con v3 l'88% delle segnalazioni (135 su 153) era lo stato ripetuto o un nome di prodotto. Nell'app distinguere crudo e cotto a ogni prodotto o a ogni pasto è un passaggio in più che non serve | Metodo di cottura obbligatorio o controllato; selettore crudo/cotto nel form e nel foglio dei grammi, tolto il 19/12/2026 |
| Processo e CI/CD | GitHub Actions con job per pacchetto e un controllo aggregato; uv e lockfile, mypy `strict`, pre-commit; immagine del backend su GHCR; EAS per build e OTA dell'app | Build riproducibili e regole applicate dagli strumenti anche con un solo sviluppatore (RNF-13, RNF-14) | pip senza lockfile; build dell'app su GitHub Actions al posto di EAS |
| Costi e fornitori | Zero costi finché l'app la usa solo Enrico: piani gratuiti o esecuzione locale. Ogni fornitore sta dietro una variabile d'ambiente o un'interfaccia standard (Docker, Postgres + Alembic, JWT con JWKS) | Passare a un piano a pagamento (modello migliore, hosting senza sospensioni) cambia la configurazione, non il codice | Servizi a pagamento come default |
| Modelli AI | Layer multi-provider (Pydantic AI): il modello si sceglie con `TARA_AI_MODEL` (`google:…`, `ollama:…`, `anthropic:…`); prompt e schemi versionati, scelta del modello con la valutazione su un set di riferimento (storico in `docs/valutazioni.md`); per la traduzione dei nomi `gemini-3.1-flash-lite` a temperatura 0 con il prompt `traduzione-v3` | Gemini con chiave di AI Studio senza fatturazione Cloud (piano gratuito) o modello locale con Ollama; a pagamento basta cambiare la variabile | Un solo provider cablato nel codice; l'abbonamento Google AI Pro, che non copre le chiamate API |

### Layer di traduzione

Si traduce una volta, nella pipeline del catalogo; il risultato è un dato versionato, mai una traduzione a runtime.

1. Traduzione strutturata: dal nome originale (CIQUAL in francese e inglese insieme) il modello restituisce nome italiano, alias, stato (crudo, cotto, n.a.), metodo di cottura, taglio o parte.
2. Glossario controllato per i termini ricorrenti (raw → crudo, boiled → lessato, drained → sgocciolato); validatori deterministici mandano in revisione le righe incoerenti, es. "raw" nell'originale e stato diverso da crudo.
3. Meno testo da tradurre: CIQUAL è il catalogo principale, USDA solo per i generici mancanti e mai la sezione Branded; da Open Food Facts si usa il nome italiano quando c'è; le marche non si traducono.
4. Ricerca su nomi e alias italiani con indice full-text, embedding multilingua come rete di sicurezza.
5. Revisione manuale dei 200–300 generici più usati prima dell'MVP; ogni rinomina nell'app diventa la traduzione canonica; un set di traduzioni verificate gira in CI.
6. Nutrienti, unità e categorie: tabelle piccole scritte a mano, senza LLM.

Il peso predefinito è a crudo: lo stato è un campo, la ricerca propone prima la variante cruda, gli ingredienti delle ricette sono a crudo e il cotto entra solo come peso finale della ricetta o come scelta esplicita.

## Modello dati

Lo schema di partenza ruota attorno a `food`: generici, prodotti di marca e ricette sono tutti alimenti, e i nutrienti stanno in una tabella a righe con la loro provenienza.

```
-- Utenti
app_user             id, created_at, sync_seq, purged_seq   (contatori della sincronizzazione)
account_deletion     user_id, deleted_at                      (cancellazioni, da riapplicare dopo un ripristino)
sync_meta            epoch                                    (cambia a ogni ripristino da backup)

-- Catalogo
food                 id, user_id (null = catalogo condiviso), name, brand, category_code,
                     barcode, base_unit (g|ml), density_g_ml, serving_size,
                     state (raw|cooked|not_applicable), cooking (solo cotti), parent_food_id,
                     source (ciqual|bls|usda|open_food_facts|label|manual|recipe),
                     source_code (codice nella fonte; obbligatorio nel catalogo condiviso,
                     unico per fonte e catalogo), created_at, updated_at, deleted_at
                     (sul telefono: date obbligatorie per gli alimenti personali, vincolo
                     food_personal_dated; i valori ricavati da altri, come le kcal dai kJ o
                     il sodio dal sale, hanno provenance estimated)
food_name            id, food_id, lang (it|fr|en), name, origin (source|llm|reviewed|user)
category             code, name_it, parent_code
nutrient             code, name_it, unit, display_order
nutrient_value       food_id, nutrient_code, amount_per_100, provenance
                     (label|open_food_facts|reference|estimated|manual), confidence (0–1)
recipe               food_id, yield_mode (portions|weight), portions, cooked_weight_g
recipe_item          recipe_id, ingredient_food_id, grams_raw, pieces, piece_name
saved_meal           id, user_id, name, created_at, updated_at, deleted_at
saved_meal_item      id, user_id, saved_meal_id, food_id, food_name, food_state, quantity,
                     pieces, piece_name, unit (g|ml), position, created_at, updated_at, deleted_at
label_scan           id, user_id, image_refs, extraction_json, model, prompt_version, cost, created_at

-- Diario e obiettivi
meal_slot            id, user_id, name, position, expected_time
diary_entry          id, user_id, date, meal_slot_id, food_id, quantity, unit,
                     pieces, piece_name (come si è inserita la quantità, RF-41; anche in plan_item),
                     nutrients_snapshot (jsonb), is_estimated, is_planned, created_at
diet_phase           id, user_id, kind (bulk|cut|maintenance|reverse|minicut|diet_break),
                     start_date, end_date, goal_weight_kg, target_rate_pct_week, cardio_target_json
day_type             id, user_id, name, position
day_type_target      id, day_type_id, valid_from, kcal, protein_g, carbs_g, fat_g
                     (poi: fiber_g, sodium_mg, potassium_mg, caffeine_mg, water_ml, steps)
day_plan             id, user_id, date, day_type_id
water_entry          id, user_id, date, ml, created_at, updated_at, deleted_at
day_type_water       id, user_id, day_type_id, ml, updated_at, deleted_at  (uno attivo per tipo)
user_setting         user_id, key, value, updated_at  (es. water_increments, macro_colors, appearance, plan_foods,
                     week_plan con la storia dei giorni della settimana (RF-164),
                     reminders con orari, silenzio e nomi dei promemoria (RF-150, RF-157),
                     piece:<food_id> con il peso di un pezzo di un generico,
                     food_group:<food_id> con la categoria scelta a mano,
                     product_group:<food_id> con quella di Open Food Facts)
consent_record       id, user_id, purpose, policy_version, app_version, age_confirmed,
                     granted_at, revoked_at, created_at, updated_at, deleted_at

-- Sul server ogni tabella sincronizzata ha in più server_seq (cursore del pull),
-- origin_device (dispositivo dell'ultima scrittura) e received_at; food anche
-- deleted_at e serving_name. Sul telefono: sync_outbox (coda delle modifiche).

-- Integratori
supplement             id, user_id, name, brand, kind, note, schedule (versioni con dal/al, dose, unità,
                       momenti e giorni), label_values (dall'etichetta), created_at, updated_at, deleted_at
supplement_intake      id, user_id, date, supplement_id, dose_id, status (taken|skipped), supplement_name,
                       place, dose, unit, created_at, updated_at, deleted_at  (una viva per giorno e dose)
supplement_stock       id, user_id, supplement_id, units_left, purchased_at  (con RF-83)

-- Fisico e attività
weight_entry         id, user_id, date, kg, source (manual|health)
body_measurement     id, user_id, date, site, cm
body_fat_entry       id, user_id, date, pct, method
progress_photo       id, user_id, date, pose, blob_ref (cifrato)
cardio_session       id, user_id, date, kind, equipment, minutes, avg_hr, moment
steps_entry          user_id, date, steps, source (manual|health)
biofeedback_entry    user_id, date, hunger, energy, sleep_quality, sleep_hours,
                     digestion, pump, stress
competition          id, user_id, date, goal_weight_kg
```

- `user_id` nullo indica il catalogo condiviso dei generici importati; valorizzato, il catalogo personale. Il catalogo condiviso accetta solo le tabelle di composizione (CIQUAL, BLS, USDA).
- Le tabelle del catalogo esistono dalla F0 (migrazione `services/api/migrations`); le regole sono vincoli del database. Le altre tabelle entrano con le loro fasi.
- I valori fissi (stato, fonte, provenienza, lingua, origine del nome) sono in inglese nel database e nel codice; le etichette in italiano appartengono all'interfaccia.
- `food.name` è il nome canonico in italiano mostrato nell'app; `food_name` contiene i nomi alternativi usati nella ricerca: originali delle fonti e alias italiani, unici per lingua senza distinguere maiuscole.
- Un nutriente senza valore noto non ha riga in `nutrient_value`: un dato mancante non vale zero.
- Identificativi UUIDv7, generati dall'applicazione anche sul telefono offline; il barcode è unico per catalogo.
- `parent_food_id` collega un prodotto di marca al suo generico: serve per ricerca, sostituzioni nelle ricette ed eredità dei micronutrienti.
- `nutrients_snapshot` rende il diario immutabile (RF-43); `day_type_target.valid_from` fa lo stesso per i target (RF-53).
- `label_scan` conserva immagini ed estrazioni: diventa il dataset dell'eval set per la lettura etichette (RNF-07).

## Fonti dati e licenze

Per la fase personale bastano fonti gratuite; la BDA dell'IEO ha condizioni da rivedere se l'app esce dalla cerchia di amici.

| Fonte | Uso nell'app | Accesso | Condizioni |
| --- | --- | --- | --- |
| [Open Food Facts](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/tutorials/finding-healthy-cereals/) | Barcode e prodotti di marca | API senza autenticazione con User-Agent dell'app; dump completi in CSV e Parquet | [Dati aperti](https://data.europa.eu/it/publications/use-cases/open-food-facts-una-banca-dati-aperta-e-collaborativa-sui-prodotti), riutilizzabili per qualsiasi scopo con attribuzione |
| [CIQUAL 2025](https://doi.org/10.57745/RDMHWY) (Anses, 19/11/2025) | Generici con micronutrienti: 3.484 alimenti, 74 componenti, codice di affidabilità per ogni valore | Download gratuito in XML ed Excel da recherche.data.gouv.fr; `tara_catalog.fetch` verifica l'MD5 | Licence Ouverte / Etalab 2.0: citare "Anses. 2025. Table de composition nutritionnelle des aliments Ciqual" con la versione, senza alterarne il senso; nomi in francese e inglese da tradurre |
| [BLS 4.0](https://www.blsdb.de/download) (Max Rubner-Institut, 16/12/2025) | Alimenti che CIQUAL non ha e correzioni di valori: 7.140 alimenti con l'origine di ogni valore | Download gratuito in Excel; `tara_catalog.fetch bls` verifica l'MD5 | CC BY 4.0: citare il Max Rubner-Institut; nomi in tedesco e inglese da tradurre |
| [Banca dati svizzera 7.1](https://valorinutritivi.ch/it/downloads/) (USAV, 7/2026) | Solo confronto con CIQUAL: nessun suo valore entra nel catalogo | Download gratuito in Excel, nomi in italiano | Uso libero, anche commerciale e in un diario alimentare, citando la fonte |
| USDA FoodData Central (SR Legacy) | Singoli alimenti che mancano anche al BLS (proteine del siero) | Download gratuito | CC0 1.0; nomi in inglese da tradurre |
| [BDA dell'IEO](https://www.fondazioneieomonzino.it/?p=31728) | Alimenti tipici italiani | Consultazione online gratuita; Excel completo con donazione minima di 50 € | Uso commerciale solo con [autorizzazione scritta](https://bda.ieo.it/?p=53); citazione obbligatoria |
| [Tabelle CREA](https://qds.it/un-portale-per-fare-scelte-consapevoli-nellaquisto-di-prodotti-agroalimentari/) | Riscontro sugli alimenti italiani | Consultazione online, dati aggiornati al 2019 | Nessun download ufficiale in blocco trovato |
| [LARN, V revisione](https://sinu.it/larn/) (SINU, 2024) | Valori di riferimento per dashboard e avvisi | Pubblicazione SINU | Valori da trascrivere con citazione |

## Roadmap

Fasi in sequenza: ognuna parte solo quando la precedente supera il suo gate. Nessuna funzione AI extra prima di due settimane di uso reale dell'MVP.

1. **F0 · Fondamenta** — repo, CI/CD, schema dati, autenticazione, backend online; import di CIQUAL 2025 con nomi tradotti in italiano. USDA è rimandato a quando manca un generico della dieta reale.
   *Gate:* la ricerca di un generico restituisce valori corretti. Il backend va online prima del gate, così la prova si fa su un telefono vero senza il PC; l'autenticazione arriva dopo il gate.
2. **F1 · MVP «disinstallo FatSecret»** — catalogo, barcode con Open Food Facts, lettura etichetta, inserimento manuale; ricette, pasti salvati, diario con copia, preferiti e recenti; piano alimentare per tipo di giornata; target per tipo di giornata, contatore acqua, peso con media mobile; sincronizzazione con il backend, ripristino su un telefono nuovo e backup giornaliero, prima della build per il telefono e del gate (decisione del 5/12/2026: i diari del gate devono avere una copia dal primo giorno).
   *Gate (vincolante):* due settimane di uso esclusivo, senza FatSecret.
   **Chiusa il 26/12/2026 per decisione di Enrico** («gate f1 raggiunto»). Il primo APK firmato è del 19/12/2026 e le due settimane di uso esclusivo non sono state verificate.
   Alla chiusura il backup giornaliero (RNF-08) non è ancora attivo: il database di produzione non ha nessun backup automatico. Manca anche la lettura dell'etichetta con la fotocamera (RF-13, RF-14). Le altre parti non fatte sono indicate nei singoli requisiti.
3. **F2 · Routine del bodybuilder** — stack integratori con notifiche, cardio e passi, fasi della dieta e TDEE adattivo; misure, foto progressi, biofeedback e check-in settimanale; inserimento testuale rapido e pianificazione dei pasti.
   **In corso dal 26/12/2026.** Gli integratori (RF-80, RF-81, RF-82) sono già nell'app. Il primo filone è quello delle notifiche, partito dai promemoria degli integratori; l'ordine degli altri è da decidere con Enrico.
   *Gate:* routine completa gestita senza altre app.
4. **F3 · Micronutrienti e voce** — collegamento ai generici, micronutrienti ereditati, metrica di copertura; dashboard settimanale e avvisi rispetto ai LARN; comando vocale su pasti salvati e ricette; modalità gara.
   *Gate:* stima validata su prodotti con etichetta completa.
5. **F4 · Pasti fuori casa** — stima da foto con range e correzione delle grammature; eval set costruito con i pasti pesati a casa.
   *Gate:* errore su kcal e proteine misurato e accettato.
6. **F5 · Amici** — account multipli, tetto di spesa AI per utente, adempimenti GDPR; distribuzione.

La lettura etichette era prevista già nell'MVP perché è il modo base di inserire un prodotto nuovo (F1 si è chiusa senza), mentre voce, micronutrienti e stima da foto aspettano due settimane di uso reale.

## Questioni aperte e rischi

L'hosting del backend va scelto entro la fine della fase F0, perché da lui dipendono il backend online e l'autenticazione; le altre scelte servono entro F1 o più avanti.

### Questioni aperte

- [ ] Verifica della disponibilità del nome Tara su Google Play, App Store e dominio prima della pubblicazione.
- [ ] Modello AI per l'estrazione etichette, da scegliere con un confronto su 30–50 etichette reali.
- [x] Provider di hosting del backend: Supabase Free (Postgres + pgvector, Auth, regione `eu-central-1`) e Render Free (Francoforte) per il container dell'API, finché l'uso è personale; upgrade ai piani a pagamento senza cambiare codice. Vincoli verificati il 01/11/2026:
  - Render Free ha 0,1 CPU e 512 MB, si addormenta dopo 15 minuti senza richieste e si risveglia in circa un minuto; non esegue comandi prima del deploy, quindi le migrazioni partono dal CD.
  - Render e GitHub Actions non hanno IPv6: verso Supabase si usa il *session pooler* sulla porta 5432, con `sslmode=require`.
  - Su Postgres 17 il ruolo `postgres` di Supabase è privilegiato e solo la piattaforma ne cambia la password, quindi backend e migrazioni usano un ruolo proprio, `tara`, proprietario degli oggetti di Tara (verificato l'08/11/2026). Il ruolo dell'API senza permessi sullo schema, distinto da quello delle migrazioni, entra con la sincronizzazione: `tara_api`, vincolato dalla sicurezza per riga con una policy per tabella su `app.user_id` (`ENABLE`, non `FORCE`, così `tara` può ancora migrare e fare il dump).
  - Supabase concede ogni tabella nuova di `public` alla chiave pubblica tramite la Data API: tutte le tabelle hanno la sicurezza per riga attiva senza policy (lo impone un test) e la Data API è spenta, perché l'app parla solo con FastAPI.
  - Un progetto Supabase Free senza attività per 7 giorni va in pausa e non ha backup automatici: un ping a `/ready` lo tiene attivo; prima di salvare diari reali (F1) servono backup pianificati.
  - Gli alimenti condivisi hanno ID derivati da fonte e codice, uguali in ogni database: un database ricreato da zero non rompe i riferimenti.
- [x] Protezione di `main`: ruleset `.github/rulesets/main.json` attivo dal 26/12/2026 (`docs/processo.md`, "Configurazione di GitHub").
- [x] Account Expo per attivare EAS Build, EAS Update e il server MCP di Expo: progetto `@enricobalbo/tara`, prima development build Android il 22/10/2026.
- [ ] Acquisto della BDA dell'IEO per gli alimenti tipici italiani.
- [ ] Tassonomia delle categorie: riuso di quella di Open Food Facts o una versione ridotta.
- [x] Peso da cotto per singola preparazione o solo a livello di ricetta: a livello di ricetta, sovrascritto a ogni aggiornamento (RF-23); le voci di diario già registrate conservano i valori di prima (snapshot, RF-43).
- [x] Livello di supporto offline già nell'MVP: completo. Si registra tutto offline e la coda parte al ritorno della rete (RNF-03, deciso il 5/12/2026).
- [ ] Archiviazione delle foto progressi: solo sul dispositivo o anche sul backend, cifrate.
- [ ] Apple Developer Program, solo quando entra il primo utente iPhone.

### Rischi

| Rischio | Impatto | Mitigazione |
| --- | --- | --- |
| Dati Open Food Facts incompleti o errati | Valori sbagliati nel diario | Form di conferma, controllo 4/4/9, copia personale correggibile |
| Nomi delle tabelle in francese e inglese | Ricerca poco usabile | Traduzione e alias in italiano, revisione manuale dei generici più usati |
| Errore alto nella stima da foto | Perdita di fiducia nell'app | Range invece di valore puntuale, correzione manuale, funzione nell'ultima fase |
| Costi AI con più utenti | Spesa fuori controllo | Tetto per utente, riuso delle estrazioni già fatte per lo stesso barcode |
| Ambito che cresce prima dell'MVP | MVP mai concluso | Gate di F1 vincolante prima di qualsiasi funzione AI extra |
| Backend gratuito che si addormenta, database in pausa | Primo download lento, API ferma fino al ripristino | Catalogo sul telefono, attesa e nuovi tentativi al primo download, ping a `/ready`, upgrade ai piani a pagamento senza cambiare codice |
