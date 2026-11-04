import './ui/styles.css';
import { registerSW } from 'virtual:pwa-register';
import { isConfigured, useEmulators } from '@/core/config';
import { checkDatabase } from '@/data/health';

registerSW({ immediate: true });

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <main class="shell">
    <h1>Anlagen-Konfigurator</h1>
    <p class="muted">Grundgerüst – Version ${__APP_VERSION__}</p>
    <div class="card">
      <strong>Datenbank:</strong> <span id="db">wird geprüft …</span>
      <p class="muted">${useEmulators ? 'Lokale Firebase-Emulatoren' : 'Firebase Cloud'}</p>
    </div>
  </main>`;

const status = app.querySelector<HTMLSpanElement>('#db')!;
if (!isConfigured && !useEmulators) {
  status.textContent = 'nicht konfiguriert (.env fehlt)';
  status.className = 'err';
} else {
  checkDatabase().then((r) => {
    status.textContent = r === 'ok' ? 'verbunden' : `Fehler: ${r}`;
    status.className = r === 'ok' ? 'ok' : 'err';
  });
}
