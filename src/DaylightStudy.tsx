import {useRef,useState} from 'react';
import type {House} from './model';
import {estimateSunlight, validWindowStudy, type WindowStudy} from './core/daylight-study';
import {saveWindowStudy} from './platform/living-decision';

const places=[['北京',39.9,116.4],['上海',31.2,121.5],['广州',23.1,113.3],['深圳',22.5,114.1],['杭州',30.3,120.2],['成都',30.7,104.1]] as const;
const directions=['北','东北','东','东南','南','西南','西','西北'];
const outcomes={night:'太阳在地平线以下',behind:'太阳在这扇窗的背面',unknown:'太阳面向这扇窗，窗外遮挡待核实',blocked:'按录入的楼高与间距，这个时刻可能被遮挡',possible:'按录入条件，这个时刻可能有直射光'};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());

export function DaylightStudy({house,onChanged}:{house:House;onChanged:()=>Promise<void>}) {
  const stored=useRef(house.windowStudy);
  const previous=stored.current;
  const [room,setRoom]=useState(previous?.room??'卧室窗');
  const [lat,setLat]=useState(previous?.latitude.toString()??'');
  const [lon,setLon]=useState(previous?.longitude.toString()??'');
  const [bearing,setBearing]=useState(previous?.bearing.toString()??'');
  const [block,setBlock]=useState(previous?.clear?'clear':previous?.distance?'wall':'unknown');
  const [date,setDate]=useState(today);
  const [time,setTime]=useState('15:00');
  const [distance,setDistance]=useState(previous?.distance?.toString()??'');
  const [rise,setRise]=useState(previous?.rise?.toString()??'');
  const [feedback,setFeedback]=useState('');
  const [busy,setBusy]=useState(false);
  const number=(s:string)=>s.trim()?Number(s):NaN;
  const windowData:WindowStudy={room:room.trim(),latitude:number(lat),longitude:number(lon),bearing:number(bearing),
    ...(block==='clear'?{clear:true as const}:block==='wall'?{distance:number(distance),rise:number(rise)}:{})};
  let result:ReturnType<typeof estimateSunlight>|undefined;
  if (validWindowStudy(windowData)) {
    try {result=estimateSunlight(windowData,date,time);} catch { /* Wait for a complete date and time. */ }
  }
  async function save() {
    if(busy || !result) return;
    setBusy(true);setFeedback('');
    try {await saveWindowStudy(house.id,windowData,stored.current);stored.current=windowData;await onChanged();setFeedback('这套房的窗户条件已保存。');}
    catch(e){setFeedback(e instanceof Error?e.message:'保存失败，请重试。');}
    finally{setBusy(false);}
  }
  return <details className="daylight-study" onChange={()=>setFeedback('')}><summary>窗户日照试算</summary>
    <p>换一个季节或时刻，看看阳光可能从哪边来。城市中心坐标足够做初步估算。</p>
    <div className="sun-fields">
      <label>房间或窗户名称<input value={room} onChange={e=>setRoom(e.target.value)} maxLength={80}/></label>
      <label>城市参考坐标<select value={places.find(p=>p[1]===number(lat)&&p[2]===number(lon))?.[0]??''}
        onChange={e=>{const place=places.find(p=>p[0]===e.target.value);setLat(place?String(place[1]):'');setLon(place?String(place[2]):'');}}>
        <option value="">自填或选择城市</option>{places.map(p=><option key={p[0]}>{p[0]}</option>)}</select></label>
      <label>纬度（北纬为正）<input type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label>
      <label>经度（东经为正）<input type="number" step="any" value={lon} onChange={e=>setLon(e.target.value)}/></label>
      <label>窗户朝向<select value={bearing} onChange={e=>setBearing(e.target.value)}><option value="">选择朝外方向</option>
        {directions.map((dir,i)=><option key={dir} value={45*i}>{dir}</option>)}</select></label>
      <label>窗外视野<select value={block} onChange={e=>setBlock(e.target.value)}><option value="unknown">尚未核实</option>
        <option value="clear">此方向可见天空，未见遮挡</option><option value="wall">正对一面较宽的楼墙</option></select></label>
      {block==='wall' && <><label>窗至对面楼墙距离（米）<input type="number" step="any" value={distance} onChange={e=>setDistance(e.target.value)}/></label>
        <label>楼顶高出窗中心（米）<input type="number" step="any" value={rise} onChange={e=>setRise(e.target.value)}/></label></>}
      <label>试算日期<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
      <label>北京时间<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
    </div>
    {result && <div className="sun-result" aria-live="polite"><strong>{outcomes[result.state]}</strong>
      <p>太阳方位 {Math.round(result.azimuth)%360}° · 高度 {Math.round(result.altitude)}°{result.obstruction!==undefined && ' · 估计遮挡仰角 '+Math.round(result.obstruction)+'°'}</p></div>}
    <p className="muted">试算假设晴天，按竖直窗与平行楼墙估算。室内明暗还要现场关灯观察。<a href="https://gml.noaa.gov/grad/solcalc/solareqns.PDF" target="_blank" rel="noreferrer">太阳方位计算依据</a></p>
    <button className="secondary-button" disabled={busy || !result} onClick={()=>void save()}>保存本房窗户条件</button><p role="status">{feedback}</p>
  </details>;
}
