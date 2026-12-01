import { useRef, useState } from 'react';
import { Dialog, Icon } from './Editor';
import { landlordQuestions } from './landlord-checklist';
import type { ViewState } from './model';

export function LandlordChecklist({ data }: { data: ViewState }) {
  const [draft, setDraft] = useState<{ key: string; text?: string }>();
  const [status, setStatus] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  if (!data.house) return null;
  const house = data.house;
  const version = data.contracts.find(v => v.houseId === house.id);
  const key = house.id + '/' + (version?.id ?? '');
  function generate() {
    const questions = landlordQuestions(data);
    const text = questions.length ? [
      `您好，关于「${house.name}」，有几件事想和您确认：`,
      ...questions.map((question, i) => `${i + 1}. ${question}`),
      '麻烦您有空时回复一下，谢谢！',
    ].join('\n\n') : undefined;
    setStatus('');
    setDraft({key, text});
  }
  async function copy() {
    if (!draft?.text?.trim()) return;
    try {
      await navigator.clipboard.writeText(draft.text);
      setStatus('已复制，可在微信对话中粘贴。');
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus('已选中文字，请使用系统的复制操作。');
    }
  }
  return <>
    <button type="button" className="secondary-button" onClick={generate}><Icon name="chat"/>生成房东沟通清单</button>
    {draft?.key === key && <Dialog title="房东沟通清单" context={house.name + (version ? ' · 合同 V' + version.number : ' · 看房记录')} onClose={() => setDraft(undefined)}>
      <div className="form-stack">
        {draft.text !== undefined ? <>
          <label className="field">发给房东的微信文字
            <textarea ref={input} rows={10} value={draft.text} onChange={event => {
              setDraft({ ...draft, text: event.target.value });
              setStatus('');
            }}/>
          </label>
          <p className="muted">可先改成自己的说法，再复制到微信。</p>
          <button className="primary-button" type="button" disabled={!draft.text.trim()} onClick={() => void copy()}>复制微信文字</button>
        </> : <p>目前没有待沟通的记录。记下一条现场承诺、选入复看待办或保存合同待问后，可以在这里生成文字。</p>}
        {status && <p role="status">{status}</p>}
      </div>
    </Dialog>}
  </>;
}
