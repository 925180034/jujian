import { legalCheckedOn, playbook } from './playbook';
import type { Category } from './contract-model';

function Clause({ clause }: { clause: typeof playbook[number]['clauses'][number] }) {
  return <p className="guide-source"><a href={clause.law.url} target="_blank" rel="noreferrer">{clause.law.label}</a>
    {' · '}{clause.law.region}{' · 核验于 '}{legalCheckedOn}</p>;
}

export function FieldPlaybook({ title }: { title: string }) {
  const guide = playbook.find(row => row.title === title);
  if (!guide) return null;
  return <details className="decision-guide"><summary>怎么查、发现异常怎么问</summary>
    <dl><dt>现场试一试</dt><dd>{guide.action}</dd><dt>留意这些现象</dt><dd>{guide.signal}</dd>
      <dt>可以这样问</dt><dd>{guide.ask}</dd></dl>
    {guide.clauses.map(c => <div key={c.category}><strong>签约核对 · {c.category}</strong><p>{c.question}</p><Clause clause={c}/></div>)}
  </details>;
}

export function ContractPlaybook({ onPick }: { onPick?: (category: Category, question: string) => void }) {
  return <details className="decision-guide"><summary>从看房发现选择核对问题</summary>
    {playbook.map(g => <section key={g.title}><h3>{g.title}</h3><p>{g.signal}</p>
      {g.clauses.map(c => <div key={c.category}><p>{c.question}</p><Clause clause={c}/>
        {onPick && <button className="text-button" type="button" onClick={() => onPick(c.category, c.question)}>用这句问{c.category}</button>}</div>)}
    </section>)}</details>;
}
