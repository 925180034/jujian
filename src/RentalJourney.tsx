import type { RiskPage } from './HouseRiskTools';
import { riskBookSummary } from './core/risk-book';
import { useId, useState } from 'react';
import threshold from '../design-systems/jujian/assets/brand/threshold.svg';
import { Dialog, Icon } from './Editor';
import { useContractWrite } from './ContractForms';
import { TenancyEvidence } from './TenancyEvidence';
import { handoverRows } from './handover';
import type { House, RentalBudget, ViewState } from './model';
import {
  contractBlockReason, isOccupancyPhase, journeyAction, pendingReview, type PendingReview,
  phaseDetails, phaseLabels, phaseOf, stageOf, type RentalPhase,
} from './rental-journey';
import { setHandoverAccepted, setRentalBudget, setRentalPhase, setRentalTask } from './store';
import './rental-journey.css';

interface JourneyProps {
  house: House;
  data: ViewState;
  onArchive: () => void;
  onVisit: () => void;
  onTodos: () => void;
  onContracts: () => void;
  onSpace: () => void;
  onReport: () => void;
  onTool: (page: RiskPage) => void;
  onChanged: () => Promise<void>;
}
type SheetProps = Pick<JourneyProps, 'house' | 'onChanged'> & { onClose: () => void };

const phases = Object.keys(phaseLabels) as RentalPhase[];
const budgetFields = [
  ['rent', '首月租金（元）'],
  ['deposit', '押金（元）'],
  ['extras', '搬家及杂费（元）'],
] as const;

function amount(value: number) {
  return '¥' + value.toLocaleString('zh-CN');
}

function PhaseChooser({ house, review, onContracts, onChanged, onClose }: SheetProps & { review?: PendingReview; onContracts: () => void }) {
  const current = phaseOf(house);
  const [acknowledged, setAcknowledged] = useState('');
  const signature = JSON.stringify(review);
  const needsConsent = !!review && acknowledged !== signature;
  const descriptionId = useId();
  const { busy, committed, error, run } = useContractWrite(onChanged);
  return <Dialog title="当前租房阶段" context={house.name} onClose={onClose} busy={busy}>
    <p className="muted journey-guide">选择这套房目前的阶段，首页会显示对应任务。</p>
    {review && <div className="journey-guide"><p>{contractBlockReason(review.questions.length)}</p>
      <ul>{review.questions.map(row => <li key={row.id}>{row.question}</li>)}</ul>
      <label><input type="checkbox" checked={!needsConsent} onChange={e => setAcknowledged(e.target.checked ? signature : '')}/>
        我已了解以上待核实事项，按实际情况登记阶段</label>
      <button type="button" className="text-button" onClick={onContracts}>去核对合同<Icon name="arrow"/></button></div>}
    <div className="journey-choices">{phases.map(phase => <button key={phase} type="button"
      aria-label={phaseLabels[phase]} aria-describedby={descriptionId + phase} aria-pressed={phase === current}
      className="journey-choice" disabled={busy || committed || (needsConsent && phase !== current && isOccupancyPhase(phase))}
      data-initial-focus={phase === current || undefined}
      onClick={() => {
        if (phase === current) onClose();
        else void run(() => setRentalPhase(house.id, phase, stageOf(house), !needsConsent ? review : undefined), onClose);
      }}>
      <span><strong>{phaseLabels[phase]}</strong><small id={descriptionId + phase}>
        {needsConsent && phase !== current && isOccupancyPhase(phase) ? '请先阅读上方待核实事项' : phaseDetails[phase].action}
      </small></span>
      <Icon name={phase === current ? 'check' : 'next'}/>
    </button>)}</div>
    {error && <p className="journey-feedback" role="alert">{error}</p>}
    {committed && error && <button type="button" className="text-button" disabled={busy}
      onClick={() => void run(async () => {}, onClose)}>重试读取</button>}
  </Dialog>;
}

function budgetInputs(budget?: RentalBudget) {
  return {
    rent: budget?.rent.toString() ?? '', deposit: budget?.deposit.toString() ?? '', extras: budget?.extras.toString() ?? '',
  };
}

