import { useEffect, useState } from 'react';
import { Dialog, newId } from './Editor';
import { roomFit, validRoomInput, type MeasuredPiece, type MeasuredRoom, type RoomInput } from './core/measured-room';
import { loadRoomLayoutHouse, saveMeasuredRoom } from './store';

const cm = (mm: number) => (mm / 10).toLocaleString('zh-CN', { maximumFractionDigits: 1 });

function LengthField({ label, mm, set, offset = false }: { label: string; mm: number; set: (mm: number) => void; offset?: boolean }) {
  return <label className="field">{label}（厘米）<input type="number" inputMode="decimal" required step="0.1" min={offset ? 0 : 0.1} max={100000}
    value={Number.isFinite(mm) && (mm !== 0 || offset) ? mm / 10 : ''} onChange={e => {
      const value = e.target.valueAsNumber;
      set(Number.isFinite(value) ? Number((value * 10).toFixed(6)) : NaN);
    }}/></label>;
}

function FitResult({ room }: { room: RoomInput }) {
  const placed = roomFit(room);
  if (!placed.length) return <p>已量得 {cm(room.widthMm)} × {cm(room.depthMm)} 厘米。添加家具后可核对摆放位置。</p>;
  const wide = Math.max(room.widthMm, ...placed.map(p => p.right));
  const deep = Math.max(room.depthMm, ...placed.map(p => p.bottom));
  return <section className="measured-fit" aria-label="实测摆放结果">
    <svg className="measured-plan" viewBox={[-wide * 0.03, -deep * 0.03, wide * 1.06, deep * 1.06].join(' ')}
      role="img" aria-label={room.name + '的实测平面图，宽 ' + cm(room.widthMm) + ' 厘米，深 ' + cm(room.depthMm) + ' 厘米'}>
      <rect className="measured-shell" width={room.widthMm} height={room.depthMm}/>
      {placed.map(({piece, width, depth, fits}, i) => <g key={piece.id}>
        <rect className={piece.kind === '预留区' ? 'measured-clearance' : fits ? 'measured-furniture' : 'measured-clash'}
          x={piece.leftMm} y={piece.topMm} width={width} height={depth}/>
        <text x={piece.leftMm + width / 2} y={piece.topMm + depth / 2} textAnchor="middle" dominantBaseline="central"
          fontSize={Math.min(wide / 22, width / 2, depth * 0.6)}>{i + 1}</text>
      </g>)}
    </svg>
    <ol>{placed.map(({piece, rightGap, bottomGap, overlaps, fits}) => <li key={piece.id}>
      <strong>{piece.name}</strong> · {fits ? (piece.kind === '预留区' ? '已预留' : '此位置可放下') : '位置有冲突'}
      {overlaps.length > 0 && '，与' + overlaps.map(p => p.name).join('、') + '重叠'}
      {rightGap < 0 && '，超出右侧 ' + cm(-rightGap) + ' 厘米'}{bottomGap < 0 && '，超出下方 ' + cm(-bottomGap) + ' 厘米'}
      {fits && piece.kind === '家具' && '，距右墙 ' + cm(rightGap) + ' 厘米、距下方墙面 ' + cm(bottomGap) + ' 厘米'}
    </li>)}</ol>
  </section>;
}

