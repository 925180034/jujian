import { useEffect, useState } from 'react';
import { reminders, reminderFile, type Reminder } from './core/calendar';
import type { House } from './model';

export function CalendarReminder({ house }: { house: House }) {
  const initial: Reminder = house.stage === '即将退租' ? 'leave' : house.stage === '刚刚入住' ? 'movein' : house.revisitAt ? 'revisit' : 'backup';
  const [kind,setKind] = useState<Reminder>(initial);
  const [when,setWhen] = useState(initial === 'revisit' ? house.revisitAt ?? '' : '');
  const [days,setDays] = useState(initial === 'leave' ? 7 : 0);
  const [file,setFile] = useState('');
  const [error,setError] = useState('');
  useEffect(() => () => {if(file) URL.revokeObjectURL(file);},[file]);
  return <details className="decision-guide"><summary>添加日历提醒</summary><form className="form-stack" onChange={()=>{setFile('');setError('');}} onSubmit={event=>{
    event.preventDefault();
    try {
      const contents = reminderFile(house,kind,when,days);
      const url=URL.createObjectURL(new Blob([contents],{type:'text/calendar;charset=utf-8'}));
      setFile(url);
    } catch(cause) {setError(cause instanceof Error ? cause.message : '无法生成提醒。');}
  }}>
    <label className="field">提醒事项<select value={kind} onChange={e=>{
      const next=e.target.value as Reminder;
      setKind(next);setDays(next === 'leave' ? 7 : 0);
      if(next === 'revisit' && house.revisitAt) setWhen(house.revisitAt);
    }}>{Object.entries(reminders).map(([id,label])=><option key={id} value={id}>{label}{id==='backup' ? '（每月）':''}</option>)}</select></label>
    <label className="field">日期与本地时间<input type="datetime-local" value={when} required onChange={e=>setWhen(e.target.value)}/></label>
    <label className="field">提前提醒<select value={days} onChange={e=>setDays(Number(e.target.value))}>
      {[0,1,3,7,30].map(n=><option key={n} value={n}>{n ? '提前 '+n+' 天':'当天指定时间'}</option>)}</select></label>
    <button className="secondary-button">生成日历文件</button>
    {file && <p role="status"><a href={file} download={'居间-'+reminders[kind]+'.ics'}>保存 .ics 到日历</a>，在系统日历中打开并确认导入。</p>}
    {error && <p role="alert">{error}</p>}
  </form></details>;
}
