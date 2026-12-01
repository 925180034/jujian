import { useId, useState } from 'react';
import threshold from '../design-systems/jujian/assets/brand/threshold.svg';
import { Dialog, Icon } from './Editor';
import { useContractWrite } from './ContractForms';
import type { House, RentalBudget } from './model';
import { phaseDetails, phaseLabels, phaseOf, type RentalPhase } from './rental-journey';
import { setRentalBudget, setRentalPhase, setRentalTask } from './store';
import './rental-journey.css';

interface JourneyProps {
  house: House;
  onArchive: () => void;
  onVisit: () => void;
  onContracts: () => void;
  onSpace: () => void;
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

function viewingFollowUp(phase: RentalPhase, house: House) {
  return phase === 'viewing' && (house.stage === '待复看' || house.stage === '谈判签约');
}

function nextAction(phase: RentalPhase, house: House) {
  if (viewingFollowUp(phase, house)) return '打开复看待办';
  return phaseDetails[phase].action;
}

function PhaseChooser({ house, onChanged, onClose }: SheetProps) {
  const current = phaseOf(house);
  const descriptionId = useId();
  const { busy, committed, error, run } = useContractWrite(onChanged);
  return <Dialog title="当前租房阶段" context={house.name} onClose={onClose} busy={busy}>
    <p className="muted journey-guide">选择这套房目前的阶段，首页会显示对应任务。每次看房的离场决定保存在到访记录里。</p>
    <div className="journey-choices">{phases.map(phase => <button key={phase} type="button"
      aria-label={phaseLabels[phase]} aria-describedby={descriptionId + phase} aria-pressed={phase === current}
      className="journey-choice" disabled={busy || committed} data-initial-focus={phase === current || undefined}
      onClick={() => {
        if (phase === current) onClose();
        else void run(() => setRentalPhase(house.id, phase, current), onClose);
      }}>
      <span><strong>{phaseLabels[phase]}</strong><small id={descriptionId + phase}>{nextAction(phase, house)}</small></span>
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

function TaskSheet({ house, phase, onChanged, onClose }: SheetProps & { phase: RentalPhase }) {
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
  const locked = busy || committed || phase !== currentPhase || house.stage === '已放弃';
  const tasks = phaseDetails[phase].tasks;
  const count = tasks.filter(([id]) => house.rentalTasks?.[phase + '/' + id]).length;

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
    {error && <p className="journey-feedback" role="alert">{error}</p>}
    {committed && error && <button type="button" className="text-button" disabled={busy}
      onClick={() => void run(async () => {})}>重试读取</button>}
    {savedNote && <p className="journey-feedback muted" role="status">{savedNote}</p>}
  </Dialog>;
}

function JourneyCard({ house, onArchive, onVisit, onContracts, onSpace, onChanged }: JourneyProps) {
  const [panel, setPanel] = useState<'phases' | RentalPhase>();
  const sectionId = useId();
  const phase = phaseOf(house);
  const details = phaseDetails[phase];
  const abandoned = house.stage === '已放弃';
  const revisit = viewingFollowUp(phase, house);
  const prepared = phase === 'prepare' && house.rentalBudget;
  const lead = abandoned ? '查看已保存的资料' : revisit ? '带着待办去复看' : details.lead;
  const detail = abandoned ? '这套房已放弃' : revisit ? '回顾现场记录与待问事项' : details.detail;
  function openAction() {
    if (abandoned || phase === 'viewing') onVisit();
    else if (phase === 'signing') onContracts();
    else if (phase === 'living') onSpace();
    else setPanel(phase);
  }
  return <section className="rental-journey" aria-labelledby={sectionId}>
    <div className="journey-head"><h1 id={sectionId}>当前租房计划</h1>
      {abandoned ? <span className="muted">已放弃</span> :
        <button className="journey-switch" type="button" aria-haspopup="dialog"
          aria-label={'切换租房阶段，当前' + phaseLabels[phase]} onClick={() => setPanel('phases')}>
          {phaseLabels[phase]}<Icon name="down"/></button>}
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
        {abandoned ? '查看房屋记录' : nextAction(phase, house)}<Icon name="arrow"/></button></div>
    </div>
    {panel === 'phases' && !abandoned && <PhaseChooser house={house} onChanged={onChanged} onClose={() => setPanel(undefined)}/>}
    {panel && panel !== 'phases' && <TaskSheet phase={panel} house={house} onChanged={onChanged} onClose={() => setPanel(undefined)}/>}
  </section>;
}

export function RentalJourney(props: JourneyProps) {
  return <JourneyCard key={props.house.id} {...props}/>;
}
