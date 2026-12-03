import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';

// Anzeige-Version der App (package.json "appVersion"), je Veröffentlichung +0.001
const appVersion: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).appVersion;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  // Hintergrund-Prozess (3D-Import) als ES-Modul, damit er Teile nachladen kann
  worker: { format: 'es' },
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${fileURLToPath(new URL('./src', import.meta.url))}/` },
      // 0.219: WebAssembly des DWG-Lesers (das Paket gibt die Datei nicht über „exports“ frei)
      { find: /^@libredwg\/wasm(\?.*)?$/, replacement: `${fileURLToPath(new URL('./node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', import.meta.url))}$1` },
    ],
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Anlagen-Konfigurator',
        short_name: 'Konfigurator',
        description: 'Projektierung von Industrieanlagen in 2D und 3D',
        lang: 'de',
        theme_color: "#ffffff",
        background_color: "#f4f4f5",
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // 0.378: IFC-Leser (3,6 MB) nur laden, wenn wirklich eine IFC importiert wird – nicht bei jedem Start vorab
        globIgnores: ['**/web-ifc-api-*.js'],
      },
    }),
  ],
});
