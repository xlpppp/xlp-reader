import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { base64ToBytes, bytesToBase64 } from '../crypto';

interface NativeKeychainPlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

interface NativeBiometricPlugin {
  isAvailable(): Promise<{ available: boolean; biometryType: string }>;
  authenticate(options: { reason: string }): Promise<{ success: boolean; error?: string }>;
}

const NativeKeychain = registerPlugin<NativeKeychainPlugin>('XlpKeychain');
const NativeBiometric = registerPlugin<NativeBiometricPlugin>('XlpBiometric');

export async function checkBiometricAvailable(): Promise<{ available: boolean; biometryType: string }> {
  if (!isNative()) {
    return { available: false, biometryType: 'web' };
  }
  try {
    return await NativeBiometric.isAvailable();
  } catch {
    return { available: false, biometryType: 'none' };
  }
}

export async function authenticateBiometric(reason: string): Promise<{ success: boolean; error?: string }> {
  if (!isNative()) {
    return { success: true };
  }
  try {
    return await NativeBiometric.authenticate({ reason });
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : '生物识别验证失败',
    };
  }
}

export function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getPlatform(): 'ios' | 'android' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'ios' || p === 'android') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

export async function hapticImpact(style: 'light' | 'medium' = 'light'): Promise<void> {
  if (!isNative()) return;
  try {
    await Haptics.impact({
      style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
    });
  } catch {
    // Ignore unsupported devices
  }
}

// ---------- KV Storage (UserDefaults / SharedPreferences / localStorage) ----------

