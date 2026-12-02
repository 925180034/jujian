import { docxMime } from './contract-model.ts';

// Files are embedded as data, so a backup remains portable without any browser storage.
export const maxBackupBytes = 64 * 1024 * 1024;
const maxAttachmentBytes = 40 * 1024 * 1024;
const chunkSize = 24 * 1024; // Divisible by three, so base64 chunks concatenate without padding.
export interface PackedFile { type: string; size: number; base64: string; crc32: string }
type Kind = 'photo' | 'photo-original' | 'pdf' | 'docx';

const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function checksum(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes) value = table[(value ^ byte) & 255] ^ (value >>> 8);
  return ((value ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

// Inspect ZIP directory names without loading the optional Word parser during backup or restore.
function wordPackage(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const limit = Math.max(0, bytes.length - 65557);
  for (let end = bytes.length - 22; end >= limit; end--) {
    if (view.getUint32(end, true) !== 0x06054b50) continue;
    let at = view.getUint32(end + 16, true);
    let main = false, types = false;
    const count = view.getUint16(end + 10, true);
    for (let index = 0; index < count; index++) {
      if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) return false;
      const length = view.getUint16(at + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length));
      main ||= name === 'word/document.xml';
      types ||= name === '[Content_Types].xml';
      at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return at <= end && main && types;
  }
  return false;
}

function contentType(bytes: Uint8Array, kind: Kind) {
  if (kind === 'pdf') {
    // PDF readers allow a short preamble before the header.
    if (String.fromCharCode(...bytes.subarray(0, 1024)).includes('%PDF-')) return 'application/pdf';
  } else if (kind === 'docx') {
    if (wordPackage(bytes)) return docxMime;
  } else {
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) return 'image/png';
    const header = String.fromCharCode(...bytes.subarray(0, 12));
    if (kind === 'photo-original' && header.slice(4, 8) === 'ftyp') {
      const brand = header.slice(8, 12);
      if (['avif', 'avis'].includes(brand)) return 'image/avif';
      if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
      if (['mif1', 'msf1'].includes(brand)) return 'image/heif';
    }
    if (header.startsWith('RIFF') && header.endsWith('WEBP')) return 'image/webp';
  }
  throw new Error('附件的文件内容无法识别，请检查原文件。');
}

function verifyType(type: string, bytes: Uint8Array, kind: Kind) {
  const detected = contentType(bytes, kind);
  if (type && type !== detected && type !== 'application/octet-stream' &&
      !(kind === 'docx' && ['application/zip', 'application/x-zip-compressed'].includes(type)) &&
      !(kind === 'pdf' && type === 'application/x-pdf') &&
      !(detected === 'image/jpeg' && type === 'image/jpg') &&
      !(kind === 'photo-original' && ['image/heif','image/heic'].includes(detected) && ['image/heic','image/heif'].includes(type))) throw new Error('附件类型与文件内容不符。');
  return detected;
}

function checkSize(size: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > maxAttachmentBytes) throw new Error('附件为空或超过单份 40 MiB 的限制。');
}

export async function encodeFile(file: Blob, kind: Kind) {
  checkSize(file.size);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = verifyType(file.type, bytes, kind);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + chunkSize))));
  }
  const packed: PackedFile = { type: file.type, size: bytes.length, base64: chunks.join(''), crc32: checksum(bytes) };
  return { packed, detected };
}

export function decodeFile(file: PackedFile, kind: Kind) {
  checkSize(file.size);
  if (file.base64.length !== 4 * Math.ceil(file.size / 3)) throw new Error('附件长度不符，请重新选择完整的备份。');
  const bytes = new Uint8Array(file.size);
  let offset = 0;
  try {
    for (let i = 0; i < file.base64.length; i += chunkSize) {
      const part = file.base64.slice(i, i + chunkSize);
      const chars = atob(part);
      if (btoa(chars) !== part || (i + chunkSize < file.base64.length && part.includes('='))) throw new Error();
      for (let j = 0; j < chars.length; j++) bytes[offset++] = chars.charCodeAt(j);
    }
  } catch { throw new Error('附件编码损坏。'); }
  if (offset !== bytes.length || checksum(bytes) !== file.crc32) throw new Error('附件校验失败，请重新选择完整的备份。');
  verifyType(file.type, bytes, kind);
  return new Blob([bytes], { type: file.type });
}

export function originalKind(source: 'paste' | 'docx' | 'pdf' | 'image'): Kind {
  if (source === 'paste') throw new Error('粘贴文字没有附件。');
  return source === 'image' ? 'photo' : source;
}

export async function checkImageFile(file: File) {
  try { verifyType(file.type, new Uint8Array(await file.slice(0, 12).arrayBuffer()), 'photo'); }
  catch { throw new Error('请选择 JPG、PNG 或 WebP 合同图片。'); }
}

export async function inspectOriginalImage(file: Blob) {
  checkSize(file.size);
  try {
    return verifyType(file.type, new Uint8Array(await file.slice(0, 12).arrayBuffer()), 'photo-original');
  } catch {
    throw new Error('保留原文件支持 JPG、PNG、WebP、HEIC、HEIF 和 AVIF。也可以仅保存预览。');
  }
}
