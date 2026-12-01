import { useEffect, useRef, useState } from 'react';
import { Dialog, Icon } from './Editor';
import type { House, LayoutScheme, RoomLayout } from './model';
import { loadRoomLayoutHouse, saveRoomLayout } from './store';
import { MeasuredWorkspace } from './MeasuredWorkspace';
import editorMarkup from '../design-systems/jujian/reference/workspace/editor.html?raw';
import furnitureScript from '../design-systems/jujian/assets/furniture/studies.js?raw';
import editorScript from '../design-systems/jujian/assets/ui/workspace.js?raw';
import tokens from '../design-systems/jujian/tokens.css?inline';
import editorStyles from '../design-systems/jujian/assets/ui/workspace.css?inline';
import './space-workspace.css';

type RoomLayoutStorage = Pick<House, 'roomLayouts' | 'lastRoomLayout'> & {
  read(scheme: LayoutScheme): Promise<RoomLayout | null>;
  save(scheme: LayoutScheme, record: RoomLayout, expectedTime: number | null): Promise<void>;
};

interface EditorWindow extends Window {
  roomLayoutStorage: RoomLayoutStorage;
  refreshRoomLayouts?: (layouts: House['roomLayouts']) => void;
  roomLayoutFeedback?: {
    confirmRestore(message: string): Promise<boolean>;
    notify(message: string): void;
  };
}

function createEditorDocument(houseName: string) {
  const doc = new DOMParser().parseFromString(editorMarkup, 'text/html');
  // The reference page bootstraps itself from disk. This frame gets its scripts,
  // styles and per-house storage from the app bundle, including while offline.
  doc.querySelectorAll('script').forEach(script => script.remove());
  doc.title = '空间布置 · ' + houseName;
  doc.querySelector('.crumb b')!.textContent = houseName;
  doc.body.classList.add('house-layout');
  const style = doc.createElement('style');
  style.textContent = tokens + '\n' + editorStyles;
  doc.head.append(style);
  return '<!doctype html>' + doc.documentElement.outerHTML;
}

function HouseCanvas({ house }: { house: House }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  const [documentText] = useState(() => createEditorDocument(house.name));
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [restore, setRestore] = useState<{ message: string; answer: (yes: boolean) => void }>();
  const [notice, setNotice] = useState('');

  useEffect(() => () => {
    observer.current?.disconnect();
    window.clearTimeout(noticeTimer.current);
  }, []);
  useEffect(() => {
    const editor = frame.current?.contentWindow as EditorWindow | null;
    editor?.refreshRoomLayouts?.(house.roomLayouts);
  }, [house.roomLayouts]);

  async function open(element: HTMLIFrameElement) {
    const doc = element.contentDocument;
    const editor = element.contentWindow as EditorWindow | null;
    const shell = doc?.querySelector<HTMLElement>('.shell');
    if (!doc || !editor || !shell) return;
    try {
      const current = await loadRoomLayoutHouse(house.id);
      if (frame.current !== element || element.contentDocument !== doc) return;
      editor.roomLayoutStorage = {
        roomLayouts: current.roomLayouts, lastRoomLayout: current.lastRoomLayout,
        async read(scheme) { return (await loadRoomLayoutHouse(current.id)).roomLayouts?.[scheme] ?? null; },
        save(scheme, record, expected) { return saveRoomLayout(current.id, scheme, record, expected); },
      };
      // The editor fills the document height. Keep dialogs and toast feedback in
      // the phone's visible viewport above the app navigation.
      editor.roomLayoutFeedback = {
        confirmRestore: message => new Promise(answer => setRestore({ message, answer })),
        notify(message) {
          window.clearTimeout(noticeTimer.current);
          setNotice(message);
          noticeTimer.current = window.setTimeout(() => setNotice(''), 3200);
        },
      };
      for (const source of [furnitureScript, editorScript]) {
        const script = doc.createElement('script');
        script.textContent = source;
        doc.body.append(script);
      }
      if (!editor.refreshRoomLayouts) throw new Error('空间画布加载失败');
      const fit = () => { element.style.height = Math.ceil(shell.getBoundingClientRect().height) + 'px'; };
      observer.current?.disconnect();
      observer.current = new ResizeObserver(fit);
      observer.current.observe(shell);
      fit();
      setState('ready');
    } catch {
      if (frame.current === element) setState('error');
    }
  }

  function finishRestore(accepted: boolean) {
    restore?.answer(accepted);
    setRestore(undefined);
  }

  return <>
    {state === 'loading' && <p className="muted" role="status">正在打开空间画布…</p>}
    {state === 'error' && <div className="action-error" role="alert">无法打开这套房的空间布置。
      <button className="text-button" onClick={() => { setState('loading'); setAttempt(n => n + 1); }}>重试</button>
    </div>}
    <iframe key={attempt} ref={frame} className="house-workspace-frame" title="空间布置工作台"
      aria-busy={state === 'loading'} hidden={state === 'error'} srcDoc={documentText}
      onLoad={event => void open(event.currentTarget)} />
    <p role="status" className={notice ? 'toast visible' : 'toast'}>{notice}</p>
    {restore && <Dialog title="恢复本机存档？" context={house.name} onClose={() => finishRestore(false)}>
      <p>{restore.message}</p>
      <div className="form-actions">
        <button className="secondary-button" data-initial-focus onClick={() => finishRestore(false)}>取消</button>
        <button className="primary-button" onClick={() => finishRestore(true)}>恢复此方案</button>
      </div>
    </Dialog>}
  </>;
}

export function SpaceWorkspace({ house, onArchive }: { house: House; onArchive: () => void }) {
  const [measured, setMeasured] = useState(false);
  return <div className="house-workspace">
    <button className="text-button" onClick={onArchive}><Icon name="back"/>返回房屋档案</button>
    <div className="workspace-modes" role="group" aria-label="空间工作台模式">
      <button className="secondary-button" aria-pressed={!measured} onClick={() => setMeasured(false)}>示意户型布置</button>
      <button className="secondary-button" aria-pressed={measured} onClick={() => setMeasured(true)}>实测尺寸核对</button>
    </div>
    <div hidden={measured}><HouseCanvas key={house.id} house={house}/></div>
    {measured && <MeasuredWorkspace key={house.id} houseId={house.id} houseName={house.name}/>}
  </div>;
}
