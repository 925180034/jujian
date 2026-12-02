import {useEffect, useRef, useState} from 'react';
import {Dialog, newId} from './Editor';
import {priorityLabels, type SearchPreferences, type Priority} from './core/selection';
import {selectionBrief, validBriefTopics, validSelectionBrief} from './core/selection-brief';
import type {ServiceInfo} from './analysis-model';
import type {House} from './model';

const endpoint = './api/selection-analysis';
type Brief = ReturnType<typeof selectionBrief>;

function AnalysisPreview({brief,houses,onClose}:{brief:Brief;houses:House[];onClose:()=>void}) {
  const [service,setService] = useState<ServiceInfo>();
  const [topics,setTopics] = useState<Priority[]>([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const sending = useRef(false);
  const requestId = useRef(newId());
  const controller = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    const check = new AbortController();
    fetch(endpoint,{cache:'no-store',signal:check.signal}).then(async res=>{
      if (!res.ok || !res.headers.get('Content-Type')?.includes('application/json')) throw Error();
      const info:ServiceInfo = await res.json();
      if (!info.available) throw Error();
      setService(info);
    }).catch(()=>{if(!check.signal.aborted)setError('此站点未启用模型服务。选房页已提供本机比较和复看依据。');});
    return () => {check.abort();controller.current?.abort();};
  },[]);

  async function send() {
    if (!service || sending.current) return;
    sending.current=true;
    setBusy(true);setError('');
    const active=new AbortController();
    controller.current=active;
    try {
      const response=await fetch(endpoint,{method:'POST',cache:'no-store',signal:active.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({requestId:requestId.current,confirmed:true,policyVersion:service.policyVersion,summary:brief.summary})});
      const result=await response.json();
      if (!response.ok || result.requestId!==requestId.current || !validBriefTopics(result.topics,brief.summary)) {
        throw Error(response.status===409?'服务说明已更新，请关闭预览后重新打开。':'未取得可核对的结果，可重试或继续使用本机比较。');
      }
      setTopics(result.topics);
    } catch(cause) {
      if (!active.signal.aborted) setError(cause instanceof Error && cause.message.startsWith('服务说明')?cause.message:'未取得可核对的结果，可重试或继续使用本机比较。');
    } finally {
      sending.current=false;
      if(!active.signal.aborted)setBusy(false);
    }
  }
  return <Dialog title={topics.length?'AI 选出的比较重点':'预览 AI 选房摘要'} onClose={onClose}>
    {topics.length ? <div className="form-stack"><p>模型选出优先比较的维度。下列数字和观察均取自本机档案。</p>
      {topics.map(topic=><section key={topic}><h3>{priorityLabels[topic]}</h3>
        {houses.map((h,i)=>{const row=brief.references[i].find(r=>r.key===topic)!;
          return <p key={h.id}><strong>{h.name}</strong> · {row.text}<br/>{row.references.slice(0,2).join(' ／ ') || row.action}</p>;})}
      </section>)}<button className="secondary-button" onClick={onClose}>返回选房</button></div>:
    <div className="form-stack"><p>发送所选房源的临时代号、关注项、数值和核验状态。房名、地址、照片与原始笔记留在本机。</p>
      <details><summary>查看将发送的完整内容</summary><pre className="selection-payload">{JSON.stringify(brief.summary,null,2)}</pre></details>
      {brief.summary.homes.map((home,i)=><p className="muted" key={home.id}>{home.id} 对应 {houses[i].name}（仅本机显示）</p>)}
      {service && <section><h3>{service.provider} · {service.model}</h3><p>{service.retention}</p><a href={service.policyUrl} target="_blank" rel="noreferrer">查看服务商数据政策</a></section>}
      {error && <p role="status">{error}</p>}{!service && !error && <p role="status">正在读取服务处理说明…</p>}
      <div className="inline-actions"><button className="secondary-button" onClick={onClose}>返回本机比较</button>
        {service && <button className="primary-button" disabled={busy} onClick={()=>void send()}>{busy?'整理中…':'确认发送匿名摘要'}</button>}</div>
    </div>}
  </Dialog>;
}

export function SelectionAnalysis({houses,preferences}:{houses:House[];preferences:SearchPreferences}) {
  const [preview,setPreview]=useState<string>();
  const brief=selectionBrief(houses,preferences);
  if (!validSelectionBrief(brief.summary)) return null;
  const snapshot=JSON.stringify([houses.map(h=>[h.id,h.name]),brief]);
  return <div className="selection-analysis"><button className="text-button" onClick={()=>setPreview(snapshot)}>用 AI 梳理取舍</button>
    {preview===snapshot && <AnalysisPreview houses={houses} brief={brief} onClose={()=>setPreview(undefined)}/>}</div>;
}
