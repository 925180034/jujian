import { useEffect, useRef, useState } from 'react';
import { Dialog } from './Editor';
import { useObjectUrl } from './OriginalContract';
import { newId } from './drafts';
import { ensureOfflineResource } from './offline-client';
import { candidateMatches, extractListing, type CandidateSource, type ListingIdentity } from './core/candidate-import';
import { amountText, feeFields, type FeeOffer } from './core/rental-ledger';
import type { House } from './model';
import { confirmListing } from './platform/candidate-import-store';
import './candidate-import.css';

type Item = {id:string;houseId:string;visitId:string;recordedAt:number;file?:File};
const nextItem = (file?:File):Item => ({id:newId(),houseId:newId(),visitId:newId(),recordedAt:Date.now(),file});
type ImageInfo = Pick<CandidateSource,'preview'|'imageHash'>;
async function imageInfo(file:File, url:string):Promise<ImageInfo> {
  const image = new Image();
  image.src = url;
  const info:ImageInfo = {};
  if (crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    info.imageHash = Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  try {
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,800 / Math.max(image.naturalHeight,image.naturalWidth));
    canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const preview = canvas.toDataURL('image/jpeg',0.58);
      if (preview.startsWith('data:image/jpeg;base64,') && preview.length <= 100000) info.preview=preview;
    }
  } catch { /* The filename, text and any available fingerprint still identify the ad. */ }
  return info;
}

export function CandidateSourceHistory({sources}:{sources:CandidateSource[]}) {
  if (!sources.length) return null;
  return <div className="candidate-history">{[...sources].reverse().map(s=><details key={s.id}>
    <summary><strong>{s.channel}</strong> · {s.name} <span>{s.offers.filter(o=>o.field==='rent').map(amountText).join('、') || '月租待确认'}</span></summary>
    <p>{[s.address,s.room && s.room+' 室',s.fileName || '粘贴的广告',new Date(s.recordedAt).toLocaleDateString('zh-CN')].filter(Boolean).join(' · ')}</p>
    {s.preview && <img src={s.preview} alt={s.name+'的已存截图缩略图'} className="candidate-image"/>}
    {s.transcript && <blockquote>{s.transcript}</blockquote>}
    {s.offers.map((offer,i)=><div key={i}>{feeFields[offer.field]} · {amountText(offer)} · {offer.period}</div>)}
  </details>)}</div>;
}