function roomFormValue(saved: MeasuredRoom): RoomInput {
  const { revision, ...room } = saved;
  return room;
}
function MeasureForm({ houseId, houseName, initial, onClose, onSaved }: {
  houseId: string; houseName: string; initial?: MeasuredRoom; onClose: () => void; onSaved: (room: MeasuredRoom) => void;
}) {
  const [room, setRoom] = useState<RoomInput>(() => initial ? roomFormValue(initial) : { id: newId(), name: '', widthMm: 0, depthMm: 0, pieces: [] });
  const [revision, setRevision] = useState(initial?.revision ?? 0);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  function changePiece(id: string, patch: Partial<MeasuredPiece>) {
    setRoom(r => ({ ...r, pieces: r.pieces.map(p => p.id === id ? { ...p, ...patch } : p) }));
  }
  function add(kind: MeasuredPiece['kind']) {
    setRoom(r => ({ ...r, pieces: [...r.pieces, { id: newId(), name: '', kind, widthMm: 0, depthMm: 0, leftMm: 0, topMm: 0, rotated: false }] }));
  }
  return <Dialog title={initial ? '编辑实测房间' : '新增实测房间'} context={houseName} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={async e => {
      e.preventDefault();
      if (busy || conflict) return;
      setBusy(true); setError('');
      try { const saved = await saveMeasuredRoom(houseId, room, revision); onSaved(saved); }
      catch (cause) {
        setError(cause instanceof Error ? cause.message : '保存失败，请重试。');
        setConflict(cause instanceof Error && cause.name === 'ConflictError');
      } finally { setBusy(false); }
    }}>
      <label className="field">房间或墙段名称<input required maxLength={60} data-initial-focus value={room.name}
        placeholder="如次卧窗边" onChange={e => setRoom({ ...room, name: e.target.value })}/></label>
      <div className="measured-fields"><LengthField label="可用净宽" mm={room.widthMm} set={widthMm => setRoom({ ...room, widthMm })}/>
        <LengthField label="可用净深" mm={room.depthMm} set={depthMm => setRoom({ ...room, depthMm })}/></div>
      <p>按矩形测量，位置从房间左上角量到物件左上角。门扇开启、柜门或过道所需空间可量成预留区。</p>
      {room.pieces.map((p, i) => <fieldset className="measured-piece" key={p.id}><legend>{p.kind} {i + 1}</legend>
        <label className="field">名称<input required maxLength={60} value={p.name} placeholder={p.kind === '家具' ? '如书桌' : '如开门范围'}
          onChange={e => changePiece(p.id, { name: e.target.value })}/></label>
        <div className="measured-fields">
          <LengthField label="宽度" mm={p.widthMm} set={widthMm => changePiece(p.id, { widthMm })}/>
          <LengthField label="深度" mm={p.depthMm} set={depthMm => changePiece(p.id, { depthMm })}/>
          <LengthField offset label="距左墙" mm={p.leftMm} set={leftMm => changePiece(p.id, { leftMm })}/>
          <LengthField offset label="距上方墙面" mm={p.topMm} set={topMm => changePiece(p.id, { topMm })}/>
        </div>
        <div className="inline-actions"><label><input type="checkbox" checked={p.rotated} onChange={e => changePiece(p.id, { rotated: e.target.checked })}/> 旋转 90°</label>
          <button type="button" className="text-button" onClick={() => setRoom({ ...room, pieces: room.pieces.filter(item => item.id !== p.id) })}>移除此项</button></div>
      </fieldset>)}
      <div className="inline-actions"><button className="secondary-button" type="button" disabled={room.pieces.length >= 80} onClick={() => add('家具')}>添加家具</button>
        <button className="secondary-button" type="button" disabled={room.pieces.length >= 80} onClick={() => add('预留区')}>添加预留区</button></div>
      {validRoomInput(room) ? <FitResult room={room}/> : <p className="muted">填齐名称、长宽及摆放位置后可查看实测结果。</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {conflict && <button className="text-button" type="button" onClick={async () => {
        try {
          const latest = (await loadRoomLayoutHouse(houseId)).measuredRooms?.find(r => r.id === room.id);
          if (!latest) throw new Error();
          setRoom(roomFormValue(latest)); setRevision(latest.revision); setConflict(false); setError('');
        } catch { setError('无法读取最新房间，请重新打开档案。'); }
      }}>载入已保存的实测尺寸</button>}
      <button className="primary-button" disabled={busy || conflict}>保存实测尺寸</button>
    </form>
  </Dialog>;
}

export function MeasuredWorkspace({ houseId, houseName }: { houseId: string; houseName: string }) {
  const [rooms, setRooms] = useState<MeasuredRoom[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<string>();
  useEffect(() => {
    let active = true;
    loadRoomLayoutHouse(houseId).then(h => { if (active) { setRooms(h.measuredRooms ?? []); setError(false); } }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [houseId, attempt]);
  return <section className="measured-workspace"><div className="section-head"><h2>我的实测房间</h2>
    {rooms && <button className="secondary-button" onClick={() => setEditing('')}>新增实测房间</button>}</div>
    <p>用本房实量的净尺寸核对家具占地，可预留开门和通行位置。示意户型的 2D / 3D 方案单独保存。</p>
    {error ? <p role="alert">读取实测房间失败。<button className="text-button" onClick={() => setAttempt(a => a + 1)}>重新读取</button></p> :
      !rooms ? <p role="status">正在读取实测房间…</p> : !rooms.length && <p className="muted">还没有实测房间。先量一段可用墙面及进深，就可以试放第一件家具。</p>}
    {rooms?.map(r => <section className="measured-record" key={r.id}><div className="section-head"><h3>{r.name}</h3>
      <button type="button" className="text-button" onClick={() => setEditing(r.id)}>编辑实测房间</button></div>
      <p>净宽 {cm(r.widthMm)} 厘米 × 净深 {cm(r.depthMm)} 厘米</p><FitResult room={r}/></section>)}
    {editing !== undefined && <MeasureForm houseId={houseId} houseName={houseName} initial={rooms?.find(r => r.id === editing)}
      onClose={() => setEditing(undefined)} onSaved={row => {
        setRooms(rows => rows?.some(r => r.id === row.id) ? rows.map(r => r.id === row.id ? row : r) : [...(rows ?? []), row]);
        setEditing(undefined);
      }}/>}
  </section>;
}
