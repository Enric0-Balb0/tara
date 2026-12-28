# Design di Tara

Documento del design system e dello stile dell'app. Nasce da una sessione di brainstorming con Enrico del 26 ottobre 2026, sugli screen reali di FatSecret che usa oggi. Le bozze visive sono sul canvas [Tara · direzioni visive](https://claude.ai/artifact/97KcVYbKiDR1ARVRtK3zby): le righe "Proposta: Bilancia con il piano" e "Colori dei dischi ed etichetta da compilare" sono il riferimento. Le altre righe sono le direzioni scartate. Dove canvas e documento divergono, vale il documento.

Le decisioni prese da Enrico sono indicate come tali. Il resto è una proposta di progetto, segnata *(scelta di progetto)*, che si può cambiare senza riaprire la discussione.

## Perché

FatSecret è fatta per chiunque voglia mangiare meglio. Tara è fatta per un bodybuilder che pesa tutto, ragiona in grammi di proteine e segue un piano. Dagli screen e dalle parole di Enrico:

- troppi tocchi per ripetere ogni giorno le stesse azioni;
- scanner del codice a barre e riepilogo della giornata o della settimana difficili da raggiungere;
- solo 4 pasti fissi (colazione, pranzo, cena, snack), con gli integratori del pre e post allenamento ammassati negli snack;
- obiettivi in percentuale (60/20/20), mentre lui ragiona in grammi (240 g di proteine);
- riepilogo sparso tra il fondo del diario, tre tab di report e la pagina obiettivi;
- grafico del peso illeggibile: scala che parte da lontano, riempimento rosso, pesate schiacciate in una riga, i 13,5 kg persi non si vedono;
- tab Community mai usata;
- tendine dei pasti scomode, soprattutto per fare lo screen della giornata, visto che non si può esportare.

E sul modo di usarla: **pesa un ingrediente alla volta e lo registra subito**, poi passa al successivo. Ogni giorno segue un **piano**, con pasti, alimenti e grammi decisi e diversi tra giorno di allenamento e di riposo.

### Obiettivi

1. **Il piano al centro.** La giornata parte già compilata dal piano del tipo di giornata; registrare vuol dire confermare, non cercare e digitare.
2. **Il ciclo pesa-registra-continua** in pochissimi tocchi: tastierino dei grammi in primo piano, ultima quantità proposta, "Aggiungi e continua".
3. **Tutto a un tocco**: ricerca e scanner sempre in basso; il riepilogo è la prima cosa che si vede.
4. **Personalizzazione fino ai dettagli**: numero e nomi dei pasti, tipi di giornata, obiettivi in grammi, colori dei macro.
5. **Una giornata leggibile in un colpo d'occhio**, e condivisibile come immagine.

### Non obiettivi

- Funzioni social o community.
- Serie da non interrompere, classifiche, punti. I traguardi ci sono (RF-163), ma contano solo ciò che si registra e non premiano mai il corpo o il mangiare meno.
- Piani alimentari generati dall'app: il piano lo scrive l'utente (o il suo coach).

### Anti-obiettivi

Cose che renderebbero il design un fallimento anche se funziona:

- **Sembrare una delle tante app fatte con l'AI e poco sforzo**: schede tutte uguali con la stessa ombra, sfumature decorative, nero con un solo verde acido, emoji al posto delle icone (decisione di Enrico).
- **Transizioni lente o scattose, disordine visivo**: Enrico nota subito la mancanza di cura (decisione di Enrico).
- Numeri che "ballano" quando cambiano, colonne non allineate.
- Un dato mancante mostrato come zero (principio 2 dei requisiti).

## Identità

**Bilancia, con i colori dei dischi e l'etichetta.** Tara è uno strumento di misura: il nome è la tara della bilancia. Tre segni la rendono riconoscibile, e il resto è silenzioso:

1. **Numeri da display**: cifre larghe (Archivo Expanded) e sempre a larghezza fissa, incolonnate. Un grammo che cambia non sposta niente.
2. **Barre graduate**: gli obiettivi sono righelli con tacche ogni 10% e un segno al traguardo, non anelli né torte.
3. **I colori dei dischi olimpici per i macro**: rosso per le proteine, blu per i carboidrati, giallo per i grassi, verde per le fibre, come i dischi da 25, 20, 15 e 10 kg. È una scelta di Enrico tra le varianti del canvas.

E un oggetto ricorrente: **l'etichetta nutrizionale**, sempre bianca con inchiostro nero anche nel tema scuro, come un foglio appoggiato sull'app. Serve per leggere i valori di un singolo alimento e per inserirli a mano; una ricetta e la giornata hanno riepiloghi nello stile dell'app (decisione di Enrico, 19/12/2026, dopo la prova sul telefono).

Principi per ogni schermata:

- **I grammi prima di tutto.** Il peso è il dato più grande della riga; calorie e proteine seguono.
- **Allineato o niente.** Colonne fisse per peso, kcal e proteine, uguali in ogni lista.
- **Un colore significa qualcosa.** I colori servono solo ai macro e agli stati; le azioni sono bianco gesso nel tema scuro e inchiostro in quello chiaro.
- **Ogni animazione risponde a un gesto** e dice cosa è cambiato. Nessuna animazione decorativa.
- **Mai solo il colore.** Ogni macro ha anche la sua etichetta; ogni stato ha anche un segno (testo, bordo, icona).

## Token

I token vivono in un solo file del codice (`src/theme/`, vedi Implementazione) e nessun componente usa valori scritti a mano.

### Colori

Il tema scuro è il predefinito; il chiaro segue il telefono o la scelta dell'utente in "Personalizza" (RF-162: "Telefono", di base, "Scuro" o "Chiaro"). La scelta si legge dal database prima di disegnare la prima schermata, quindi il tema sbagliato non lampeggia; vale anche per la barra di stato e gli avvisi. Seguono ancora il telefono la schermata d'avvio, i pulsanti di navigazione di Android e la tastiera, che è un'altra app. I contrasti sono calcolati sul colore della superficie: testo e macro ≥ 4,5:1.

| Token | Scuro | Chiaro | Uso |
| --- | --- | --- | --- |
| `fondo` | `#15191C` | `#F3F5F7` | sfondo delle schermate |
| `superficie` | `#1E2328` | `#FFFFFF` | pannelli, foglio di inserimento |
| `rialzo` | `#283037` | `#E8ECEF` | tasti, selezioni, campi |
| `bordo` | `#2C343A` | `#D5DBE0` | separatori leggeri |
| `bordoForte` | `#39424A` | `#B8C1C8` | contorni, linea di base delle barre (decorativa) |
| `testo` | `#ECEFF1` | `#14191D` | testo principale, numeri |
| `testoSecondario` | `#A3ADB5` | `#4D5860` | unità, didascalie, valori secondari, tacche delle barre |
| `testoSpento` | `#5E6A73` | `#8A949C` | solo elementi disattivati, mai informazioni |
| `azione` | `#ECEFF1` | `#14191D` | pulsanti principali (testo `fondo`) |
| `proteine` | `#FF6B70` | `#D7263D` | |
| `carboidrati` | `#6CB0FF` | `#1A5CC8` | |
| `grassi` | `#FFC93C` | `#8C6200` | |
| `fibre` | `#3DC47E` | `#187A45` | |
| `daControllare` | `#FFB224` | `#8F5E00` | campi a bassa confidenza, valori da verificare |
| `errore` | `#FF9466` | `#B5470F` | sempre con icona e testo |
| `scrim` | `rgba(0, 0, 0, 0.6)` | `rgba(20, 25, 29, 0.45)` | sfondo oscurato dietro ogni foglio e dialogo; nessun nero scritto a mano |

Nel tema scuro le proteine, i carboidrati e i grassi hanno luminosità diverse (non solo tinte diverse), così restano distinguibili anche per chi non vede bene i colori. Nel tema chiaro non si può: per 4,5:1 sul fondo `#F3F5F7` un colore deve avere luminosità relativa ≤ 0,16, e i quattro macro stanno tutti tra 0,12 e 0,16. Lì li distinguono la tinta e, come sempre, l'etichetta accanto ("Mai solo il colore"). Sulle tavole del canvas il blu è `#4C9AFF`: il valore corretto è quello della tabella.

**Etichetta** (uguale nei due temi): carta `#FFFFFF`, inchiostro `#000000`, testo secondario `#4D545A`, righe nere da 1, 3 e 6–8 px come sulle etichette vere.

**Colori personalizzati** (RF-59, decisione di Enrico): in "Personalizza", "Colori dei macronutrienti", l'utente sceglie per ogni macro il predefinito (i valori della tabella sopra, chiamati come i dischi: rosso, blu, giallo, verde) o una delle sei tinte della sua tavolozza: sette campioni, in una riga su un telefono da 412 dp. Niente colore libero *(scelta di progetto)*: ogni macro ha la sua famiglia di tinte (proteine rossi, rosa e aranci; carboidrati azzurri, blu e viola; grassi gialli, ambre e ocre; fibre verdi) e, nel tema scuro, la sua fascia di luminosità (proteine da 0,26 a 0,34, carboidrati da 0,40 a 0,47, grassi da 0,55; le fibre non hanno fascia). Così i macro restano distinguibili qualunque combinazione si scelga:

