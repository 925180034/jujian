import { createHash } from 'node:crypto';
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

// Only precache the public build. Photos, records and API responses stay outside this cache.
function offlineShell() {
  return {
    name: 'jujian-offline-shell',
    enforce: 'post',
    generateBundle(_options, output) {
      const paths = Object.keys(output).filter(name => !name.endsWith('.map'));
      const hash = createHash('sha256');
      for (const name of paths.sort()) {
        const asset = output[name];
        hash.update(name).update(asset.type === 'chunk' ? asset.code : asset.source);
      }
      const version = hash.digest('hex').slice(0, 16);
      const source = `
const prefix = 'jujian-shell:' + self.registration.scope + ':';
const cacheName = prefix + ${JSON.stringify(version)};
const assets = ${JSON.stringify(paths)}.map(path => new URL(path, self.registration.scope).href);
const entry = new URL('index.html', self.registration.scope).href;
const demo = new URL('demo.html', self.registration.scope).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  let cacheKey = url.href;
  if (request.mode === 'navigate') {
    const path = url.origin + url.pathname;
    if (path === self.registration.scope || path === entry) cacheKey = entry;
    else if (path === demo) cacheKey = demo;
  }
  if (!assets.includes(cacheKey)) return;
  event.respondWith(caches.open(cacheName).then(cache =>
    cache.match(cacheKey, { ignoreVary: true }).then(hit => hit || fetch(request))));
});`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'demo.html'] } },
  plugins: [contractAnalysis(), pdfResourceLicenses(), offlineShell()],
});
