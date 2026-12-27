# Contribuire a Tara

Tara è un progetto personale con un solo sviluppatore. Le segnalazioni sono benvenute.

## Segnalare un errore

Apri una [issue](https://github.com/Enric0-Balb0/tara/issues/new/choose) con il modello *Bug*.

**Le issue sono pubbliche.** Non scrivere email, peso, diario o altri dati personali, e controlla le schermate prima di allegarle.

Se un alimento ha un valore sbagliato, indica il nome, il valore che vedi, quello che ti aspetti e da quale fonte viene.

## Segnalare una vulnerabilità

Non aprire una issue: segui [SECURITY.md](SECURITY.md), che usa un canale privato.

## Proporre una modifica

Il codice non ha una licenza d'uso ([README](README.md#licenza)). Prima di scrivere codice apri una issue, così si decide insieme se e come procedere.

Ogni modifica, anche di chi sviluppa Tara, segue lo stesso percorso:

1. un branch da `main`, con commit piccoli in [Conventional Commits](docs/processo.md#conventional-commits) scritti in inglese;
2. test scritti insieme al codice;
3. gli stessi controlli della CI in locale: gli hook di pre-commit li lanciano da soli a ogni commit e push;
4. una pull request con il modello del repository, descritta in italiano;
5. unione in un solo commit, con la CI verde.

Preparazione dell'ambiente: [README](README.md#avvio-in-locale). Regole complete: [docs/processo.md](docs/processo.md).
