import {validPhotoName, type PhotoAttachments, type PhotoOriginal} from '../core/photo-original.ts';
import {sameBlob} from './blob.ts';
import {inspectOriginalImage} from '../archive-files.ts';

function validTime(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
}

export async function validateOriginal(row: PhotoAttachments) {
  const original = row.photoOriginal;
  if (!original) return;
  if (!row.photo || !validPhotoName(original.name) || !validTime(original.importedAt) ||
      (original.lastModified !== undefined && !validTime(original.lastModified)) || !(original.file instanceof Blob)) {
    throw new Error('原文件须附有对应的照片预览、文件名和有效的文件来源时间。');
  }
  await inspectOriginalImage(original.file);
}

export async function sameOriginal(left?: PhotoOriginal, right?: PhotoOriginal) {
  if (!left || !right) return left === right;
  return left.name === right.name && left.importedAt === right.importedAt &&
    left.lastModified === right.lastModified && await sameBlob(left.file, right.file);
}
