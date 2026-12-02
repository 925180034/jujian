export interface PhotoOriginal<Attachment = Blob> {
  file: Attachment;
  name: string;
  importedAt: number;
  lastModified?: number;
}

export interface PhotoAttachments<Attachment = Blob> {
  photo?: Attachment;
  photoOriginal?: PhotoOriginal<Attachment>;
}

export function validPhotoName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && !!value.trim() &&
    !/[\\/\u0000-\u001f\u007f]/.test(value) && value !== '.' && value !== '..';
}

const extensions: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg', 'jpe'], 'image/png': ['png'], 'image/webp': ['webp'],
  'image/heif': ['heif','heic'], 'image/heic': ['heic','heif'], 'image/avif': ['avif'],
};

export function photoDownloadName(name: string, type: string) {
  const allowed = extensions[type] ?? [];
  return allowed.includes(name.split('.').pop()?.toLowerCase() ?? '') ? name : name + '.' + (allowed[0] ?? 'bin');
}
