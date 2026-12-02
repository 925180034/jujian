import type { House } from '../model.ts';
import { feeFields, listingCandidates, units, type FeeOffer } from './rental-ledger.ts';

export interface ListingIdentity {
  name: string;
  address: string;
  room: string;
  channel: string;
}

export interface CandidateSource extends ListingIdentity {
  id: string;
  recordedAt: number;
  transcript: string;
  offers: FeeOffer[];
  fileName?: string;
  imageHash?: string;
  preview?: string;
}

const channelNames = /贝壳找房|贝壳|链家|小红书|闲鱼|安居客|自如|58同城|房天下|豆瓣|微信/;
const compact = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\s·•,，.-]/gu,'');
const roomSuffix = /(?:^|[^\d])([a-z]?\d{2,5}[a-z]?)\s*(?:室|房间|房|户)$/iu;
const roomAtEnd = /(?:\s|·|栋|幢|座|单元|号楼|小区|公寓|里|苑|庭|园)\s*([a-z]?\d{2,5}[a-z]?)$/iu;
const getRoom = (line: string) => (roomSuffix.exec(line) ?? roomAtEnd.exec(line))?.[1] ?? '';
function addressPart(value: string, room: string) {
  const normalized = value.normalize('NFKC').trim();
  if (!room) return normalized;
  // Compare literal room strings so manually entered room labels are safe.
  const bare = normalized.replace(/(?:房间|房|室|户)$/u,'').trimEnd();
  return bare.toLowerCase().endsWith(room.toLowerCase()) ? bare.slice(0,-room.length).replace(/[\s·-]+$/u,'') : normalized;
}

export function extractListing(text: string) {
  const lines = text.slice(0,20000).normalize('NFKC').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean);
  function labeled(label: string) {
    const pattern = new RegExp('^(?:'+label+')\\s*[:：]\\s*(.+)$','u');
    for (const line of lines) {
      const match = pattern.exec(line);
      if (match) return match[1].trim();
    }
    return '';
  }
  const address = labeled('详细地址|房屋地址|房源地址|地址|小区名称|小区|楼盘');
  const channel = labeled('渠道|来源|平台') || text.match(channelNames)?.[0] || '';
  const title = labeled('房源名称|房源简称|房源|名称|标题') || lines.find(line =>
    line.length <= 70 && !line.includes(':') && !line.includes('：') &&
    !channelNames.test(line) && !/[￥¥㎡]|元[/／]|租金|月租|押金|物业费|付款|押[一二三\d]|[一二三四\d]室[一二三\d]厅/u.test(line));
  const room = labeled('房间号|房号|室号|门牌号|门牌').replace(/\s*(?:房间|房|室|户)$/u,'') || getRoom(address) || getRoom(title || '');
  const name = title || [address, !getRoom(address) && room].filter(Boolean).join(' ');
  return {name:name.slice(0,100),address:addressPart(address || (room ? name : ''), room).slice(0,200),
    room:room.slice(0,80),channel:channel.slice(0,100), offers:listingCandidates(text)};
}

type Identity = Pick<CandidateSource,'name'|'room'|'address'|'imageHash'>;
export function candidateMatches(input: Identity, houses: readonly House[]) {
  const result: {house: House; reasons: string[]; roomConflict: boolean}[] = [];
  for (const house of houses) {
    const reasons = new Set<string>();
    let roomConflict = false;
    const prior = house.candidateSources ?? [];
    const oldRoom = getRoom(house.name.normalize('NFKC'));
    const archiveName = {name:house.name,address:addressPart(house.name,oldRoom),room:oldRoom};
    for (const old of [...prior, archiveName] as Identity[]) {
      const sameImage = Boolean(input.imageHash && input.imageHash === old.imageHash);
      const sameAddress = Boolean(compact(input.address) && compact(input.address) === compact(old.address));
      const sameName = Boolean(compact(input.name) && compact(input.name) === compact(old.name));
      if (!sameImage && !sameAddress && !sameName) continue;
      if (sameImage) reasons.add('截图文件相同');
      if (sameAddress) reasons.add('地址或小区相同');
      if (sameName) reasons.add('房源简称相同');
      if (input.room && old.room) {
        if (compact(input.room) === compact(old.room)) reasons.add('房号相同');
        else {roomConflict = true; reasons.add('房号不同，请核对');}
      }
    }
    if (reasons.size) result.push({house,reasons:[...reasons],roomConflict});
  }
  return result;
}

const isObject = (v: unknown): v is Record<string,unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const string = (v:unknown, max:number): v is string => typeof v === 'string' && v.length <= max;
const required = (v:unknown, max:number): v is string => string(v,max) && !!v.trim();
const allowed = (v: Record<string,unknown>, keys: string[]) => Object.keys(v).every(k => keys.includes(k));
function validOffer(value: unknown) {
  return isObject(value) && allowed(value,['field','unit','amount','period']) && typeof value.field === 'string' && Object.hasOwn(feeFields,value.field) &&
    units.some(unit=>value.unit===unit) && typeof value.amount === 'number' && Number.isFinite(value.amount) &&
    value.amount >= 0 && value.amount <= 99_999_999 && Number(value.amount.toFixed(4)) === value.amount && required(value.period,120);
}
function validSource(value: unknown): value is CandidateSource {
  return isObject(value) && allowed(value,['id','recordedAt','name','address','room','channel','transcript','offers','fileName','imageHash','preview']) &&
    required(value.id,160) && required(value.name,100) && string(value.address,200) && string(value.room,80) && required(value.channel,100) &&
    Number.isSafeInteger(value.recordedAt) && Number(value.recordedAt) >= 0 && Number(value.recordedAt) <= 8640000000000000 &&
    string(value.transcript,20000) && (value.fileName !== undefined || Boolean(value.transcript.trim())) &&
    (value.fileName === undefined || required(value.fileName,255)) &&
    (value.imageHash === undefined || Boolean(value.fileName) && typeof value.imageHash === 'string' && /^[a-f\d]{64}$/.test(value.imageHash)) &&
    (value.preview === undefined || Boolean(value.fileName) && string(value.preview,100000) && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(value.preview)) &&
    Array.isArray(value.offers) && value.offers.length <= 30 && value.offers.every(validOffer);
}
export function validCandidateSources(value: unknown): value is CandidateSource[] {
  return Array.isArray(value) && value.length <= 1000 && value.every(validSource) && new Set(value.map(row=>row.id)).size === value.length;
}

export function candidateQuoteSource(s: CandidateSource) {
  return [s.channel,s.fileName || '粘贴的广告',s.name].join(' · ');
}
export function validCandidateQuotes(house: Pick<House,'candidateSources'|'rentalLedger'>) {
  const events = new Map(house.rentalLedger?.events.map(e=>[e.id,e]));
  return (house.candidateSources ?? []).every(s=>s.offers.every((offer,index)=>{
    const e = events.get('advert/'+s.id+'/'+index);
    return e?.kind === 'quote' && e.stage === 'advert' && e.enteredAt === s.recordedAt &&
      e.source === candidateQuoteSource(s) && e.field === offer.field && e.unit === offer.unit &&
      e.amount === offer.amount && e.period === offer.period;
  }));
}
