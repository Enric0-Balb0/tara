// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*'],
  },
  {
    // Lo stile viene dai token (docs/design.md): componenti e schermate non scrivono colori.
    files: ['src/components/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^#[0-9A-Fa-f]{3,8}$/]',
          message: 'Usa i colori di src/theme: nessun colore scritto a mano.',
        },
      ],
    },
  },
  {
    // RNF-15: il database è cifrato e le transazioni esclusive di useSQLiteContext aprono una
    // connessione senza chiave. Solo DatabaseProvider lo usa, per costruire useDatabase.
    files: ['**/*.{js,jsx,ts,tsx,mjs,cjs}'],
    ignores: ['src/data/DatabaseProvider.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'expo-sqlite',
              importNames: ['useSQLiteContext'],
              message:
                'Usa useDatabase di @/data/DatabaseProvider: le transazioni esclusive di useSQLiteContext aprono una connessione senza chiave, che sul database cifrato fallisce.',
            },
          ],
        },
      ],
    },
  },
]);
