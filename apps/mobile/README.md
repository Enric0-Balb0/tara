# App di Tara

App Expo per Android, in TypeScript. Tiene catalogo e diario in un database cifrato sul telefono e si sincronizza con l'[API](../../services/api/README.md).

## Avvio

Servono Node 22 e Android Studio con un emulatore. Dalla cartella `apps/mobile`:

```powershell
npm ci
Copy-Item .env.example .env.local
npx expo run:android
```

Compila la development build, la installa e avvia il server di sviluppo. Le volte dopo basta `npx expo start --dev-client`, finché non cambiano le dipendenze native. Expo Go non basta, perché il database usa SQLCipher.

Dall'emulatore l'API locale è già raggiungibile. Per un telefono vero, per l'accesso e per i percorsi troppo lunghi su Windows: `.env.example`, [README principale](../../README.md#avvio-in-locale) e [docs/processo.md](../../docs/processo.md#test-dellinterfaccia).

## Dove sta che cosa

| Percorso | Contenuto |
| --- | --- |
| `src/app/` | Schermate: ogni file è una pagina di Expo Router |
| `src/providers/` | Provider React: database, sessione, consenso, sincronizzazione, catalogo, aspetto |
| `src/components/` | Componenti dell'interfaccia: in `ui/` quelli generici, gli altri per area (`diario/`, `piano/`, `alimenti/`…) |
| `src/domain/` | Regole e calcoli in TypeScript puro, senza React |
| `src/data/` | Letture e scritture, un file per tabella; in `database/` schema, cifratura e transazioni, in `sync/` la sincronizzazione, in `account/` sessione, consenso, export ed eliminazione |
| `src/theme/` | Colori, caratteri, spazi e movimento ([design](../../docs/design.md)) |
| `plugins/` | Modifiche alla build nativa |
| `scripts/` | Flussi sull'emulatore, caratteri, icone e copia dell'informativa |
| `.maestro/` | Flussi di prova sull'emulatore |

Le cartelle `android/` e `ios/` si generano e non si modificano a mano.

## Controlli

```powershell
npm run typecheck; npm run lint; npm run test:coverage; npm run doctor
npm run e2e:dev      # flussi sull'emulatore, con il server di sviluppo acceso
```

I flussi cancellano i dati dell'app: lo script sceglie solo un emulatore, mai un telefono. Preparazione in [docs/processo.md](../../docs/processo.md#test-dellinterfaccia).

Le dipendenze si aggiungono con `npx expo install`, che sceglie le versioni adatte all'SDK. Indicazioni per gli assistenti AI: [CLAUDE.md](CLAUDE.md).
