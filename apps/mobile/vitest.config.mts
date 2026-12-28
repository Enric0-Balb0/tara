import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Vitest copre la logica in TypeScript puro: dominio (src/domain), token del tema
// (src/theme) e strato dati (src/data, con SQLite vero grazie a node:sqlite).
// I componenti React Native si verificano sull'emulatore e con Maestro.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    // scripts/ e plugins/: la logica pura dello script E2E e dei config plugin.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs', 'plugins/**/*.test.mjs'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts', 'src/theme/**/*.ts', 'src/data/**/*.ts',
        'src/components/diario/shareDayImage.ts',
        'src/components/profilo/appVersion.ts',
      ],
      // useTheme usa React Native, fonts.ts i require dei .ttf: non girano in Node.
      // haptics.ts è una chiamata a expo-haptics.
      // src/data/testing contiene solo gli strumenti dei test; supabase.ts è il client di
      // Supabase Auth, colla con expo-sqlite e AppState (la logica sta in domain/accesso.ts);
      // secureStore.ts lega expo-secure-store alle sue opzioni (la logica sta in dbKey.ts);
      // dbEncryptionPorts.ts lega file, SQLite e chiavi native (la logica in dbEncryption.ts);
      // sessionCipher.ts lega l'AES di expo-crypto (la logica in secureSessionStorage.ts);
      // sharedFilesPorts.ts lega la cache di expo-file-system (la logica in sharedFiles.ts);
      // notificationPorts.ts lega expo-notifications (la logica in reminderNotifications.ts).
      exclude: [
        'src/**/*.test.ts',
        'src/theme/useTheme.ts',
        'src/theme/fonts.ts',
        'src/theme/haptics.ts',
        'src/data/testing/**',
        'src/data/account/supabase.ts',
        'src/data/database/secureStore.ts',
        'src/data/database/dbEncryptionPorts.ts',
        'src/data/account/sessionCipher.ts',
        'src/data/sharedFilesPorts.ts',
        'src/data/notificationPorts.ts',
        'src/data/database/cipherBenchmarkPorts.ts',
      ],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
