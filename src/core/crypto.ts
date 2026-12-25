const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

export function encodeUtf8(text: string): Uint8Array {
  return enc.encode(text);
}

export function decodeUtf8(bytes: Uint8Array): string {
  return dec.decode(bytes);
}

/**
 * Compute lowercase SHA-256 hex digest matching xlp-universal-reader content IDs.
 */
export async function sha256Hex(data: Uint8Array | ArrayBuffer | string): Promise<string> {
  const bytes =
    typeof data === 'string'
      ? enc.encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  // Copy into a clean ArrayBuffer for strict WebCrypto compatibility
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    throw new Error('Invalid hex audio payload');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function safePath(input: string): string {
  const raw = String(input || '/').replace(/\\/g, '/').trim();
  const segs = raw.split('/').filter(Boolean);
  for (const s of segs) {
    if (s === '.' || s === '..' || /[\u0000-\u001f\u007f]/.test(s)) {
      throw new Error(`Invalid path segment: ${s}`);
    }
  }
  return '/' + segs.join('/');
}

export function httpsUrl(value: string, { allowLocalHttp = false } = {}): URL {
  const u = new URL(String(value || '').trim());
  if (u.username || u.password) {
    throw new Error('URL must not contain embedded credentials');
  }
  const isLocal =
    u.hostname === 'localhost' ||
    u.hostname === '127.0.0.1' ||
    u.hostname === '::1' ||
    /^192\.168\.\d+\.\d+$/.test(u.hostname) ||
    /^10\.\d+\.\d+\.\d+$/.test(u.hostname);
  if (u.protocol === 'https:') return u;
  if (allowLocalHttp && u.protocol === 'http:' && isLocal) return u;
  throw new Error('HTTPS URL without embedded credentials required');
}

export function strongEtag(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || value.length > 1024) return null;
  return /^"[!#-~\x80-\xff]*"$/.test(value) ? value : null;
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function detectBookFormat(fileName: string): 'md' | 'txt' | 'epub' | 'mobi' | 'azw3' | 'pdf' | 'cbz' | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.epub')) return 'epub';
  if (lower.endsWith('.mobi')) return 'mobi';
  if (lower.endsWith('.azw3') || lower.endsWith('.azw')) return 'azw3';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.cbz')) return 'cbz';
  return null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
