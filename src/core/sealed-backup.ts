import { maxBackupBytes } from '../archive-files.ts';

const tag = new TextEncoder().encode('JUJIAN-ENC-1\n');
const saltLength = 16;
const nonceLength = 12;
const headerLength = tag.length + saltLength + nonceLength;

export async function isSealedBackup(file: Blob) {
  const bytes = new Uint8Array(await file.slice(0, tag.length).arrayBuffer());
  return bytes.length === tag.length && tag.every((value, index) => value === bytes[index]);
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle) throw new Error('请在 HTTPS 或本机地址打开加密备份。');
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

export async function sealBackup(file: Blob, password: string) {
  if (password.length < 8) throw new Error('备份密码至少需要 8 个字符。');
  if (file.size > maxBackupBytes) throw new Error('文件超过 64 MiB。');
  const salt = crypto.getRandomValues(new Uint8Array(saltLength));
  const iv = crypto.getRandomValues(new Uint8Array(nonceLength));
  const key = await derive(password,salt);
  const sealed = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:tag},key,await file.arrayBuffer());
  return new Blob([tag,salt,iv,sealed],{type:'application/octet-stream'});
}

export async function unlockBackup(file: Blob, password: string) {
  if (file.size > maxBackupBytes + headerLength + 16 || file.size <= headerLength + 16 || !await isSealedBackup(file))
    throw new Error('加密备份格式或大小有误。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const salt = bytes.subarray(tag.length,tag.length + saltLength);
  const iv = bytes.subarray(tag.length + saltLength, headerLength);
  const key = await derive(password,salt);
  try {
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:tag},key,bytes.subarray(headerLength));
    return new Blob([plain],{type:'application/json'});
  } catch { throw new Error('无法解锁，请核对密码并确认文件完整。'); }
}
