import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS local obligatoire : sans lui, le téléphone refuse l'accès au GPS.
// `host: true` rend le serveur visible sur le Wi-Fi (adresse affichée au lancement).
export default defineConfig({
  base: './',
  plugins: [basicSsl()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
