import type { FastifyRequest } from 'fastify';

export const SESSION_COOKIE_NAME = 'doomsday_sess';

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader || cookieHeader.trim().length === 0) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const rawName = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawName) continue;
    try {
      out[rawName] = decodeURIComponent(rawVal);
    } catch {
      out[rawName] = rawVal;
    }
  }
  return out;
}

export function getSessionCookie(cookieHeader: string | undefined): string | null {
  const cookies = parseCookies(cookieHeader);
  const val = cookies[SESSION_COOKIE_NAME];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

export function isSecureRequest(req: FastifyRequest, isRender: boolean): boolean {
  if (isRender) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    const first = forwardedProto.split(',')[0]?.trim().toLowerCase();
    if (first === 'https') return true;
  }
  return req.protocol === 'https';
}

export function buildSessionCookie(token: string, secure: boolean): string {
  const sameSite = secure ? 'None; Secure' : 'Lax';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=2592000; SameSite=${sameSite}`;
}

export function buildClearSessionCookie(secure: boolean): string {
  const sameSite = secure ? 'None; Secure' : 'Lax';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0; SameSite=${sameSite}`;
}
