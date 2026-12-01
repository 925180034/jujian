import { useMemo, useState } from 'react';
import { Icon } from './Editor';
import { compareCharacters, compareVersions } from './contract-comparison';
import { scopeLabel, segmentLabel } from './contract-scope';
import type { ContractVersion, Quote } from './contract-model';

type ReadOriginal = (version: ContractVersion, quote: Quote) => void;

function ComparedScope({ version }: { version: ContractVersion }) {
  return <div><strong>V{version.number}</strong> · {scopeLabel(version)}
    {!!version.failedPages?.length && <p className="diff-missing">未读第 {version.failedPages.map(f => f.page).join('、')} 页</p>}
  </div>;
}

function ChangedText({ version, quote, parts, side, onRead }: {
  version: ContractVersion; quote: Quote; parts: ReturnType<typeof compareCharacters>; side: 'before' | 'after'; onRead: ReadOriginal;
}) {
  const [expanded, setExpanded] = useState(false);
  const index = version.segments.findIndex(segment => segment.id === quote.segmentId);
  const visibleParts = parts.filter(([kind]) => kind !== (side === 'before' ? 'add' : 'remove'));
  const shortened = visibleParts.some(([, chunk]) => chunk.length > 280);
  return <div className={'diff-side diff-' + side}>
    <button type="button" className="text-button" onClick={() => onRead(version,quote)}>
      <Icon name="pin"/>查看 V{version.number} {segmentLabel(version,index)}原文
    </button>
    <p>{visibleParts.map(([kind,chunk], i) => {
      const text = !expanded && chunk.length > 280 ? chunk.slice(0,136).replace(/[\uD800-\uDBFF]$/,'') + ' … ' +
        chunk.slice(-136).replace(/^[\uDC00-\uDFFF]/,'') : chunk;
      if (kind === 'remove') return <del key={i}>{text}</del>;
      if (kind === 'add') return <ins key={i}>{text}</ins>;
      return <span key={i}>{text}</span>;
    })}</p>
    {shortened && <button type="button" className="text-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? '收起长段文字' : '展开完整差异'}
    </button>}
  </div>;
}

const pageSize = 10;
function Differences({ before, after, onRead }: { before: ContractVersion; after: ContractVersion; onRead: ReadOriginal }) {
  const changes = useMemo(() => compareVersions(before, after), [before, after]);
  const [page,setPage] = useState(0);
  const pageCount = Math.ceil(changes.length / pageSize);
  return <>
    <div className="diff-scope"><ComparedScope version={before}/><ComparedScope version={after}/></div>
    <p className="muted diff-method">仅比较两版已导入的可读文字，跳过空行。段落按顺序对照，大段改写可整段标出。图片、签章和未读页请核对原件。节选或缺页时，增删仅代表已读范围的差别。</p>
    {changes.length ? <>
      <p className="diff-count">共 {changes.length} 处文字差异</p>
      <ol className="diff-rows" start={page * pageSize + 1}>{changes.slice(page * pageSize, (page + 1) * pageSize).map(({ before: old, after: next }, i) => {
        const parts = compareCharacters(old?.text ?? '', next?.text ?? '');
        return <li key={page * pageSize + i}><strong>{old && next ? '修改' : old ? '移除' : '新增'}</strong>
          {old && <ChangedText version={before} quote={old} parts={parts} side="before" onRead={onRead}/>}
          {next && <ChangedText version={after} quote={next} parts={parts} side="after" onRead={onRead}/>}
        </li>;
      })}</ol>
      {pageCount > 1 && <div className="diff-pagination"><button type="button" className="secondary-button" disabled={!page} onClick={() => setPage(page-1)}>上一组差异</button>
        <span>第 {page+1} / {pageCount} 组</span><button type="button" className="secondary-button" disabled={page+1===pageCount} onClick={() => setPage(page+1)}>下一组差异</button></div>}
    </> : <p className="diff-count">两版已导入的可读文字相同。</p>}
  </>;
}

export function ContractComparison({ version, versions, onRead }: { version: ContractVersion; versions: ContractVersion[]; onRead: ReadOriginal }) {
  const [open,setOpen] = useState(false);
  const alternatives = versions.filter(other => other.houseId === version.houseId && other.id !== version.id);
  const [otherId,setOtherId] = useState(alternatives.find(other => other.number < version.number)?.id ?? alternatives.at(-1)?.id);
  const other = alternatives.find(v => v.id === otherId) ?? alternatives[0];
  if (!other) return null;
  const [before,after] = version.number > other.number ? [other,version] : [version,other];
  return <section className="diff-panel" aria-label="合同版本对比">
    <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon name="contract"/>{open ? '收起版本对比' : '对比合同版本'}<span>V{before.number} → V{after.number}</span>
    </button>
    {open && <div className="diff-body">
      {alternatives.length > 1 && <label className="field">与 V{version.number} 对比的版本<select value={other.id} onChange={event => setOtherId(event.target.value)}>
        {alternatives.map(v => <option value={v.id} key={v.id}>V{v.number}</option>)}
      </select></label>}
      <Differences key={before.id + '/' + after.id} before={before} after={after} onRead={onRead}/>
    </div>}
  </section>;
}