function TaskSheet({ house, phase, visits, version, onChanged, onClose }: SheetProps & { phase: RentalPhase; version?: ViewState['contracts'][number]; visits: ViewState['visits'] }) {
  const [draft, setDraft] = useState<{ inputs: ReturnType<typeof budgetInputs>; base?: RentalBudget }>();
  const [savedNote, setSavedNote] = useState('');
  const { busy, committed, error, clearError, run } = useContractWrite(onChanged);
  const inputs = draft?.inputs ?? budgetInputs(house.rentalBudget);
  const budget = { rent: Number(inputs.rent), deposit: Number(inputs.deposit), extras: Number(inputs.extras) };
  const valid = budgetFields.some(([key]) => inputs[key] !== '') &&
    budgetFields.every(([key]) => Number.isSafeInteger(budget[key]) && budget[key] >= 0 && budget[key] <= 9999999);
  const changedElsewhere = draft && budgetFields.some(([key]) => house.rentalBudget?.[key] !== draft.base?.[key]);
  const matchesSaved = budgetFields.every(([key]) => house.rentalBudget?.[key] === budget[key]);
  const currentPhase = phaseOf(house);
  const locked = busy || committed || phase !== currentPhase || stageOf(house) === '已放弃';
  const tasks = phaseDetails[phase].tasks;
  const count = tasks.filter(([id]) => house.rentalTasks?.[phase + '/' + id]).length;
  const delivery = phase === 'movein' ? handoverRows(house, visits) : [];

  return <Dialog title="阶段清单" context={house.name + ' · ' + phaseLabels[phase]} onClose={onClose} busy={busy}>
    {currentPhase !== phase && <p className="muted" role="status">这套房已切换到「{phaseLabels[currentPhase]}」。关闭后可查看当前阶段。</p>}
    {phase === 'prepare' && <form className="journey-budget" onSubmit={event => {
      event.preventDefault();
      if (locked || !draft || !valid) return;
      setSavedNote('');
      void run(() => setRentalBudget(house.id, budget, house.rentalBudget), () => {
        setDraft(undefined);
        setSavedNote('预算已保存。');
      });
    }}>
      <div className="journey-amounts">{budgetFields.map(([key, label]) => <label key={key} className="field">{label}
        <input type="number" inputMode="numeric" min="0" max="9999999" step="1" placeholder="0"
          disabled={locked} value={inputs[key]} onChange={event => {
            clearError();
            setSavedNote('');
            const base = draft && !matchesSaved ? draft.base : house.rentalBudget;
            setDraft({ base, inputs: { ...inputs, [key]: event.target.value } });
          }}/>
      </label>)}</div>
      <p className="journey-total"><span>预计入住费用</span><strong>{valid ? amount(budget.rent + budget.deposit + budget.extras) : '待核算'}</strong></p>
      {changedElsewhere && !matchesSaved && house.rentalBudget && <p className="muted" role="status">
        本机预算已更新为首月租金 {amount(house.rentalBudget.rent)}、押金 {amount(house.rentalBudget.deposit)}、搬家及杂费 {amount(house.rentalBudget.extras)}。请核对后再保存。
      </p>}
      <button type="submit" className="secondary-button" disabled={locked || !valid || !draft || matchesSaved}>
        {changedElsewhere && !matchesSaved ? '确认使用填写的预算' : '保存预算'}
      </button>
    </form>}
    <div className="journey-task-heading"><h3>{phase === 'prepare' ? '预算准备' : phaseDetails[phase].lead}</h3>
      <span>已完成 {count} / {tasks.length} 项</span></div>
    <div className="journey-tasks">{tasks.map(([id, label]) => <label key={id}>
      <input type="checkbox" checked={!!house.rentalTasks?.[phase + '/' + id]} disabled={locked}
        onChange={event => {
          const done = event.target.checked;
          setSavedNote('');
          void run(() => setRentalTask(house.id, phase, id, done));
        }}/><span>{label}</span>
    </label>)}</div>
    {(phase === 'movein' || phase === 'leaving') && <TenancyEvidence houseId={house.id} phase={phase} locked={locked} version={version}/>}
    {delivery.length > 0 && <section className="journey-handover" aria-label="现场承诺验收">
      <h3>现场承诺验收</h3><p className="muted">当面检查落实情况后勾选。书面条款的核实依据请到合同页记录。</p>
      <div className="journey-tasks">{delivery.map(row => <label key={row.findingId + '/' + row.sourceRevision}>
        <input type="checkbox" disabled={locked || row.historical} checked={row.accepted}
          onChange={event => {
            const accepted = event.target.checked;
            void run(() => setHandoverAccepted(house.id, row.findingId, row.sourceRevision, accepted, row.revision));
          }}/>
        <span><strong>{row.body}</strong><small>{row.historical ? '旧版验收记录' : '对方承诺'} ·
          {' '}{new Date(row.sourceCreatedAt).toLocaleDateString('zh-CN')} · {row.checkTitle} · 原记录第 {row.sourceRevision} 版
          {row.speaker && ' · ' + row.speaker}</small></span>
      </label>)}</div>
    </section>}
    {error && <p className="journey-feedback" role="alert">{error}</p>}
    {committed && error && <button type="button" className="text-button" disabled={busy}
      onClick={() => void run(async () => {})}>重试读取</button>}
    {savedNote && <p className="journey-feedback muted" role="status">{savedNote}</p>}
  </Dialog>;
}

