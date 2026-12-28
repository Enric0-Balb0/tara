# Privacy di Tara

> **Non è un parere legale.** Questi documenti sono un lavoro tecnico scritto da chi sviluppa Tara, per un'app personale usata oggi dal solo sviluppatore e domani da una cerchia ristretta di amici. Vanno riletti da un professionista prima di aprire Tara ad altre persone o di pubblicarla sugli store.

Tara tratta dati di salute (art. 9 GDPR): diario alimentare, peso, acqua, integratori, target, piano, ricette e pasti. Per prudenza li tratta tutti come tali.

Stato al 19/12/2026: i dati di salute stanno sul telefono, in un database cifrato con SQLCipher e con la sessione cifrata (chiavi in SecureStore), e in copia sul server dopo il consenso, con la sincronizzazione (RNF-03); `allowBackup` è `false`, quindi niente backup Android dei dati di Tara (RNF-15, verificato sull'emulatore il 13/12/2026, da ripetere sul telefono vero). L'utente scarica i suoi dati da Profilo > Privacy e consensi (RNF-09c). Sul server ci sono i dati sincronizzati, l'identificativo dell'account con la data del primo accesso, la traccia degli account eliminati e, in Supabase Auth, l'email. I backup del server e le funzioni AI non esistono ancora.

## Documenti

| Documento | Che cosa contiene | Per chi |
| --- | --- | --- |
| [informativa.md](informativa.md) | L'informativa per gli utenti (artt. 13-14), con la versione nella prima riga. L'app ne contiene una copia identica: dopo ogni modifica, `npm run policy` in `apps/mobile` | Utenti |
| [consenso.md](consenso.md) | Testo della schermata del consenso e cosa si registra | Utenti, sviluppo |
| [registro-trattamenti.md](registro-trattamenti.md) | Registro delle attività di trattamento (art. 30) | Titolare, Garante |
| [fornitori.md](fornitori.md) | Fornitori, ruolo, dati, regione, DPA e trasferimenti, con lo stato della verifica | Titolare |
| [dpia.md](dpia.md) | Bozza della valutazione d'impatto (art. 35) | Titolare |
| [data-breach.md](data-breach.md) | Procedura per le violazioni dei dati (artt. 33-34), modelli di notifica e registro | Titolare |
| [qualificazione-mdr.md](qualificazione-mdr.md) | Perché Tara non è un dispositivo medico e quali parole evitare | Sviluppo, store |
| [registro-accessi.md](registro-accessi.md) | Accessi amministrativi ai dati personali di produzione | Titolare |
| [audit-privacy-2026-11-28.md](../storia/audit-privacy-2026-11-28.md) | Audit tecnico di partenza: analisi, lacune e piano | Riferimento |

Le regole operative sull'accesso ai dati di produzione stanno in `docs/processo.md`, sezione "Accesso ai dati personali". I requisiti collegati sono RNF-09a (consenso), RNF-09b (cancellazione), RNF-09c (export), RNF-15 (cifratura sul telefono) e RNF-16 (log senza dati personali) in `docs/requisiti.md`.

## Come si leggono

- **"Da verificare"** segna una conclusione incerta o un fatto su un fornitore non controllato alla fonte. Va chiarito prima di aprire Tara agli amici (F5).
- **"Previsto"** segna una misura decisa ma non ancora fatta.
- Le date sono quelle dell'ultima verifica. Un documento senza revisione da più di un anno va ricontrollato.

## Quando aggiornarli

| Evento | Documenti da aggiornare |
| --- | --- |
| Nuovo dato raccolto o nuova finalità | Informativa (con una nuova versione e un nuovo consenso), registro, DPIA |
| Nuovo fornitore o cambio di piano | Fornitori, registro, informativa |
| Sincronizzazione dei dati sul server | Informativa, registro, DPIA, data breach (nuovi scenari) |
| Backup del server | Informativa, registro, data breach |
| Funzioni AI (F3, F4) | DPIA definitiva prima del rilascio, consenso separato, fornitori, informativa |
| Primo utente diverso dallo sviluppatore (F5) | Tutti: titolare e contatto nell'informativa, rilettura di un professionista |
| Pubblicazione sugli store | Qualificazione MDR, informativa a un URL stabile, pagina web per la cancellazione |
