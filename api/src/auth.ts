import type { FastifyRequest } from 'fastify';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Role } from './rules.js';

/**
 * Anmeldung. Der Rest der API kennt nur „wer ist das (Name, Rolle)“.
 *   AUTH_MODE=lockdown (Standard) – niemand kommt rein, bis eine Anmeldung eingerichtet ist (sicher für Tests im Netz)
 *   AUTH_MODE=dev                 – nur für lokale Entwicklung/Tests: Rolle kommt aus dem Header x-dev-role
 *   AUTH_MODE=entra               – Microsoft-Anmeldung (Etappe 5)
 */
export interface Caller { name: string; role: Role }
export type Authenticator = (req: FastifyRequest) => Promise<Caller | null>;

export function authenticatorFor(mode: string, env: NodeJS.ProcessEnv = process.env): Authenticator {
  if (mode === 'dev') {
    if (env.NODE_ENV === 'production') throw new Error('AUTH_MODE=dev ist in Produktion verboten');
    return async (req) => {
      const role = req.headers['x-dev-role'];
      if (role === 'reader' || role === 'editor' || role === 'admin') return { name: String(req.headers['x-dev-name'] ?? 'dev'), role };
      return null;
    };
  }
  if (mode === 'entra') {
    const tenantId = env.ENTRA_TENANT_ID; const clientId = env.ENTRA_CLIENT_ID;
    if (!tenantId || !clientId) throw new Error('ENTRA_TENANT_ID und ENTRA_CLIENT_ID fehlen');
    return entraAuthenticator({ tenantId, clientId });
  }
  return async () => null; // lockdown
}

/**
 * Microsoft-Anmeldung (Entra ID). Die App holt ein Token für diese API; hier wird geprüft:
 * Unterschrift (Schlüssel von Microsoft), Aussteller = unser Mandant, Empfänger = unsere App, nicht abgelaufen.
 * Die Rolle kommt aus den App-Rollen (Claim „roles“): admin > editor > reader. Ohne Rolle kein Zugriff.
 * Für die Firma: nur ENTRA_TENANT_ID und ENTRA_CLIENT_ID tauschen.
 */
export function entraAuthenticator(o: { tenantId: string; clientId: string; keys?: JWTVerifyGetKey }): Authenticator {
  const keys = o.keys ?? createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${o.tenantId}/discovery/v2.0/keys`));
  return async (req) => {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) return null;
    try {
      const { payload } = await jwtVerify(h.slice(7), keys, {
        issuer: `https://login.microsoftonline.com/${o.tenantId}/v2.0`,
        audience: [o.clientId, `api://${o.clientId}`],
        algorithms: ['RS256'],
      });
      const roles = Array.isArray(payload.roles) ? payload.roles : [];
      const role = (['admin', 'editor', 'reader'] as const).find((r) => roles.includes(r));
      if (!role) return null;
      const name = String(payload.name ?? payload.preferred_username ?? payload.oid ?? 'unbekannt');
      return { name, role };
    } catch {
      return null;
    }
  };
}