export async function readKv(key: string): Promise<string | null> {
  if (isNative()) {
    const { value } = await Preferences.get({ key });
    return value;
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function writeKv(key: string, value: string): Promise<void> {
  if (isNative()) {
    await Preferences.set({ key, value });
    return;
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors in fallback mode
  }
}

export async function removeKv(key: string): Promise<void> {
  if (isNative()) {
    await Preferences.remove({ key });
    return;
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

// ---------- Secure Secrets (iOS Keychain / Android Preferences / Web isolated prefix) ----------

const SECRET_PREFIX = 'xlp-local-secrets-v1:';

export async function readSecret(scope: string, id: string): Promise<string> {
  const fullKey = `${SECRET_PREFIX}${scope}:${id}`;
  if (getPlatform() === 'ios') {
    try {
      const res = await NativeKeychain.get({ key: fullKey });
      return res?.value || '';
    } catch {
      // Fallback to native Preferences if plugin unavailable
    }
  }
  return (await readKv(fullKey)) || '';
}

export async function writeSecret(scope: string, id: string, secret: string): Promise<void> {
  const fullKey = `${SECRET_PREFIX}${scope}:${id}`;
  const trimmed = secret.trim();
  if (!trimmed) {
    await removeSecret(scope, id);
    return;
  }
  if (getPlatform() === 'ios') {
    try {
      await NativeKeychain.set({ key: fullKey, value: trimmed });
      return;
    } catch {
      // Fallback
    }
  }
  await writeKv(fullKey, trimmed);
}

export async function removeSecret(scope: string, id: string): Promise<void> {
  const fullKey = `${SECRET_PREFIX}${scope}:${id}`;
  if (getPlatform() === 'ios') {
    try {
      await NativeKeychain.remove({ key: fullKey });
      return;
    } catch {
      // Fallback
    }
  }
  await removeKv(fullKey);
}

// ---------- Binary File Storage (App Sandbox Filesystem / Web IndexedDB) ----------

const IDB_NAME = 'xlp-reader-blobs-v1';
const IDB_STORE = 'files';

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

const WRITE_CHUNK_BYTES = 768 * 1024; // 768 KiB (multiple of 3 bytes for lossless base64 chunks)

export async function writeBinaryFile(relPath: string, bytes: Uint8Array): Promise<void> {
  const clean = relPath.replace(/^\/+/, '');
  if (isNative()) {
    const fullPath = `xlp-reader/${clean}`;
    if (bytes.byteLength <= WRITE_CHUNK_BYTES) {
      await Filesystem.writeFile({
        path: fullPath,
        data: bytesToBase64(bytes),
        directory: Directory.Data,
        recursive: true,
      });
      return;
    }
    // Chunked write to prevent WKWebView / Capacitor bridge freeze on large PDF/EPUB/TXT files
    for (let offset = 0; offset < bytes.byteLength; offset += WRITE_CHUNK_BYTES) {
      const slice = bytes.subarray(offset, Math.min(offset + WRITE_CHUNK_BYTES, bytes.byteLength));
      const b64 = bytesToBase64(slice);
      if (offset === 0) {
        await Filesystem.writeFile({
          path: fullPath,
          data: b64,
          directory: Directory.Data,
          recursive: true,
        });
      } else {
        await Filesystem.appendFile({
          path: fullPath,
          data: b64,
          directory: Directory.Data,
        });
      }
    }
    return;
  }
  const db = await openBlobDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, clean);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
  });
}

export async function getCacheStats(): Promise<{
  booksBytes: number;
  booksCount: number;
  audioBytes: number;
  audioCount: number;
  tempBytes: number;
  tempCount: number;
  totalBytes: number;
}> {
  const stats = {
    booksBytes: 0,
    booksCount: 0,
    audioBytes: 0,
    audioCount: 0,
    tempBytes: 0,
    tempCount: 0,
    totalBytes: 0,
  };

  if (isNative()) {
    const scanDir = async (sub: 'books' | 'audio' | 'temp') => {
      try {
        const res = await Filesystem.readdir({
          path: `xlp-reader/${sub}`,
          directory: Directory.Data,
        });
        let bytes = 0;
        let count = 0;
        for (const f of res.files) {
          if (f.type === 'file') {
            bytes += f.size || 0;
            count++;
          }
        }
        return { bytes, count };
      } catch {
        return { bytes: 0, count: 0 };
      }
    };
    const [b, a, t] = await Promise.all([scanDir('books'), scanDir('audio'), scanDir('temp')]);
    stats.booksBytes = b.bytes;
    stats.booksCount = b.count;
    stats.audioBytes = a.bytes;
    stats.audioCount = a.count;
    stats.tempBytes = t.bytes;
    stats.tempCount = t.count;
    stats.totalBytes = b.bytes + a.bytes + t.bytes;
    return stats;
  }

  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const key = String(cursor.key);
        const val = cursor.value;
        const size = val instanceof Uint8Array ? val.byteLength : val instanceof ArrayBuffer ? val.byteLength : 0;
        if (key.startsWith('books/')) {
          stats.booksBytes += size;
          stats.booksCount++;
        } else if (key.startsWith('audio/')) {
          stats.audioBytes += size;
          stats.audioCount++;
        } else {
          stats.tempBytes += size;
          stats.tempCount++;
        }
        stats.totalBytes += size;
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
  return stats;
}

export async function clearCacheBucket(bucket: 'audio' | 'temp' | 'books'): Promise<void> {
  if (isNative()) {
    try {
      await Filesystem.rmdir({
        path: `xlp-reader/${bucket}`,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // ignore if directory does not exist
    }
    return;
  }

  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const key = String(cursor.key);
        if (
          key.startsWith(`${bucket}/`) ||
          (bucket === 'temp' &&
            !key.startsWith('books/') &&
            !key.startsWith('audio/') &&
            !key.startsWith('fonts/') &&
            !key.startsWith('bg/'))
        ) {
          cursor.delete();
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

export async function listBinaryFiles(
  bucket: 'books' | 'audio' | 'temp'
): Promise<Array<{ relPath: string; name: string; size: number }>> {
  const results: Array<{ relPath: string; name: string; size: number }> = [];
  if (isNative()) {
    try {
      const res = await Filesystem.readdir({
        path: `xlp-reader/${bucket}`,
        directory: Directory.Data,
      });
      for (const f of res.files) {
        if (f.type === 'file') {
          results.push({
            relPath: `${bucket}/${f.name}`,
            name: f.name,
            size: f.size || 0,
          });
        }
      }
    } catch {
      // directory may not exist
    }
    return results;
  }

  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith(`${bucket}/`)) {
          const val = cursor.value;
          const size =
            val instanceof Uint8Array
              ? val.byteLength
              : val instanceof ArrayBuffer
                ? val.byteLength
                : 0;
          results.push({
            relPath: key,
            name: key.slice(bucket.length + 1),
            size,
          });
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
  return results;
}

export async function readBinaryFile(relPath: string): Promise<Uint8Array | null> {
  const clean = relPath.replace(/^\/+/, '');
  if (isNative()) {
    try {
      const res = await Filesystem.readFile({
        path: `xlp-reader/${clean}`,
        directory: Directory.Data,
      });
      if (typeof res.data === 'string') {
        return base64ToBytes(res.data);
      }
      if (res.data instanceof Blob) {
        return new Uint8Array(await res.data.arrayBuffer());
      }
      return null;
    } catch {
      return null;
    }
  }
  try {
    const db = await openBlobDb();
    return await new Promise<Uint8Array | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(clean);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array) resolve(val);
        else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
        else resolve(null);
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  } catch {
    return null;
  }
}

export async function deleteBinaryFile(relPath: string): Promise<void> {
  const clean = relPath.replace(/^\/+/, '');
  if (isNative()) {
    try {
      await Filesystem.deleteFile({
        path: `xlp-reader/${clean}`,
        directory: Directory.Data,
      });
    } catch {
      // ignore missing file
    }
    return;
  }
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(clean);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

// ---------- CORS-Free Native HTTP Adapter ----------

export interface HttpResponseLike {
  ok: boolean;
  status: number;
  headers: Headers;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
}

export type FetcherFn = (url: string, init?: RequestInit) => Promise<HttpResponseLike>;

/**
 * On iOS/Android native shells, routes remote requests through CapacitorHttp (URLSession / OkHttp)
 * to bypass WKWebView CORS restrictions while preserving custom methods (PROPFIND/MKCOL/PUT) and binary payloads.
 */
export async function nativeFetch(url: string, init: RequestInit = {}): Promise<HttpResponseLike> {
  init.signal?.throwIfAborted();

  if (!isNative()) {
    const res = await fetch(url, init);
    return {
      ok: res.ok,
      status: res.status,
      headers: res.headers,
      arrayBuffer: () => res.arrayBuffer(),
      text: () => res.text(),
      json: <T = unknown>() => res.json() as Promise<T>,
    };
  }

  const headers: Record<string, string> = {};
  if (init.headers) {
    const h = new Headers(init.headers);
    h.forEach((v, k) => {
      headers[k] = v;
    });
  }

  let data: unknown = undefined;
  let dataType: 'file' | 'formData' | undefined = undefined;

  if (init.body instanceof Uint8Array) {
    data = bytesToBase64(init.body);
    dataType = 'file';
  } else if (init.body instanceof ArrayBuffer) {
    data = bytesToBase64(new Uint8Array(init.body));
    dataType = 'file';
  } else if (init.body instanceof URLSearchParams) {
    data = init.body.toString();
  } else if (typeof init.body === 'string') {
    data = init.body;
  } else if (init.body instanceof FormData) {
    // Build multipart/form-data binary payload directly and send via CapacitorHttp
    // so iOS WKWebView / Android WebView uploads to Seafile/WebDAV completely bypass CORS.
    const entries: Array<[string, FormDataEntryValue]> = [];
    let hasBlob = false;
    init.body.forEach((v, k) => {
      if (v instanceof Blob) hasBlob = true;
      entries.push([k, v]);
    });
    if (hasBlob) {
      const boundary = `----XlpReaderBoundary${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const encoder = new TextEncoder();
      const chunks: Uint8Array[] = [];
      for (const [key, val] of entries) {
        const safeKey = key.replace(/"/g, '%22');
        if (val instanceof Blob) {
          const fileName =
            typeof (val as File).name === 'string' && (val as File).name
              ? (val as File).name.replace(/"/g, '%22')
              : 'upload.bin';
          const mime = val.type || 'application/octet-stream';
          chunks.push(
            encoder.encode(
              `--${boundary}\r\nContent-Disposition: form-data; name="${safeKey}"; filename="${fileName}"\r\nContent-Type: ${mime}\r\n\r\n`
            )
          );
          chunks.push(new Uint8Array(await val.arrayBuffer()));
          chunks.push(encoder.encode('\r\n'));
        } else {
          chunks.push(
            encoder.encode(
              `--${boundary}\r\nContent-Disposition: form-data; name="${safeKey}"\r\n\r\n${String(val)}\r\n`
            )
          );
        }
      }
      chunks.push(encoder.encode(`--${boundary}--\r\n`));
      const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const bodyBytes = new Uint8Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        bodyBytes.set(c, offset);
        offset += c.byteLength;
      }
      headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
      data = bytesToBase64(bodyBytes);
      dataType = 'file';
    } else {
      const obj: Record<string, string> = {};
      for (const [k, v] of entries) obj[k] = String(v);
      data = obj;
      dataType = 'formData';
    }
  }

  const acceptHeader = (headers['Accept'] || headers['accept'] || '').toLowerCase();
  const isTextualRequest =
    acceptHeader.includes('application/json') ||
    acceptHeader.includes('application/xml') ||
    acceptHeader.includes('text/') ||
    (init.method || 'GET').toUpperCase() === 'PROPFIND';

  const response = await CapacitorHttp.request({
    url,
    method: (init.method || 'GET').toUpperCase(),
    headers,
    data,
    dataType,
    responseType: isTextualRequest ? 'text' : 'arraybuffer',
    disableRedirects: init.redirect === 'error',
  });

  init.signal?.throwIfAborted();

  const respHeaders = new Headers();
  if (response.headers && typeof response.headers === 'object') {
    for (const [k, v] of Object.entries(response.headers)) {
      if (v !== undefined && v !== null) {
        respHeaders.set(k, String(v));
      }
    }
  }

  let rawBytes: Uint8Array;
  if (response.data instanceof Uint8Array) {
    rawBytes = response.data;
  } else if (typeof response.data === 'object' && response.data !== null) {
    rawBytes = new TextEncoder().encode(JSON.stringify(response.data));
  } else if (typeof response.data === 'string') {
    if (isTextualRequest) {
      rawBytes = new TextEncoder().encode(response.data);
    } else {
      // responseType was 'arraybuffer': CapacitorHttp returns base64 string on iOS/Android
      // even if the remote server sets Content-Type: application/json for .json backup files.
      const trimmed = response.data.trimStart();
      if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('<')) {
        rawBytes = new TextEncoder().encode(response.data);
      } else {
        try {
          rawBytes = base64ToBytes(response.data);
        } catch {
          rawBytes = new TextEncoder().encode(response.data);
        }
      }
    }
  } else {
    rawBytes = new Uint8Array(0);
  }

  const ok = response.status >= 200 && response.status < 300;
  return {
    ok,
    status: response.status,
    headers: respHeaders,
    async arrayBuffer() {
      const buf = new ArrayBuffer(rawBytes.byteLength);
      new Uint8Array(buf).set(rawBytes);
      return buf;
    },
    async text() {
      return new TextDecoder('utf-8').decode(rawBytes);
    },
    async json<T = unknown>() {
      return JSON.parse(new TextDecoder('utf-8').decode(rawBytes)) as T;
    },
  };
}
