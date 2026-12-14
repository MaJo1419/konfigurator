import type { FastifyRequest } from 'fastify';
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
  if (mode === 'entra') throw new Error('AUTH_MODE=entra kommt in Etappe 5');
  return async () => null; // lockdown
}