function AdReview({item,houses,onDone,onSkip,refresh,onSaving}:{item:Item;houses:House[];onDone:(house:House)=>void;
  onSkip:()=>void;refresh:()=>Promise<void>;onSaving:(busy:boolean)=>void}) {
  const [text,setText] = useState('');
  const [stage,setStage] = useState<'input'|'confirm'>('input');
  const [identity,setIdentity] = useState<ListingIdentity>({name:'',channel:'',address:'',room:''});
  const [offers,setOffers] = useState<ReturnType<typeof extractListing>['offers']>([]);
  const [included,setIncluded] = useState<boolean[]>([]);
  const [target,setTarget] = useState('');
  const [image,setImage] = useState<ImageInfo>({});
  const [progress,setProgress] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const active = useRef<AbortController|null>(null);
  const saving = useRef(false);
  const url = useObjectUrl(item.file);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function read() {
    if (!item.file || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError(''); setProgress('正在准备本机中文识别…');
    try {
      await ensureOfflineResource('ocr');
      controller.signal.throwIfAborted();
      const {recognizePage} = await import('./ocr-browser');
      const result = await recognizePage(item.file,controller.signal,n=>setProgress('本机识别 '+n+'%'));
      controller.signal.throwIfAborted();
      if (result.trim()) setText(result.slice(0,20000));
      else setError('未读到广告文字，可以对照截图填写。');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '识别失败，可以粘贴广告文字。');
    } finally {
      if (active.current===controller) {active.current=null; setProgress('');}
    }
  }
  function cancelRead() {
    active.current?.abort(); active.current=null; setProgress('');
  }
  async function review() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (item.file && url) setImage(await imageInfo(item.file,url));
      const parsed = extractListing(text);
      setIdentity({name:parsed.name,address:parsed.address,room:parsed.room,channel:parsed.channel});
      setOffers(parsed.offers); setIncluded(parsed.offers.map(o=>Boolean(o.field)));
      setStage('confirm'); setTarget('');
    } catch {setError('未能读取截图，可重选图片或改用粘贴广告文字。');}
    finally {setBusy(false);}
  }
  const matches = candidateMatches({...identity,...image},houses);
  const choice = target || (!matches.length ? 'new' : '');
  const selectedHouse = houses.find(h=>'house/'+h.id === choice);
  const changeIdentity = (key:keyof ListingIdentity, value:string) => {
    setIdentity(old=>({...old,[key]:value})); setTarget(''); setError('');
  };
  async function save() {
    if (saving.current || (!selectedHouse && choice!=='new')) return;
    saving.current=true; setBusy(true); onSaving(true); setError('');
    try {
      const source:CandidateSource = {id:item.id,recordedAt:item.recordedAt,name:identity.name.trim(),address:identity.address.trim(),
        room:identity.room.trim(),channel:identity.channel.trim() || '渠道未注明',transcript:text.trim(),...image,
        ...(item.file && {fileName:item.file.name.slice(0,255)}),
        offers:offers.flatMap((offer,i)=>included[i] && offer.field ? [{field:offer.field,amount:offer.amount,unit:offer.unit,period:offer.period}] : [])};
      const next = await confirmListing(source,choice==='new' ? {kind:'new',houseId:item.houseId,visitId:item.visitId,reviewedIds:matches.map(m=>m.house.id)} :
        {kind:'existing',houseId:selectedHouse!.id});
      await refresh();
      onDone(next);
    } catch(cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请重试。');
      await refresh().catch(()=>{});
    } finally {saving.current=false; setBusy(false); onSaving(false);}
  }
  return <div className="form-stack candidate-import">
    {item.file && <details><summary>查看截图 · {item.file.name}</summary>{url && <img src={url} alt="当前房源广告截图" className="candidate-image"/>}</details>}
    {stage==='input' ? <>
      {item.file && <div>{progress ? <div className="candidate-controls"><span role="status">{progress}</span><button type="button" className="text-button" onClick={cancelRead}>停止识别</button></div> :
        <button type="button" className="secondary-button" disabled={busy} onClick={()=>void read()}>在本机识别截图</button>}</div>}
      <label className="field">广告文字<textarea rows={6} maxLength={20000} value={text} disabled={!!progress || busy}
        placeholder={'可粘贴广告原文，例如\n小区：桂花里\n房号：402\n月租 2500 元/月'} onChange={e=>setText(e.target.value)}/></label>
      <div className="candidate-controls"><button type="button" className="primary-button" disabled={busy || !!progress || (!item.file && !text.trim())} onClick={()=>void review()}>提取并核对房源</button>
        <button type="button" className="text-button" disabled={busy} onClick={onSkip}>跳过这条</button></div>
    </> : <form className="form-stack" onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset className="candidate-fields" disabled={busy}>
        <label className="field">房源简称<input required maxLength={100} value={identity.name} onChange={e=>changeIdentity('name',e.target.value)} placeholder="例如 桂花里 402"/></label>
        <label className="field">发布渠道<input maxLength={100} value={identity.channel} onChange={e=>changeIdentity('channel',e.target.value)} placeholder="例如 贝壳、房东微信"/></label>
        <div className="candidate-address"><label className="field">地址或小区<input maxLength={200} value={identity.address} onChange={e=>changeIdentity('address',e.target.value)}/></label>
          <label className="field">房号<input maxLength={80} value={identity.room} onChange={e=>changeIdentity('room',e.target.value)}/></label></div>
      </fieldset>
      <fieldset className="candidate-fees" disabled={busy}><legend>确认要记入的广告报价</legend>
        {!offers.length && <p className="muted">尚无明确报价，可返回补录广告中的金额与单位。</p>}
        {offers.map((offer,i)=><div className="candidate-fee" key={i}>
          <label><input type="checkbox" checked={included[i] || false} disabled={!offer.field} onChange={e=>setIncluded(included.map((v,j)=>j===i?e.target.checked:v))}/>
            <span>{amountText(offer)} · {offer.period==='未说明' ? '适用期未说明' : offer.period}</span></label>
          <select aria-label={'第 '+(i+1)+' 笔费用项目'} value={offer.field || ''} onChange={e=>{
            const field=e.target.value as FeeOffer['field']|'';
            setOffers(offers.map((v,j)=>i===j?{...v,field:field || undefined}:v));
            setIncluded(included.map((v,j)=>i===j?Boolean(field):v));
          }}><option value="">选择费用项目</option>{Object.entries(feeFields).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
          <small>{offer.line}</small></div>)}
      </fieldset>
      {!!matches.length && <div className="candidate-matches"><h3>疑似重复房源</h3>
        {matches.map(({house,reasons})=><div className="candidate-match" key={house.id}><strong>{house.name}</strong><p>{reasons.join(' · ')}</p>
          {house.candidateSources?.length ? <CandidateSourceHistory sources={house.candidateSources}/> : <small>{house.decisionCosts?.rent!=null ? '已录月租 '+house.decisionCosts.rent+' 元/月' : '档案中尚无渠道报价'}</small>}
        </div>)}</div>}
      <label className="field">保存到哪套房<select required disabled={busy} value={choice} onChange={e=>setTarget(e.target.value)}>
        <option value="">请选择这条广告的归属</option><option value="new">{matches.length ? '保留为不同的一套，新建档案' : '新建候选房源档案'}</option>
        {houses.map(h=><option key={h.id} value={'house/'+h.id}>{h.name}{h.stage ? ' · '+h.stage : ''}</option>)}</select></label>
      {selectedHouse && !matches.some(m=>m.house.id===selectedHouse.id) && !!selectedHouse.candidateSources?.length && <CandidateSourceHistory sources={selectedHouse.candidateSources}/>}
      {selectedHouse && <p className="muted">只向「{selectedHouse.name}」追加本次来源与报价，已有记录会保留。</p>}
      <div className="candidate-controls"><button className="primary-button" type="submit" disabled={busy || !choice || !identity.name.trim()}>{busy?'正在保存…':choice==='new'?'确认新建候选房源':'确认归入所选房源'}</button>
        <button className="text-button" type="button" disabled={busy} onClick={()=>{setStage('input');setError('');}}>返回原文</button></div>
    </form>}
    {error && <p role="alert" className="error-message">{error}</p>}
  </div>;
}

