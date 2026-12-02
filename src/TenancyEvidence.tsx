import { useEffect, useId, useRef, useState } from 'react';
import { SavedPhoto, newId, originalHint } from './Editor';
import { listEvidence, saveEvidence } from './platform/tenancy-evidence';
import { changesAtPlace, evidenceSummary, type HandoverPhase, type TenancyEvidence as Entry } from './core/tenancy-evidence';
import { preparePhoto, retainOriginal } from './photo';
import type { ContractVersion } from './contract-model';
import { segmentLabel } from './contract-scope';

const timing = {movein:'入住', leaving:'退租'};
const meters = [['water','水表读数（m³）'],['power','电表读数（kWh）'],['deposit','押金金额（元）']] as const;

export function TenancyEvidence({houseId, phase, locked, version}: {
  houseId: string; phase: HandoverPhase; locked: boolean; version?: ContractVersion;
}) {
  const [rows, setRows] = useState<Entry[]>([]);
  const [feedback, setFeedback] = useState('');
  const [hasFile, setHasFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const listId = useId();
  useEffect(() => {
    let active = true;
    listEvidence(houseId).then(records => { if (active) setRows(records); },
      () => { if (active) setFeedback('读取交接记录失败，请重新打开清单。'); });
    return () => { active = false; };
  }, [houseId]);
  const places = [...new Set(rows.map(row => row.place))];
  const depositTerms = version?.segments.map((s, index) => ({...s, index})).filter(s => /押金|保证金/.test(s.text));
  return <section className="journey-handover" aria-label="入住与退租对照">
    <h3>入住与退租对照</h3>
    {places.map(place => <div key={place}><h4>{place}</h4><div className="tenancy-compare">
      {(['movein','leaving'] as const).map(key => {
        const events = rows.filter(row => row.place === place && row.phase === key).sort((a,b) => a.at-b.at);
        return <div key={key}><strong>{timing[key]}</strong>{events.length ? events.map(e => <div key={e.id}>
          <time dateTime={new Date(e.at).toISOString()}>{new Date(e.at).toLocaleString('zh-CN')}</time>
          <p>{evidenceSummary(e)}</p>{e.photo && <SavedPhoto blob={e.photo} original={e.photoOriginal} alt={place + ' · ' + timing[key]}/>}
        </div>) : <p className="muted">尚未记录</p>}</div>;
      })}
    </div>{changesAtPlace(rows,place) && <p>按两次最近填写的数值计算 · {changesAtPlace(rows,place)}</p>}</div>)}
    {!!depositTerms?.length && version && <details><summary>对照押金原文 · V{version.number}</summary>
      {depositTerms.map(s => <blockquote key={s.id}>{s.text}<footer>{segmentLabel(version,s.index)}</footer></blockquote>)}</details>}
    <details><summary>添加{timing[phase]}留档</summary><form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (lock.current || locked) return;
      lock.current = true; setBusy(true); setFeedback('');
      const form = event.currentTarget;
      const data = new FormData(form);
      const row: Entry = {id:newId(), at:Date.now(), houseId, phase, place:String(data.get('place')).trim(), note:String(data.get('note')).trim()};
      try {
        for (const [key] of meters) if (data.get(key)) row[key] = Number(data.get(key));
        const photo = data.get('photo');
        if (photo instanceof File && photo.size) {
          row.photo = await preparePhoto(photo);
          if (data.has('keepOriginal')) row.photoOriginal = await retainOriginal(photo, row.at);
        }
        await saveEvidence(row);
        setRows(current => [...current.filter(item => item.id !== row.id), row]);
        form.reset();
        setHasFile(false);
        setFeedback('已保存' + timing[phase] + '留档。');
      } catch (error) { setFeedback(error instanceof Error ? error.message : '保存失败，请重试。'); }
      finally { lock.current = false; setBusy(false); }
    }}>
      <fieldset className="form-stack capture-row" disabled={locked || busy}>
        <label className="field">位置或项目<input name="place" list={listId} maxLength={80} required placeholder="例如卧室北墙、水电表、押金"/></label>
        <datalist id={listId}>{places.map(place => <option key={place} value={place}/>)}</datalist>
        <label className="field">现场情况或扣款说明<textarea name="note" maxLength={2000}/></label>
        <label className="field">现场照片<input name="photo" type="file" accept="image/*" onChange={e=>setHasFile(!!e.target.files?.length)}/></label>
        {hasFile && <><label><input type="checkbox" name="keepOriginal"/> 保留照片原文件</label><small>{originalHint}</small></>}
        {meters.map(([key,label]) => <label className="field" key={key}>{key === 'deposit' ? (phase === 'movein' ? '实付' : '实退') + label : label}
          <input type="number" name={key} inputMode="decimal" min="0" max="99999999" step="any"/></label>)}
        <button className="secondary-button">保存{timing[phase]}留档</button>
      </fieldset>
    </form></details>
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}
