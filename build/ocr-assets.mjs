import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const files = {
  'ocr/worker.min.js': 'tesseract.js/dist/worker.min.js',
  'ocr/tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/chi_sim.traineddata': '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
};
const read = name => readFileSync(new URL('../node_modules/' + name, import.meta.url));
// HTTP servers may advertise .gz files with Content-Encoding. Hash and serve the decoded model bytes.
const readAsset = name => name.endsWith('.gz') ? gunzipSync(read(name)) : read(name);
const ocrLicenses = ['tesseract.js/LICENSE.md', 'tesseract.js-core/LICENSE',
  'tesseract.js/dist/worker.min.js.LICENSE.txt', 'tesseract.js/dist/tesseract.min.js.LICENSE.txt'];
const wordLicenses = ['fflate/LICENSE', '@xmldom/xmldom/LICENSE'];
const notices = names => names.map(name => name + '\n' + read(name).toString('utf8')).join('\n\n');

export function ocrAssets() {
  // Tesseract expects fixed filenames. Version their enclosing directory so existing tabs keep the same engine and data.
  const hash = createHash('sha256');
  for (const [name, source] of Object.entries(files)) hash.update(name).update(readAsset(source));
  const directory = 'ocr/' + hash.digest('hex').slice(0, 16) + '/';
  const assets = Object.fromEntries(Object.entries(files).map(([name, source]) => [directory + name.slice(4), source]));
  return {
    name: 'jujian-contract-reader-assets',
    config() { return { define: { 'import.meta.env.JUJIAN_OCR_DIRECTORY': JSON.stringify(directory) } }; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const key = (req.url ?? '').split('?')[0].replace(/^\//, '');
        if (!Object.hasOwn(assets, key)) return next();
        res.setHeader('Content-Type', key.endsWith('.js') ? 'application/javascript' : 'application/octet-stream');
        res.end(readAsset(assets[key]));
      });
    },
    generateBundle() {
      for (const [fileName, name] of Object.entries(assets)) this.emitFile({ type: 'asset', fileName, source: readAsset(name) });
      this.emitFile({ type: 'asset', fileName: 'ocr/licenses.txt', source: notices(ocrLicenses) +
        '\n\nSimplified Chinese traineddata: tesseract-ocr/tessdata_best, Apache-2.0.\n' +
        '@tesseract.js-data/chi_sim packaging: naptha/tessdata, MIT.\n' + read('@tesseract.js-data/chi_sim/package.json') });
      this.emitFile({ type: 'asset', fileName: 'docx-licenses.txt', source: notices(wordLicenses) });
    },
  };
}
