import {moveoutMaterials} from './moveout-materials';
import type {ArchiveData} from './archive-schema';
import {phaseOf} from './rental-journey';
import { useEffect, useRef, useState } from 'react';
import { isSealedBackup, sealBackup, unlockBackup } from './core/sealed-backup';
import { CalendarReminder } from './CalendarReminder';
import { Dialog } from './Editor';
import type { House } from './model';
import { readHouseArchive, exportHouseBackup, importHouseBackup, inspectHouseBackup } from './archive-transfer';
import { defaultReportSections, exportEvidenceReport } from './evidence-report';
import './archive-transfer.css';

type Action = 'backup' | 'report' | 'restore';
type Preview = Awaited<ReturnType<typeof inspectHouseBackup>>;
const choices = [['backup', '完整备份'], ['report', '证据报告'], ['restore', '恢复备份']] as const;
const sections = [['moveoutMaterials', '列出退租材料目录及待补事项'], ['visits', '到访、检查项与现场记录（含交接留档）'], ['photos', '附现场照片'], ['photoOriginals', '附已保留的照片原文件（含原始元数据）'], ['contracts', '合同各版、引文、答复与核实依据'],
  ['contractOriginals', '附合同原文件（含未遮盖的身份及签名等信息）'], ['fullText', '附全部可读合同原文'], ['todos', '复看待办与沟通答复'], ['living', '居住体验原话、观察条件与复看结果'], ['risks', '分阶段避坑事实、所引合同原句及跟进历史'], ['ledger', '报价、实付、押金结算及凭据说明']] as const;
function downloadName(houseName: string, report: boolean) {
  const name = houseName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim().slice(0, 64) || '房屋';
  const date = new Date();
  const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  return name + '·' + day + (report ? '·证据报告.html' : '·完整备份.jujian');
}

