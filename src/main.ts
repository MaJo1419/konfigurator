import './ui/styles.css';
import { registerSW } from 'virtual:pwa-register';
import { applyTheme } from '@/ui/theme';
import { isConfigured, useEmulators } from '@/core/config';
import { startRouter } from '@/core/router';
import { watchUser } from '@/data/auth';
import { renderLoginPage } from '@/features/anmeldung/login-page';
import { renderHomePage } from '@/features/start/home-page';
import { renderAdminPage } from '@/features/admin/admin-page';
import { renderAssetPage } from '@/features/admin/asset-page';
import { renderTemplatePage } from '@/features/admin/template-page';
import { renderKonfiguratorPage } from '@/features/konfigurator/konfigurator-page';
import { renderProjectPage } from '@/features/konfigurator/project-page';

applyTheme();
registerSW({ immediate: true });

const root = document.querySelector<HTMLDivElement>('#app')!;

/** Alle Seiten nach der Anmeldung. Neue Bereiche hier eintragen. */
const routes = [
  { path: '/', render: renderHomePage },
  { path: '/konfigurator', render: renderKonfiguratorPage },
  { path: '/anlage', render: renderProjectPage },
  { path: '/admin', render: renderAdminPage },
  { path: '/admin/asset', render: renderAssetPage },
  { path: '/admin/vorlage', render: renderTemplatePage },
];

if (!isConfigured && !useEmulators) {
  root.innerHTML = '<main class="shell"><p class="err">Firebase ist nicht konfiguriert (.env fehlt).</p></main>';
} else {
  let stopRouter: (() => void) | undefined;
  // Zugang freigeschaltet → Bereiche, sonst → Passwortseite. Firebase merkt sich die Anmeldung.
  watchUser((user) => {
    stopRouter?.();
    stopRouter = undefined;
    if (user) stopRouter = startRouter(root, routes);
    else renderLoginPage(root);
  });
}
