import './ui/styles.css';
import { registerSW } from 'virtual:pwa-register';
import { isConfigured, useEmulators } from '@/core/config';
import { watchUser } from '@/data/auth';
import { renderLoginPage } from '@/features/anmeldung/login-page';
import { renderHomePage } from '@/features/start/home-page';

registerSW({ immediate: true });

const root = document.querySelector<HTMLDivElement>('#app')!;

if (!isConfigured && !useEmulators) {
  root.innerHTML = '<main class="shell"><p class="err">Firebase ist nicht konfiguriert (.env fehlt).</p></main>';
} else {
  // Zugang freigeschaltet → Konfigurator, sonst → Passwortseite. Firebase merkt sich die Anmeldung.
  watchUser((user) => (user ? renderHomePage(root) : renderLoginPage(root)));
}
