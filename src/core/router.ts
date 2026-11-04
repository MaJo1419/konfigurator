/**
 * Einfacher Hash-Router (#/admin, #/konfigurator …).
 * Hash-Routen funktionieren ohne Server-Konfiguration und offline in der PWA.
 */
export type Route = { path: string; render: (root: HTMLElement) => void | (() => void) };

let cleanup: void | (() => void);

export function currentPath(): string {
  return location.hash.replace(/^#/, '') || '/';
}

export function navigate(path: string): void {
  location.hash = path;
}

export function startRouter(root: HTMLElement, routes: Route[]): () => void {
  const render = () => {
    if (typeof cleanup === 'function') cleanup();
    const route = routes.find((r) => r.path === currentPath()) ?? routes[0];
    cleanup = route.render(root);
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', render);
  render();
  return () => {
    window.removeEventListener('hashchange', render);
    if (typeof cleanup === 'function') cleanup();
  };
}