- **Distanze** (ΔE76 in CIELAB, misurate sui colori già corretti, in tutti e due i temi): almeno 10 tra due campioni della stessa tavolozza, predefinito compreso, e almeno 15 tra due colori di macro diversi. Nel tema scuro proteine, carboidrati e grassi differiscono anche in luminosità di almeno 0,05. Lo controllano i test di `macroColors.test.ts`; una tinta nuova che non li passa va cambiata.
- **Un solo punto di applicazione**: la scelta vive in `user_setting` (chiave `macro_colors`, JSON `{ protein?, carbs?, fat?, fiber? }` con l'id della tinta; tutti predefiniti è `{}`) e la applica `useTheme()`, che sostituisce `protein`, `carbs`, `fat` e `fiber` del tema. Testo, barre, righello e grafici la seguono senza toccare i componenti.
- **Contrasto**: una tinta sotto 4,5:1 sulla superficie o sul fondo del tema si corregge da sola (schiarita nel tema scuro, scurita nel chiaro, a passi del 5%, fino a 4,5:1 su entrambi) e la schermata lo dice: "Bordeaux, corretto per la leggibilità". Oggi succede a Bordeaux nel tema scuro (`#B02A48` → `#CC7588`) e a Limone nel chiaro (`#C9A800` → `#836D00`): restano riconoscibili come la tinta scelta, l'app li rende leggibili. Ogni colore raggiungibile ha anche ≥ 3:1 sul `rialzo`, il binario delle barre.
- **La schermata**: per ogni macro il nome nel colore scelto e sotto la tinta ("Fucsia", "Predefinito, rosso"), poi i campioni, tondi da 32 in un tocco da 44, nel colore del tema attuale già corretto. Il selezionato ha un anello `testo` e una spunta `superficie`, non solo il colore; il lettore dello schermo legge "Proteine: fucsia, selezionato" (ruolo radio, stato selezionato). In fondo alla schermata c'è lo spazio sicuro della barra dei gesti. La scelta si salva al tocco; "Ripristina i colori predefiniti" compare se c'è almeno una scelta e chiede conferma.

| Macro | Tinta | Scuro | Chiaro |
| --- | --- | --- | --- |
| proteine | Fucsia | `#F443B2` | `#CF0B92` |
|  | Rosa | `#F370AB` | `#8A0A53` |
|  | Lampone | `#FF3F85` | `#CD1863` |
|  | Bordeaux | `#B02A48` (corretto `#CC7588`) | `#8E1B32` |
|  | Terracotta | `#D37162` | `#BA4A3D` |
|  | Arancio | `#E8642F` | `#C73E02` |
| carboidrati | Ciano | `#63B9DB` | `#007898` |
|  | Azzurro | `#65B1E9` | `#055A83` |
|  | Cobalto | `#9BA8DE` | `#004590` |
|  | Pervinca | `#9CA3FA` | `#5C5F91` |
|  | Viola | `#BE97FC` | `#513B77` |
|  | Lilla | `#CFA8E5` | `#8D58AF` |
| grassi | Pesca | `#FDB67A` | `#92643D` |
|  | Ambra | `#FEB857` | `#704909` |
|  | Sabbia | `#DAC38D` | `#544516` |
|  | Limone | `#F5E04A` | `#C9A800` (corretto `#836D00`) |
|  | Oliva | `#CCC96C` | `#727132` |
|  | Cedro | `#E5E46B` | `#4F5100` |
| fibre | Erba | `#6A9B25` | `#4D7B03` |
|  | Prato | `#2DA21C` | `#078100` |
|  | Muschio | `#639A53` | `#065701` |
|  | Menta | `#7FBA86` | `#43714A` |
|  | Salvia | `#569A7C` | `#025138` |
|  | Smeraldo | `#02B9A0` | `#0A7C6B` |

### Avatar

*(RF-161; tavola in `avatar.png`, tra i bozzetti del 21/12/2026)* Dodici soggetti disegnati con forme piene: disco, bilanciere, manubrio, kettlebell, bilancia, peso, shaker, fiamma, pancake, uovo, banana, avocado. Niente foto, facce o corpi. Sono gesso su un disco di colore spento, uguali nei due temi: una griglia di 48, il disco la riempie e il soggetto sta nei 34 al centro, con lo stesso peso a vista e riconoscibile a 28 dp. Tre toni soli: il gesso `#F6F1E7`, la sua mezza tinta e il fondo che si vede attraverso. I disegni stanno in `src/theme/avatars.ts`.

| Fondo | Colore | Mezza tinta |
| --- | --- | --- |
| Ghisa (di base) | `#4A5259` | `#A9A9A6` |
| Petrolio | `#1C525F` | `#94A7A6` |
| Notte | `#343A5E` | `#9596A3` |
| Prugna | `#5F3450` | `#AE969F` |
| Cuoio | `#6A4234` | `#B69E92` |
| Bosco | `#47503A` | `#A3A595` |

- **Contrasto** (test in `avatars.test.ts`): il gesso ≥ 4,5:1 sul fondo, la mezza tinta ≥ 3:1. Ogni fondo dista almeno ΔE 30 dai colori predefiniti dei macro e 15 da ogni altra tinta scelta, nei due temi: un avatar non si legge come un macro. Tra loro i fondi distano almeno 12.
- **Iniziali**: senza un soggetto scelto, la prima lettera del primo e dell'ultimo nome ("EB", "M"), mai sotto 12 px; non crescono con il testo del telefono, perché il disco non cresce. Senza nome, in Oggi resta l'icona del Profilo; nel Profilo la stessa icona sta sul disco.
- **Dove**: 28 nell'intestazione di Oggi (tocco 44, si legge sempre "Profilo"), 72 in cima al Profilo con il nome, 96 nella schermata della scelta. Mai nell'immagine della giornata.

### Carattere

Un'unica famiglia: **Archivo** (licenza OFL), in più larghezze. La larghezza distingue i ruoli, non serve un secondo carattere.

| Ruolo | Carattere | Dimensione / interlinea | Uso |
| --- | --- | --- | --- |
| `lettura` | Archivo Expanded ExtraBold | 72 / 76 | grammi nel foglio di inserimento |
| `titolo` | Archivo SemiExpanded ExtraBold | 30 / 34 | titolo della schermata |
| `totale` | Archivo Expanded Bold | 44 / 46 | le kcal di un insieme: tutta la ricetta, la giornata condivisa |
| `numeroGrande` | Archivo Expanded Bold | 26 / 28 | numeri grandi (peso del giorno) |
| `cifra` | Archivo Expanded Bold | 17 / 22 | il registrato negli obiettivi di Oggi ("**49** / 240"), totali compatti |
| `sezione` | Archivo Bold | 17 / 22 | nomi dei pasti, titoli di sezione |
| `corpo` | Archivo Regular | 15 / 20 | testo, nomi degli alimenti |
| `corpoForte` | Archivo SemiBold | 15 / 20 | etichette dei macro, pulsanti |
| `numero` | Archivo SemiExpanded SemiBold | 15 / 20 | grammi e valori nelle righe |
| `didascalia` | Archivo Regular | 13 / 18 | fonti, note |
| `minimo` | Archivo Regular | 12 / 16 | intestazioni di colonna; mai più piccolo di così |

- Tutti i numeri usano le cifre tabellari (`fontVariant: ['tabular-nums']`).
- Le cifre decimali usano la virgola; le migliaia non hanno separatore fino a 9999 (si legge "4800 kcal", non "4.800").
- Il testo scala con la dimensione scelta nel telefono fino al 130% senza tagliare i numeri principali *(scelta di progetto)*.

### Spazi, raggi, dimensioni

- **Griglia da 4**: spazi 4, 8, 12, 16, 20, 24, 32. Margine laterale delle schermate 16; dentro i pannelli 16.
- **Raggi**: etichetta 4 (è un foglio), campi e tasti 10–12, pulsanti e pannelli 14–16, foglio di inserimento 24 in alto.
- **Tocchi**: ogni elemento toccabile è almeno 44 × 44; i tasti del tastierino 54 di altezza; i pulsanti principali 52.
- **Colonne delle righe**: nome flessibile, peso 56, kcal 44, proteine 44, con 8 di spazio. Le stesse in ogni lista. Nei pasti (voci, voci previste, totali e legenda) peso, kcal e proteine crescono con il testo fino al 130%, sulla griglia da 4 (76, 60, 60 a 1,3), da una sola fonte: "1250 g", "1250" e "125,5" non si tagliano mai, si accorcia solo il nome.
- **Righe degli obiettivi** (Oggi, Piano): nome del macro 92, barra flessibile, valore 84, con 8 di spazio; l'acqua usa le stesse colonne, così tutte le barre finiscono alla stessa x. Con il testo ingrandito le colonne crescono con lui (fino al 130%, sulla griglia da 4) e quella dei valori si allarga al valore più largo, per tutte le righe insieme: i valori non si rimpiccioliscono mai. Se la barra resterebbe sotto i 32 dp, il valore va sotto la barra, a destra.
- **Scheda degli obiettivi**: righe a 10 l'una dall'altra, 12 sopra e 14 sotto, come la tavola *(eccezione voluta alla griglia da 4: nella scheda non ci sono righe da toccare; l'acqua e l'invito al Piano tengono il tocco da 44 con `hitSlop`)*.
- **`hitSlop`** solo in verticale tra elementi vicini a 4 dp (pillole del tipo di giornata, pulsanti dell'acqua): in orizzontale il tocco di uno coprirebbe l'altro.

### Movimento e vibrazione

| Token | Durata | Curva | Uso |
| --- | --- | --- | --- |
| `pressione` | 100 ms | standard | un tasto o una riga si abbassa leggermente (scala 0,97); le righe larghe delle liste dopo 60 ms |
| `rapido` | 160 ms | standard | cambio di stato, interruttori, totali che si aggiornano |
| `foglio` | 240 ms in entrata, 200 ms in uscita | entrata / uscita | il foglio di inserimento sale dal basso |
| `voce` | 200 ms | standard | una voce entra nel pasto: compare e la riga si apre in altezza |
| `attesa` | 320 ms per passo, all'infinito | lineare | attesa di durata ignota: il tratteggio della barra di avanzamento scorre di un passo; fermo con il movimento ridotto |

- Curve: standard `cubic-bezier(0.2, 0, 0, 1)`, uscita `cubic-bezier(0.4, 0, 1, 1)`.
- Le animazioni girano sul thread dell'interfaccia (Reanimated), mai sul thread JavaScript, per non scattare.
- I totali cambiano con un passaggio breve (`rapido`), senza contatori che girano.
- **Si muove solo ciò che cambia nel giorno in vista**: aggiungere, confermare o rimuovere un alimento. Alla prima apertura e al cambio di giorno i pasti si sostituiscono di netto, come le barre *(23/12/2026)*. Annullare muove le righe come il gesto che annulla.
- **Un pasto si muove tutto insieme**: quando un alimento entra o esce, totale, "Conferma tutto" e azioni si spostano con le righe. Con il menù di "Aggiungi" aperto, invece, il pasto cresce di colpo e la lista scorre della stessa misura *(24/12/2026)*.
- **Scorrere non preme le righe**: le righe larghe delle liste (alimenti di un pasto, risultati, recenti, Dispensa, pesate, ingredienti) aspettano 60 ms prima di abbassarsi (`ROW_PRESS_DELAY_MS`, da regolare sul telefono); un tocco più rapido si vede al rilascio. Tasti, pulsanti e pillole rispondono subito *(23/12/2026)*.
- **Movimento ridotto** (impostazione del telefono): niente spostamenti, solo dissolvenze brevi.
- **Vibrazione**: un tocco leggero a ogni tasto del tastierino; una conferma, una volta per gesto e solo a scrittura riuscita, quando un alimento viene aggiunto o confermato ("Conferma", "Conferma tutto"), si copia un alimento, un pasto, una giornata o gli alimenti di un altro giorno, si registra un pasto salvato o una pesata (`successHaptic`, `src/theme/haptics.ts`). Una leggera quando un alimento si solleva per trascinarlo. Mai per acqua, rimozioni, spostamenti, "Annulla", errori, interruttori, tab e "Salva" di una quantità *(23/12/2026)*. Disattivabile dalle impostazioni *(scelta di progetto)*.
- **Trascinare un alimento** *(chiesto da Enrico, 24/12/2026)*: in Oggi, tenendo premuta 350 ms una voce registrata, la voce si solleva e si sposta in un altro pasto. Nello stesso istante una vibrazione leggera (`liftHaptic`) e una copia della riga su `rialzo`, bordo 1 `bordoForte`, raggio 12, scala 1,02, che segue il dito solo in verticale; l'originale resta al suo posto al 40%. Prima dei 350 ms si scorre come sempre; il tocco semplice apre il menù. Il pasto sotto il dito ha il fondo `rialzo` e un bordo 2 `testo`: valgono tutti i pasti attivi, anche vuoti o chiusi in una riga, non gli archiviati né quello della voce. Entro 72 punti dai bordi la lista scorre da sola, sempre più in fretta fino a 720 punti al secondo (`src/domain/entryDrag.ts`). Lasciata su un altro pasto la copia si posa sulla riga nuova in 300 ms senza rimbalzo, con la velocità del dito, e compare l'avviso con "Annulla"; altrove, o se il gesto si interrompe, torna al suo posto. Con il movimento ridotto segue lo stesso il dito, senza ingrandirsi, e poi si dissolve. Con il lettore dello schermo c'è "Sposta" nel menù.
- **Il foglio segue il dito** *(24/12/2026)*: si trascina giù dalla maniglia e dalla riga del titolo, mai dalla lettura, dal tastierino o dalla parte che scorre. Parte dopo 10 punti verso il basso; lasciato, si chiude se è sceso oltre un quarto della sua altezza o con uno scatto verso il basso, altrimenti torna su in 300 ms senza rimbalzo, con la velocità del dito (`src/domain/sheetDrag.ts`, `SHEET_SPRING`). Lo sfondo si schiarisce insieme. Con il movimento ridotto il foglio segue lo stesso il dito, poi si dissolve o torna subito al suo posto. Le quantità scritte e non salvate si perdono, come toccando lo sfondo.
- **Il foglio che si apre da solo** *(24/12/2026)*: dopo un codice a barre già in Dispensa (tranne scegliendo un alimento per la Dispensa), o dopo «Aggiungi a un pasto» e «Salva e continua» nel modulo di un alimento nuovo, sale sopra la scheda appena sono letti pasti, ultima quantità e pezzi; se una lettura non riesce resta la scheda.
- **Un movimento solo in uscita**: dopo un'aggiunta riuscita il foglio non scende, se ne va con la schermata *(23/12/2026)*.

### Icone

Linee da 2 px su una griglia di 24, estremità arrotondate, disegnate come set unico. Mai emoji. Sempre con un'etichetta accessibile quando sono sole.

### Icona e avvio

*(scelta di Enrico, 24/12/2026: "righello")* L'icona dell'app è una T fatta con il righello della bilancia: le tacche sull'asta, la lancetta rossa sull'ultima. Fondo gesso `#F6F1E7`, inchiostro `#15191C`, lancetta `#D7263D` (le proteine del tema chiaro). Il sorgente è `apps/mobile/scripts/icon/icon.svg`, su una griglia di 96; `npm run icon` rigenera tutti i PNG di `assets/`, che non si ritoccano a mano.

- **Icona adattiva di Android**: lo stesso disegno occupa i 72 centrali su 108 e sta tutto nel cerchio sicuro da 66, con qualunque maschera. In un colore solo (icone a tema) il righello finisce prima della lancetta, così i due segni restano distinti.
- **Schermata di avvio**: il solo segno, senza riquadro, sul `fondo` del tema del telefono; nel tema scuro in `testo`, con la lancetta in `proteine`. Resta finché caratteri, dati, sessione e tema sono pronti e la prima schermata è disegnata, poi si dissolve in 160 ms (`rapido`). Se i dati non si aprono lascia il posto all'errore, e in ogni caso non resta più di 10 secondi (`src/domain/splashGate.ts`). Con un tema scelto in "Personalizza" diverso da quello del telefono, il passaggio dal chiaro allo scuro (o viceversa) avviene in quella dissolvenza.

## Componenti

| Componente | Cosa fa | Stati e regole |
| --- | --- | --- |
| **Intestazione delle tab** | al posto di quella nativa, uguale nelle quattro tab: titolo grande (`titolo`) a sinistra, azioni da 44 a destra; sotto, in secondario, un sottotitolo e un eventuale selettore a destra, allineati in basso. Resta ferma sopra il contenuto che scorre; quando il contenuto è scorso, una linea sottile in `bordo` la separa da ciò che passa sotto | in Oggi: titolo "Oggi", "Ieri", "Domani" (sotto la data per esteso) o il giorno della settimana (sotto "19 novembre"); a destra le frecce "Giorno precedente" e "Giorno successivo", e il profilo; "Torna a oggi" sta accanto alla data quando si guarda un altro giorno; sotto, a destra della data, il tipo di giornata compatto. Titolo e data si toccano insieme e aprono il calendario: lo dice una freccia in giù accanto alla data, non accanto al titolo, che su un telefono stretto si accorcerebbe; il lettore dello schermo legge un pulsante solo, "Oggi, domenica 20 dicembre" |
| **Foglio dal basso** *(24/12/2026)* | la struttura comune di quantità, peso, calendario e pasto salvato (`BottomSheet`): sfondo oscurato, maniglia 40 × 4, riga del titolo, contenuto | si ferma sotto la barra di stato e scorre la parte centrale; chiudono la croce o "Chiudi", lo sfondo, il tasto indietro e il trascinamento, tutti allo stesso modo. La maniglia non esiste per il lettore dello schermo, che ha già "Chiudi" |
| **Calendario** *(tavola approvata da Enrico il 20/12/2026)* | un foglio dal basso come gli altri, sopra ricerca e tab: il mese, "Oggi" e le frecce dei mesi; la griglia da lunedì a domenica, celle alte 48 e larghe almeno 44 anche a 320 dp; sotto, il riepilogo del giorno in vista ("**1590** / 2790 kcal", "4 pasti") e "Chiudi" | giorno in vista pieno in `azione`, oggi con il contorno in `testo`, i futuri in `testoSecondario`. Sotto il numero una barretta 24 × 4 in `testo` sul binario `bordo`: la parte di target di calorie registrata, al massimo piena, senza un colore per "troppo" o "poco"; un punto se ci sono voci ma nessun target; niente se è vuoto. Un tocco sceglie il giorno e chiude; "Oggi" sceglie oggi. La griglia ha sempre sei settimane, le ultime anche vuote, e la nota ha sempre le due frasi; se la lettura di un mese fallisce, l'errore prende il posto della nota senza cambiarne l'altezza: tra un mese e l'altro le frecce restano ferme sotto il dito *(24/12/2026)*. Se non ci sta in altezza scorre la parte tra il mese e "Chiudi" |
| **Barra di ricerca** | "Cerca un alimento" e pulsante scanner, sempre in basso sopra le tab | lo scanner è il pulsante principale, quadrato, colore `azione`. Da Oggi ricerca e scanner registrano nel giorno in vista, dalle altre tab oggi *(decisione di Enrico, 23/12/2026)*. In Cerca lo scanner sta nel campo, a destra, finché è vuoto, e tiene il pasto da cui si è partiti *(25/12/2026)* |
| **Avviso di esito** *(23/12/2026)* | in cima alla lista della ricerca: spunta e "Alimento aggiunto a Pranzo: Albume d'uovo, 200 g" in semibold; nel piano "Alimento aggiunto al piano: Pranzo · …", in un pasto salvato "Alimento aggiunto al pasto salvato: …", in una ricetta "Alimento aggiunto alla ricetta: …" | compare in dissolvenza (`voce`) e resta finché si scrive o si aggiunge altro, senza timer; un nome lungo va a capo; il lettore dello schermo lo annuncia senza interrompere, con le unità per esteso. Se l'alimento è entrato dal suo menù c'è anche "Annulla", con il contorno, a destra *(24/12/2026)*. La stessa riga dice "Alimenti disponibili: …" a primo download finito. In cima alla Dispensa, dopo "Salva nella Dispensa" da scanner o ricerca, dice "Alimento aggiunto alla Dispensa: Skyr bianco", senza quantità, finché non si esce dalla schermata *(25/12/2026)* |
| **Riga di risultato** | nome su due righe al massimo, stato (solo "cotto"; il crudo è il predefinito) con sotto la cottura in secondo piano se c'è ("al vapore"), kcal e proteine per 100 g; per una ricetta il totale, con "tutta la ricetta · 240 g" sotto il nome | tocco → menù dell'alimento, se si aggiunge al diario o al piano; scegliendo un ingrediente, un alimento di un pasto salvato o della Dispensa, la scheda. Recenti e Accesso rapido fanno lo stesso: la loro freccia va in giù se apre il menù, a destra se apre la scheda |
| **Barra graduata** | avanzamento di un macro verso l'obiettivo | parte piena = registrato; tratteggio a colore pieno = previsto dal piano, detto anche dal lettore dello schermo; tacche ogni 10% in `testoSecondario` (≥ 3:1); segno al traguardo; oltre il 100% la parte in eccesso resta visibile oltre il segno |
| **Barra sottile** (obiettivi di Oggi e del Piano) | la barra graduata in una riga: 8 dp, binario `bordo` decorativo | stesse regole della barra graduata, ma le tacche ogni 10% sono tagli da 1 dp del colore della superficie, disegnati solo sulla parte piena (registrato più previsto), mai sul binario vuoto; il segno del traguardo, in `testo`, sporge di 2 dp sopra e sotto. Con qualcosa di registrato la parte piena è larga almeno 4 dp, con i suoi angoli (raggio fino a metà della larghezza), così pochi grammi non diventano una scheggia curva. Si muove solo dopo una scrittura: al primo disegno e al cambio di giorno il valore si mette senza passaggio. Il valore lo dice la riga: la barra è nascosta al lettore dello schermo |
| **Barra di avanzamento** | attese vere, come il primo download degli alimenti: stessa forma della barra graduata (binario, tacche ogni 10%), parte piena in `testo` | piena solo con una frazione misurata (byte ricevuti su un totale dichiarato); altrimenti tratteggio che scorre (`attesa`). Mai una percentuale stimata dal tempo; sotto, la fase in parole |
| **Lettura dei dati** *(23/12/2026)* | al posto dei dati di Oggi, Andamento e scheda alimento finché non ci sono: mai zeri, "Nessun target" o "Registra peso" prima della prima lettura. L'intestazione (o "Indietro") c'è sempre | attesa breve: niente, né scheletri né dissolvenze; oltre mezzo secondo le parole in `testoSecondario` ("Caricamento della giornata in corso…"); lettura non riuscita: "Impossibile caricare la giornata." in `errore` e "Riprova" con il contorno. Il lettore dello schermo annuncia entrambe senza interrompere. Se fallisce la rilettura dei dati già in vista restano loro. Il primo ripristino ha il suo messaggio, "Recupero dei dati in corso…"; se si interrompe, l'errore è lo stesso e "Riprova" fa ripartire anche lui |
| **Voce di diario** | una riga allineata: nome, quantità, kcal, proteine; nessuna scheda per riga, solo un separatore sottile sotto | **registrata**: un tocco apre il suo menù, in Oggi e nel Piano; in Oggi, tenendola premuta, si trascina in un altro pasto; testo pieno, quantità in `numero`; a pezzi (RF-41) "2 uova" con sotto "120 g" in `minimo`, nel piano solo "2 uova": la colonna cresce verso il nome fino al doppio e va su due righe, così kcal e proteine restano allineate, e si legge "2 uova, 120 grammi"; **prevista**: bordo tratteggiato, testo attenuato, pulsante "Conferma"; il sottotitolo "previsto 300 g, …" va su due righe con il testo grande invece di tagliarsi |
| **Intestazione del pasto** | nome e "2 di 3" in secondario; a destra la legenda delle colonne ("quantità", "kcal", "prot.") allineata alle voci; con due o più voci, sotto le voci, la riga dei totali del pasto (RF-45): "Totale" in `testoSecondario` al posto del nome e i totali nelle colonne di kcal e proteine, in `corpo` come le voci (con una voce sola il totale la ripeterebbe); in fondo le azioni secondarie (`corpo` regolare in `testoSecondario`, icona 18, tocco 44): "Crea pasto salvato" a sinistra e "+ Aggiungi" sempre a destra, come nei pasti vuoti | pasto vuoto → una riga sola da 44, con il nome e a destra "+ Aggiungi" (e "Copia da ieri"); se non ci stanno (testo grande), le azioni vanno a capo a destra e il nome resta intero; tra un pasto e l'altro 12; pasto tutto da piano (due o più previste, nessuna registrata) → le previste nelle colonne dentro un contenitore tratteggiato, con "Conferma tutto" in fondo (una voce sola si conferma toccandola); pasto completo → si chiude in una riga ("6 di 6, come da piano"), si riapre con un tocco; pasto archiviato (compare solo nei giorni con voci) → niente "Aggiungi" |
| **Menù di riga** *(approvato da Enrico, 24/12/2026)* | si apre con un tocco subito sotto la riga, dentro la lista: spinge in basso il resto e non copre niente. Fondo `superficie`, bordo 1 `bordo`, raggio 12, margine interno 8, 4 sopra e 8 sotto. Pulsanti alti almeno 44, raggio 10, distanti 8, che vanno a capo interi: una quantità da registrare su `rialzo` in `numero` ("200 g"), un pasto da scegliere su `rialzo` in `corpoForte`, un'altra azione con il contorno `bordoForte` in `corpoForte`, "Rimuovi" in `errore` e sempre ultimo; la freccia dice che si apre altro | uno solo per schermata. Si chiude con la riga, un punto vuoto, il tasto indietro, un'altra riga (che apre il suo), cambiando giorno o schermata; scorrere non chiude. Secondo livello nello stesso riquadro, con "Indietro": il tasto indietro torna prima al primo. Se non si vede tutto la lista scorre di quanto manca. Per 400 ms dopo un'apertura, una chiusura o un'aggiunta i tocchi non valgono. Dissolvenza di 200 ms, in uscita 160, anche con il movimento ridotto. La riga dice "espanso" o "compresso" al lettore dello schermo. Se la scrittura non riesce resta aperto. `components/ui/RowMenu.tsx`, `useRowMenu.ts` |
| **Menù di "Aggiungi"** (RF-44) *(approvato da Enrico, 24/12/2026)* | in Oggi, in fondo al pasto: "Abituali a pranzo" in didascalia e fino a 4 righe da almeno 52, con il nome in `corpo` (due righe al massimo), sotto "96 kcal, 21,8 prot." (a pezzi prima i grammi) e a destra la quantità dell'ultima volta, larga al massimo metà riga (un nome di pezzo lungo va a capo, il nome dell'alimento resta leggibile); in fondo "Da un altro giorno" e, nella riga sotto, "Cerca" e "Scansiona" *(chiesto da Enrico, 25/12/2026)*. Aperto, "+ Aggiungi" diventa "Chiudi" con la croce | la quantità registra subito e diventa una spunta in `testoSecondario`; il nome apre il foglio della quantità, con il solo "Aggiungi", e alla conferma si torna al menù. **Resta fermo sotto il dito**: la lista scorre di quanto cresce il pasto. Le righe non cambiano ordine finché è aperto. Senza proposte "Aggiungi" apre subito la ricerca. **Da un altro giorno**: fino a 3 pulsanti larghi su `rialzo`, "Ieri · 620 kcal" o "Lunedì 21 dicembre, Riposo · 620 kcal" (il tipo solo se sono più di uno), con sotto tutti gli alimenti che si aggiungono; un tocco li aggiunge, chiude il menù e mostra "Annulla". Non c'è se il pasto ha alimenti previsti |
| **Menù dell'alimento** (RF-42) *(approvato da Enrico, 24/12/2026)* | in Cerca, quando si aggiunge al diario o al piano (Recenti, Accesso rapido, risultati), e in Dispensa sotto alimenti e ricette; rientra di 16 per lato. In alto "Aggiungi a Pranzo" in `corpoForte`, alto 44, con la freccia in giù che apre le pillole dei pasti ("Aggiungi a Pranzo, ieri" se il giorno non è oggi, "Aggiungi al piano: Pranzo"; in Dispensa sempre "…, oggi"). Poi fino a due quantità pronte e "Altra quantità", che prende lo spazio che resta. In fondo "Scheda alimento" o "Scheda ricetta", solo testo in `testoSecondario`. `components/alimenti/FoodMenu.tsx`, `useFoodMenu.ts` | Le quantità sono le ultime diverse, prima quelle dello stesso pasto, e seguono il pasto scelto; mai registrato: "1 uovo · 60 g" se si sa il peso di un pezzo, e "Scegli quantità"; di una ricetta l'ultima e "1 porzione · 85 g", con "Intera · 340 g" se ne manca una (`src/domain/foodMenu.ts`). Un tocco aggiunge e al posto del menù c'è l'esito: spunta, "Aggiunto a Pranzo: 200 g", "Annulla" e "Anche in un altro pasto", che somma i pasti ("Aggiunto a Pranzo e Cena: 200 g"); "Annulla" li toglie tutti e riporta il menù. Con del testo nel campo, invece, la ricerca riparte vuota, con il cursore nel campo, e l'esito è l'avviso in cima: mai due insieme. Dal foglio "Aggiungi 180 g" torna a Oggi (o al Piano), "Aggiungi e continua" resta. Con l'esito in vista il tasto indietro esce subito dalla schermata. Si apre a dati letti e a tastiera chiusa; se una lettura non riesce si apre la scheda. Non scaricato: "Alimento non ancora scaricato" e "Scheda alimento". Le righe sotto vanno a posto senza scorrere. In Dispensa il pasto è quello dell'ora, e uscendo torna quello. Tornando all'app in un altro giorno il menù si chiude: si registra sempre nel giorno in cui si tocca, o in quello scelto |
| **Menù della voce** (RF-44) *(approvato da Enrico, 24/12/2026)* | in Oggi, sotto una voce registrata. Prima riga: "−" e "+" con la quantità di arrivo ("190", "210") e "Altra quantità", che prende lo spazio che resta e apre il foglio. Seconda riga: "Sposta" e "Copia" con la freccia, "Rimuovi" in `errore`, larghi uguali. Secondo livello: "Sposta in" o "Copia in" e gli altri pasti attivi. `components/diario/EntryMenu.tsx` | Il passo è 10 g da 100 g in su, 5 da 20, 1 sotto; a pezzi 1, mezzo sotto l'unità; mai sotto 1 g o mezzo pezzo, dove "−" si spegne. "−" e "+" si ripetono senza attese: la riga e i totali cambiano subito, si scrive in fila e si rilegge una volta alla fine (`src/domain/editQueue.ts`). Se una scrittura non riesce lo dice un avviso e tornano i valori salvati. "Sposta" chiude il menù; "Copia" lo lascia aperto e fermo, con la spunta sul pasto, che se ne va con "Annulla"; dal foglio si torna al menù. Senza altri pasti attivi "Sposta" e "Copia" non ci sono; la voce di un pasto archiviato si sposta o si copia solo in uno attivo. Una voce del piano spostata resta confermata nel pasto del piano ("3 di 3, come da piano") e nell'altro è una voce in più; la sua copia non conferma niente. Il lettore dello schermo legge "Porta a 210 grammi", "Sposta in Cena", "Copiato in Cena", e dopo "+" annuncia "Albume d'uovo, 210 grammi". **Nel Piano** (RF-130) è lo stesso menù senza "Sposta", e le righe sotto vanno a posto senza scorrere; si chiude anche scrivendo nei campi del tipo di giornata o cambiando i giorni della settimana, che stanno sopra e spostano la lista. "Copia in" ha due gruppi con il titolo in didascalia: "Pasti", gli altri pasti di questo tipo di giornata, e "Tipi di giornata", gli altri tipi, nello stesso pasto; con un tipo solo il secondo non c'è, e le sue pillole restano spente finché gli altri tipi non sono letti. La spunta c'è dove quell'alimento è già nel piano, non solo dove lo si è appena copiato. Né "Copia" né "Rimuovi" hanno "Annulla". Il lettore dello schermo legge "Copia in Riposo, Pranzo", poi "Già in Riposo, Pranzo", e annuncia "Aggiunto a Riposo, Pranzo" |
| **Foglio di inserimento** | alimento (con "cotto" accanto al nome, se lo è), scelta "Grammi / Pezzi" ("Millilitri" per i liquidi), lettura, macro aggiornati mentre si digita, tastierino | nessun selettore crudo/cotto: si registra l'alimento scelto nella ricerca (decisione di Enrico, 19/12/2026); "Ultima volta a cena: 500 g", o "Ultima volta: 500 g" se la quantità viene da un altro pasto (RF-42); "Aggiungi e continua" e "Aggiungi 500 g". **Pasto** *(approvato da Enrico, 24/12/2026)*: solo quando si aggiunge dalla scheda o dal menù dell'alimento (dal menù di "Aggiungi" il pasto è già quello), la targhetta in alto a sinistra è un pulsante da 44 su `rialzo` con la freccia in giù da 18; apre in cima alla parte che scorre le pillole dei pasti, in dissolvenza (200 ms), che si richiudono alla scelta. Se la quantità non è stata toccata diventa quella del nuovo pasto, altrimenti resta quella digitata; scegliere solo "Grammi" o "Pezzi" non conta come toccarla: la quantità del nuovo pasto si legge nell'unità scelta. Il lettore dello schermo legge "Pasto: Pranzo, compresso. Cambia pasto". Se si modifica o si conferma la targhetta è solo testo. **A pezzi** (RF-41, tavola approvata da Enrico il 20/12/2026): "2" con "uova" accanto, sotto "pari a 120 g" e "1 uovo = 60 g, cambia" (44 di tocco); niente tara, "Aggiungi 2 uova". La scelta è la stessa per ogni alimento: il nome del pezzo sta accanto al numero, non nel selettore. Senza il peso di un pezzo "Pezzi" apre il modulo "Quanto pesa un pezzo?", lo stesso di "cambia": peso e nome al singolare, vuoto vale "pezzo". Di una ricetta il pezzo è la porzione e "cambia" non c'è; con la resa a peso non c'è nemmeno la scelta |
| **Tastierino** | cifre 0–9, Tara (a pezzi la virgola), cancella | Tara: si digita il peso del contenitore, che viene sottratto e mostrato sopra la lettura ("tara 38 g"); in F1 si sceglie tra i contenitori salvati (es. vaschetta del meal prep) *(scelta di progetto)* |
| **Selettore del tipo di giornata** | in "Oggi" nell'intestazione, a destra della data: pillole compatte larghe quanto il testo, alte 36 con il tocco esteso a 44; nel Piano a tutta larghezza | mostra i tipi definiti dall'utente (RF-50), es. Allenamento e Riposo; con un tipo solo non compare; con molti tipi va a capo sotto la data |
| **Campo con unità** | nel Piano: etichetta sopra, numero in `numero` e unità in fondo al campo ("2790 kcal", "2,5 l", "160 g"), alto 44 | vuoto mostra "–", un target non impostato; largo almeno 88, cresciuto con il testo: se tre campi non stanno in riga vanno a capo, il numero non si taglia |
| **Interruttore** | una scheda con titolo, a cosa serve e il cursore a destra; si tocca tutta la scheda | acceso: binario pieno in `azione`, cursore grande a destra; spento: solo il contorno in `testoSecondario`, cursore piccolo a sinistra, così i due stati si distinguono senza colore; cambia con `rapido` |
| **Etichetta** | valori per 100 g (o 100 ml) di un singolo alimento, nell'ordine dell'etichetta europea | in sola lettura (scheda alimento) o da compilare (inserimento manuale, lettura della foto); mai per una ricetta o una giornata |
| **Riepilogo della ricetta** | scheda "Ricetta intera" con il peso intero a destra (quello cotto, se la resa è a peso); le kcal di tutta la ricetta in `totale`; la barra "Da dove vengono le calorie", alta 14, divisa tra proteine, carboidrati e grassi secondo le loro calorie (4, 4 e 9 per grammo); tre colonne con i grammi, il nome nel colore del macro e la quota scritta ("45% kcal"); con più porzioni "1 porzione su 4 · 60 g", le sue kcal e sotto, nelle stesse colonne, "6,8 g prot.", "6,4 g carb.", "0,8 g grassi"; in fondo "Fibre, zuccheri, saturi, sale", chiuso, che si apre con un tocco | nella scheda della ricetta, sotto il nome e prima degli ingredienti, e in fondo all'editor. Niente valori per 100 g. I macro usano i colori scelti dall'utente, ma ogni numero ha accanto il suo nome e la barra ha le quote scritte: si legge anche senza colori. Un valore che manca a un ingrediente è "–", con una riga che lo spiega, e senza uno dei tre macro la barra non c'è. Con una porzione sola la riga della porzione ripeterebbe il totale, quindi non c'è |
| **Avatar da scegliere** | un avatar da 48 in un tocco da 60, quattro per riga anche a 320 dp | la scelta ha un anello `testo` e una spunta, e il suo nome è scritto accanto al titolo ("Avatar  Kettlebell"); ruolo radio per il lettore dello schermo |
| **Disco dei traguardi** (RF-163) | un disco da bilanciere di fronte, 32 nelle righe di "Traguardi" e 28 in Oggi; cresce a ogni soglia della famiglia | raggiunto: pieno in `testo`, con gola, tre maniglie sottili e foro; il prossimo: solo il contorno in `testoSecondario`. Mai i colori dei macro, mai coppe o medaglie. È decorativo: soglia e stato li dice il testo accanto |
| **Traguardo raggiunto** (RF-163) | in Oggi, una riga ferma tra la giornata e la ricerca: disco, "30 giornate registrate" in semibold e la croce da 44 | compare con il gesto che raggiunge la soglia e non sposta la giornata sotto il dito; si tocca per aprire "Traguardi"; sparisce con la croce, il giorno dopo o se non vale più (per esempio con "Annulla"). Niente animazioni, suoni o vibrazione; il lettore dello schermo la annuncia senza interrompere |
| **Uscita da un modulo non salvato** *(24/12/2026)* | in Ricetta e Alimento, nuovi o da modificare: avviso di sistema "Uscire senza salvare?", "Le modifiche inserite vanno perse.", con "Continua a modificare" ed "Esci" | per "Indietro", tasto e gesto di Android, solo se il modulo è diverso da com'era all'apertura: precompilato e non toccato non chiede niente. Dopo un salvataggio o un'eliminazione non compare. `useUnsavedGuard.ts` |
| **Avviso con "Annulla"** (RF-44) *(approvato da Enrico, 23/12/2026)* | in Oggi, dopo una rimozione, uno spostamento, "Conferma tutto" o una copia, anche da "Da un altro giorno": una riga ferma nello stesso posto e stile del traguardo, che le resta sopra se ci sono entrambi; il testo in semibold ("Alimento rimosso da Pranzo", "Alimento spostato a Cena", "Alimento copiato in Cena", "3 alimenti registrati a Cena", "2 alimenti copiati in Pranzo", "3 alimenti aggiunti a Pranzo", "Giornata copiata: 14 alimenti, 2 di pasti archiviati esclusi") va a capo, "Annulla" con il contorno, alto 44, a destra | nessuna conferma prima: si scrive subito e si annulla dopo, tutto o niente. Resta 6 secondi, di più se lo chiedono le impostazioni di accessibilità; con il lettore dello schermo fino all'azione successiva. Si chiude con ogni nuova scrittura, cambiando giorno e uscendo da Oggi. Solo dissolvenza (`rapido`), anche con il movimento ridotto, senza altezze animate. Il lettore dello schermo lo annuncia senza interrompere e legge "Annulla: alimento rimosso da Pranzo". Se intanto un altro dispositivo ha modificato, riconfermato o spostato di nuovo gli alimenti non cambia niente, e un avviso dice perché. Non c'è per la conferma di un alimento solo, le aggiunte dalla scheda o dagli abituali, le quantità e l'acqua, che ha il suo |
| **Riga dell'acqua** | l'ultima riga della scheda degli obiettivi di Oggi, dopo un separatore, come quelle dei macro: "Acqua" nella colonna dei nomi, la barra sottile in `testo` e "**1,25** / 3 l" nella colonna dei valori, così la barra finisce dove finiscono quelle dei macro; sotto, in una seconda riga allineata a destra, "Annulla +500" (che dice cosa annulla, con il bordo) e le pillole "+250", "+500" (testo `didascalia` semibold, alte 36, tocco 44 solo in verticale) | sempre due righe; con tre incrementi e testo grande le pillole vanno a capo, a destra; senza target niente barra e solo i litri; il registrato ha sempre almeno un decimale, "**0,0**", "**1,0**", "**1,25**" (in Archivo Expanded "0 l" si legge "O \|"), il target no ("/ 3 l"); il lettore dello schermo dice "1,25 di 3 l" |
| **Grafico del peso** | in Andamento, ultimi 30 giorni: punti delle pesate in `testoSecondario`, linea della media a 7 giorni in `testo` (2 dp), asse zoomato sull'intervallo reale con i soli estremi scritti a sinistra, due righe sottili in alto e in basso, niente riempimento; la linea si spezza sui vuoti oltre 7 giorni senza pesate; sotto il grafico la data d'inizio ("30 ott") a sinistra e "oggi" a destra, poi "Punti: pesate. Linea: media 7 giorni." | nessuna animazione; il lettore dello schermo legge il numero di pesate e il primo e l'ultimo valore, il dettaglio sta nell'elenco sotto; con una sola pesata c'è il punto senza linea |
| **Tastierino degli orari** | lo stesso tastierino con un posto vuoto al posto di Tara: quattro cifre, i due punti si mettono da soli | "7" diventa 07, "22" vale 22:00; una cifra che darebbe un orario impossibile non conta; "Salva 17:30" e "Rimuovi l'orario" |
| **Tastierino del peso** | lo stesso tastierino con la virgola al posto di Tara: 82,4, un decimale, tre cifre intere | la prima cifra sostituisce il peso proposto; "Salva 82,4 kg" |
| **Riga degli integratori** (RF-82) *(bozzetto A approvato da Enrico, 25/12/2026)* | in fondo alla scheda degli obiettivi di Oggi, sotto l'acqua e una linea sottile: "Integratori" in `corpoForte` con la freccia, sotto "5 previsti" o "4 di 5 presi" in `didascalia`; a destra "Tutti presi" pieno, alto 44, con la spunta. Aperta, le dosi per pasto o momento nell'ordine della giornata, ognuna con dose e casella da 28 (il tocco è tutta la riga), e "Gestisci integratori" | senza integratori la riga non c'è. Il pulsante segna solo le dosi non segnate; con una "non preso" dice "Segna gli altri" e non la tocca. Segnati tutti, al suo posto c'è "Annulla", che toglie solo le spunte appena messe. Un tocco su una dose: presa, poi "non preso" scritto accanto alla dose (mai solo la casella vuota), poi di nuovo presa. I giorni futuri si vedono senza caselle, quelli passati si segnano. Il lettore dello schermo legge "Magnesio, 2 compresse, Prima di dormire, da segnare". Non cambia calorie, macro, immagine della giornata, calendario né traguardi |
| **Scelte a pillole** | quando prendere un integratore, in quali giorni, con quale unità: voci da 44 che vanno a capo, `rialzo`; quella scelta è piena in `azione` con la spunta | più scelte insieme (caselle) o una sola (opzioni), e il lettore dello schermo lo dice |
| **Immagine della giornata** | la giornata nello stile di Oggi, larga 390 dp, senza ingrandimento del testo (decisione di Enrico, 19/12/2026; prima era un'etichetta bianca e nera): giorno della settimana e data in `titolo` su due righe, a destra il tipo di giornata in una pillola `azione`; una scheda con le kcal in `totale` ("**1356** / 2390 kcal") e una riga per macro, nome | barra alta 10 | "**100** / 160 g" in grammi interi, poi l'acqua dopo un separatore, se c'è; una scheda per pasto con "**245** kcal · **27,1** g prot." accanto al nome e sotto le voci con i grammi, o solo i pezzi ("2 uova"); in fondo "Tara" e le sole fonti presenti nelle voci, con la citazione intera (CIQUAL, "© Open Food Facts contributors, ODbL", "Inserito a mano", "Calcolato da ricette"): le licenze la chiedono, non si accorcia | sempre nel tema chiaro, anche con il telefono in scuro: esce dall'app e deve leggersi ovunque. I macro hanno i colori scelti dall'utente, quelli del tema chiaro. "≥" se un totale è incompleto; oltre il target la barra è piena, con il segno dove cade il target; senza un target niente barra e niente "/ …", per quella riga o per tutte. I nomi lunghi vanno a capo, i pasti in più allungano l'immagine: niente si taglia. Si condivide dall'icona "Condividi la giornata" nell'intestazione di "Oggi", disattivata su un giorno senza voci né acqua; la vista è montata fuori schermo e catturata in PNG. Nessun dato personale: niente email, nome o id |

### L'etichetta da compilare

Idea di Enrico: quando si inserisce un alimento a mano, il modulo ha la forma della tabella stampata sulla confezione, così i valori si copiano riga per riga.

- Righe fisse, nell'ordine dell'etichetta europea: energia (kJ e kcal), grassi e di cui saturi, carboidrati e di cui zuccheri, fibre, proteine, sale.
- **"Aggiungi una voce"** inserisce le righe facoltative al loro posto, rientrate sotto la voce madre (decisione di Enrico): monoinsaturi, polinsaturi, trans e colesterolo sotto i grassi; polioli, amido e lattosio sotto i carboidrati; vitamine e minerali, caffeina e creatina in fondo.
- Sotto la tabella: il controllo delle calorie contro i macro (RF-15) e il sodio calcolato dal sale (RF-16).
- Lo stesso componente mostra i valori letti da una foto (RF-13, RF-14): i campi incerti sono evidenziati con `daControllare`.
- Fatta il 21/11 con le righe fisse *(scelte di progetto)*: sopra la tabella nome e marca affiancati e "Per 100 g · Per 100 ml"; niente scelta tra crudo e cotto, che c'era fino al 19/12/2026: un alimento nuovo si pesa così com'è, e la sua variante cotta è un altro alimento (decisione di Enrico dopo la prova sul telefono). "Avanti" sulla tastiera passa alla riga sotto; toccare un valore lo seleziona, per riscriverlo. Se manca una delle due energie si ricava dall'altra e il campo vuoto la suggerisce ("≈ 264"). Gli obbligatori (kcal o kJ, grassi, carboidrati, proteine) si segnalano solo dopo il primo "Salva"; un numero non valido o un "di cui" maggiore del totale subito, sotto la riga, in `erroreEtichetta` (l'errore del tema chiaro, perché la carta è bianca). Il controllo delle calorie avvisa in `daControllare` senza bloccare: polioli e alcol spostano il conto.

## Schermate

**Tab** *(scelta di progetto)*: **Oggi**, **Piano**, **Dispensa**, **Andamento**, ognuna con la sua intestazione (titolo grande, niente intestazione nativa: vedi "Intestazione delle tab"). Il profilo e le impostazioni si aprono dall'avatar nell'intestazione di ogni tab *(23/12/2026)*. In Oggi, su un altro giorno, "Torna a oggi" sta sotto il titolo e non tra le frecce, dove sembrava il nome del giorno. La Community non esiste.

- **Primo accesso** *(tavole approvate da Enrico il 20/12/2026, RF-160)*: dopo il consenso, una volta sola, tre schermate senza tab. In alto "1 di 3" e "Salta" (tocco 44), sotto una barra in tre parti in `testo`; poi titolo, una riga in secondario, il contenuto e il pulsante in fondo.
  - **Nome e obiettivo**: nome facoltativo e tre schede, Cut, Mantenimento, Bulk, ognuna con una riga che la spiega; la scelta ha il bordo da 2 in `testo` e la spunta.
  - **Dati personali**: "Sesso usato per il calcolo" Uomo o Donna; età, altezza e peso in campi con l'unità; allenamenti a settimana e pasti al giorno nei selettori. Niente è già scelto, tranne i cinque pasti che ci sono. Sotto i campi si dice che il peso diventa la pesata di oggi, o da quale pesata viene. Gli errori compaiono solo dopo un "Continua" andato a vuoto, in `errore`, uno per campo.
  - **Target proposti**: le kcal in `totale`, la barra "da dove vengono le calorie", i tre macro con il loro nome, e in didascalia la formula e le eccezioni; poi il rimando a un medico e i pasti. "Usa questi target" apre Oggi; "Modifica prima di iniziare" li salva e apre il Piano. Per 0,4 secondi dopo ogni cambio di schermata i pulsanti in fondo non rispondono: il secondo tocco di un doppio tocco su "Continua" non conferma target mai visti.
  - Dalla seconda schermata "2 di 3" ha una freccia e torna indietro, come il tasto di Android *(scelta di progetto: sulle tavole non c'è)*.
  - **Obiettivo e dati personali**, dal Profilo, riapre le stesse schermate con i dati salvati e "Chiudi" al posto di "Salta". I pasti non si chiedono più. Con più tipi di giornata la proposta chiede a quale darli, e dice il target che sostituisce. Nella terza c'è anche "Salva solo i dati personali", che lascia i target come sono.
- **Oggi**: intestazione con il giorno (che apre il calendario), le frecce, il profilo e il tipo di giornata; una scheda compatta degli obiettivi; i pasti; la barra di ricerca sopra le tab. Riferimento: "Proposta · Oggi dal piano" e "Bilancia con i colori dei dischi", con i colori dei token di questo documento *(fatta il 27/11, scelte di progetto)*.
  - **Scheda degli obiettivi**: in prima riga le kcal, "**1478** / 4800 kcal" con a destra "rimaste 3322" (o "20 in più" in `errore`) e "previste 800" se c'è un piano; poi una riga per macro: nome colorato | barra sottile | "**49** / 240" (senza target "/ –"), con i g/kg sotto "Proteine"; la legenda "registrato · previsto" solo se c'è qualcosa di previsto (le tavole dicono "ancora da piano", ma il Linguaggio vuole "previsto"); in fondo l'acqua. Con il testo grande "rimaste … · previste …" va su due righe, a destra, invece di tagliarsi. Senza target: kcal e macro in una riga di quattro celle e l'invito al Piano, una riga di didascalia senza fascia vuota (il tocco arriva a 44 con `hitSlop`). Lo stesso pannello è il "Totale del piano" nel Piano.
  - **Con "Rimanente"** (RF-162): "**3322** kcal rimaste" con a destra "registrate 1478 · previste 800", poi "**191** g rimasti" e "**1,75** l rimasti"; oltre il target solo "**+12** g", senza rosso né rimproveri. Le barre non cambiano. Se una voce non ha il valore il numero è un limite ("≤ 191 g rimasti", "≥ +12 g"); senza target la riga resta "49 / –". Il "Totale del piano" resta sempre "Registrato".
  - **Seconda colonna degli alimenti** (RF-162): accanto alle kcal ci sono le proteine, o i carboidrati o i grassi scelti in "Personalizza"; cambiano insieme voci, voci previste, totali, legenda ("prot.", "carb.", "grassi") e testo per il lettore dello schermo, in Oggi e nel Piano. L'immagine della giornata tiene le proteine.
  - **Pasti**: vedi "Intestazione del pasto" e "Voce di diario"; "Copia la giornata di ieri" sta sotto la scheda quando la giornata è vuota. "Aggiungi" apre gli alimenti abituali del pasto: vedi "Menù di «Aggiungi»". Un tocco su una voce registrata apre il "Menù della voce"; tenendola premuta si trascina in un altro pasto. Rimozione, spostamento, "Conferma tutto" e copie si annullano per qualche secondo: vedi "Avviso con «Annulla»".
  - **Cambio di giorno** *(23/12/2026)*: titolo e frecce rispondono subito; la giornata di prima resta finché arriva la nuova, al massimo mezzo secondo, e intanto non si conferma, non si copia e non si aggiunge acqua. Poi scheda e pasti si sostituiscono insieme, senza animazioni. Se la lettura fallisce c'è l'errore, mai i dati di un altro giorno sotto quel titolo (vedi "Lettura dei dati").
- **Piano** *(tavola approvata da Enrico il 20/12/2026)*: dall'alto, il selettore del tipo di giornata solo se i tipi sono più di uno; i target del tipo; con più tipi, i giorni della settimana; i pasti, con "Modifica" accanto al titolo e l'interruttore "Alimenti nel piano" sopra l'elenco; poi "Integratori", che apre la sua pagina; in fondo, in una riga chiusa, i pulsanti dell'acqua.
  - **Target**: il nome del tipo ("Ogni giorno" per chi comincia) con a destra "modifiche valide da oggi", e una scheda sola con Calorie e Acqua (in litri, con la virgola), poi Proteine, Carboidrati e Grassi. Sotto, la barra "da dove vengono le calorie" (8 dp, divisa tra i tre macro) e una riga che fa il conto: "Calorie dai macronutrienti: 2792 kcal, coerenti con il target." con una spunta, oppure "…, 390 in più rispetto al target." Niente colore d'allarme: il target lo decide l'utente. "Tornano" tollera 67 kcal, lo scarto di chi arrotonda i macro ai 5 g e le calorie ai 50; è un valore assoluto perché gli arrotondamenti non crescono con le calorie. Se manca un valore la riga non c'è.
  - **Salva** resta un pulsante esplicito, spento finché non c'è niente da salvare; ciò che si è scritto resta nei campi se la schermata si rilegge, se si passa a un altro tipo o se il salvataggio non riesce. Il nome e "Elimina" compaiono nella scheda solo con più tipi.
  - **"Aggiungi tipo di giornata"** è tratteggiato, con sotto "Ad esempio Allenamento e Riposo, con target e giorni della settimana diversi." finché il tipo è uno.
  - **Giorni della settimana** (RF-164): solo con almeno due tipi, sotto "Aggiungi tipo di giornata"; un interruttore come "Alimenti nel piano", spento di base, con "Tipo di giornata assegnato in automatico a ogni nuovo giorno, modificabile in Oggi." Acceso, sotto c'è una scheda con sette righe, da Lunedì a Domenica: il nome del giorno e le pillole compatte di Oggi. Con poco spazio o il testo grande le pillole vanno sotto il nome, e con molti tipi su più righe. Si salva al tocco, senza pulsante; riacceso, riparte dai giorni di prima. Il lettore dello schermo dice "Lunedì, Riposo". Se oggi ha già un tipo suo, diverso da quello della settimana, sotto l'interruttore c'è una riga: "Il tipo di giornata di oggi resta OFF, perché ci sono già registrazioni. Puoi cambiarlo in Oggi." *(scelta di progetto, 21/12/2026)*.
  - **Pasti**: una riga da 44 per pasto, nome e orario, che non si tocca; "Modifica" (matita), accanto al titolo, apre "Pasti della giornata" e "Aggiungi pasto" la apre sul campo del nome nuovo. La freccia su ogni riga prometteva una pagina per pasto e apriva sempre la stessa: tolta dopo la prova sul telefono *(20/12/2026)*. Le due lineette della tavola (trascina per riordinare) non ci sono: l'ordine si cambia con le frecce di quella schermata, che funzionano anche con il lettore dello schermo *(scelta di progetto)*.
  - **Alimenti nel piano**: spento di base, sopra l'elenco dei pasti che cambia. Acceso, sotto ogni pasto ci sono i suoi alimenti nelle colonne di Oggi, ognuno con il "Menù della voce", e "Aggiungi alimento", e sopra i pasti il totale del piano contro i target. La scheda dice che spegnendolo gli alimenti restano salvati.
- **Pasti della giornata** (dal Piano, RF-40): una scheda compatta per pasto, senza etichette sopra i campi: nome e orario (96 px, "--:--") sulla stessa riga, sotto le azioni a destra (su, giù, "Archivia", elimina, un cestino, solo se il pasto è vuoto), tutte da 44 px; gli archiviati in fondo con "Ripristina". È l'unico posto in cui i pasti si modificano; non si apre più dal Profilo, che la ripeteva *(scelta di progetto, 20/12/2026)*.
- **Integratori** (dal Piano e da Oggi, RF-80, RF-81) *(bozzetti approvati da Enrico, 25/12/2026)*: due schede, "In uso" e "Sospesi"; ogni voce ha nome, marca, "2 capsule · Colazione, Cena" e "Ogni giorno, fino al 31 gennaio 2027". Se il pasto o il tipo di giornata scelto non c'è più, un avviso con l'icona lo dice, qui e nella scheda. Uno sospeso con oggi già segnato sta subito tra i sospesi, con "Ultimo giorno: 25 dicembre". In fondo "Aggiungi integratore".
  - **Aggiungere**: la ricerca con lo scanner, le categorie che si aprono sul posto, e "Usa il nome «…»" per ciò che non c'è. Nessuna dose accanto ai nomi, e una riga dice che l'elenco non è un consiglio; cercare un disturbo ("sonno", "cistite") non trova prodotti. Cercando proteine in polvere, barrette o carboidrati spiega che si registrano come alimento.
  - **Scheda**: nome, marca, dose e unità, quando, in quali giorni, per quanto tempo, nota e, chiusi, i valori dell'etichetta. La dose parte vuota. "Salva" resta in vista in fondo; ciò che manca è scritto accanto al campo e sopra il pulsante. Se oggi è già segnato dice che le modifiche valgono da domani. "Sospendi" o "Riprendi" ed "Elimina" solo per uno salvato.
- **Profilo**: in cima l'avatar da 72 e il nome in `titolo`, o "Scegli avatar e nome": un tocco apre la scelta. Poi "Alimentazione" ("Obiettivo e dati personali"), "App" ("Personalizza" e "Traguardi" con "7 di 20 raggiunti"), "Account", "Fonti dei dati". In fondo, in `didascalia` e in secondario, "Versione 0.2.1 · 27/12/2026 · 9257f50" (RF-165): non si tocca, e il lettore dello schermo dice la data per esteso e il commit una cifra alla volta.
- **Promemoria** (RF-150, RF-157) *(bozzetto A, approvato da Enrico il 26/12/2026)*: dal Profilo e da Integratori. In alto la giornata da 0 a 24 su un righello: un segno per promemoria, tratteggiata la fascia di silenzio; i segni sono vuoti se il permesso manca, e un avviso porta alle impostazioni. Poi "Integratori" con l'interruttore e una riga per momento, e "Come arrivano": silenzio, nomi, orario preciso. Accendendo si apre il foglio degli orari; la domanda di Android arriva solo dopo "Attiva i promemoria".
- **Personalizza** (RF-162) *(scelte di progetto, da confermare)*: in alto un'anteprima di Oggi con i componenti veri (intestazione con l'avatar, riga delle proteine, acqua, un alimento), che cambia a ogni tocco; resta ferma mentre le scelte scorrono, tranne sugli schermi più bassi di 640 dp. Sotto: "Avatar e nome", "Colori dei macronutrienti" con i quattro colori in uso, "Tema", "Target in Oggi", "Righe visibili in Oggi" (l'interruttore "Acqua"; spento dice che acqua registrata e obiettivo restano) "Seconda colonna degli alimenti" e "Traguardi" (l'interruttore "Mostra i traguardi"). Ogni scelta si salva al tocco.
- **Avatar e nome** (RF-161): l'avatar grande, il nome, le iniziali e i dodici soggetti sul fondo scelto, i sei fondi con l'avatar scelto.
- **Traguardi** (RF-163) *(scelte di progetto, da confermare)*: una scheda per famiglia (Diario, Proteine, Acqua, Peso, Dispensa) con "3 di 5" accanto al titolo e una riga che dice che cosa conta; poi il prossimo passo, "**37** / 100 giornate" con la barra sottile in `testo`, e quelli raggiunti dal più recente, con la data. Le soglie dopo la prossima non si elencano; finite tutte, "Tutti raggiunti: sei a 8 pasti salvati." In Dispensa ricette e pasti sono separati da una linea.
- **Dispensa** *(21/12/2026)*: gli alimenti, le ricette e i pasti salvati. È il nome scelto da Enrico per il catalogo personale. Gli alimenti *(23/12/2026)* sono quelli inseriti a mano e quelli aggiunti dal catalogo, sotto il titolo della loro categoria e senza categorie vuote; il titolo è in `sezione`, con 24 sopra e sotto una linea da 1 in `bordoForte`, più forte di quelle tra le righe, e gli stessi titoli di gruppo sono in Cerca ("Pasti salvati", "Accesso rapido", "Recenti") *(27/12/2026, da confermare)*; "Cerca e aggiungi" apre la ricerca senza chiedere un pasto, e la scheda dell'alimento ha "Aggiungi alla Dispensa", "Rimuovi dalla Dispensa" e la riga "Categoria", che si apre sulle pillole. Un tocco su un alimento o una ricetta apre il "Menù dell'alimento", un pasto salvato la sua schermata *(24/12/2026)*.
  - Sotto l'intestazione il selettore "Alimenti", "Ricette", "Pasti": una sezione alla volta, così con molti alimenti le ricette non finiscono in fondo a una lista lunga. La scelta resta finché l'app è aperta.
  - Ogni sezione c'è sempre, anche vuota, con il titolo ("Alimenti", "Ricette", "Pasti salvati"), la frase che dice che cosa contiene e i suoi pulsanti ("Cerca e aggiungi" e "Nuovo alimento", "Nuova ricetta", "Nuovo pasto"). La frase resta anche con la sezione piena. Le frasi sono "Piatti con più ingredienti e valori nutrizionali calcolati." e "Gruppi di alimenti e ricette da registrare insieme."; tornano in cima a una ricetta nuova e a un pasto nuovo.
  - La riga di un pasto salvato ha sotto il nome che cosa contiene ("2 alimenti e 1 ricetta", mai "0 ricette") e a destra le kcal, "kcal totali"; se manca il valore di una voce il numero non c'è.
- **Pasto salvato**: nome, poi "Alimenti e ricette", una riga per voce con la quantità e la croce per toglierla; una ricetta ha "ricetta" sotto il nome, anche nel foglio "Registra «nome»". "Aggiungi alimento o ricetta" apre la stessa ricerca, la stessa scheda e lo stesso foglio della quantità degli altri casi: la scheda dice "Aggiungi al pasto salvato", senza la fila dei pasti del giorno né "Duplica". "Nuovo pasto" è la stessa schermata senza voci: chiede il nome e dice che il pasto si salva con la prima voce *(scelta di progetto: niente pasti vuoti e niente "Salva" da ricordare)*.
- **Andamento**: grafico del peso con l'asse zoomato sull'intervallo reale, punti delle pesate, linea della media mobile a 7 giorni e variazione settimanale (RF-70); niente riempimenti sotto la linea; la linea si spezza dove la media manca per più di un giorno (vuoti oltre 7 giorni senza pesate) e sotto il grafico stanno i riferimenti "30 giorni fa" e "oggi". "Aggiungi pesata" apre il foglio del peso con le frecce "Giorno precedente/successivo" (oggi e i 13 giorni prima, mai il futuro).
- **Scheda alimento**: nome, stato e cottura in secondo piano, etichetta con i valori per 100 g e la loro fonte; per una ricetta, al posto dell'etichetta, il riepilogo di tutta la ricetta e poi gli ingredienti; da qui il foglio di inserimento, già aperto se si arriva da un codice a barre già in Dispensa o dal modulo di un alimento nuovo, se non lo si salva solo in Dispensa: chiudendolo resta la scheda.

## Linguaggio

Testi neutri, brevi e chiari anche letti da soli: la guida completa, con le forme per ogni elemento e il glossario, è in [testi.md](testi.md) *(23/12/2026, dopo la prova di Enrico sul telefono)*. Verbi semplici, niente gergo interno. Un'azione mantiene lo stesso nome dall'inizio alla fine ("Aggiungi" produce "Aggiunto").

| Si scrive | Non si scrive |
| --- | --- |
| registrato, previsto | ancora da piano, pianificato |
| Dispensa, Salva nella dispensa | catalogo, database |
| Aggiungi e continua | Salva e nuovo |
| crudo, cotto | stato: raw |
| Cerca un alimento | Cerca nel database |
| peso, grammi | quantità (dove è chiaro che sono grammi) |

Lo stato "n.a." non compare nell'interfaccia: un alimento che si pesa così com'è non ha etichetta di stato *(scelta di progetto)*.

## Accessibilità

- Contrasto: testo e numeri ≥ 4,5:1, grafici e bordi informativi ≥ 3:1, calcolati sui token.
- Ogni controllo ha un'etichetta in italiano per il lettore dello schermo; i numeri si leggono con l'unità ("500 grammi").
- Nessuna informazione affidata solo al colore.
- Tocchi ≥ 44 × 44; movimento ridotto rispettato.

## Cambi ai requisiti

Il brainstorming cambia alcuni requisiti; vanno in `docs/requisiti.md` nello stesso commit di questo documento.

- **Piano alimentare per tipo di giornata** (nuovo, M, F1): per ogni tipo di giornata, pasti con alimenti e grammi; il diario del giorno parte dal piano con voci previste, confermabili una per una o per pasto, modificabili e sostituibili. Assorbe RF-130 (giornata pianificata, S, F2), che diventa parte dell'MVP *(scelta di progetto: Enrico lo ha indicato come la cosa più importante)*.
- **Colori dei macro personalizzabili** (nuovo, C, F1).
- **Immagine della giornata da condividere** (nuovo, S, F1).
- **Voci facoltative dell'etichetta** in RF-18: richiedono nuovi nutrienti nella tabella `nutrient` (migrazione), da fare con l'inserimento manuale.
- **"Fuori scopo"** resta "piani alimentari generati": il piano scritto dall'utente è in scopo.

## Implementazione

### Ora: step 5 della demo F0

Il gate F0 è "cerco albume, vedo i valori giusti, inserisco i grammi, funziona offline". Lo step 5 costruisce solo ciò che serve a quel percorso:

1. **Token** in `apps/mobile/src/theme/`: colori dei due temi, carattere, spazi, raggi, movimento; funzione di contrasto testata (servirà ai colori personalizzati).
2. **Carattere**: le istanze statiche di Archivo necessarie, incluse nell'app (React Native non gestisce bene i caratteri variabili).
3. **Componenti**: barra di ricerca, riga di risultato, barra graduata, etichetta in sola lettura, foglio di inserimento con tastierino e Tara.
4. **Tab** rinominate: Oggi, Piano, Dispensa, Andamento.
5. Test: la logica (contrasto, formattazione dei numeri, calcolo dei macro per quantità, tara) in `src/domain` con Vitest; le schermate verificate sull'emulatore e con Maestro.

### Step 7: ricerca, scheda e grammi in F0

- La barra di ricerca sta sopra le tab in tutte le schermate. Il pulsante scanner apre `scansiona`: fotocamera a tutto schermo con mirino, vibrazione leggera alla lettura, pannello in basso con "Inserisci il codice a mano" e, a permesso negato, "Apri le impostazioni". Durante la ricerca c'è la barra tratteggiata e, dopo 3 secondi, "Compila a mano" (secondario, 52): apre il form con il codice già scritto e interrompe la richiesta *(24/12/2026)*; sopra il pulsante, "La ricerca può richiedere fino a un minuto." Se la ricerca non riesce, in cima al form (e alla scheda dell'integratore) l'avviso in `daControllare` ha sotto "Riprova", con il contorno: cerca di nuovo lo stesso codice con la barra tratteggiata, mentre il form resta usabile. Trovato il prodotto i campi si compilano; se c'è già qualcosa di scritto, prima chiede "Sostituire i dati inseriti?" *(27/12/2026)*. Per "Prodotto non trovato" il pulsante non c'è: è una risposta, e ripeterla non la cambia. Un solo esito per lettura: scheda dell'alimento, con il foglio della quantità già aperto, se è già tuo (senza foglio se lo si sceglie per la Dispensa), altrimenti il form precompilato (i campi mancanti evidenziati) o vuoto con il codice già scritto.
- Il foglio di inserimento ha due modi. Nel **diario** (F1) ha il pasto, "Aggiungi e continua" e "Aggiungi 500 g". **Solo calcolo** (F0, decisione di Enrico) non ha il pasto né il pulsante secondario: "Usa 200 g" riporta l'etichetta della scheda a 200 g, e la scorciatoia dice "Ultima volta: 200 g" (nel diario "Ultima volta a cena: 500 g").
- *Dal diario in F1*: la scheda alimento non calcola più, aggiunge. Sopra "Aggiungi a Pranzo" c'è la fila dei pasti, con quello scelto in evidenza: quello toccato in Oggi ("Aggiungi" sotto il pasto) oppure, da ricerca e scanner della barra sopra le tab, quello con l'orario più vicino. Lo scanner aperto dal menù di "Aggiungi" o da Cerca tiene il pasto da cui si è partiti; dopo "Aggiungi e continua" vale quello in cui si è appena aggiunto *(25/12/2026)*. Quando il giorno non è oggi, sopra la fila c'è "Registrazione per ieri" ("domani", o la data: "giovedì 19 novembre"). "Aggiungi e continua" torna alla ricerca per il prossimo alimento dello stesso pasto e dello stesso giorno: il campo è vuoto e, a transizione finita, pronto per scrivere; sotto ci sono preferiti e recenti, in cima l'avviso di che cosa è entrato *(23/12/2026, prima restavano i risultati di prima)*. "Aggiungi" torna a Oggi. Scegliendo gli ingredienti di una ricetta è uguale: "Aggiungi e continua" resta nella ricerca, "Aggiungi" torna alla ricetta *(24/12/2026)*. A ogni cambio di ricerca la lista riparte dall'inizio. Una voce toccata in Oggi apre lo stesso foglio con "Elimina" e "Salva 250 g", senza la scorciatoia "Ultima volta", che lì sarebbe la voce stessa; il foglio copre anche ricerca e tab.
- *Ricette (F1, 7a)*: la Dispensa è descritta in "Schermate"; la riga della ricetta ha sotto il nome "4 porzioni da 60 g" (o il peso intero) e a destra le kcal di tutta la ricetta, "kcal totali": lo stesso numero della sua scheda, della ricerca e della riga sotto il nome nel foglio dei grammi ("tutta la ricetta, 240 g: …"). Una voce già registrata o prevista di una ricetta non ha quella riga: la ricetta da allora può essere cambiata, e i valori per la quantità scelta stanno comunque sopra il tastierino. La scheda di una ricetta mostra il "Riepilogo della ricetta" (dal 19/12/2026; prima erano due etichette, "Per porzione" e "Per 100 g"), gli ingredienti a crudo, "Duplica" in fondo e, con la resa a peso, il campo "Peso finale di oggi (g)". Nel foglio dei grammi le scorciatoie ("1 porzione · 60 g", "2 porzioni · 120 g" se sono meno della ricetta, e sempre "Tutta · 240 g") hanno la stessa forma tratteggiata di "Ultima volta" e vanno a capo accanto a lei; "1 porzione" registra a pezzi, "Tutta" resta nell'unità in uso; per i prodotti in ml il foglio dice "ml" e "millilitri".
- In Oggi un pasto senza voci mostra solo "Aggiungi", nella riga del nome: il bordo tratteggiato resta riservato alle voci previste dal piano.
- *Piano in F1*: la struttura è in "Schermate", "Piano". "Aggiungi alimento" sotto un pasto cerca un alimento in modalità piano: la scheda dice "Aggiungi al piano: Pranzo" e torna al Piano.
- In Oggi, con "Alimenti nel piano" acceso, le voci previste sono quelle del piano del tipo di giornata non ancora confermate quel giorno, da oggi in avanti: i giorni passati non le mostrano, così cambiare il piano non riscrive il passato. "Conferma" usa la quantità del piano, pezzi compresi; un tocco sulla riga apre il foglio con "Conferma 200 g" per cambiarli; "Conferma tutto" compare con almeno due voci previste nel pasto e le conferma tutte o nessuna.
- Il foglio non ha più il selettore crudo/cotto (decisione di Enrico, 19/12/2026, dopo la prova sul telefono): crudo e cotto sono due alimenti e due risultati di ricerca, prima il crudo.
- Con il foglio aperto la scheda dietro è nascosta al lettore dello schermo; pulsanti e scorciatoie si leggono in grammi ("Usa 200 grammi"), a pezzi "Aggiungi 2 uova, 120 grammi".
- La scheda alimento nasconde l'intestazione nativa, così il foglio copre tutta la schermata; in alto c'è un pulsante "Indietro".

