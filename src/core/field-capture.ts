import type { Check, NoteKind } from '../model.ts';

export function splitFieldNotes(text: string, checks: Pick<Check, 'id' | 'title'>[], selectedId: string) {
  const topics: [RegExp, string][] = [
    [/租金|物业|押金|水费|电费|宽带|中介费|付款|报价/, '租金与额外费用'],
    [/空调|家电|冰箱|维修|热水器/, '家电与维修'],
    [/漏水|渗水|水龙头|下水/, '用水与渗漏'],
    [/噪声|噪音|隔音|采光|朝向/, '噪声与采光'],
  ];
  return text.split(/[。；;！!？?\n]+|[，,](?=\s*(?:另外|而且|房东|中介|业主|物业|月租|租金|押金|水费|电费|宽带|空调|厨房|窗|墙|我看))/u)
    .map(line => line.trim()).filter(Boolean).map(body => {
      const speaker = body.match(/(房东|中介|业主|管家|出租人)(?:说|答应|承诺|表示|会|负责)/)?.[1] ?? '';
      const topic = topics.find(([pattern]) => pattern.test(body))?.[1];
      return {
        body, speaker, kind: (speaker ? '对方承诺' : '现场观察') as NoteKind,
        checkId: checks.find(check => check.title === topic)?.id ?? selectedId,
      };
    });
}
