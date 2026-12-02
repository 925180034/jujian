import {inspectOriginalImage} from './archive-files.ts';
import {validPhotoName, type PhotoOriginal} from './core/photo-original.ts';

export async function retainOriginal(file: File, importedAt: number): Promise<PhotoOriginal> {
  if (!validPhotoName(file.name)) throw new Error('请缩短或调整文件名后重新选择原文件。');
  const type = await inspectOriginalImage(file);
  return {file: file.slice(0, file.size, type), name: file.name, importedAt,
    lastModified: file.lastModified > 0 ? file.lastModified : undefined};
}

const maxEdge = 1280;
const maxBytes = 300 * 1024;

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('照片处理失败。')), 'image/jpeg', quality);
  });
}

export async function preparePhoto(file: File): Promise<Blob> {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('浏览器无法读取这张照片，请选择 JPG、PNG 或 WebP 图片。'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器无法处理照片，可以先保存文字。');
    let scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    let quality = 0.82;
    for (;;) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, quality);
      if (blob.size <= maxBytes) return blob;
      scale *= 0.8;
      quality = Math.max(0.6, quality - 0.06);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
