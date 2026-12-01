// build.version and build.manifestHash are supplied by the Vite plugin.
const scope = self.registration.scope;
const prefix = 'jujian-shell:' + scope + ':';
const current = prefix + build.version;
const url = path => new URL(path, scope).href;
const manifestUrl = key => url('offline-resources-' + key.slice(prefix.length) + '.json');
const manifests = new Map();
const clientBuilds = new Map();
const downloads = new Map();

function fresh(path, integrity) {
  return new Request(url(path), { cache: 'reload', integrity, redirect: 'error', credentials: 'same-origin' });
}

async function manifest(key) {
  if (!manifests.has(key)) {
    const response = await (await caches.open(key)).match(manifestUrl(key));
    if (!response) return null; // Builds predating the resource manifest.
    manifests.set(key, await response.json());
  }
  return manifests.get(key);
}

async function versions() {
  return (await caches.keys()).filter(key => key.startsWith(prefix));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const path = 'offline-resources-' + build.version + '.json';
    const response = await fetch(fresh(path, build.manifestHash));
    if (!response.ok) throw new Error('Offline resource list unavailable');
    const data = await response.clone().json();
    const cache = await caches.open(current);
    await cache.addAll(data.core.map(file => fresh(file, data.integrity[file])));
    await cache.put(manifestUrl(current), response);
    manifests.set(current, data);
  })());
});

async function knownBuild(version) {
  const name = prefix + version;
  return typeof version === 'string' && /^[a-f0-9]{16}$/.test(version)
    && (name === current || (await versions()).includes(name)) ? name : null;
}

// Suspended or older tabs may be unable to answer. Keep their builds until a later check.
async function clientBuild(client) {
  if (clientBuilds.has(client.id)) return clientBuilds.get(client.id);
  const script = await new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = value => { clearTimeout(timer); channel.port1.close(); resolve(value); };
    const timer = setTimeout(() => finish(null), 1000);
    channel.port1.onmessage = event => finish(event.data);
    client.postMessage({ type: 'offline-identify' }, [channel.port2]);
  });
  const key = await knownBuild(script);
  if (key) clientBuilds.set(client.id, key);
  return key;
}

async function prune() {
  const keys = await versions();
  // CacheStorage preserves insertion order. A waiting or installing build may already have its own cache.
  const old = keys.slice(0, Math.max(0, keys.indexOf(current)));
  if (!old.length) return;
  const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter(client => [scope, url('index.html'), url('demo.html')].includes(client.url.split(/[?#]/)[0]));
  const live = await Promise.all(windows.map(clientBuild));
  if (live.some(key => !key)) return;
  for (const key of old) if (!live.includes(key)) {
    manifests.delete(key);
    await caches.delete(key);
  }
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => { await self.clients.claim(); await prune(); })());
});

async function resourceStatus(key, data) {
  const cached = new Set((await (await caches.open(key)).keys()).map(request => request.url));
  return Object.fromEntries(Object.entries(data.groups).map(([group, files]) =>
    [group, files.every(path => cached.has(url(path)))]));
}

async function download(key, data, group) {
  const files = data.groups[group];
  if (!Array.isArray(files)) throw new Error('Unknown group');
  const cache = await caches.open(key);
  const existing = new Set((await cache.keys()).map(request => request.url));
  const missing = files.filter(file => !existing.has(url(file)));
  if (!missing.length) return;
  await cache.addAll(missing.map(file => fresh(file, data.integrity[file])));
  for (const client of await self.clients.matchAll({ type: 'window' })) {
    client.postMessage({ type: 'offline-resources-changed', version: key.slice(prefix.length) });
  }
}

self.addEventListener('message', event => {
  const message = event.data;
  const reply = event.ports[0];
  if (!message || !reply || !event.source?.id
      || ![scope, url('index.html'), url('demo.html')].includes(event.source.url?.split(/[?#]/)[0])) return;
  event.waitUntil((async () => {
    try {
      if (message.type === 'offline-activate') {
        await self.skipWaiting();
        reply.postMessage({ ok: true });
        return;
      }
      const key = await knownBuild(message.version);
      if (!key) throw new Error('Unknown page build');
      clientBuilds.set(event.source.id, key);
      const data = await manifest(key);
      if (message.type === 'offline-prepare') {
        const id = key + '/' + message.group;
        if (!downloads.has(id)) {
          downloads.set(id, download(key, data, message.group).finally(() => downloads.delete(id)));
        }
        await downloads.get(id);
      } else if (message.type !== 'offline-status') return;
      reply.postMessage({ ok: true, groups: await resourceStatus(key, data), newer: key !== current });
      if (message.type === 'offline-status') await prune();
    } catch {
      reply.postMessage({ ok: false });
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const parsed = new URL(request.url);
  const path = parsed.origin + parsed.pathname;
  const navigation = request.mode === 'navigate' && [scope, url('index.html'), url('demo.html')].includes(path);
  // Only exact build assets can be read from this cache. Business routes go directly to the network.
  if (!navigation && (parsed.search || (!path.startsWith(url('assets/')) && !path.startsWith(url('ocr/'))
      && !['app.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'].some(file => path === url(file))))) return;
  event.respondWith((async () => {
    if (navigation) {
      const entry = path === url('demo.html') ? 'demo.html' : 'index.html';
      return await (await caches.open(current)).match(url(entry)) || fetch(request);
    }
    const hit = await (await caches.open(current)).match(request.url);
    if (hit) return hit;
    // Modules from tabs running an earlier release retain their content-addressed URLs.
    if (path.startsWith(url('assets/')) || path.startsWith(url('ocr/'))) for (const other of await versions()) {
      if (other === current) continue;
      const previous = await (await caches.open(other)).match(request.url);
      if (previous) return previous;
    }
    return fetch(request);
  })());
});
