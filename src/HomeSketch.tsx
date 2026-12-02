import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { SavedPhoto } from './Editor';
import { newId } from './drafts';
import { dimensionLabels, periodLabels, sourceLabels } from './core/living-experience';
import { isHomeSketch, markerLabels, nextRoom, sketchGrid, type HomeSketchData, type SketchMarker, type SketchRoom } from './core/home-sketch';
import { readSketchEvidence, saveHomeSketch } from './platform/home-sketch-store';
import type { House } from './model';
import './home-sketch.css';

type Evidence = Awaited<ReturnType<typeof readSketchEvidence>>;
type Draft = Pick<HomeSketchData,'rooms'|'markers'>;
const empty: Draft = {rooms:[],markers:[]};
const cell = 40;
const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(max,n));

function SketchMap({draft,roomId,markerId,select,moveRoom,moveMarker,disabled}:{draft:Draft;roomId:string;markerId:string;
  select:(roomId:string,markerId?:string)=>void;moveRoom:(id:string,x:number,y:number)=>void;moveMarker:(id:string,x:number,y:number)=>void;disabled:boolean}) {
  const gridId=useId();
  const svg=useRef<SVGSVGElement>(null);
  const drag=useRef<{pointer:number;room:SketchRoom;marker?:SketchMarker;matrix:DOMMatrix;start:DOMPoint}|null>(null);
  const w=Math.max(8,...draft.rooms.map(r=>r.x+r.width+1)),h=Math.max(5,...draft.rooms.map(r=>r.y+r.depth+1));
  const [extent,setExtent]=useState<{w:number;h:number}>();
  function begin(e:PointerEvent,room:SketchRoom,marker?:SketchMarker) {
    if (disabled || !svg.current || e.button!==0 || drag.current) return;
    const matrix=svg.current.getScreenCTM()?.inverse();
    if (!matrix) return;
    e.stopPropagation();
    drag.current={pointer:e.pointerId,room,marker,matrix,start:new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix)};
    select(room.id,marker?.id); setExtent({w,h});
    svg.current.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent) {
    const d=drag.current;
    if (!d || d.pointer!==e.pointerId) return;
    const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(d.matrix);
    const dx=(point.x-d.start.x)/cell, dy=(point.y-d.start.y)/cell;
    if (d.marker) moveMarker(d.marker.id,clamp(Math.round(d.marker.x+100*dx/d.room.width),0,100),clamp(Math.round(d.marker.y+100*dy/d.room.depth),0,100));
    else moveRoom(d.room.id,clamp(d.room.x+Math.round(dx),0,sketchGrid-d.room.width),clamp(d.room.y+Math.round(dy),0,sketchGrid-d.room.depth));
  }
  function end(e:PointerEvent) {
    if (drag.current?.pointer===e.pointerId) {drag.current=null;setExtent(undefined);}
  }
  return <svg className="sketch-map" ref={svg} viewBox={[-20,-20,(extent?.w ?? w)*cell+20,(extent?.h ?? h)*cell+20].join(' ')}
    role="img" aria-label={'房屋简图，'+draft.rooms.length+' 个房间，'+draft.markers.length+' 个标记。下方可选择房间和标记。'}
    onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
    <defs><pattern id={gridId} width={cell} height={cell} patternUnits="userSpaceOnUse"><path d={'M '+cell+' 0 H 0 V '+cell} fill="none" stroke="var(--border)" strokeWidth="1"/></pattern></defs>
    <rect x="-20" y="-20" width="120%" height="120%" fill={'url(#'+gridId+')'}/>
    {draft.rooms.map(r=><g key={r.id} onPointerDown={e=>begin(e,r)} className={'sketch-room '+(r.id===roomId?'active':'')}>
      <rect x={r.x*cell} y={r.y*cell} width={r.width*cell} height={r.depth*cell}/>
      <text x={(r.x+r.width/2)*cell} y={(r.y+r.depth/2)*cell} textAnchor="middle" dominantBaseline="central">{r.name.slice(0,Math.max(1,Math.floor(r.width*2.6)))}</text>
    </g>)}
    {draft.markers.map(m=>{
      const r=draft.rooms.find(r=>r.id===m.roomId);
      if (!r) return null;
      return <g key={m.id} transform={'translate('+((r.x+r.width*m.x/100)*cell)+' '+((r.y+r.depth*m.y/100)*cell)+')'}
        className={'sketch-pin '+m.kind+(m.id===markerId?' active':'')} onPointerDown={e=>begin(e,r,m)}>
        <title>{r.name} · {markerLabels[m.kind]} · {m.label}</title><circle r="13"/>
        <text textAnchor="middle" dominantBaseline="central">{m.kind==='defect'?'!':m.kind==='door'?'门':'窗'}</text>
      </g>;
    })}
  </svg>;
}

