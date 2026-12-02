import { useState } from 'react';
import type { House } from './model';
import { commuteTradeoff, formatNumber, selectionMonthly } from './core/selection';

function numberOrUnknown(raw:string,max:number,integer=false) {
  const n=Number(raw);
  return raw.trim() && Number.isFinite(n) && n>=0 && n<=max && (!integer || Number.isInteger(n)) ? n : undefined;
}
function initialRent(house:House) {
  return selectionMonthly(house).rentUncertain ? '' : String(house.decisionCosts?.rent??'');
}
function Scenario({a,b,workDays}:{a:House;b:House;workDays:number}) {
  const [rentA,setRentA]=useState(()=>initialRent(a));
  const [rentB,setRentB]=useState(()=>initialRent(b));
  const [timeA,setTimeA]=useState(String(a.livingExperience?.commuteMinutes??''));
  const [timeB,setTimeB]=useState(String(b.livingExperience?.commuteMinutes??''));
  const [days,setDays]=useState(String(workDays));
  const validDays=numberOrUnknown(days,31,true);
  const tA=numberOrUnknown(timeA,1440), tB=numberOrUnknown(timeB,1440);
  const rA=numberOrUnknown(rentA,1_000_000), rB=numberOrUnknown(rentB,1_000_000);
  const {rentDelta,hoursSaved,daysSavedYear,extraRentPerHour}=commuteTradeoff(rA,rB,validDays===undefined?undefined:tA,tB,validDays??0);
  const inputs=[
    {label:a.name+'月租（元）',value:rentA,set:setRentA,max:1_000_000,step:'0.01'},
    {label:b.name+'月租（元）',value:rentB,set:setRentB,max:1_000_000,step:'0.01'},
    {label:a.name+'单程（分钟）',value:timeA,set:setTimeA,max:1440,step:'any'},
    {label:b.name+'单程（分钟）',value:timeB,set:setTimeB,max:1440,step:'any'},
  ];
  const relative=(value:number,positive:string,negative:string,unit:string)=>value===0?'相同':(value>0?positive:negative)+' '+formatNumber(Math.abs(value))+' '+unit;
  return <><div className="selection-form-grid">{inputs.map(({label,value,set,max,step},index)=><label key={index} className="field">{label}
    <input min="0" max={max} step={step} type="number" inputMode="decimal" value={value} placeholder="待填写" onChange={e=>set(e.target.value)}/></label>)}
    <label className="field">试算每月到岗天数<input min="0" max="31" type="number" step="1" value={days} onChange={e=>setDays(e.target.value)}/></label>
  </div>
  <div className="selection-scenario-result" aria-live="polite"><h3>从{a.name}换到{b.name}</h3>
    <dl className="selection-metrics">
      <div><dt>每月房租</dt><dd>{rentDelta===undefined?'待补月租':relative(rentDelta,'多付','少付','元')}</dd></div>
      <div><dt>每月通勤</dt><dd>{hoursSaved===undefined?'待补通勤或到岗天数':relative(hoursSaved,'节省','增加','小时')}</dd></div>
      <div><dt>每年通勤</dt><dd>{daysSavedYear===undefined?'待补通勤或到岗天数':relative(daysSavedYear,'节省','增加','天')}</dd></div>
      {extraRentPerHour!==undefined && <div><dt>每节省 1 小时多付房租</dt><dd>¥{formatNumber(extraRentPerHour)}</dd></div>}
    </dl>
    {hoursSaved!==undefined && <p className="muted">（{tA} − {tB}）分钟 × 2 趟 × {validDays} 天 ÷ 60 = {formatNumber(hoursSaved)} 小时/月。
      全年按 12 个月、每天 24 小时折算。</p>}
    {rentDelta!==undefined && <p className="muted">房租差额为 ¥{formatNumber(rB!)} − ¥{formatNumber(rA!)} = ¥{formatNumber(rentDelta)}。
      {extraRentPerHour!==undefined && <>每小时多付 ¥{formatNumber(rentDelta)} ÷ {formatNumber(hoursSaved!)}。</>}</p>}
    {validDays===undefined && <p className="muted">请填写 0 至 31 天的整数。</p>}
  </div></>;
}
export function SelectionCommute({houses,workDays}:{houses:House[];workDays:number}) {
  const [left,setLeft]=useState('');
  const [right,setRight]=useState('');
  if(houses.length<2) return null;
  const a=houses.find(h=>h.id===left)??houses[0];
  const b=houses.find(h=>h.id===right && h.id!==a.id)??houses.find(h=>h.id!==a.id)!;
  function chooseLeft(id:string) {
    if(b.id===id) setRight(a.id);
    setLeft(id);
  }
  function chooseRight(id:string) {
    if(a.id===id) setLeft(b.id);
    setRight(id);
  }
  return <details className="selection-panel selection-commute"><summary>房租与通勤的取舍</summary>
    <p className="muted">试算两套房的往返通勤。可改动本次试算值，档案仍保留原始记录。以下只计房租差额。</p>
    <div className="selection-form-grid">
      <label className="field">从哪套房出发<select value={a.id} onChange={e=>chooseLeft(e.target.value)}>{houses.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
      <label className="field">换到哪套房<select value={b.id} onChange={e=>chooseRight(e.target.value)}>{houses.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
    </div>
    <Scenario key={JSON.stringify([a.id,b.id,workDays,a.decisionCosts?.rent,b.decisionCosts?.rent,a.livingExperience?.revision,b.livingExperience?.revision,a.rentalLedger?.events.length,b.rentalLedger?.events.length])}
      a={a} b={b} workDays={workDays}/>
  </details>;
}