export function ArchiveTransfer({ house, onClose, onRestored, initialAction, leavingMaterials }: {
  house?: House; initialAction?: Action; leavingMaterials?: boolean; onClose: () => void; onRestored: (houseId: string, status: 'restored' | 'existing') => void | Promise<void>;
}) {
  const [action, setAction] = useState<Action>(house ? initialAction ?? 'backup' : 'restore');
  const [selected, setSelected] = useState({ ...defaultReportSections, moveoutMaterials: leavingMaterials ?? (!!house && phaseOf(house)==='leaving'), risks: !!house?.riskBook, ledger: !!house?.rentalLedger });
  const [file, setFile] = useState<Blob>();
  const [locked, setLocked] = useState<File>();
  const [encrypt, setEncrypt] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [download, setDownload] = useState<{ url: string; name: string }>();
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => () => { if (download) URL.revokeObjectURL(download.url); }, [download]);

  const [materialSource, setMaterialSource] = useState<ArchiveData>();
  const [materialError, setMaterialError] = useState('');
  const showMaterials = action === 'report' && selected.moveoutMaterials;
  useEffect(() => {
    if (!house || !showMaterials) return;
    let active = true;
    setMaterialSource(undefined);
    setMaterialError('');
    readHouseArchive(house.id).then(data => { if (active) setMaterialSource(data); },
      () => { if (active) setMaterialError('材料目录暂时无法读取，请重新打开导出面板。'); });
    return () => { active = false; };
  }, [house?.id, showMaterials]);

  function resetFeedback() {
    setFeedback('');
    setError('');
    setDownload(undefined);
  }
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    resetFeedback();
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '文件处理失败，请重试。'); }
    finally { lock.current = false; setBusy(false); }
  }
  function exportFile() {
    if (!house) return;
    void run(async () => {
      const report = action === 'report';
      let blob = report ? await exportEvidenceReport(house.id, selected) : await exportHouseBackup(house.id);
      if (!report && encrypt) {
        if (password !== repeat) throw new Error('两次密码不同，请重新核对。');
        blob = await sealBackup(blob,password);
        setPassword(''); setRepeat('');
      }
      const url = URL.createObjectURL(blob);
      const name = downloadName(house.name, report);
      setDownload({ url, name });
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setFeedback(report ? '证据报告已生成。' : '完整备份已生成。');
    });
  }
  function chooseFile(next?: File) {
    if (!next) return;
    void run(async () => {
      setPreview(undefined);
      setPassword(''); setLocked(undefined); setFile(undefined);
      if (await isSealedBackup(next)) {setLocked(next); return;}
      setFile(next);
      setPreview(await inspectHouseBackup(next));
    });
  }
  async function restore() {
    if (!file || !preview) return;
    await run(async () => {
      const { status, houseId } = await importHouseBackup(file);
      setFeedback(status === 'existing' ? '这份备份已在本机保存。' : '整套房屋档案已恢复。');
      await onRestored(houseId, status);
    });
  }

  const isReport = action === 'report';
  return <Dialog title={house ? '导出与恢复' : '恢复房屋备份'} context={house?.name} busy={busy} onClose={onClose}>
    <div className="form-stack archive-transfer">
      {house && <div className="transfer-choices" role="group" aria-label="选择文件用途">
        {choices.map(([value, label]) => <button type="button" key={value} aria-pressed={action === value} disabled={busy}
          onClick={() => { resetFeedback(); setAction(value); setPassword(''); setRepeat(''); setPreview(undefined); setLocked(undefined);setFile(undefined); }}>{label}</button>)}
      </div>}
      {action === 'restore' ? <>
        <label className="field">选择 .jujian 备份文件
          <input type="file" accept=".jujian,application/json" disabled={busy} onChange={e => {
            const next = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            chooseFile(next);
          }}/>
        </label>
        <p className="muted">恢复会加入一套房屋。若本机资料已有修改或已删除该房，当前记录将保留。</p>
        {locked && !preview && <><label className="field">解锁密码<input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)}/></label>
          <button className="secondary-button" disabled={busy || !password} onClick={()=>void run(async()=>{
            const plain=await unlockBackup(locked,password);
            setPreview(await inspectHouseBackup(plain));setFile(plain);setPassword('');setLocked(undefined);
          })}>解锁并查看备份</button></>}
        {preview && <div className="transfer-preview">
          <strong>{preview.name}</strong><p>{preview.visits} 次到访 · {preview.findings} 条现场记录 · {preview.photos} 张照片 · {preview.contracts} 份合同</p>
        </div>}
        {preview && <button type="button" className="primary-button" disabled={busy} onClick={() => void restore()}>恢复这套房屋</button>}
      </> : <>
        {isReport ? <>
          <p>生成可离线打开、打印和转发的只读 HTML 文件。请选择接收人需要的证据。</p>
          {showMaterials && <section className="moveout-materials" aria-label="退租材料目录"><h3>退租材料目录</h3>
            {materialSource ? <dl>{moveoutMaterials(materialSource, selected).map(row=><div key={row.title}>
              <dt><strong>{row.title}</strong></dt><dd>{row.notes.join(' ')}</dd></div>)}</dl> :
              <p role="status">{materialError || '正在读取本房材料…'}</p>}
          </section>}
          <fieldset className="transfer-sections" disabled={busy}><legend>报告内容</legend>
            {sections.map(([key, label]) => {
              if ((key === 'risks' && !house?.riskBook) || (key === 'ledger' && !house?.rentalLedger)) return null;
              const nested = key === 'photos' || key === 'photoOriginals' || key === 'contractOriginals' || key === 'fullText';
              const enabled = key === 'photoOriginals' ? selected.visits && selected.photos : key === 'photos' ? selected.visits : (key === 'fullText' || key === 'contractOriginals') ? selected.contracts : true;
              return <label key={key} className={nested ? 'transfer-child' : undefined}>
                <input type="checkbox" checked={enabled && selected[key]} disabled={!enabled} onChange={e => {
                  setSelected({ ...selected, [key]: e.currentTarget.checked }); resetFeedback();
                }}/>{label}
              </label>;
            })}
          </fieldset>

        </> : <p>将这套房的已保存记录、照片、合同原件及核实历史存成 .jujian 文件，之后可在本机或另一台设备恢复。未提交的草稿保留在原设备。</p>}
        {!isReport && <><label><input type="checkbox" checked={encrypt} onChange={e=>{setEncrypt(e.target.checked);setPassword('');setRepeat('');resetFeedback();}}/> 用密码加密备份</label>
          {encrypt && <><label className="field">设置备份密码<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
          <label className="field">重复备份密码<input type="password" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)}/></label></>}</>}
        <p className="muted">{isReport ? '文件含所选原话、姓名及附件，生成后可自行分享。' : encrypt ? '解锁需要此密码，居间无法找回密码。' : '备份为未加密文件，包含私人资料，请保存到可信位置。'}</p>
        <button type="button" className="primary-button" disabled={busy || (isReport && !selected.visits && !selected.contracts && !selected.todos && !selected.risks && !selected.ledger && !selected.living)}
          onClick={exportFile}>{isReport ? '导出证据报告' : '下载完整备份'}</button>
      </>}
      {(feedback || busy) && <p role="status">{busy ? '正在处理文件…' : feedback} {download && <a href={download.url} download={download.name}>再次下载</a>}</p>}
      {house && action === 'backup' && <CalendarReminder house={house}/>}
      {error && <p className="error-message" role="alert">{error}</p>}
    </div>
  </Dialog>;
}
