import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Convertisseur d'images des fonctions Deno, exécuté pour de vrai par les tests.
      'npm:@silvia-odwyer/photon-node@0.3.4': '@silvia-odwyer/photon-node',
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
