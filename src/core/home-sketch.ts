export type SketchRoom = {id:string;name:string;x:number;y:number;width:number;depth:number};
export const markerLabels = {door:'房门',window:'窗户',defect:'缺陷'} as const;
export type SketchRef = {kind:'living'|'finding';id:string};
export type SketchMarker = {id:string;roomId:string;kind:keyof typeof markerLabels;label:string;x:number;y:number;ref?:SketchRef};
export type HomeSketchData = {revision:number;rooms:SketchRoom[];markers:SketchMarker[]};
export const sketchGrid = 64;

const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const keys = (v:Record<string,unknown>,names:string[]) => Object.keys(v).every(k=>names.includes(k));
const short = (v:unknown,limit:number):v is string => typeof v==='string' && !!v.trim() && v.length<=limit;
const integer = (v:unknown,min:number,max:number):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=min && v<=max;
function validRoom(v:unknown):v is SketchRoom {
  return object(v) && keys(v,['id','name','x','y','width','depth']) && short(v.id,128) && short(v.name,60) &&
    integer(v.x,0,sketchGrid-1) && integer(v.y,0,sketchGrid-1) && integer(v.width,1,sketchGrid-v.x) && integer(v.depth,1,sketchGrid-v.y);
}
function validMarker(v:unknown):v is SketchMarker {
  return object(v) && keys(v,['id','roomId','kind','label','x','y','ref']) && short(v.id,128) && short(v.roomId,128) &&
    typeof v.kind==='string' && Object.hasOwn(markerLabels,v.kind) && short(v.label,160) && integer(v.x,0,100) && integer(v.y,0,100) &&
    (v.ref===undefined || object(v.ref) && keys(v.ref,['kind','id']) && (v.ref.kind==='living' || v.ref.kind==='finding') && short(v.ref.id,512));
}
export function isHomeSketch(v:unknown):v is HomeSketchData {
  if (!object(v) || !keys(v,['revision','rooms','markers']) || !integer(v.revision,1,Number.MAX_SAFE_INTEGER) ||
    !Array.isArray(v.rooms) || v.rooms.length>64 || !v.rooms.every(validRoom) || !Array.isArray(v.markers) || v.markers.length>500 || !v.markers.every(validMarker)) return false;
  const ids = new Set(v.rooms.map(r=>r.id));
  return ids.size===v.rooms.length && new Set(v.markers.map(m=>m.id)).size===v.markers.length && v.markers.every(m=>ids.has(m.roomId));
}
function references(sketch:HomeSketchData,kind:SketchRef['kind'],rows:readonly {id:string}[]) {
  const ids = new Set(rows.map(r=>r.id));
  return sketch.markers.every(m=>m.ref?.kind!==kind || ids.has(m.ref.id));
}
export const validSketchObservations = (s:HomeSketchData,observations:readonly {id:string}[]) => references(s,'living',observations);
export const validSketchReferences = (s:HomeSketchData,findings:readonly {id:string}[]) => references(s,'finding',findings);
export function nextRoom(rooms:readonly SketchRoom[],id:string):SketchRoom {
  const room = {id,name:rooms.length?'房间 '+(rooms.length+1):'卧室',width:4,depth:3,x:0,y:0};
  for (let y=0;y<=sketchGrid-room.depth;y++) {
    for (let x=0;x<=sketchGrid-room.width;x++) {
      if (rooms.every(r=>r.x+r.width<=x || x+room.width<=r.x || r.y+r.depth<=y || y+room.depth<=r.y)) return {...room,x,y};
    }
  }
  return room;
}
