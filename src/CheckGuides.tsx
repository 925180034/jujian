import { useState } from 'react';
import { Dialog } from './Editor';
import { housingTypes, legalCheckedOn, playbook, profileGuides, type GuideProfile } from './playbook';
import { loadRoomLayoutHouse, saveGuideProfile } from './store';
import type { House } from './model';
import type { Category } from './contract-model';

function Clause({ clause }: { clause: typeof playbook[number]['clauses'][number] }) {
  return <p className="guide-source"><a href={clause.law.url} target="_blank" rel="noreferrer">{clause.law.label}</a>
    {' · '}{clause.law.region}{' · 核验于 '}{legalCheckedOn}</p>;
}

export function GuideProfileFields({ value, onChange }: { value: GuideProfile; onChange: (profile: GuideProfile) => void }) {
  function change(key: keyof GuideProfile, v: string | boolean) {
    const profile = { ...value, [key]: v };
    if (v === '') delete profile[key];
    onChange(profile);
  }
  return <div className="profile-fields">
    <label className="field">房源类型（选填）<select value={value.housingType ?? ''} onChange={e => change('housingType', e.target.value)}>
      <option value="">暂不选择</option>{housingTypes.map(type => <option key={type}>{type}</option>)}</select></label>
    <label className="field">城市或区域（选填）<input maxLength={60} value={value.area ?? ''} placeholder="如北京朝阳" onChange={e => change('area', e.target.value.trimStart())}/></label>
    <label className="field">采暖核查（选填）<select value={value.heating === undefined ? '' : String(value.heating)}
      onChange={e => change('heating', e.target.value === '' ? '' : e.target.value === 'true')}>
      <option value="">随区域提示</option><option value="true">核对采暖</option><option value="false">跳过采暖</option></select></label>
  </div>;
}

export function GuideProfileForm({ house, onClose, onSaved }: { house: House; onClose: () => void; onSaved: () => Promise<void> }) {
  const [initial, setInitial] = useState(house.guideProfile);
  const [value, setValue] = useState<GuideProfile>(initial ?? {});
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  return <Dialog title="房型与区域" context={house.name} busy={busy} onClose={onClose}>
    <form className="form-stack" onSubmit={async e => {
      e.preventDefault();
      if (busy || conflict) return;
      setBusy(true);
      try {
        await saveGuideProfile(house.id, value, initial);
        await onSaved();
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '保存失败，请重试。');
        setConflict(cause instanceof Error && cause.name === 'ConflictError');
      } finally { setBusy(false); }
    }}>
      <p>现场检查和签约核对会按这套房的情况显示对应的问法。</p>
      <GuideProfileFields value={value} onChange={setValue}/>
      {profileGuides(value).length > 0 && <p className="muted">会提醒你核对{profileGuides(value).map(g => g.title).join('、')}。</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {conflict && <button className="text-button" type="button" onClick={async () => {
        try {
          const latest = (await loadRoomLayoutHouse(house.id)).guideProfile;
          setInitial(latest); setValue(latest ?? {}); setError(''); setConflict(false);
        } catch { setError('读取最新资料失败，请重试。'); }
      }}>载入最新房型与区域</button>}
      <button className="primary-button" disabled={busy || conflict}>保存房型与区域</button>
    </form></Dialog>;
}

export function FieldPlaybook({ title, profile }: { title: string; profile?: GuideProfile }) {
  const guide = playbook.find(row => row.title === title);
  if (!guide) return null;
  return <details className="decision-guide"><summary>怎么查、发现异常怎么问</summary>
    {profileGuides(profile, title).map(row => <section className="profile-guide" key={row.title}><h3>{row.title}</h3><p>{row.action}</p><p>{row.question}</p></section>)}
    <dl><dt>现场试一试</dt><dd>{guide.action}</dd><dt>留意这些现象</dt><dd>{guide.signal}</dd>
      <dt>可以这样问</dt><dd>{guide.ask}</dd></dl>
    {guide.clauses.map(c => <div key={c.category}><strong>签约核对 · {c.category}</strong><p>{c.question}</p><Clause clause={c}/></div>)}
  </details>;
}

export function ContractPlaybook({ onPick, profile }: { onPick?: (category: Category, question: string) => void; profile?: GuideProfile }) {
  return <details className="decision-guide"><summary>从看房发现选择核对问题</summary>
    {profileGuides(profile).map(row => <section className="profile-guide" key={row.title}><h3>{row.title}</h3><p>{row.question}</p>
      {onPick && <button className="text-button" type="button" onClick={() => onPick(row.category, row.question)}>采用这条问法</button>}</section>)}
    {playbook.map(g => <section key={g.title}><h3>{g.title}</h3><p>{g.signal}</p>
      {g.clauses.map(c => <div key={c.category}><p>{c.question}</p><Clause clause={c}/>
        {onPick && <button className="text-button" type="button" onClick={() => onPick(c.category, c.question)}>用这句问{c.category}</button>}</div>)}
    </section>)}</details>;
}
