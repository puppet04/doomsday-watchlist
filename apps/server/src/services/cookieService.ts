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

export function isTrustedCookieMutationOrigin(
  req: FastifyRequest,
  opts: { corsOrigin: string; isRender: boolean }
): boolean {
  const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  let candidateOrigin = rawOrigin;
  if (!candidateOrigin && typeof req.headers.referer === 'string' && req.headers.referer.trim()) {
    try {
      candidateOrigin = new URL(req.headers.referer.trim()).origin;
    } catch {
      candidateOrigin = '';
    }
  }
  if (!candidateOrigin || candidateOrigin === 'null') {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateOrigin);
  } catch {
    return false;
  }

  const reqHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (reqHost && parsed.host === reqHost) {
    return true;
  }

  const allowedList = opts.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '*');
  if (allowedList.includes(candidateOrigin)) {
    return true;
  }

  const rawRenderExternal = process.env.RENDER_EXTERNAL_URL?.trim();
  if (rawRenderExternal) {
    try {
      if (new URL(rawRenderExternal).origin === candidateOrigin) {
        return true;
      }
    } catch {
      // ignore invalid RENDER_EXTERNAL_URL
    }
  }

  if (!opts.isRender && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
    return true;
  }

  return false;
}
