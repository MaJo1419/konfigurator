import { authErrorText, loginMicrosoft } from '@/data/auth';
import { renderPublicLayout } from '@/ui/layout';
import { ADMIN_IDLE_MIN, takeAdminTimedOut } from './admin-timeout';

/** Startseite: Anmeldung mit dem Microsoft-Konto (Entra ID), darüber die Willkommen-Animation. */
export function renderLoginPage(root: HTMLElement): void {
  const main = renderPublicLayout(root);
  main.classList.add('login-main');
  // 0.277: oben zwei Drittel Willkommen-Animation (Stamm wird profiliert), Anmeldefeld im unteren Drittel
  main.insertAdjacentHTML('beforebegin', `
      <div class="login-stage" aria-hidden="true"></div>`);
  main.innerHTML = `
      <form class="card login-card" novalidate>
        <h1>Anlagen-Konfigurator</h1>
        <p class="muted">Bitte mit deinem Microsoft-Konto anmelden.</p>
        <p class="msg" role="alert"></p>
        <button type="submit" class="primary">Mit Microsoft anmelden</button>
      </form>`;

  const stage = root.querySelector<HTMLElement>('.login-stage')!;
  // erst nach dem Anmeldefeld nachladen, damit die Seite sofort bedienbar ist
  setTimeout(() => {
    void import('./login-backdrop').then((m) => m.startLoginBackdrop(stage)).catch(() => {});
  }, 50);

  const form = main.querySelector('form')!;
  const msg = form.querySelector<HTMLParagraphElement>('.msg')!;
  // 0.421: Hinweis nach automatischer Admin-Abmeldung
  if (takeAdminTimedOut()) {
    msg.textContent = `Admin wurde nach ${ADMIN_IDLE_MIN} Minuten ohne Bedienung abgemeldet. Bitte neu anmelden.`;
    msg.className = 'msg';
  }
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void loginMicrosoft().catch((e) => { msg.textContent = authErrorText(e); msg.className = 'msg err'; });
  });
}
