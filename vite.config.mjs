import { ocrAssets } from './build/ocr-assets.mjs';
import { offlineShell } from './build/offline-shell.mjs';
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import { createAnalysisMiddleware, readAnalysisConfig } from './server/contract-analysis.mjs';

function contractAnalysis() {
  const configure = server => {
    const env = loadEnv(server.config.mode, server.config.envDir, ['LLM_', 'OPENAI_']);
    const config = readAnalysisConfig({ ...env, ...process.env });
    server.middlewares.use(createAnalysisMiddleware({ config }));
  };
  return { name: 'jujian-contract-analysis', configureServer: configure, configurePreviewServer: configure };
}

// Ship the notices that accompany the bundled PDF reader, character maps and fonts.
function pdfResourceLicenses() {
  return {
    name: 'jujian-pdf-licenses',
    buildStart() {
      const files = ['LICENSE', 'cmaps/LICENSE', 'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION'];
      const notices = files.map(path => path + '\n' + readFileSync(new URL('./node_modules/pdfjs-dist/' + path, import.meta.url), 'utf8'));
      this.emitFile({ type: 'asset', fileName: 'pdfjs-licenses.txt', source: notices.join('\n\n') });
    },
    apply: 'build',
  };
}

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'demo.html'] } },
  plugins: [contractAnalysis(), pdfResourceLicenses(), ocrAssets(), offlineShell()],
});
