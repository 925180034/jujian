import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';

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
  const isEntry = request.mode === 'navigate' &&
    (url.origin + url.pathname === self.registration.scope || url.origin + url.pathname === entry);
  if (!isEntry && !assets.includes(url.href)) return;
  event.respondWith(caches.open(cacheName).then(cache =>
    cache.match(isEntry ? entry : url.href, { ignoreVary: true }).then(hit => hit || fetch(request))));
});`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({ base: './', plugins: [offlineShell()] });
