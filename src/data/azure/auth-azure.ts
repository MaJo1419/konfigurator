import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from '@azure/msal-browser';
import { azureConfig } from '@/core/config';

/**
 * Microsoft-Anmeldung (Entra ID) über MSAL. Die Rolle (admin / editor / reader) steht im Anmelde-Token.
 * Für die Firma: nur Mandant-ID und Client-ID in der Konfiguration tauschen.
 */
export interface AuthUser { displayName: string | null; email: string | null; role?: 'admin' | 'editor' | 'reader' }

const scopes = () => [`api://${azureConfig.clientId}/access_as_user`];

let pca: PublicClientApplication | undefined;
let ready: Promise<void> | undefined;

function client(): PublicClientApplication {
  pca ??= new PublicClientApplication({
    auth: {
      clientId: azureConfig.clientId,
      authority: `https://login.microsoftonline.com/${azureConfig.tenantId}`,
      redirectUri: window.location.origin + '/',
      postLogoutRedirectUri: window.location.origin + '/',
    },
    cache: { cacheLocation: 'localStorage' },
  });
  return pca;
}

/** Einmal beim Start: Rückkehr von der Microsoft-Seite verarbeiten */
export function azureReady(): Promise<void> {
  ready ??= (async () => {
    const c = client();
    await c.initialize();
    const res = await c.handleRedirectPromise();
    if (res?.account) c.setActiveAccount(res.account);
    else if (!c.getActiveAccount() && c.getAllAccounts()[0]) c.setActiveAccount(c.getAllAccounts()[0]!);
  })();
  return ready;
}

const roleOf = (a: AccountInfo): AuthUser['role'] => {
  const roles = (a.idTokenClaims?.roles ?? []) as string[];
  return (['admin', 'editor', 'reader'] as const).find((r) => roles.includes(r));
};

let current: AuthUser | null = null;
export const currentAzureUser = () => current;

export async function watchAzureUser(cb: (u: AuthUser | null) => void): Promise<void> {
  await azureReady();
  const a = client().getActiveAccount();
  current = a ? { displayName: a.name ?? null, email: a.username ?? null, role: roleOf(a) } : null;
  cb(current);
}

export async function azureLogin(): Promise<void> {
  await azureReady();
  await client().loginRedirect({ scopes: scopes() });
}

export async function azureLogout(): Promise<void> {
  await azureReady();
  await client().logoutRedirect({ account: client().getActiveAccount() });
}

/** Zugriffstoken für die API (still erneuert; läuft die Anmeldung ab, geht es zur Microsoft-Seite) */
export async function getApiToken(): Promise<string> {
  await azureReady();
  const account = client().getActiveAccount();
  if (!account) throw new Error('Nicht angemeldet');
  try {
    return (await client().acquireTokenSilent({ scopes: scopes(), account })).accessToken;
  } catch (e) {
    if (e instanceof InteractionRequiredAuthError) { await client().acquireTokenRedirect({ scopes: scopes(), account }); }
    throw e;
  }
}
