// Single-owner password auth. Each person deploys their own copy and sets APP_PASSWORD.
export const SESSION_COOKIE = 'reno_session';
const SESSION_DAYS = 30;

export type AuthMode = 'open' | 'password' | 'unconfigured';

/**
 * open: local development without a password.
 * password: APP_PASSWORD is set.
 * unconfigured: running on Vercel without APP_PASSWORD, so everything is locked.
 */
export function authMode(): AuthMode {
  if (process.env.APP_PASSWORD) return 'password';
  if (process.env.VERCEL) return 'unconfigured';
  return 'open';
}

function b64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function checkPassword(input: string): Promise<boolean> {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return false;
  // Compare MACs so the comparison time doesn't depend on the password.
  return safeEqual(await hmac('reno-pw', input), await hmac('reno-pw', pw));
}

export async function createSession(): Promise<{ value: string; maxAge: number }> {
  const pw = process.env.APP_PASSWORD ?? '';
  const exp = Date.now() + SESSION_DAYS * 86400_000;
  return { value: `${exp}.${await hmac(pw, `reno-session-v1:${exp}`)}`, maxAge: SESSION_DAYS * 86400 };
}

export async function verifySession(value: string | undefined | null): Promise<boolean> {
  const mode = authMode();
  if (mode === 'open') return true;
  if (mode === 'unconfigured' || !value) return false;
  const [expStr, mac] = value.split('.');
  const exp = Number(expStr);
  if (!exp || !mac || exp < Date.now()) return false;
  return safeEqual(mac, await hmac(process.env.APP_PASSWORD ?? '', `reno-session-v1:${exp}`));
}

function cookieFrom(req: Request): string | undefined {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

/** Returns a 401/503 response when the request is not signed in, otherwise null. */
export async function requireAuth(req: Request): Promise<Response | null> {
  const mode = authMode();
  if (mode === 'unconfigured')
    return Response.json({ error: 'APP_PASSWORD is not set for this deployment.' }, { status: 503 });
  if (await verifySession(cookieFrom(req))) return null;
  return Response.json({ error: 'Not signed in' }, { status: 401 });
}
