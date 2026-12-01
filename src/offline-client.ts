export type ResourceGroup = 'pdf' | 'space' | 'docx' | 'ocr';
type Readiness = 'pending' | 'ready' | 'loading' | 'error';
type Snapshot = {
  shell: 'loading' | 'ready' | 'unavailable';
  groups: Partial<Record<ResourceGroup, Readiness>>;
  online: boolean;
  update: 'none' | 'waiting' | 'active';
  error: string;
};

export const resourceLabels: Record<ResourceGroup, string> = { pdf: 'PDF', space: '空间布置', docx: 'Word', ocr: '文字识别' };
const supported = import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator;
const version = document.querySelector<HTMLMetaElement>('meta[name="jujian-release"]')?.content;
let snapshot: Snapshot = {
  shell: supported ? 'loading' : 'unavailable', online: navigator.onLine, groups: {}, update: 'none', error: '',
};
let registration: ServiceWorkerRegistration | undefined;
let registrationTask: Promise<void> | undefined;
const listeners = new Set<() => void>();
const downloads = new Map<ResourceGroup, Promise<void>>();

export function subscribeOffline(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}
export const getOfflineState = () => snapshot;
function patch(delta: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...delta };
  for (const listener of listeners) listener();
}
function mark(group: ResourceGroup, status: Readiness) {
  patch({ groups: { ...snapshot.groups, [group]: status } });
}

type Reply = { ok: boolean; groups?: Partial<Record<ResourceGroup, boolean>>; newer?: boolean };
async function send(worker: ServiceWorker, type: string, group?: ResourceGroup): Promise<Reply> {
  const channel = new MessageChannel();
  try {
    return await new Promise<Reply>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('离线资源准备超时，请重试。')), type === 'offline-prepare' ? 600_000 : 6000);
      channel.port1.onmessage = ({ data }: MessageEvent<Reply>) => {
        clearTimeout(timeout);
        if (data?.ok) resolve(data);
        else reject(new Error('离线资源暂不可用。'));
      };
      worker.postMessage({ type, group, version }, [channel.port2]);
    });
  } finally { channel.port1.close(); }
}

async function refreshStatus() {
  const worker = navigator.serviceWorker.controller;
  if (!worker) return;
  try {
    const state = await send(worker, 'offline-status');
    if (worker !== navigator.serviceWorker.controller) return;
    const groups = { ...snapshot.groups };
    for (const [key, ready] of Object.entries(state.groups || {})) {
      const group = key as ResourceGroup;
      if (ready || !['error', 'loading'].includes(groups[group] || '')) groups[group] = ready ? 'ready' : 'pending';
    }
    patch({ shell: 'ready', groups, update: registration?.waiting ? 'waiting' : state.newer ? 'active' : 'none' });
  } catch {
    if (worker === navigator.serviceWorker.controller) patch({ shell: 'unavailable' });
  }
}

function observeInstall(reg: ServiceWorkerRegistration) {
  const worker = reg.installing;
  if (!worker) return;
  const changed = () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) patch({ update: 'waiting' });
    if (worker.state === 'redundant' && !navigator.serviceWorker.controller) patch({ shell: 'unavailable' });
  };
  worker.addEventListener('statechange', changed);
  changed();
}

export function registerOffline() {
  if (!supported) return Promise.resolve();
  if (!registrationTask) {
    registrationTask = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
        registration = reg;
        reg.addEventListener('updatefound', () => observeInstall(reg));
        observeInstall(reg);
        if (reg.waiting && navigator.serviceWorker.controller) patch({ update: 'waiting' });
        await refreshStatus();
      } catch { patch({ shell: 'unavailable' }); }
    })();
  }
  return registrationTask;
}

if (supported) {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'offline-identify') event.ports[0]?.postMessage(version);
    if (event.data?.type === 'offline-resources-changed' && event.data.version === version) void refreshStatus();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => void refreshStatus());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void refreshStatus();
      void registration?.update().catch(() => {});
    }
  });
}
window.addEventListener('online', () => { patch({ online: true }); if (supported) void refreshStatus(); });
window.addEventListener('offline', () => patch({ online: false }));

export async function ensureOfflineResource(group: ResourceGroup) {
  if (!supported) return; // Browser can still open the reader from its network connection.
  await registerOffline();
  const worker = navigator.serviceWorker.controller;
  if (!worker) {
    if (!navigator.onLine) throw new Error(resourceLabels[group] + ' 尚未准备，请联网后重试。');
    return; // First visit: a slow shell installation must not block online work.
  }
  const existing = downloads.get(group);
  if (existing) return existing;
  const task = (async () => {
    mark(group, 'loading');
    try {
      await send(worker, 'offline-prepare', group);
      mark(group, 'ready');
    } catch {
      mark(group, 'error');
      throw new Error(navigator.onLine ? resourceLabels[group] + ' 离线资源准备失败。请检查网络和本机可用空间后重试。'
        : resourceLabels[group] + ' 尚未准备，请联网后重试。');
    }
  })();
  downloads.set(group, task);
  try { await task; } finally { downloads.delete(group); }
}

export function retryOfflineShell() {
  if (!supported) return;
  registrationTask = undefined;
  patch({ shell: 'loading' });
  void registerOffline().then(() => registration?.update()).catch(() => patch({ shell: 'unavailable' }));
}

export async function activateUpdate() {
  const worker = registration?.waiting;
  if (!worker) { await refreshStatus(); return; }
  try { await send(worker, 'offline-activate'); }
  catch { patch({ error: '启用新版失败，请稍后重试。' }); }
}
