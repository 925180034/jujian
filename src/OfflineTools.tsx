import { useEffect, useState, useSyncExternalStore } from 'react';
import { activateUpdate, ensureOfflineResource, getOfflineState, resourceLabels, retryOfflineShell, subscribeOffline, type ResourceGroup } from './offline-client';
import { isDemo } from './storage-context';
import './offline.css';

const useOffline = () => useSyncExternalStore(subscribeOffline, getOfflineState);
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let installPrompt: InstallEvent | undefined;
window.addEventListener('beforeinstallprompt', event => {
  if (!isDemo) { event.preventDefault(); installPrompt = event as InstallEvent; }
});

function InstallControl() {
  const standalone = () => matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  const [installed, setInstalled] = useState(standalone);
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const done = () => { installPrompt = undefined; setInstalled(true); };
    window.addEventListener('appinstalled', done);
    return () => window.removeEventListener('appinstalled', done);
  }, []);
  if (installed) return <p>居间已添加到主屏幕。</p>;
  const agent = navigator.userAgent;
  const instruction = /MicroMessenger/i.test(agent) ? '从微信右上角菜单选择在浏览器中打开，再添加到主屏幕。'
    : /iPhone|iPad|iPod/i.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      ? '用 Safari 打开，点分享菜单，再选「添加到主屏幕」。'
      : '打开浏览器菜单，选择「安装应用」或「添加到主屏幕」。如果没有此项，可收藏本页。';
  async function install() {
    setShowHelp(true);
    const prompt = installPrompt;
    if (!prompt) return;
    installPrompt = undefined;
    try { await prompt.prompt(); await prompt.userChoice; }
    catch { /* Browser menus remain available when it declines the prompt. */ }
  }
  return <div><button className="text-button" onClick={() => void install()}>添加到主屏幕</button>
    {showHelp && <p role="status">{instruction}</p>}</div>;
}

export function OfflineResourceHint({ group }: { group: ResourceGroup }) {
  const { shell, groups, online } = useOffline();
  const state = groups[group];
  const label = resourceLabels[group];
  if (!state) {
    if (shell === 'unavailable') return <p className="muted">此浏览器可在联网时打开{label}。</p>;
    return null;
  }
  return <div className="offline-resource">
    <span role="status">{state === 'ready' ? label + ' 已可离线使用。' : state === 'loading' ? '正在准备 ' + label + '…'
      : !online ? '当前离线，联网后可准备。' : state === 'error' ? label + ' 离线资源准备失败。请检查网络和本机可用空间后重试。'
      : label + ' 尚未准备离线资源。'}</span>
    {(state === 'pending' || state === 'error') && <button type="button" className="text-button" disabled={!online}
      onClick={() => void ensureOfflineResource(group).catch(() => {})}>{state === 'error' ? '重试准备 ' : '准备 '}{label} 离线资源</button>}
  </div>;
}

function UpdateAction() {
  const { update, error } = useOffline();
  if (update === 'none') return null;
  return <div className="offline-update">
    {update === 'waiting' ? <>
      <span>新版已准备好。启用后，当前页面可以继续编辑。</span>
      <button className="text-button" onClick={() => void activateUpdate()}>启用新版</button>
    </> : <>
      <span>新版已启用。当前页可继续保存编辑。</span>
      <a href={isDemo ? './demo.html' : './'} target="_blank" rel="noopener">在新标签打开新版</a>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function OfflineUpdateNotice() {
  const { update } = useOffline();
  const [deferred, setDeferred] = useState(false);
  if (update === 'none' || deferred) return null;
  return <aside className="offline-notice" aria-label="版本更新"><UpdateAction/>
    <button className="text-button" onClick={() => setDeferred(true)}>稍后处理</button>
  </aside>;
}

export function OfflineTools() {
  const { shell, groups } = useOffline();
  return <footer className="offline-footer">
    <details><summary>{isDemo ? '离线资源' : '离线与安装'}</summary>
      <div className="offline-panel">
        <p role="status">{shell === 'ready' ? '看房记录和手动合同核对已可离线打开。'
          : shell === 'loading' ? '正在准备看房记录和手动合同核对的离线资源…' : '离线启动尚未就绪，联网时可继续使用。'}</p>
        {shell === 'unavailable' && import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator &&
          <button className="text-button" onClick={retryOfflineShell}>重新准备离线启动</button>}
        {(Object.keys(groups) as ResourceGroup[]).map(group => <OfflineResourceHint key={group} group={group}/>)}
        <UpdateAction/>
        {!isDemo && <InstallControl/>}
      </div>
    </details>
  </footer>;
}
