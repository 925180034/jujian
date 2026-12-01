import { createWorker, OEM } from 'tesseract.js';

// Isolate the complete OCR session so cancellation also stops initialization and nested WASM work.
self.onmessage = async (event: MessageEvent<{ assets: string; image: Blob }>) => {
  const { assets, image } = event.data;
  try {
    const worker = await createWorker('chi_sim', OEM.LSTM_ONLY, {
      workerPath: assets + 'worker.min.js', corePath: assets + 'tesseract-core-lstm.wasm.js',
      langPath: assets, gzip: false, cacheMethod: 'none', workerBlobURL: false,
      logger: message => {
        if (message.status === 'recognizing text') self.postMessage({ progress: Math.round(message.progress * 100) });
      },
      errorHandler: () => self.postMessage({ error: true }),
    });
    const result = await worker.recognize(image);
    self.postMessage({ text: result.data.text.trim() });
    await worker.terminate();
  } catch {
    self.postMessage({ error: true });
  }
};
