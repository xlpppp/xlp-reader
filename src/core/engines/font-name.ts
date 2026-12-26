/**
 * Zero-dependency OpenType / TrueType / TTC `name` table parser.
 * Automatically extracts the real human-readable font name (preferring Simplified/Traditional Chinese,
 * then English) from TTF/OTF/TTC binary bytes, with graceful fallback to cleaned file name for WOFF2.
 */

function decodeUtf16Be(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.byteLength, offset + length);
  let out = '';
  for (let i = offset; i + 1 < end; i += 2) {
    const code = (bytes[i] << 8) | bytes[i + 1];
    if (code === 0) continue;
    out += String.fromCharCode(code);
  }
  return out;
}

function decodeMacRoman(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.byteLength, offset + length);
  let out = '';
  for (let i = offset; i < end; i++) {
    const b = bytes[i];
    if (b === 0) continue;
    out += String.fromCharCode(b);
  }
  return out;
}

export function cleanFontName(raw: string, fallback = 'CustomFont'): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001f\u007f"\\<>;,，；{}']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

export function cleanFontFileNameFallback(fileName: string): string {
  const stem = String(fileName || '').replace(/\.[^.]+$/, '');
  return cleanFontName(stem, 'CustomFont');
}

function parseSfntNameTable(bytes: Uint8Array, sfntOffset: number): string | null {
  if (sfntOffset + 12 > bytes.byteLength) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(sfntOffset + 4, false);
  if (numTables === 0 || numTables > 256) return null;

  let nameTableOffset = 0;
  let nameTableLength = 0;
  for (let i = 0; i < numTables; i++) {
    const recOff = sfntOffset + 12 + i * 16;
    if (recOff + 16 > bytes.byteLength) break;
    // 'name' = 0x6E616D65
    if (view.getUint32(recOff, false) === 0x6e616d65) {
      nameTableOffset = view.getUint32(recOff + 8, false);
      nameTableLength = view.getUint32(recOff + 12, false);
      break;
    }
  }
  if (!nameTableOffset || nameTableOffset + 6 > bytes.byteLength) return null;

  const count = view.getUint16(nameTableOffset + 2, false);
  const stringStorageOffset = nameTableOffset + view.getUint16(nameTableOffset + 4, false);
  if (stringStorageOffset >= bytes.byteLength) return null;

  let bestScore = -1;
  let bestName = '';

  for (let i = 0; i < count; i++) {
    const nrOff = nameTableOffset + 6 + i * 12;
    if (nrOff + 12 > bytes.byteLength || nrOff + 12 > nameTableOffset + nameTableLength) break;
    const platformId = view.getUint16(nrOff, false);
    const encodingId = view.getUint16(nrOff + 2, false);
    const languageId = view.getUint16(nrOff + 4, false);
    const nameId = view.getUint16(nrOff + 6, false);
    const length = view.getUint16(nrOff + 8, false);
    const strOffset = view.getUint16(nrOff + 10, false);

    // Prefer Full Font Name (4), Typographic Family (16), or Family Name (1)
    if (nameId !== 4 && nameId !== 16 && nameId !== 1) continue;
    if (length === 0 || stringStorageOffset + strOffset + length > bytes.byteLength) continue;

    let decoded = '';
    if (platformId === 3 || platformId === 0) {
      // Windows Unicode BMP / Unicode platform: UTF-16BE
      decoded = decodeUtf16Be(bytes, stringStorageOffset + strOffset, length);
    } else if (platformId === 1 && encodingId === 0) {
      decoded = decodeMacRoman(bytes, stringStorageOffset + strOffset, length);
    } else {
      continue;
    }

    const candidate = cleanFontName(decoded, '');
    if (!candidate) continue;

    let score = 0;
    // Language priority: Simplified Chinese > Traditional/HK Chinese > English > Others
    if (platformId === 3 && languageId === 0x0804) score += 1000;
    else if (platformId === 3 && (languageId === 0x0404 || languageId === 0x0c04 || languageId === 0x1004)) score += 900;
    else if (/[\u4e00-\u9fa5]/.test(candidate)) score += 800;
    else if (platformId === 3 && languageId === 0x0409) score += 500;
    else if (platformId === 0) score += 400;
    else if (platformId === 1 && languageId === 0) score += 300;
    else score += 100;

    // NameID priority: Full Name (4) > Typographic Family (16) > Family Name (1)
    if (nameId === 4) score += 30;
    else if (nameId === 16) score += 20;
    else if (nameId === 1) score += 10;

    if (score > bestScore) {
      bestScore = score;
      bestName = candidate;
    }
  }

  return bestName || null;
}

export function extractFontDisplayName(bytes: Uint8Array | ArrayBuffer, fileName: string): string {
  const fallback = cleanFontFileNameFallback(fileName);
  try {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.byteLength < 12) return fallback;
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const tag = view.getUint32(0, false);

    // TrueType Collection ('ttcf' = 0x74746366) -> inspect first font offset
    if (tag === 0x74746366 && u8.byteLength >= 16) {
      const firstOffset = view.getUint32(12, false);
      const parsed = parseSfntNameTable(u8, firstOffset);
      if (parsed) return parsed;
      return fallback;
    }

    // Standard TrueType (0x00010000 / 'true') or OpenType CFF ('OTTO' = 0x4F54544F)
    if (tag === 0x00010000 || tag === 0x4f54544f || tag === 0x74727565) {
      const parsed = parseSfntNameTable(u8, 0);
      if (parsed) return parsed;
    }
  } catch {
    // Graceful fallback for WOFF2 or malformed tables
  }
  return fallback;
}
