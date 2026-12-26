// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// RNF-09b: il database senza cancello (`direct`) scrive anche mentre i dati si cancellano. Lo usano
// solo la pulizia e il catalogo; altrove un dato personale resterebbe sul telefono.
const ungatedDatabase = {
  selector: "ImportSpecifier[imported.name='useWriteGate']",
  message:
    'Usa useDatabase di @/providers/DatabaseProvider: useWriteGate dà anche il database senza cancello, riservato a pulizia e catalogo.',
};

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/providers/{SessionProvider,CatalogProvider,DatabaseProvider}.tsx'],
    rules: { 'no-restricted-syntax': ['error', ungatedDatabase] },
  },
  {
    // Lo stile viene dai token (docs/design.md): componenti e schermate non scrivono colori.
    // Qui la regola sostituisce quella sopra, quindi ripete anche il suo divieto.
    files: ['src/components/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^#[0-9A-Fa-f]{3,8}$/]',
          message: 'Usa i colori di src/theme: nessun colore scritto a mano.',
        },
        ungatedDatabase,
      ],
    },
  },
  {
    // RNF-15: il database è cifrato e le transazioni esclusive di useSQLiteContext aprono una
    // connessione senza chiave. Solo DatabaseProvider lo usa, per costruire useDatabase.
    files: ['**/*.{js,jsx,ts,tsx,mjs,cjs}'],
    ignores: ['src/providers/DatabaseProvider.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'expo-sqlite',
              importNames: ['useSQLiteContext'],
              message:
                'Usa useDatabase di @/providers/DatabaseProvider: le transazioni esclusive di useSQLiteContext aprono una connessione senza chiave, che sul database cifrato fallisce.',
            },
          ],
        },
      ],
    },
  },
]);
