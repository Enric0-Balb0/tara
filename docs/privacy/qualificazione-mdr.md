# Qualificazione come dispositivo medico (MDR)

Ultima revisione: 20/12/2026 (target proposti, RF-160)

> Nota tecnica motivata, non un parere legale. Va riletta da un professionista prima della pubblicazione sugli store.

**Conclusione: con buona probabilità Tara non è un dispositivo medico.** È software per lo stile di vita e il benessere. Resta così finché né l'app né la sua descrizione dichiarano finalità mediche.

## La regola

- **Definizione (Regolamento UE 2017/745, art. 2, punto 1).** Un software è un dispositivo medico se il fabbricante lo destina a una finalità medica: diagnosi, prevenzione, monitoraggio, previsione, prognosi, trattamento o attenuazione di una **malattia**, o di una lesione o disabilità.
- **Esclusione (considerando 19).** Il software destinato a finalità relative allo stile di vita e al benessere non è un dispositivo medico.
- **Come si decide.** Conta la destinazione d'uso dichiarata dal fabbricante: nell'app, nella descrizione sugli store, nel sito. La guida MDCG 2019-11 (revisione del 2025, secondo l'audit) dà l'albero decisionale.

## Destinazione d'uso di Tara

Tara aiuta un adulto che si allena a registrare quello che mangia e il proprio peso, e a confrontarli con obiettivi che sceglie lui, per fini estetici e sportivi. Non si rivolge a pazienti, non tratta malattie, non sostituisce un medico o un nutrizionista.

## Funzioni, una per una

| Funzione | Rischio di qualificazione | Perché | Come resta benessere |
| --- | --- | --- | --- |
| Diario, totali, macro, acqua, peso (F1) | Nessuno | Registrazione di dati inseriti dall'utente | — |
| Target per tipo di giornata, piano | Nessuno | Obiettivi scelti dall'utente | — |
| Target proposti dalle misure (RF-160) | Basso | Stima con una formula pubblica su un obiettivo estetico o sportivo, confermata dall'utente | "Una stima, non una prescrizione"; nessun riferimento a malattie da trattare: l'unico è il rimando a un medico, che dice quando la stima non basta |
| TDEE adattivo (RF-71) e suggerimenti di target (RF-56) | Basso | Stime e proposte su obiettivi sportivi | Mai finalità cliniche (obesità, diabete); l'utente conferma ogni cambio |
| Micronutrienti rispetto ai LARN (RF-94) | Basso | Confronto con valori di riferimento per la popolazione | Presentarlo come confronto con un riferimento, non come valutazione di salute |
| Avviso di possibile "carenza" o eccesso (RF-95) | **Medio** | "Carenza" richiama una condizione clinica | Testo neutro: "sotto il valore di riferimento LARN per la tua fascia", senza malattie né consigli terapeutici |
| Integratori: programma e spunta (RF-80, RF-81, RF-82) | Basso | Registrazione di prodotti e dosi scritti dall'utente | Nessuna dose proposta, nessun consiglio sul prodotto e nessun effetto dichiarato; un giorno non segnato non è "non preso"; la pagina rimanda all'etichetta o a chi segue l'utente. Non è un promemoria per farmaci |
| Promemoria degli integratori (RF-150) | Basso | Ricorda ciò che l'utente ha programmato, all'orario scelto da lui | Solo integratori; nessuna dose nella notifica, nessuna insistenza se viene ignorata, nessun giudizio su una dose saltata |
| Peak week (RF-141) | Basso per l'MDR, **alto per la sicurezza** | Manipolazione di carboidrati, sodio e acqua | Avviso dei rischi e rimando a un professionista |
| Funzioni AI (RF-13, RF-100, RF-101) | Basso | Riconoscono alimenti e stimano quantità; i valori vengono dal catalogo | L'utente conferma ogni stima |
| Foto progressi (RF-73) | Nessuno | Confronto visivo scelto dall'utente | — |
| Lettura da Health Connect (RF-113) | Basso | Passi, peso e sonno come dati di contesto | Mai interpretazioni cliniche del sonno o del peso |

## Regole di scrittura

Valgono per l'interfaccia, gli avvisi, la descrizione sugli store e i messaggi di commit che finiscono nelle note di rilascio.

- **Mai:** "diagnosi", "diagnostica", "cura", "terapia", "previene", "tratta", "malattia", "carenza", "paziente", "clinico", "medico" riferito a Tara.
- **Sì:** "obiettivo", "riferimento", "andamento", "stima", "sotto o sopra il riferimento".
- Ogni avviso su nutrienti, peso o peak week ricorda che Tara non sostituisce un professionista.

Previsto con la preparazione per gli store: un test di dominio che rifiuta queste parole nei testi degli avvisi.

## Avviso per gli store e per la schermata "Informazioni"

Testo proposto, da mettere nella descrizione su Google Play e nell'app:

> Tara non è un dispositivo medico e non diagnostica, tratta, cura né previene alcuna condizione medica. Per decisioni sulla tua salute o sulla tua alimentazione rivolgiti a un medico o a un nutrizionista.

Google Play chiede un avviso di questo tipo alle app di salute non regolate come dispositivi medici (policy "Health Content and Services"). Apple chiede di ricordare di consultare un medico (linea guida 1.4.1).

## Quando rivalutare

- una nuova funzione che interpreta dati per una persona con una malattia o un sintomo;
- un testo che promette effetti sulla salute;
- l'integrazione con dispositivi medici o dati clinici;
- l'aggiornamento della policy di Google Play che recepisce la guida MDCG per le app destinate all'UE: **dettagli e date da verificare** nel Policy Center prima della pubblicazione.

## Da verificare

1. Versione in vigore della guida MDCG 2019-11.
2. Aggiornamento della policy "Health and Medical Functionalities" di Google Play: contenuto e date.
