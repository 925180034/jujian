import { useEffect, useState } from 'react';
import type { House } from './model';
import { ensureOfflineResource } from './offline-client';
import type { SpaceWorkspace } from './SpaceWorkspace';

export function OfflineSpaceWorkspace({ house, onArchive }: { house: House; onArchive(): void }) {
  const [Workspace, setWorkspace] = useState<typeof SpaceWorkspace>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await ensureOfflineResource('space');
        const module = await import('./SpaceWorkspace');
        if (active) setWorkspace(() => module.SpaceWorkspace);
      } catch (cause) {
        if (active) setError(cause instanceof Error && cause.message.startsWith('空间布置')
          ? cause.message : '空间布置暂时无法打开。请联网后重试，已保存的方案仍在本机。');
      }
    })();
    return () => { active = false; };
  }, [attempt]);
  if (Workspace) return <Workspace house={house} onArchive={onArchive}/>;
  return <section className="check-detail">
    <button className="text-button" onClick={onArchive}>返回房屋档案</button>
    {error ? <><p role="alert">{error}</p><button className="secondary-button" onClick={() => { setError(''); setAttempt(n => n + 1); }}>重试打开空间布置</button></>
      : <p role="status">正在打开空间布置…</p>}
  </section>;
}
