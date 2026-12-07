import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// 0.422: Hüllmodell-Werkzeug (public/huellwerkzeug) nutzt denselben STEP-Leser wie der Konfigurator –
// die Dateien kommen beim Bauen aus node_modules, damit sie nicht doppelt im Repo liegen
const OCCT_FILES = ['occt-import-js.js', 'occt-import-js.wasm'];
const occtDir = fileURLToPath(new URL('./node_modules/occt-import-js/dist/', import.meta.url));
function huellwerkzeugOcct(): Plugin {
  let outDir = 'dist';
  return {
    name: 'huellwerkzeug-occt',
    configResolved(c) { outDir = c.build.outDir; },
    configureServer(server) {
      server.middlewares.use('/huellwerkzeug/vendor/occt/', (req, res, next) => {
        const f = OCCT_FILES.find((n) => req.url?.split('?')[0] === `/${n}`);
        if (!f) return next();
        res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(occtDir + f));
      });
    },
    closeBundle() {
      // Vitest baut mit einem Platzhalter-Ordner – dort nichts anlegen
      if (process.env.VITEST) return;
      const to = `${outDir}/huellwerkzeug/vendor/occt/`;
      mkdirSync(to, { recursive: true });
      for (const f of OCCT_FILES) copyFileSync(occtDir + f, to + f);
    },
  };
}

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
    huellwerkzeugOcct(),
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
        globIgnores: ['**/web-ifc-api-*.js', 'huellwerkzeug/**'],
        // 0.422: Hüllmodell-Werkzeug ist eine eigene Seite, nicht die App
        navigateFallbackDenylist: [/^\/huellwerkzeug\//],
      },
    }),
  ],
});
