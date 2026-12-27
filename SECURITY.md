# Sicurezza

Tara tratta dati di salute: peso, diario alimentare, integratori. Se trovi una vulnerabilità, segnalala in privato.

*Security researchers: please report vulnerabilities through the private form linked below. English is fine.*

## Come segnalare

Apri una [segnalazione privata su GitHub](https://github.com/Enric0-Balb0/tara/security/advisories/new). Serve un account GitHub; la vede solo chi gestisce il repository.

**Non aprire una issue o una pull request:** sono pubbliche, e chiunque potrebbe usare la falla prima della correzione.

Nella segnalazione indica:

- la parte coinvolta: app, server, catalogo o pipeline di rilascio;
- i passi per riprodurre il problema e che cosa può ottenere chi lo sfrutta;
- la versione dell'app o il commit su cui l'hai provato.

Non allegare dati personali di altri. Se trovi una chiave o una password, scrivi dove si trova, non il suo valore.

## Che cosa aspettarsi

Tara ha un solo sviluppatore, quindi non ci sono tempi di risposta garantiti né ricompense. La discussione resta nella segnalazione privata fino alla correzione.

## Versioni corrette

Le correzioni arrivano solo su `main`, da cui si rilascia il server, e nella build successiva dell'app. Le versioni precedenti non vengono aggiornate.

## Come fare le prove

Usa una copia locale ([README](README.md#avvio-in-locale)) con un tuo progetto Supabase. Sul server in produzione non fare prove di carico e non cercare di leggere, modificare o cancellare dati di altri: ci sono dati veri. Se ti capita di vederne, fermati e segnalalo.

Le falle dei servizi usati da Tara (GitHub, Render, Supabase, Expo, Open Food Facts) vanno segnalate a chi li gestisce.
