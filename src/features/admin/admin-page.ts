import { authErrorText, isAdmin, loginAdmin } from '@/data/auth';
import { renderLayout } from '@/ui/layout';

/** Admin-Bereich: erst Admin-Passwort, dann Maschinenpflege (Inhalt folgt). */
export function renderAdminPage(root: HTMLElement): void {
  const main = renderLayout(root, { title: 'Admin', back: true });
  if (!isAdmin()) return renderAdminLogin(main);
  main.innerHTML = `
    <h1>Admin</h1>
    <div class="card"><p class="muted">Hier werden später neue Maschinen angelegt und gepflegt.</p></div>`;
}

function renderAdminLogin(main: HTMLElement): void {
  main.innerHTML = `
    <form class="card login-card" novalidate>
      <h1>Admin-Bereich</h1>
      <p class="muted">Bitte Admin-Passwort eingeben.</p>
      <label>Admin-Passwort
        <input name="password" type="password" autocomplete="current-password" required autofocus />
      </label>
      <p class="msg" role="alert"></p>
      <button type="submit" class="primary">Weiter</button>
    </form>`;
  const form = main.querySelector('form')!;
  const input = form.elements.namedItem('password') as HTMLInputElement;
  const msg = main.querySelector<HTMLParagraphElement>('.msg')!;
  const submit = main.querySelector<HTMLButtonElement>('button[type=submit]')!;

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!input.value) { msg.textContent = 'Bitte Passwort eingeben.'; msg.className = 'msg err'; return; }
    submit.disabled = true;
    submit.textContent = 'Prüfe …';
    try {
      await loginAdmin(input.value);
      // Die Anmeldung wechselt auf das Admin-Konto, main.ts rendert die Seite neu.
    } catch (e) {
      msg.textContent = authErrorText(e);
      msg.className = 'msg err';
      input.select();
      submit.disabled = false;
      submit.textContent = 'Weiter';
    }
  });
}
