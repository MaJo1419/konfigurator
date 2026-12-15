import './ui/styles.css';
import { registerSW } from 'virtual:pwa-register';
import { applyTheme } from '@/ui/theme';
import { startLabelFit } from '@/ui/label-fit';
import { isConfigured, useEmulators } from '@/core/config';
import { startRouter } from '@/core/router';
import { watchUser } from '@/data/auth';
import { renderLoginPage } from '@/features/anmeldung/login-page';
import { watchAdminIdle } from '@/features/anmeldung/admin-timeout';
import { renderHomePage } from '@/features/start/home-page';
import { renderAdminPage } from '@/features/admin/admin-page';
import { renderAssetPage } from '@/features/admin/asset-page';
import { renderKonfiguratorPage } from '@/features/konfigurator/konfigurator-page';
import { renderProjectPage } from '@/features/konfigurator/project-page';
import { installHelp, setHelpEnabled } from '@/features/hilfe/help';
import { installEnvBadge } from '@/ui/env-badge';

applyTheme();
installEnvBadge();
startLabelFit();
registerSW({ immediate: true });
// 0.301 Hilfe: Strg+K / ? / F1 überall
installHelp();

const root = document.querySelector<HTMLDivElement>('#app')!;

/** Alle Seiten nach der Anmeldung. Neue Bereiche hier eintragen. */
const routes = [
  { path: '/', render: renderHomePage },
  { path: '/konfigurator', render: renderKonfiguratorPage },
  { path: '/anlage', render: renderProjectPage },
  { path: '/admin', render: renderAdminPage },
  { path: '/admin/asset', render: renderAssetPage },
];

if (!isConfigured && !useEmulators) {
  root.innerHTML = '<main class="shell"><p class="err">Die Datenanbindung ist nicht konfiguriert (.env fehlt).</p></main>';
} else {
  let stopRouter: (() => void) | undefined;
  // Zugang freigeschaltet → Bereiche, sonst → Passwortseite. Firebase merkt sich die Anmeldung.
  watchUser((user) => {
    stopRouter?.();
    stopRouter = undefined;
    setHelpEnabled(!!user);
    // 0.421: Admin nach 30 Minuten ohne Bedienung abmelden
    watchAdminIdle(user);
    if (user) stopRouter = startRouter(root, routes);
    else renderLoginPage(root);
  });
}