export function CandidateImport({houses,onChanged,onClose}:{houses:House[];onChanged:()=>Promise<void>;onClose:()=>void}) {
  const [queue,setQueue]=useState<Item[]>([]);
  const [index,setIndex]=useState(0);
  const [receipts,setReceipts]=useState<House[]>([]);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const current = queue[index];
  // Include confirmed items immediately so the next screenshot in this batch
  // sees the same candidates even while the parent's archive view refreshes.
  const known = new Map(receipts.map(h=>[h.id,h]));
  for (const h of houses) known.set(h.id,h);
  const all = [...known.values()];
  function start(items:Item[]) {setIndex(0);setReceipts([]);setQueue(items);}
  return <Dialog title="导入候选房源" context={current?'逐条核对 · '+(index+1)+' / '+queue.length:'房源截图与广告'} onClose={onClose} busy={saving}>
    {current ? <AdReview key={current.id} item={current} houses={all} refresh={onChanged} onSaving={setSaving}
      onSkip={()=>setIndex(i=>i+1)} onDone={h=>{setReceipts(old=>[...old,h]);setIndex(i=>i+1);}}/> :
    <div className="candidate-import form-stack">
      {queue.length > 0 && <p role="status" className="candidate-receipt">本批已核对保存 {receipts.length} 条，跳过 {queue.length-receipts.length} 条。</p>}
      <p className="muted">一次可选择多张截图，每张核对一条广告。图片与文字在本机处理，保存时保留广告文字和可生成的截图缩略图。</p>
      <label className="field">选择房源截图（可多选）<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif" multiple onChange={e=>{
        const files=Array.from(e.target.files ?? []); e.target.value='';
        if (!files.length) return;
        if (files.some(f=>f.size===0 || f.size>20*1024*1024)) {setError('请选择非空且每张不超过 20 MiB 的截图。');return;}
        setError(''); start(files.map(nextItem));
      }}/></label>
      <button type="button" className="secondary-button" onClick={()=>{setError('');start([nextItem()]);}}>粘贴一条房源广告</button>
      {all.some(h=>h.candidateSources?.length) && <details><summary>查看已导入的渠道与报价</summary>
        {all.filter(h=>h.candidateSources?.length).map(h=><section key={h.id}><h3>{h.name}</h3><CandidateSourceHistory sources={h.candidateSources!}/></section>)}</details>}
      {error && <p role="alert" className="error-message">{error}</p>}
      {!!queue.length && <button type="button" className="primary-button" onClick={onClose}>完成</button>}
    </div>}
  </Dialog>;
}
