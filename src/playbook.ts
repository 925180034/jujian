import type { Category } from './contract-model.ts';

export const housingTypes = ['整租', '合租', '转租', '长租公寓', '城中村'] as const;
export interface GuideProfile {
  housingType?: typeof housingTypes[number];
  area?: string;
  heating?: boolean;
}
export function validGuideProfile(value: unknown): value is GuideProfile {
  return !!value && Object.prototype.toString.call(value) === '[object Object]' && Object.entries(value).every(([key, v]) => {
    if (key === 'area') return typeof v === 'string' && !!v.trim() && v.length <= 60;
    if (key === 'heating') return typeof v === 'boolean';
    return key === 'housingType' && housingTypes.includes(v);
  });
}
export function sameGuideProfile(a: GuideProfile = {}, b: GuideProfile = {}) {
  return a.area === b.area && a.heating === b.heating && a.housingType === b.housingType;
}
interface ProfileGuide {
  title: string;
  check: string;
  action: string;
  question: string;
  category: Category;
}
const rentalGuides: Record<typeof housingTypes[number], ProfileGuide[]> = {
  整租: [{ title: '整套交付范围', check: '家电与维修', category: '维修责任',
    action: '按房间点清要留下的家具家电，试用后把现状与损坏位置拍入交接清单。',
    question: '哪些家具、车位或储物间随房交付？现有损坏由谁在什么时候处理？' }],
  合租: [{ title: '合租分摊与退租', check: '租金与额外费用', category: '额外费用',
    action: '问清在住人数、各房间计量和公共区域用量。找一张近期账单，试算自己应付的份额。',
    question: '公共水电、清洁费按人还是按房间分摊？有人搬走或出现空房时怎么结算？' },
    { title: '合租公共空间', check: '噪声与采光', category: '提前退租',
      action: '在卧室关门听听走廊动静，查看厨房、卫生间和门锁，并问室友作息。',
      question: '如果室友变更或需要提前搬走，要怎样通知、换租和交接？' }],
  转租: [{ title: '转租授权与剩余租期', check: '租金与额外费用', category: '租金押金',
    action: '请转租人出示原租约、可转租的书面依据和出租人联系方式，逐一核对房间、起止日期与收款人。',
    question: '能一起核对房东同意转租的书面依据和剩余租期，并写清谁收租、到期由谁退押金吗？' }],
  长租公寓: [{ title: '运营方、服务费与付租方式', check: '租金与额外费用', category: '额外费用',
    action: '比对门店、合同与收款方名称，请对方拆开房租、服务费、保洁和水电，并说明是否涉及分期贷款。',
    question: '合同签给谁、钱付给谁？服务费分别收多少，换房或提前退租时剩余费用怎么退？' },
    { title: '公寓设备报修', check: '家电与维修', category: '维修责任',
      action: '请管家演示报修入口，问清夜间漏水或停电时的联系人。',
      question: '运营方更换管家后找谁报修，上门时效和收费项目能写进附件吗？' }],
  城中村: [{ title: '分表读数与水电加收', check: '租金与额外费用', category: '额外费用',
    action: '找到这间房对应的水电分表，拍下表号和读数，请对方出示近期原始账单、单价和公摊明细。',
    question: '房间分表怎么抄，公共用电、损耗和其他加收怎么算？每期能核对原始账单吗？' },
    { title: '高峰用水与排水', check: '用水与渗漏', category: '维修责任',
      action: '约在晚间用水高峰再试一次水压，观察卫生间和楼道雨天排水痕迹。',
      question: '持续水压不足或雨天返水时，谁负责联系维修、承担费用？' }],
};
const heatingGuide: ProfileGuide = { title: '采暖方式与跨季结算', check: '家电与维修', category: '额外费用',
  action: '核对集中供暖、壁挂炉或空调等实际热源，请对方出示上个采暖季的账单，确认设备状态。',
  question: '供热时间、采暖费、燃气费和检修费由谁承担？租期跨采暖季时按什么方式分摊？' };
export function profileGuides(profile: GuideProfile = {}, check?: string) {
  const guides = profile.housingType ? [...rentalGuides[profile.housingType]] : [];
  if (profile.area) guides.push({ title: profile.area + ' · 本地账单', check: '租金与额外费用', category: '额外费用',
    action: '请对方出示本地址近期水电账单或缴费页面，核对用量、计价类别和实际收款方。',
    question: '这套房用居民还是商业计价？能按本地址账单写明水电单价、结算周期和分摊方式吗？' });
  const coldArea = /北京|天津|河北|山西|内蒙古|辽宁|吉林|黑龙江|山东|河南|陕西|甘肃|宁夏|青海|新疆|沈阳|长春|哈尔滨|石家庄|太原|呼和浩特|济南|青岛|郑州|西安|兰州|银川|西宁|乌鲁木齐/;
  if (profile.heating ?? coldArea.test(profile.area ?? '')) guides.push(heatingGuide);
  return check ? guides.filter(guide => guide.check === check) : guides;
}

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
