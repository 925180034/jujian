export interface WindowStudy {
  room:string; latitude:number; longitude:number; bearing:number;
  distance?:number; rise?:number; clear?:true;
}
function between(v:unknown,a:number,b:number) {return typeof v==='number' && Number.isFinite(v) && v>=a && v<=b;}
export function validWindowStudy(value:unknown):value is WindowStudy {
  if (!value || typeof value!=='object' || Array.isArray(value)) return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).every(k=>['room','latitude','longitude','bearing','distance','rise','clear'].includes(k)) &&
    typeof v.room==='string' && !!v.room.trim() && v.room.length<=80 && between(v.latitude,-90,90) &&
    between(v.longitude,-180,180) && between(v.bearing,0,359.99) &&
    (v.clear===undefined || (v.clear===true && v.distance===undefined && v.rise===undefined)) &&
    ((v.distance===undefined && v.rise===undefined) || (between(v.distance,0.01,10000) && between(v.rise,0,2000)));
}

// NOAA Global Monitoring Laboratory, General Solar Position Calculations.
// Time on this screen is explicitly China Standard Time (UTC+8).
export function estimateSunlight(window:WindowStudy,date:string,time:string) {
  const day=new Date(date+'T00:00:00Z');
  if (!validWindowStudy(window) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+day) || day.toISOString().slice(0,10)!==date ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('请核对日期、时刻、朝向与遮挡数据。');
  const year=day.getUTCFullYear();
  const start=Date.UTC(year,0,1);
  const daysInYear=(Date.UTC(year+1,0,1)-start)/86400000;
  const [hour,minute]=time.split(':').map(Number);
  const g=2*Math.PI/daysInYear*((+day-start)/86400000+(hour+minute/60-12)/24);
  const {sin,cos,atan2,asin,PI} = Math;
  const rad=PI/180;
  const equation=229.18*(0.000075+0.001868*cos(g)-0.032077*sin(g)-0.014615*cos(2*g)-0.040849*sin(2*g));
  const decl=0.006918-0.399912*cos(g)+0.070257*sin(g)-0.006758*cos(2*g)+0.000907*sin(2*g)-0.002697*cos(3*g)+0.00148*sin(3*g);
  const angle=((hour*60+minute+equation+4*window.longitude-480)/4-180)*rad;
  const lat=window.latitude*rad;
  const altitude=asin(Math.max(-1,Math.min(1,sin(lat)*sin(decl)+cos(lat)*cos(decl)*cos(angle))))/rad;
  const azimuth=(atan2(-sin(angle)*cos(decl),sin(decl)*cos(lat)-cos(decl)*sin(lat)*cos(angle))/rad+360)%360;
  const facing=cos((azimuth-window.bearing)*rad);
  // Approximate the opposite building as a long wall parallel to this window.
  const obstruction=window.clear ? 0 : window.distance===undefined || window.rise===undefined || facing<=0 ? undefined :
    atan2(window.rise,window.distance/facing)/rad;
  const state=altitude<=0?'night':facing<=0?'behind':obstruction===undefined?'unknown':altitude<=obstruction?'blocked':'possible';
  return {altitude,azimuth,obstruction,state} as const;
}
