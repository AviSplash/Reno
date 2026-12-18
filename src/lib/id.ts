/** Short random ids (url-safe, lowercase) used for projects and elements. */
export function uid(len = 10): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

export const PROJECT_ID_RE = /^[a-z0-9]{6,40}$/;
