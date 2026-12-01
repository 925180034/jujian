import { isLocalAppointment } from '../rental-journey.ts';

export const reminders = {revisit:'复看看房', movein:'入住交接', leave:'退租交接', backup:'备份房屋档案'} as const;
export type Reminder = keyof typeof reminders;
function escapeText(value: string) {
  return value.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
}
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = '', used = 0;
  for (const char of line) {
    const length = encoder.encode(char).length;
    if (used + length > 75) {result += '\r\n '; used = 1;}
    result += char; used += length;
  }
  return result;
}

export function reminderFile(house: {id:string;name:string}, kind: Reminder, localTime: string, days: number, now=new Date()) {
  if (!isLocalAppointment(localTime) || !Object.hasOwn(reminders,kind) || ![0,1,3,7,30].includes(days)) throw new Error('请核对提醒日期和提前天数。');
  const title = escapeText(house.name + ' · ' + reminders[kind]);
  const stamp = now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Jujian//Rental Calendar//ZH-CN','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:'+encodeURIComponent(house.id)+'-'+kind+'@jujian.local','DTSTAMP:'+stamp,
    'DTSTART:'+localTime.replace(/[-:]/g,'')+'00','DURATION:PT30M','SUMMARY:'+title];
  if (kind === 'backup') lines.push('RRULE:FREQ=MONTHLY');
  lines.push('BEGIN:VALARM','TRIGGER:'+(days ? '-P'+days+'D':'PT0M'),'ACTION:DISPLAY','DESCRIPTION:'+title,
    'END:VALARM','END:VEVENT','END:VCALENDAR');
  return lines.map(fold).join('\r\n')+'\r\n';
}
