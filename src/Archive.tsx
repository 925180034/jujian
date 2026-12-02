import { riskBookSummary } from './core/risk-book';
import type { HousePage } from './ViewingScreens';
import { useEffect, useState } from 'react';
import { Icon } from './Editor';
import { stageOf, stageLabels } from './rental-journey';
import { Comparison, costLabel, CostsForm, signingLabel } from './DecisionTools';
import { GuideProfileForm } from './CheckGuides';
import { ArchiveTransfer } from './ArchiveTransfer';
import { readDecisionFacts } from './decision-store';
import type { DecisionFacts } from './decision-model';
import type { House, ViewState } from './model';


type Panel = { type: 'transfer'; house?: House } | { type: 'cost' | 'profile'; house: House } | { type: 'compare' };
export function Archive({data, onVisit, onStart, onImport, onOpen, onDelete, onRefresh, onRestored, onReport, initialCompare}: {
  data: ViewState; onVisit: (id:string)=>void; onStart: ()=>void; onImport: ()=>void; onOpen: (page:HousePage,id:string)=>void;
  onReport: (h:House)=>void; onDelete: (h:House)=>void; onRefresh: ()=>Promise<void>; onRestored: (id:string,status:'restored'|'existing')=>Promise<void>;
  initialCompare?: boolean;
}) {
  const [panel,setPanel] = useState<Panel | undefined>(initialCompare ? { type: 'compare' } : undefined);
  const [facts,setFacts] = useState<Record<string,DecisionFacts>>({});
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    readDecisionFacts(data.houses.map(h => h.id)).then(value => { if(active){setFacts(value);setFailed(false);} },
      () => {if(active){setFacts({});setFailed(true);}});
    return () => {active=false;};
  },[data, attempt]);
  const panelHouse = panel && 'house' in panel && panel.house ? data.houses.find(h => h.id === panel.house?.id) : undefined;
  return <>
    <div className="page-heading"><div><p className="eyebrow">本机档案</p><h1 id="archive-title" tabIndex={-1}>房屋档案</h1></div>
      <div className="inline-actions"><button className="primary-button" onClick={onStart}><Icon name="add"/>新建房屋</button>
      <button className="text-button" onClick={onImport}>导入房源截图</button>
      {data.houses.length > 1 && <button className="secondary-button" onClick={() => setPanel({type:'compare'})}>房源对比</button>}
      <button className="text-button" onClick={() => setPanel({type:'transfer'})}>恢复备份</button></div></div>
    {failed && <p role="alert">读取房源摘要失败。<button className="text-button" onClick={() => setAttempt(v=>v+1)}>重读摘要</button></p>}
    {data.houses.length ? stageLabels.map(stage => {
      const houses = data.houses.filter(h => stageOf(h) === stage);
      if (!houses.length) return null;
      const rows = <div className="archive-list">{houses.map(house => { const f=facts[house.id]; const risk = riskBookSummary(house.riskBook);
        return <div className="archive-entry" role="group" aria-label={house.name} key={house.id}><button className="archive-row" onClick={() => onVisit(house.id)}>
          <span className="row-icon"><Icon name="home"/></span><span className="row-copy"><strong>{house.name}</strong>
            {house.guideProfile && <small>{[house.guideProfile.housingType, house.guideProfile.area].filter(Boolean).join(' · ')}</small>}
            {f?.preview && <span className="evidence-preview">{f.previewKind} · {f.preview}</span>}
            <small>{house.revisitAt && '预约 ' + house.revisitAt.replace('T',' ') + ' · '}{costLabel(house.decisionCosts)}
            {house.decisionCosts?.prepaidMonths !== undefined && ' · ' + signingLabel(house.decisionCosts)}
            {f && ' · 待书面落实 ' + f.unwritten + ' 项'}{f && f.priority > 0 && ' · 重点待核实 ' + f.priority + ' 项'}
            {risk.open > 0 && ' · 避坑待跟进 ' + risk.open + ' 项'}{risk.critical > 0 && '（含红线）'}
            {f && f.defects.length > 0 && ' · 硬伤 ' + f.defects.length + ' 项'}</small></span><Icon name="next" className="row-arrow"/></button>
          <div className="archive-actions"><button className="text-button" onClick={() => onOpen('experience',house.id)}>居住体验与复看</button>
          <button className="text-button" onClick={() => onOpen('journey',house.id)}>租房步骤</button>
          <button className="text-button" onClick={() => onOpen('contracts',house.id)}>核对合同</button>
          <button className="text-button" onClick={() => onOpen('space',house.id)}>空间布置</button>
          <button className="text-button" onClick={() => setPanel({type:'cost',house})}>填写房屋费用</button>
          <button className="text-button" onClick={() => onOpen(risk.open ? 'riskFollow' : 'payment', house.id)}>{risk.open ? '跟进避坑事项' : '付款前核对'}</button>
          <details className="archive-more"><summary>更多操作</summary><div>
            <button className="text-button" onClick={() => onOpen('risks',house.id)}>分阶段避坑清单</button>
            <button className="text-button" onClick={() => onOpen('ledger',house.id)}>报价与实付对照</button>
            <button className="text-button" onClick={() => onOpen('deposit',house.id)}>押金结算</button>
            {stage === '即将退租' && <button className="text-button" onClick={() => onReport(house)}>退租材料目录</button>}
            <button className="text-button" onClick={() => setPanel({type:'profile',house})}>编辑房型与区域</button>
            <button className="text-button" onClick={() => setPanel({type:'transfer',house})}>备份与导出</button>
            <button className="text-button delete-link" onClick={() => onDelete(house)}>删除此房</button></div></details></div></div>;
      })}</div>;
      return stage === '已放弃' ? <details className="archive-group" key={stage}><summary>已放弃（{houses.length}）</summary>{rows}</details> :
        <section aria-label={stage+'的房屋'} className="archive-group" key={stage}><div className="section-head"><h2>{stage}</h2><span className="muted">{houses.length} 套房</span></div>{rows}</section>;
    }) : <section className="archive-panel"><span className="panel-icon"><Icon name="archive"/></span><h2>还没有房屋档案</h2><p>新建一套房屋开始看房，或从之前保存的备份恢复。</p></section>}
    {panel?.type === 'compare' && <Comparison houses={data.houses} facts={facts} fromHome={initialCompare} onClose={() => setPanel(undefined)}/>}
    {panel?.type === 'cost' && panelHouse && <CostsForm house={panelHouse} facts={facts[panelHouse.id]} onSaved={onRefresh} onClose={() => setPanel(undefined)}/>}
    {panel?.type === 'profile' && panelHouse && <GuideProfileForm house={panelHouse} onSaved={onRefresh} onClose={() => setPanel(undefined)}/>}
    {panel?.type === 'transfer' && (!panel.house || panelHouse) && <ArchiveTransfer house={panelHouse} onClose={() => setPanel(undefined)} onRestored={onRestored}/>}
  </>;
}
