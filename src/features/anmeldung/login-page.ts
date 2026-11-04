import { authErrorText, login } from '@/data/auth';
import { renderPublicLayout } from '@/ui/layout';

/** Startseite: nur ein Passwortfeld für den gemeinsamen Zugang. */
export function renderLoginPage(root: HTMLElement): void {
  const main = renderPublicLayout(root);
  main.innerHTML = `
      <form class="card login-card" novalidate>
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>Anlagen-Konfigurator</h1>
        <p class="muted">Bitte Zugangspasswort eingeben.</p>
        <label>Passwort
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
      await login(input.value);
      // Weiterleitung übernimmt main.ts über watchUser()
    } catch (e) {
      msg.textContent = authErrorText(e);
      msg.className = 'msg err';
      input.select();
      submit.disabled = false;
      submit.textContent = 'Weiter';
    }
  });
}
