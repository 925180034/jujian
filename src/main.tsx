import { createRoot } from 'react-dom/client';
import '../design-systems/jujian/tokens.css';
import './style.css';
import App from './App';
import { OfflineTools, OfflineUpdateNotice } from './OfflineTools';
import { registerOffline } from './offline-client';
import { isDemo } from './storage-context';

const root = createRoot(document.getElementById('root')!);

async function start() {
  if (isDemo) {
    root.render(<p className="container" role="status">正在打开模拟房屋档案…</p>);
    try {
      const { prepareDemo } = await import('./demo-seed');
      await prepareDemo();
    } catch {
      root.render(<main className="container"><p role="alert">模拟档案打开失败。请检查浏览器是否允许本机存储。</p>
        <button className="secondary-button" onClick={() => void start()}>重试</button></main>);
      return;
    }
  }
  root.render(<>
    {isDemo && <aside className="demo-notice">模拟房屋档案 · 修改保存在此演示中 <a href="./">打开我的档案</a></aside>}
    <OfflineUpdateNotice/>
    <App />
    <OfflineTools/>
  </>);
}
void start();

void registerOffline();