function JourneyCard({ house, data, onArchive, onVisit, onTodos, onContracts, onSpace, onTool, onReport, onChanged }: JourneyProps) {
  const [panel, setPanel] = useState<'phases' | RentalPhase>();
  const sectionId = useId();
  const phase = phaseOf(house);
  const stage = stageOf(house);
  const abandoned = stage === '已放弃';
  const phaseName = stage === '待复看' ? stage : phaseLabels[phase];
  const risk = riskBookSummary(house.riskBook);
  const prepared = phase === 'prepare' && house.rentalBudget;
  const { destination, lead, detail, action } = journeyAction(house, data);
  function openAction() {
    if (destination === 'todos') onTodos();
    else if (destination === 'visit') onVisit();
    else if (destination === 'contracts') onContracts();
    else if (destination === 'space') onSpace();
    else setPanel(phase);
  }
  return <section className="rental-journey" aria-labelledby={sectionId}>
    <div className="journey-head"><h1 id={sectionId}>当前租房计划</h1>
      {abandoned ? <span className="muted">已放弃</span> :
        <button className="journey-switch" type="button" aria-haspopup="dialog"
          aria-label={'切换租房阶段，当前' + phaseName} onClick={() => setPanel('phases')}>
          {phaseName}<Icon name="down"/></button>}
    </div>
    <div className="journey-card">
      <div className="journey-info">
        <button type="button" className="journey-archive" onClick={onArchive}>返回房屋档案<Icon name="up"/></button>
        <h2>{house.name}</h2>
        <p className="muted">{new Date(house.createdAt).toLocaleDateString('zh-CN')} 建档</p>
        {phase === 'prepare' && <p className="journey-budget-summary">预计入住费用
          <strong>{prepared ? amount(prepared.rent + prepared.deposit + prepared.extras) : '待核算'}</strong></p>}
      </div>
      <div className="journey-art" aria-hidden="true"><img src={threshold} alt=""/></div>
      <div className="journey-action"><div>
        <span><Icon name={phase === 'viewing' ? 'calendar' : 'list'}/>{detail}</span><strong>{lead}</strong>
      </div><button type="button" className="journey-cta" onClick={openAction}>
        {action}<Icon name="arrow"/></button></div>
    </div>
    {!abandoned && <div className="journey-related">
      {(phase === 'prepare' || phase === 'viewing' || phase === 'signing') && <button className="text-button" onClick={() => onTool('payment')}>付款前核对</button>}
      <button className="text-button" onClick={() => onTool('risks')}>{phaseLabels[phase]}避坑清单</button>
      {(phase === 'movein' || phase === 'leaving') && <button className="text-button" onClick={() => onTool('deposit')}>押金结算</button>}
      {phase === 'leaving' && <button className="text-button" onClick={onReport}>退租材料目录</button>}
      {risk.open > 0 && <button className="text-button" onClick={() => onTool('riskFollow')}>继续跟进 {risk.open} 项{risk.critical > 0 && ' · 含红线'}</button>}
      {isOccupancyPhase(phase) && pendingReview(data.contractItems, data.contracts[0]?.id) && <button className="text-button" onClick={onContracts}>继续核实合同事项</button>}
    </div>}
    {panel === 'phases' && !abandoned && <PhaseChooser house={house}
      review={pendingReview(data.contractItems, data.contracts[0]?.id)} onContracts={onContracts}
      onChanged={onChanged} onClose={() => setPanel(undefined)}/>}
    {panel && panel !== 'phases' && <TaskSheet phase={panel} house={house} visits={data.visits} version={data.contracts[0]} onChanged={onChanged} onClose={() => setPanel(undefined)}/>}
  </section>;
}

export function RentalJourney(props: JourneyProps) {
  return <JourneyCard key={props.house.id} {...props}/>;
}