function NumberField({label,value,min=0,max,set}:{label:string;value:number;min?:number;max:number;set:(value:number)=>void}) {
  // Keep an empty edit buffer while the user replaces a value on a phone keyboard.
  const [raw,setRaw]=useState(String(value));
  useEffect(()=>setRaw(String(value)),[value]);
  return <label className="field">{label}<input type="number" inputMode="numeric" min={min} max={max} value={raw}
    onFocus={e=>e.target.select()} onChange={e=>{
      setRaw(e.target.value); const n=e.target.valueAsNumber;
      if (Number.isInteger(n) && n>=min && n<=max) set(n);
    }} onBlur={()=>setRaw(String(value))}/></label>;
}

function SketchEditor({house,onChanged}:{house:House;onChanged:()=>Promise<void>}) {
  const [evidence,setEvidence]=useState<Evidence>();
  const [draft,setDraft]=useState<Draft>(house.spatialSketch ?? empty);
  const [revision,setRevision]=useState(house.spatialSketch?.revision ?? 0);
  const [roomId,setRoomId]=useState(house.spatialSketch?.rooms[0]?.id ?? '');
  const [markerId,setMarkerId]=useState('');
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [conflict,setConflict]=useState(false);
  const [removeRoom,setRemoveRoom]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const lock=useRef(false);
  useEffect(()=>{
    let live=true;
    readSketchEvidence(house.id).then(value=>{
      if (!live) return;
      setEvidence(value);const saved=value.house.spatialSketch;
      setDraft(saved ?? empty);setRevision(saved?.revision ?? 0);setRoomId(saved?.rooms[0]?.id ?? '');setMarkerId('');
      setDirty(false);setConflict(false);setError('');setRemoveRoom(false);setMessage('');
    },()=>{if(live) setError('无法读取本房简图与观察，请重试。');});
    return ()=>{live=false;};
  },[house.id,attempt]);
  const room=draft.rooms.find(r=>r.id===roomId);
  const markers=draft.markers.filter(m=>m.roomId===roomId);
  const marker=markers.find(m=>m.id===markerId);
  const observations=evidence?.house.livingExperience?.observations ?? [];
  const linkedObservation=marker?.ref?.kind==='living' && observations.find(o=>o.id===marker.ref!.id);
  const linkedFinding=marker?.ref?.kind==='finding' && evidence?.findings.find(f=>f.id===marker.ref!.id);
  function change(updater:(old:Draft)=>Draft) {setDraft(updater);setDirty(true);setMessage('');}
  function select(id:string,mark='') {setRoomId(id);setMarkerId(mark);setRemoveRoom(false);}
  function editRoom(id:string,edit:Partial<SketchRoom>) {change(old=>({...old,rooms:old.rooms.map(r=>r.id===id?{...r,...edit}:r)}));}
  function editMarker(id:string,edit:Partial<SketchMarker>) {change(old=>({...old,markers:old.markers.map(m=>m.id===id?{...m,...edit}:m)}));}
  function addRoom() {
    const r=nextRoom(draft.rooms,newId());
    change(old=>({...old,rooms:[...old.rooms,r]})); select(r.id);
  }
  function addMarker(kind:SketchMarker['kind']) {
    if (!room) return;
    const m:SketchMarker={id:newId(),roomId:room.id,kind,label:markerLabels[kind],x:50,y:kind==='door'?100:kind==='window'?0:50};
    change(old=>({...old,markers:[...old.markers,m]}));select(room.id,m.id);
  }
  async function save() {
    if (lock.current || !dirty) return;
    lock.current=true;setBusy(true);setError('');
    const next:HomeSketchData={rooms:draft.rooms,markers:draft.markers,revision:revision+1};
    try {
      await saveHomeSketch(house.id,next,revision);
      await onChanged();
      setRevision(next.revision);setDirty(false);setMessage('简图已保存在「'+house.name+'」。');
    } catch(cause) {
      setError(cause instanceof Error?cause.message:'保存失败，可保留当前编辑重试。');setConflict(cause instanceof Error && cause.name==='ConflictError');
    } finally {lock.current=false;setBusy(false);}
  }
  const reload=<button className="text-button" type="button" onClick={()=>{setEvidence(undefined);setAttempt(n=>n+1);}}>载入已保存的简图</button>;
  return <div className="sketch-editor">
    <p className="muted">用方格表示房间的相对宽深。每格是一个示意单位，家具适配请使用实测净尺寸。拖动房间或标记，也可在图下填写位置。</p>
    {!evidence ? <>{error?<p role="alert">{error} {reload}</p>:<p role="status">正在读取本房记录…</p>}</> : <>
      {draft.rooms.length>0 && <SketchMap draft={draft} roomId={roomId} markerId={markerId} disabled={busy} select={select}
        moveRoom={(id,x,y)=>editRoom(id,{x,y})} moveMarker={(id,x,y)=>editMarker(id,{x,y})}/>}
      <fieldset className="sketch-controls" disabled={busy}>
        <div className="sketch-toolbar">
          {draft.rooms.length>0 && <label className="field">当前房间<select value={roomId} onChange={e=>select(e.target.value)}>
            {draft.rooms.map(r=><option key={r.id} value={r.id}>{r.name || '未命名房间'}</option>)}</select></label>}
          <button type="button" className="secondary-button" disabled={draft.rooms.length>=64} onClick={addRoom}>{draft.rooms.length?'添加房间':'添加第一个房间'}</button>
        </div>
        {room && <><div className="sketch-room-fields" key={room.id}>
          <label className="field">房间名称<input maxLength={60} value={room.name} onChange={e=>editRoom(room.id,{name:e.target.value})}/></label>
          <div className="sketch-numbers"><NumberField label="距左边（格）" value={room.x} max={sketchGrid-room.width} set={x=>editRoom(room.id,{x})}/>
            <NumberField label="距上边（格）" value={room.y} max={sketchGrid-room.depth} set={y=>editRoom(room.id,{y})}/>
            <NumberField label="宽度（格）" min={1} value={room.width} max={sketchGrid-room.x} set={width=>editRoom(room.id,{width})}/>
            <NumberField label="进深（格）" min={1} value={room.depth} max={sketchGrid-room.y} set={depth=>editRoom(room.id,{depth})}/></div>
        </div>
        <div className="sketch-annotation"><h3>{room.name || '当前房间'}的标记</h3>
          <div className="sketch-toolbar">{(Object.entries(markerLabels) as [SketchMarker['kind'],string][]).map(([kind,label])=>
            <button type="button" key={kind} className="secondary-button" disabled={draft.markers.length>=500} onClick={()=>addMarker(kind)}>添加{label}</button>)}</div>
          {markers.length>0 && <label className="field">查看或编辑标记<select value={markerId} onChange={e=>setMarkerId(e.target.value)}><option value="">请选择标记</option>
            {markers.map((m,i)=><option key={m.id} value={m.id}>{markerLabels[m.kind]} {i+1} · {m.label}</option>)}</select></label>}
          {marker && <div className="sketch-marker-fields" key={marker.id}>
            <label className="field">标记说明<input value={marker.label} maxLength={160} onChange={e=>editMarker(marker.id,{label:e.target.value})}/></label>
            <div className="sketch-pair"><NumberField label="距左墙（%）" value={marker.x} max={100} set={x=>editMarker(marker.id,{x})}/>
              <NumberField label="距上墙（%）" value={marker.y} max={100} set={y=>editMarker(marker.id,{y})}/></div>
            <label className="field">关联本房记录<select value={marker.ref ? marker.ref.kind+'/'+marker.ref.id : ''} onChange={e=>{
              const ref=e.target.value;const offset=ref.indexOf('/');
              editMarker(marker.id,{ref:!ref?undefined:{kind:ref.startsWith('living/')?'living':'finding',id:ref.slice(offset+1)}});
            }}><option value="">暂不关联</option>
              {observations.length>0 && <optgroup label="生活观察">{observations.map(o=><option key={o.id} value={'living/'+o.id}>{o.room} · {dimensionLabels[o.dimension]} · {o.note}</option>)}</optgroup>}
              {evidence.findings.length>0 && <optgroup label="现场记录">{evidence.findings.map(f=><option key={f.id} value={'finding/'+f.id}>{f.kind} · {f.body}</option>)}</optgroup>}
            </select></label>
            {linkedObservation && <div className="sketch-source"><strong>{linkedObservation.room} · {dimensionLabels[linkedObservation.dimension]}</strong>
              <p>{periodLabels[linkedObservation.period]} · {sourceLabels[linkedObservation.source]} · {linkedObservation.observedAt}</p><p>{linkedObservation.note}</p></div>}
            {linkedFinding && <div className="sketch-source"><strong>{linkedFinding.kind} · {new Date(linkedFinding.createdAt).toLocaleDateString('zh-CN')}</strong>
              <p>{linkedFinding.body}</p>{linkedFinding.photo && <SavedPhoto blob={linkedFinding.photo} alt="本房标记关联的现场照片" original={linkedFinding.photoOriginal}/>}</div>}
            <button type="button" className="text-button" onClick={()=>{change(old=>({...old,markers:old.markers.filter(m=>m.id!==marker.id)}));setMarkerId('');}}>从简图移除此标记</button>
          </div>}
        </div>
        {removeRoom ? <div className="sketch-toolbar"><span>将移除「{room.name}」及其中 {markers.length} 个标记。</span>
          <button className="secondary-button" type="button" onClick={()=>{
            const rest=draft.rooms.filter(r=>r.id!==room.id);
            change(old=>({...old,rooms:rest,markers:old.markers.filter(m=>m.roomId!==room.id)}));select(rest[0]?.id ?? '');
          }}>确认移除房间</button><button className="text-button" type="button" onClick={()=>setRemoveRoom(false)}>取消</button></div> :
          <button type="button" className="text-button sketch-remove" onClick={()=>setRemoveRoom(true)}>从简图移除此房间</button>}</>}
      </fieldset>
      {error && <p role="alert" className="error-message">{error}</p>}{conflict && reload}
      {(dirty || draft.rooms.length>0) && <div className="sketch-toolbar"><button className="primary-button" type="button" disabled={busy || !dirty || conflict || !isHomeSketch({...draft,revision:revision+1})} onClick={()=>void save()}>保存本房简图</button>
        {dirty && <span className="muted">有未保存的编辑</span>}</div>}
      {message && <p role="status">{message}</p>}
    </>}
  </div>;
}

export function HomeSketch({house,onChanged}:{house:House;onChanged:()=>Promise<void>}) {
  const [opened,setOpened]=useState(false);
  return <details className="home-sketch" onToggle={e=>{if(e.currentTarget.open)setOpened(true);}}>
    <summary>本房户型简图与空间标注</summary>
    {opened && <SketchEditor key={house.id} house={house} onChanged={onChanged}/>}
  </details>;
}
