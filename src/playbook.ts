import type { Category } from './contract-model.ts';

const civil = 'https://www.court.gov.cn/zixun/xiangqing/233181.html';
const ordinance = 'https://xzfg.moj.gov.cn/front/law/detail?LawID=1774';
const maintenance = { label: '民法典第七百一十二、七百一十三条', region: '中国大陆', url: civil };
const rent = { label: '民法典第七百零四条', region: '中国大陆', url: civil };
const deposit = { label: '住房租赁条例第二、十条', region: '中国大陆城镇国有土地上的住房租赁', url: ordinance };
export const legalCheckedOn = '2026-12-01';

interface Guide {
  title: string;
  hint: string;
  action: string;
  signal: string;
  ask: string;
  clauses: { category: Category; question: string; law: typeof rent }[];
}

export const playbook: Guide[] = [
  { title: '用水与渗漏', hint: '打开水龙头，看看水槽下方和墙角。',
    action: '征得同意后放水，再观察下水接头和相邻柜板。', signal: '接头滴水、柜板鼓起，或墙角有水痕。',
    ask: '这个位置以前漏过水吗？如果要修，谁安排、最迟什么时候修好？',
    clauses: [{ category: '维修责任', question: '能把漏水位置、维修承担人和交房前的完成时间写进交接约定吗？', law: maintenance }] },
  { title: '噪声与采光', hint: '在卧室关窗听一会儿，记下看房时段。',
    action: '在床位附近开窗、关窗各听一会儿，记下时段和窗外遮挡。', signal: '关窗后仍能听见持续噪声，或白天需要长时间开灯。',
    ask: '可以在工作日晚间再来听一次吗？如果入住后想提前退租，怎么商量？',
    clauses: [{ category: '提前退租', question: '提前搬离要提前多久通知、怎样交接、费用如何结算？', law: { label: '民法典第五百六十二条', region: '中国大陆', url: civil } }] },
  { title: '家电与维修', hint: '试开空调，问清维修联系人和费用。',
    action: '请对方演示空调或热水器，记下当时实际试用的模式和结果。', signal: '开机后没有预期效果，或维修时间和费用只有口头说法。',
    ask: '自然损坏后谁联系师傅？上门费、材料费分别由谁付？',
    clauses: [{ category: '维修责任', question: '设备自然损坏时，能写明报修联系人、响应时间及费用承担吗？', law: maintenance }] },
  { title: '租金与额外费用', hint: '分别记下月租、押金和另收的费用。',
    action: '把月租、物业、宽带和水电单价分开问，请对方说明最近账单的计价方式。', signal: '口头说全包，但合同另列费用；或只说退押金，没写退款时间。',
    ask: '哪些费用包含在月租里？交接后几天退押金，哪些情况会扣款？',
    clauses: [{ category: '租金押金', question: '能写明押金金额、交接后退款期限以及可以扣款的情形吗？', law: deposit },
      { category: '额外费用', question: '物业、宽带和水电分别由谁承担，单价与账单怎样核对？', law: rent }] },
];
