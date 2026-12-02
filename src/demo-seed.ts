import type { House } from './model';
import { catalogVersion } from './core/risk-catalog-sources';
import { openViewingDatabase } from './store';
import type { DecisionCosts } from './decision-model';
import type { GuideProfile } from './playbook';
import { isDemo } from './storage-context';
import archive from '../experiments/tenant-trials/demo-archive.json';

// Synthetic quotes for comparing the two similarly named listings in a fresh demo.
const exampleCosts: Record<string, DecisionCosts> = {
  '桂花里 302': { rent: 2500, property: 100, broadband: 0, waterUnits: 4, waterRate: 3, powerUnits: 90, powerRate: 0.6, waterTariff: '居民', powerTariff: '居民',
    deposit: 2500, prepaidMonths: 3, agencyFee: 1250, signingExtras: 0, termMonths: 12, referenceWaterRate: 5, referencePowerRate: 1.2,
    exitMonth: 6, exitClause: '试算示例：提前一个月通知，赔一个月租金，余下租金退回。', exitPenalty: 1, penaltyUnit: '个月月租', lostPrepayment: 0 },
  '桂花里 320': { rent: 2400, property: 180, broadband: 60, waterUnits: 4, waterRate: 5, powerUnits: 90, powerRate: 1.2, waterTariff: '商业', powerTariff: '商业',
    deposit: 4800, prepaidMonths: 1, agencyFee: 0, signingExtras: 300, termMonths: 12, referenceWaterRate: 3, referencePowerRate: 0.6,
    exitMonth: 6, exitClause: '试算示例：提前搬离按约付 800 元，余下租金退回。', exitPenalty: 800, penaltyUnit: '元', lostPrepayment: 0 },
};
const exampleProfiles: Record<string, GuideProfile> = {
  '桂花里 302': { housingType: '整租', area: '北京朝阳' },
  '桂花里 320': { housingType: '长租公寓', area: '北京朝阳' },
};

// The demo is a separate database. Every note here is fictional and tied to a known demo house.
const sampleLiving:Record<string,NonNullable<House['livingExperience']>> = {
  '南苑 502': {revision:1,commuteMinutes:50,privateBathroom:true,observations:[
    {id:'south-bedroom',room:'卧室',dimension:'quiet',period:'night',source:'observed',effect:'negative',
      observedAt:'2026-11-28T13:20:00.000Z',window:'closed',note:'卧室临主路，关窗后仍听见公交车驶过。',remedy:'fixed'},
    {id:'south-sun',room:'卧室',dimension:'light',period:'noon',source:'observed',effect:'positive',
      observedAt:'2026-11-28T04:15:00.000Z',note:'中午关灯后，书桌上能看清纸上的字。',conditions:'晴天'},
  ]},
  '新桥巷 201': {revision:1,commuteMinutes:25,observations:[
    {id:'bridge-bedroom',room:'卧室',dimension:'quiet',period:'night',source:'observed',effect:'positive',
      observedAt:'2026-11-29T13:20:00.000Z',window:'closed',note:'在床头关窗听了几分钟，这一晚没有明显车声。'},
    {id:'bridge-parcel',room:'小区门口',dimension:'convenience',period:'evening',source:'reported',effect:'neutral',
      observedAt:'2026-11-29T10:10:00.000Z',reportedBy:'中介',note:'中介说驿站晚上九点关门，还没走过去确认。'},
  ]},
  '桂花里 320': {revision:1,commuteMinutes:32,observations:[
    {id:'gui320-day',room:'卧室',dimension:'quiet',period:'noon',source:'observed',effect:'positive',
      observedAt:'2026-11-30T04:30:00.000Z',window:'closed',note:'午间关窗后比较安静，尚未在晚间来过。'},
  ]},
  '桂花里 302': {revision:1,commuteMinutes:48,observations:[
    {id:'gui302-bed',room:'卧室',dimension:'quiet',period:'night',source:'observed',effect:'positive',
      observedAt:'2026-11-30T13:25:00.000Z',window:'closed',note:'晚间关窗坐在床边，当时没有听到明显的街道车声。'},
    {id:'gui302-privacy',room:'卧室',dimension:'privacy',period:'morning',source:'observed',effect:'negative',
      observedAt:'2026-12-01T00:10:00.000Z',note:'窗帘拉到底还有一条光缝，房东同意自行加装遮光帘。',remedy:'self',improvementBudget:120},
  ]},
};

function exampleHouseDetails(house: {id:string;name:string;createdAt:number}): Partial<House> {
  if (house.name === '新桥巷 201') {
    const finding = archive.findings.find(f => f.houseId === house.id && f.body.includes('换掉漏水的龙头'));
    if (finding) return { riskBook: {tags:[],events:[{id:'example-tap', ruleId:'SIGN-15', stage:'VIEW', status:'待核实',
      fact:'厨房龙头漏水，交钥匙时需要试水验收。', material:'现场承诺', nextStage:'MOVE', at:finding.createdAt, catalogVersion,
      proof:{kind:'finding',id:finding.id,revision:finding.revision,label:finding.body}}]} };
  }
  const costs = exampleCosts[house.name];
  if (!costs) return {};
  const base = {kind:'quote' as const, field:'rent' as const, unit:'元/月' as const, on:'2026-12-01', enteredAt:house.createdAt};
  return { decisionCosts:costs, guideProfile:exampleProfiles[house.name], rentalLedger:{events:[
    {...base,id:'example-ad-rent',stage:'advert',amount:house.name === '桂花里 320' ? 2100 : costs.rent!,period:'首月',source:'虚构广告中的首月报价'},
    {...base,id:'example-site-rent',stage:'onsite',amount:costs.rent!,period:'第2个月起',source:'虚构现场报价，常规月租'},
  ]} };
}

// Captured from the five scripted trials with synthetic houses and contract excerpts.
export async function prepareDemo() {
  if (!isDemo) throw new Error('模拟资料只可写入演示档案。');
  const db = await openViewingDatabase();
  const tables = ['houses', 'visits', 'checks', 'findings', 'todos', 'contracts', 'contractItems'] as const;
  try {
    const tx = db.transaction([...tables, 'deletedHouses'], 'readwrite');
    try {
      const existing = await tx.objectStore('houses').count();
      const deleted = await tx.objectStore('deletedHouses').count();
      if (existing === 0 && deleted === 0) {
        for (const table of tables) {
          const store = tx.objectStore(table);
          for (const row of archive[table]) {
            // The checked-in JSON snapshot uses these stores' persisted enum strings.
            const example = table === 'houses' && 'name' in row ? { ...row, ...exampleHouseDetails(row) } : row;
            await store.add(example as Parameters<typeof store.add>[0]);
          }
        }
      }
      for (const row of archive.houses) {
        const living = sampleLiving[row.name];
        if (!living) continue;
        const saved = await tx.objectStore('houses').get(row.id);
        if (saved && !saved.livingExperience) await tx.objectStore('houses').put({...saved,livingExperience:living});
      }
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* The failed request can already have aborted it. */ }
      await tx.done.catch(() => {});
      throw error;
    }
  } finally {
    db.close();
  }
}