### Oggi come nelle tavole (27/11)

Il passaggio di design di Oggi (vedi "Schermate") cambia alcuni testi che i flussi Maestro leggono:

- la data non è più un'etichetta tra le frecce: il titolo dice "Oggi" o "Ieri" (dal 20/12/2026 titolo e data sono il pulsante `apri-calendario`), e per tornare c'è "Torna a oggi" accanto alla data; "Giorno precedente", "Giorno successivo", "Profilo", "Allenamento"/"Riposo" e l'id `diario` restano, e l'intestazione resta ferma, quindi è sempre in vista;
- l'acqua sta nella scheda degli obiettivi: gli id `acqua`, `acqua-<ml>`, `acqua-annulla`, `acqua-totale` restano, e `acqua.yaml` legge ancora "0 di 3 l", il testo per il lettore dello schermo (a vista "0,0 / 3 l");
- il totale del pasto compare da due voci in su e si legge "Totale Pranzo: … kcal, … grammi di proteine" (prima "96 kcal" sull'intestazione del pasto); con una voce sola `diario.yaml` verifica l'etichetta della voce;
- `previste.yaml` aggiunge un pasto tutto da piano (Cena con due voci) e "Registra Cena come da piano"; `navigazione.yaml` fotografa le intestazioni di Piano, Dispensa e Andamento.

### Dopo

Piano, voci previste, immagine della giornata, etichetta da compilare con le voci facoltative, grafico del peso, colori personalizzati: entrano con i loro requisiti in F1, usando i componenti e i token di questo documento.

### Lasciato a chi costruisce

- Scelta delle librerie compatibili con Expo SDK 58 (Reanimated, Haptics, SVG per icone e tratteggi), verificando la documentazione della versione.
- Verifica che Archivo abbia le cifre tabellari (`tnum`) e le istanze Expanded e SemiExpanded; se mancano, i numeri vanno in contenitori a larghezza fissa allineati a destra, così il principio "i numeri non ballano" resta valido.
- Struttura interna dei componenti e dei test, purché i token restino l'unica fonte dei valori visivi.
- Dettagli del tratteggio delle barre e della forma delle icone, entro le regole sopra.
