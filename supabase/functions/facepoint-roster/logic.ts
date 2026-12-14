// Pure helpers, WebCrypto only, so they run under Deno (deployed) and Node (tests).
const encoder = new TextEncoder();
const toB64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(pin: string, salt = crypto.getRandomValues(new Uint8Array(16))): Promise<string> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, base, 256);
  return `${toB64(salt)}:${toB64(new Uint8Array(bits))}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  return (await hashPin(pin, fromB64(stored.split(':')[0]))) === stored;
}

export async function importKey(base64: string): Promise<CryptoKey> {
  const raw = fromB64(base64);
  if (raw.length !== 32) throw new Error('FACEPOINT_TEMPLATE_KEY must be 32 bytes, base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encrypt(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(value)));
  return `${toB64(iv)}.${toB64(new Uint8Array(sealed))}`;
}

export async function decrypt(key: CryptoKey, text: string): Promise<number[][]> {
  const [iv, sealed] = text.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(sealed));
  return JSON.parse(new TextDecoder().decode(plain));
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

const LEFT = ['TERMINATED', 'EXITED', 'INACTIVE', 'RESIGNED'];

export function isActive(employmentStatus: string | null | undefined): boolean {
  return !LEFT.includes((employmentStatus ?? '').toUpperCase());
}

/** Exactly three L2-normalised 128-D vectors. */
export function isTemplateSet(value: unknown): value is number[][] {
  return Array.isArray(value) && value.length === 3 && value.every((v) =>
    Array.isArray(v) && v.length === 128 && v.every((n) => Number.isFinite(n)) &&
    Math.abs(Math.hypot(...v) - 1) < 0.01);
}
