// Normalize phone EXIF orientation and browser-supported formats before passing pixels to the WASM decoder.
async function rasterInput(file: Blob, signal: AbortSignal): Promise<Blob> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement('canvas');
  try {
    image.src = url;
    await image.decode();
    signal.throwIfAborted();
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('本机无法读取图像，请逐字录入。');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob =>
      blob ? resolve(blob) : reject(new Error('图像无法读取，请重新选择或逐字录入。')), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

export async function recognizePage(file: Blob, signal: AbortSignal, progress: (percent: number) => void): Promise<string> {
  signal.throwIfAborted();
  const image = await rasterInput(file, signal);
  signal.throwIfAborted();
  const worker = new Worker(new URL('./ocr-worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    function close() {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
    function abort() { close(); reject(signal.reason); }
    function fail() { close(); reject(new Error('本机识别未完成，可重试或对照原件逐字录入。')); }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.error) return fail();
      if (typeof data.text === 'string') { close(); resolve(data.text); }
      else if (typeof data.progress === 'number') progress(data.progress);
    };
    worker.postMessage({ image, assets: new URL(import.meta.env.JUJIAN_OCR_DIRECTORY, document.baseURI).href });
  });
}
