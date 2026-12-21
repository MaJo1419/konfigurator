import './ui/styles.css';
import { registerSW } from 'virtual:pwa-register';
import { applySize, applyTheme } from '@/ui/theme';
import { startLabelFit } from '@/ui/label-fit';
import { isConfigured } from '@/core/config';
import { startRouter } from '@/core/router';
import { watchUser } from '@/data/auth';
import { renderLoginPage } from '@/features/anmeldung/login-page';
import { trackActivity } from '@/core/activity';
import { renderHomePage } from '@/features/start/home-page';
import { renderKonfiguratorPage } from '@/features/konfigurator/konfigurator-page';
import { installHelp, setHelpEnabled } from '@/features/hilfe/help';
import { installEnvBadge } from '@/ui/env-badge';

applyTheme();
applySize();
installEnvBadge();
startLabelFit();
registerSW({ immediate: true });
// 0.301 Hilfe: Strg+K / ? / F1 überall
installHelp();

const root = document.querySelector<HTMLDivElement>('#app')!;

type PageRender = (root: HTMLElement) => void | (() => void);
/**
 * 0.461 Leistung: große Bereiche (Anlage mit 3D, Admin) erst laden, wenn man sie öffnet –
 * die Startseite kommt so deutlich schneller. Wechselt man währenddessen weiter, wird nichts mehr gezeichnet.
 */
function lazyPage(load: () => Promise<PageRender>): PageRender {
  return (el) => {
    let stop: void | (() => void);
    let gone = false;
    const wait = setTimeout(() => { if (!gone) el.innerHTML = '<main class="shell"><p class="muted">Wird geladen …</p></main>'; }, 300);
    load().then((render) => {
      clearTimeout(wait);
      if (!gone) stop = render(el);
    }).catch((e) => {
      clearTimeout(wait);
      console.error(e);
      if (!gone) el.innerHTML = '<main class="shell"><p class="err">Seite konnte nicht geladen werden – bitte die Seite neu laden (F5).</p></main>';
    });
    return () => { gone = true; clearTimeout(wait); if (typeof stop === 'function') stop(); };
  };
}
const renderProjectPage = lazyPage(() => import('@/features/konfigurator/project-page').then((m) => m.renderProjectPage));
const renderAdminPage = lazyPage(() => import('@/features/admin/admin-page').then((m) => m.renderAdminPage));
const renderAssetPage = lazyPage(() => import('@/features/admin/asset-page').then((m) => m.renderAssetPage));

/** Alle Seiten nach der Anmeldung. Neue Bereiche hier eintragen. */
const routes = [
  { path: '/', render: renderHomePage },
  { path: '/konfigurator', render: renderKonfiguratorPage },
  { path: '/anlage', render: renderProjectPage },
  { path: '/admin', render: renderAdminPage },
  { path: '/admin/asset', render: renderAssetPage },
];

if (!isConfigured) {
  root.innerHTML = '<main class="shell"><p class="err">Die Datenanbindung ist nicht konfiguriert (.env.azure-… fehlt).</p></main>';
} else {
  // Bedienung mitzählen (3D weckt dann die volle Bildrate); 0.488: keine automatische Abmeldung mehr (Basti)
  trackActivity(window);
  let stopRouter: (() => void) | undefined;
  // Angemeldet (Microsoft) → Bereiche, sonst → Anmeldeseite. MSAL merkt sich die Anmeldung.
  watchUser((user) => {
    stopRouter?.();
    stopRouter = undefined;
    setHelpEnabled(!!user);
    if (user) stopRouter = startRouter(root, routes);
    else renderLoginPage(root);
  });
}
