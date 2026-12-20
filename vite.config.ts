import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Identifiant unique de chaque build. Le jeu compare le sien à celui publié
// (version.json, jamais mis en cache) et se recharge s'il est périmé.
const BUILD_ID = process.env.GITHUB_SHA?.slice(0, 7) ?? `local-${Date.now()}`;

function versionFile(): Plugin {
  return {
    name: 'irl-version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

// HTTPS local obligatoire : sans lui, le téléphone refuse l'accès au GPS.
// `host: true` rend le serveur visible sur le Wi-Fi (adresse affichée au lancement).
export default defineConfig({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [basicSsl(), versionFile()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  // Deux pages : le jeu, et le labo de mouvement (réglage des animations sans la carte).
  build: { rollupOptions: { input: { main: 'index.html', lab: 'lab.html' } } },
});
