import { authErrorText, login, loginMicrosoft } from '@/data/auth';
import { BACKEND } from '@/core/config';
import { renderPublicLayout } from '@/ui/layout';
import { ADMIN_IDLE_MIN, takeAdminTimedOut } from './admin-timeout';

/** Startseite: nur ein Passwortfeld für den gemeinsamen Zugang. */
export function renderLoginPage(root: HTMLElement): void {
  const main = renderPublicLayout(root);
  main.classList.add('login-main');
  // 0.277: oben zwei Drittel Willkommen-Animation (Stamm wird profiliert), Anmeldefeld im unteren Drittel
  main.insertAdjacentHTML('beforebegin', `
      <div class="login-stage" aria-hidden="true"></div>`);
  const microsoft = BACKEND === 'azure';
  main.innerHTML = microsoft ? `
      <form class="card login-card" novalidate>
        <h1>Anlagen-Konfigurator</h1>
        <p class="muted">Bitte mit deinem Microsoft-Konto anmelden.</p>
        <p class="msg" role="alert"></p>
        <button type="submit" class="primary">Mit Microsoft anmelden</button>
      </form>` : `
      <form class="card login-card" novalidate>
        <h1>Anlagen-Konfigurator</h1>
        <p class="muted">Bitte Zugangspasswort eingeben.</p>
        <label>Passwort
          <input name="password" type="password" autocomplete="current-password" required autofocus />
        </label>
        <p class="msg" role="alert"></p>
        <button type="submit" class="primary">Weiter</button>
      </form>`;

  const stage = root.querySelector<HTMLElement>('.login-stage')!;
  // erst nach dem Passwortfeld nachladen, damit die Seite sofort bedienbar ist
  setTimeout(() => {
    void import('./login-backdrop').then((m) => m.startLoginBackdrop(stage)).catch(() => {});
  }, 50);

  const form = main.querySelector('form')!;
  if (microsoft) {
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void loginMicrosoft().catch((e) => { const m = form.querySelector('.msg')!; m.textContent = authErrorText(e); m.className = 'msg err'; });
    });
    return;
  }
  const input = form.elements.namedItem('password') as HTMLInputElement;
  const msg = main.querySelector<HTMLParagraphElement>('.msg')!;
  const submit = main.querySelector<HTMLButtonElement>('button[type=submit]')!;
  // 0.421: Hinweis nach automatischer Admin-Abmeldung
  if (takeAdminTimedOut()) {
    msg.textContent = `Admin wurde nach ${ADMIN_IDLE_MIN} Minuten ohne Bedienung abgemeldet. Bitte neu anmelden.`;
    msg.className = 'msg';
  }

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
