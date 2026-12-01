'use strict';

const $ = id => document.getElementById(id);
const icons = {
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
 plan:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M14 4v7h7M3 15h6"/>',
 cube:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>',
 orbitLeft:'<path d="m6 4-4 4 4 4M2 8h11c5 0 8 2 8 5s-4 5-10 5"/>',
 orbitRight:'<path d="m18 4 4 4-4 4m4-4H11c-5 0-8 2-8 5s4 5 10 5"/>',
 folder:'<path d="M3 6h6l2 2h10v11H3zM3 10h18"/>', save:'<path d="M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-7h8v7"/>',
 restore:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-4v6l4 2"/>',
 ruler:'<path d="m3 15 12-12 6 6L9 21zM12.8 5.2l3.1 3.1m-6.1-.2 2.1 2.1m-5.1.8 3.1 3.1"/>',
 undo:'<path d="m8 5-5 5 5 5M3 10h11a6 6 0 0 1 0 12" transform="translate(0 -2)"/>',
 redo:'<path d="m16 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12" transform="translate(0 -2)"/>',
 rotate:'<path d="M20 10a8 8 0 1 0-1.4 7.4M20 4v6h-6"/>',
 left:'<path d="M20 12H4m7-7-7 7 7 7"/>',right:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
 up:'<path d="M12 20V4m-7 7 7-7 7 7"/>',down:'<path d="M12 4v16m-7-7 7 7 7-7"/>',
 plus:'<path d="M5 12h14M12 5v14"/>',minus:'<path d="M5 12h14"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
 move:'<path d="M3 12h18m-3-3 3 3-3 3M6 9l-3 3 3 3m6-12v18m-3-3 3 3 3-3M9 6l3-3 3 3"/>',
 check:'<path d="m4 12 5.5 5.5L20 7"/>',checked:'<circle cx="12" cy="12" r="9"/><path d="m7.5 12 3 3 6-6"/>',
 archive:'<path d="M3 4h18v5H3zM5 9v11h14V9m-10 4h6"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',warn:'<path d="m12 3 10 17H2zM12 9v4m0 2.5v1"/>'
};
function icon(name){return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>';}
document.querySelectorAll('[data-i]').forEach(n=>n.replaceWith(document.createRange().createContextualFragment(icon(n.dataset.i))));
const items = {
 bed:{name:'双人床',w:150,h:200,height:78,owned:true,price:1280,material:'棉麻床品 · 原木床架'},
 wardrobe:{name:'衣柜',w:160,h:60,height:185,owned:true,price:680,material:'木纹饰面 · 双门收纳'},
 desk:{name:'写字桌',w:120,h:60,height:75,owned:false,price:480,material:'浅橡木色 · 含收拢座椅'},
 table:{name:'圆餐桌',w:100,h:120,height:74,owned:false,price:320,material:'圆形木桌 · 含两把餐椅'}
};
const schemes={
 reading:{name:'阅读窗边',note:'书桌朝向北窗，留一角安静阅读。',positions:{bed:{x:26,y:35,r:0},wardrobe:{x:32,y:328,r:0},desk:{x:288,y:12,r:0},table:{x:372,y:208,r:0}}},
 flow:{name:'通畅动线',note:'床与书桌沿墙摆放，留出入户通路。',positions:{bed:{x:16,y:231,r:90},wardrobe:{x:18,y:12,r:0},desk:{x:220,y:12,r:0},table:{x:401,y:101,r:0}}}
};
const ids=Object.keys(items);
const initialScheme='reading';
const cash=n=>'¥'+n.toLocaleString('zh-CN');
const clone=value=>JSON.parse(JSON.stringify(value));
const placements = {
 bed:'<g stroke="#938975" stroke-width="1.3"><rect x="2" y="2" width="146" height="196" rx="4" fill="#bbab8c"/><rect x="5" y="8" width="140" height="185" rx="7" fill="#eee9db"/><rect x="2" y="1" width="146" height="8" rx="2" fill="url(#oak)"/><path d="M7 53q37 4 69 0 35-3 67 0v131q0 6-6 7H13q-6-1-6-7Z" fill="url(#cotton)"/><path d="M7 57q40 4 68 1 39-4 68 1v12q-33-4-67-1-34 4-69 0Z" fill="#eee8d5"/><g fill="#f5f0e1"><rect x="11" y="15" width="61" height="30" rx="7"/><rect x="78" y="16" width="60" height="29" rx="7"/></g><g fill="none" stroke="#ccc5b0" stroke-width="1"><path d="M16 22q1-4 8-4h38m18 6q1-4 7-4h39M11 80q4 32 1 49m117-52q-4 30-1 43"/></g><path d="M5 144q28 1 68-2 47-3 72 0v35q-35-3-72 1-39 3-68 1Z" fill="url(#weave)" stroke="#96a185"/><path d="M8 149q32 1 67-2 36-2 66-1m-133 28q32 1 67-2 38-3 66-1" stroke="#d0d6bd" fill="none"/></g>',
 wardrobe:'<g stroke="#8c806a" stroke-width="1.3"><rect x="1" y="1" width="158" height="58" rx="1" fill="url(#oak)"/><rect x="5" y="5" width="73" height="48" fill="none"/><rect x="82" y="5" width="73" height="48" fill="none"/><path d="M79 3v53m-75-1h152"/><path d="M69 46h6m10 0h6" stroke="#6c6555" stroke-width="2.7" stroke-linecap="round"/><path d="M14 11q13 2 31 0m56 24q16-2 37 1" fill="none" stroke="#baaa8c"/></g>',
 desk:'<g stroke="#8a8871" stroke-width="1.35"><rect x="42" y="32" width="36" height="25" rx="6" fill="#aeb6a3"/><rect x="42" y="51" width="36" height="8" rx="3" fill="#c3c9b6"/><rect x="1" y="1" width="118" height="45" rx="2.5" fill="url(#oak)"/><path d="M4 42h112" stroke="#c1ad8d"/><g transform="translate(33 12) rotate(-8)"><rect x="0" y="0" width="22" height="20" rx="1" fill="#f9f4e5"/><path d="M10 1v18m3-14h6m-6 4h6" stroke="#c0b9a4" stroke-width=".8"/></g><rect x="69" y="10" width="28" height="16" rx="1.5" fill="#dbe0d5"/><path d="m68 27-3 4h35l-2-4z" fill="#c6cdc2"/><circle cx="60" cy="30" r="3" fill="#f1ead7"/></g><use href="#plant" transform="translate(15 15) scale(.78)"/>',
 table:'<g stroke="#8a846e" stroke-width="1.5"><rect x="30" y="2" width="40" height="27" rx="7" fill="#c3b29a"/><rect x="31" y="2" width="38" height="6" rx="2" fill="#d8c6a4"/><rect x="30" y="91" width="40" height="27" rx="7" fill="#c3b29a"/><rect x="31" y="112" width="38" height="6" rx="2" fill="#d8c6a4"/><circle cx="50" cy="60" r="44" fill="url(#oak)"/><circle cx="50" cy="60" r="41" fill="none" stroke="#c5b290" stroke-width="1"/><circle cx="48" cy="57" r="13" fill="#dfd2bc"/><circle cx="48" cy="57" r="8" fill="#cac0a9"/><circle cx="44" cy="54" r="4" fill="#b18668" stroke="none"/><circle cx="51" cy="58" r="4.5" fill="#9ba384" stroke="none"/></g>'
};
const layoutStorage=window.roomLayoutStorage;
const steps={left:[-10,0],up:[0,-10],down:[0,10],right:[10,0]};
const shellGeometry={w:700,h:400,wallHeight:255,wall:8};
const fixtures={
 bath:{name:'卫浴',x:521,y:0,w:179,h:170,height:255,r:0,material:'固定隔墙 · 干湿分区'},
 counter:{name:'厨台',x:645,y:184,w:55,h:121,height:88,r:0,material:'固定台面 · 水槽与灶具'},
 door:{name:'入户门',x:586,y:308,w:92,h:92,height:205,r:0,material:'固定门扇 · 向内开启'},
 north:{name:'北窗',x:225,y:-4,w:209,h:8,height:115,r:0,material:'固定窗框 · 窗台高 85 cm'},
 west:{name:'西窗',x:-4,y:113,w:8,h:142,height:115,r:90,material:'固定窗框 · 窗台高 85 cm'}
};
// Original positions are independent of the two working copies and of local storage.
const originalPositions=Object.freeze({bed:Object.freeze({x:38,y:150,r:90}),wardrobe:Object.freeze({x:24,y:16,r:0})});
const bathroom=fixtures.bath;
const cabinets=[{x:bathroom.x-3,y:bathroom.y,w:bathroom.w+3,h:bathroom.h+3,name:'固定卫浴'},
 {...fixtures.counter,name:'固定厨台'},{x:bathroom.x+20,y:bathroom.h-1,w:69,h:30,name:'卫浴门口'}];
let view3d=false,beforeMode=false,draftSelection='desk';
const shownPositions=()=>beforeMode?originalPositions:session().positions;
const shownIds=()=>ids.filter(id=>Object.hasOwn(shownPositions(),id));
const canPlace=()=>!beforeMode&&!Object.hasOwn(fixtures,selected);
function bounds(id,p){return {x:p.x,y:p.y,w:p.r%180?items[id].h:items[id].w,h:p.r%180?items[id].w:items[id].h};}
function overlaps(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
function hitsDoor(a){
 const d=fixtures.door,hinge={x:d.x+d.w,y:shellGeometry.h},radius=d.w;
 if(!overlaps(a,{x:hinge.x-radius,y:hinge.y-radius,w:radius,h:radius}))return false;
 const dx=Math.max(0,hinge.x-a.x-a.w),dy=Math.max(0,hinge.y-a.y-a.h);
 return dx*dx+dy*dy<radius*radius;
}
function conflict(id,p,all){
 const a=bounds(id,p);
 if(a.x<0||a.y<0||a.x+a.w>shellGeometry.w||a.y+a.h>shellGeometry.h)return '超出房间边界';
 if(hitsDoor(a))return '占用了入户门的开启范围';
 const fixed=cabinets.find(b=>overlaps(a,b));if(fixed)return '占用了'+fixed.name;
 for(const other of ids){if(other!==id&&overlaps(a,bounds(other,all[other])))return '与'+items[other].name+'重叠';}
 return '';
}
function valid(record){
 if(!record||record.version!==1||!Number.isFinite(record.time)||!record.positions)return false;
 const all=record.positions;
 const good=ids.every(id=>{const p=all[id];return p&&Number.isInteger(p.x)&&Number.isInteger(p.y)&&[0,90,180,270].includes(p.r);});
 return good&&ids.every(id=>!conflict(id,all[id],all));
}
function same(a,b){return ids.every(id=>['x','y','r'].every(k=>a[id][k]===b[id][k]));}
const sessions={};let active=initialScheme,selected='desk',zoom=1,showDims=true,drag=null,restoreRecord=null,noticeTimer;
for(const key of Object.keys(schemes)){
 const stored=layoutStorage.roomLayouts?.[key], saved=valid(stored)?stored:null;
 sessions[key]={saved,positions:clone(saved?saved.positions:schemes[key].positions),undo:[],redo:[],pending:false,conflict:false,error:'',retry:null};
}
if(sessions[layoutStorage.lastRoomLayout]?.saved)active=layoutStorage.lastRoomLayout;
const session=()=>sessions[active];
const stamp=t=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const dateStamp=t=>new Date(t).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})+' '+stamp(t);
function notify(text){
 if(window.roomLayoutFeedback){window.roomLayoutFeedback.notify(text);return;}
 const n=$('toast');n.textContent=text;n.classList.add('show');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.classList.remove('show'),2300);
}
function feedback(msg='',blocked=false){
 const fixed=Boolean(fixtures[selected]);
 if(!msg){msg=beforeMode?'布置前为只读，可切回当前继续编辑。':fixed?'固定设施，位置与朝向不可更改。':view3d?'拖动画布转动视角。':'拖动家具，或用方向键微调。';}
 $('placement').classList.toggle('blocked',blocked);
 $('placement').innerHTML=icon(blocked?'warn':beforeMode||fixed?'lock':'info')+'<span>'+(msg||'拖动家具，或用方向键微调。')+'</span>';
}
function updateStored(){
 const s=session(),clean=s.saved&&same(s.positions,s.saved.positions);
 $('save').disabled=beforeMode||s.pending||s.conflict;
 const original=same(s.positions,schemes[active].positions);
 let text=clean?'已存至本机 · '+stamp(s.saved.time):s.saved||!original?'有未保存的更改':'方案尚未存档';
 if(s.error)text=s.error;
 if(s.conflict)text='另一页面已保存新版。当前摆放已保留，可恢复最新存档。';
 if(s.pending)text='正在保存方案…';
 $('save-state').dataset.saved=String(Boolean(clean&&!s.conflict&&!s.error));
 $('save-state').innerHTML=icon(clean&&!s.conflict?'archive':'clock')+'<span>'+text+'</span>';
 $('restore').disabled=beforeMode||s.pending||(!s.conflict&&(!s.saved||Boolean(clean)));
 $('restore').title=s.conflict?'查看最新存档并选择是否恢复':!s.saved?'保存方案后可恢复本机存档':clean?'当前布局与本机存档一致':'恢复当前方案的本机存档';
 $('undo').disabled=beforeMode||!s.undo.length;$('redo').disabled=beforeMode||!s.redo.length;
}
function orientation(r,w,h){return r===90?'translate('+h+' 0) rotate(90)':r===180?'translate('+w+' '+h+') rotate(180)':r===270?'translate(0 '+w+') rotate(270)':'';}
function furnitureMarkup(id,p){
 const obj=items[id],a=bounds(id,p),on=selected===id,small=matchMedia('(max-width:600px)').matches;
 const pad=on?4:0,lh=small?34:22,lw=(small?28:15)*obj.name.length+14;
 const labelY=a.y+a.h+lh+7>395?-lh-5:a.h+6;
 const tagX=(a.w-lw)/2;
 const corners=on?[[0,0],[a.w,0],[0,a.h],[a.w,a.h]].map(([x,y])=>'<rect class="handle" x="'+(x-2.5)+'" y="'+(y-2.5)+'" width="5" height="5"/>').join(''):'';
 const floorShadow='<rect x="2" y="3" width="'+a.w+'" height="'+a.h+'" rx="3" fill="#4c4f3a" opacity=".09"/>';
 return '<g class="furniture'+(on?' chosen':'')+'" data-object="'+id+'" transform="translate('+p.x+' '+p.y+')" role="button" tabindex="0" aria-label="选择'+obj.name+'，占地'+a.w+'乘'+a.h+'厘米" aria-pressed="'+on+'">'+
 floorShadow+'<g transform="'+orientation(p.r,obj.w,obj.h)+'">'+placements[id]+'</g><rect class="hit" x="-'+pad+'" y="-'+pad+'" width="'+(a.w+pad*2)+'" height="'+(a.h+pad*2)+'" rx="2"/>'+
 (on?'<rect class="selection" x="-1" y="-1" width="'+(a.w+2)+'" height="'+(a.h+2)+'" rx="1.5"/>'+corners:'')+
 '<g transform="translate('+tagX+' '+labelY+')"><rect width="'+lw+'" height="'+lh+'" rx="4" fill="'+(on?'var(--accent)':'var(--object-label-bg)')+'" '+(on?'':'stroke="var(--object-label-border)" stroke-width=".8"')+'/>'+
 '<text x="'+lw/2+'" y="'+(lh*.5)+'" dy=".35em" class="object-label" style="fill:'+(on?'var(--object-selected-ink)':'var(--object-label-ink)')+'" text-anchor="middle">'+obj.name+'</text></g></g>';
}
function drawFixedPlan(){
 const small=matchMedia('(max-width:600px)').matches;
 const lock='<path d="M-5 0v-4a5 5 0 0 1 10 0v4m-12 0H7v10H-7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>';
 $('fixed-targets').innerHTML=Object.entries(fixtures).map(([id,f])=>{
  const on=id===selected;
  const windowUnit=id==='north'||id==='west';
  const x=f.x+f.w/2,y=f.y+f.h/2;
  const labelX=id==='counter'?f.x-27:id==='bath'?f.x+69:id==='door'?f.x+f.w*.52:x;
  const labelY=id==='counter'?y+5:id==='bath'?f.y+114:id==='door'?shellGeometry.h+20:y;
  const hit='<rect x="'+(f.x-(id==='west'?5:0))+'" y="'+(f.y-(id==='north'?5:0))+'" width="'+(f.w+(id==='west'?10:0))+'" height="'+(f.h+(id==='north'?10:0))+'" fill="'+(on?'var(--fixed-selection-fill)':'transparent')+'" fill-opacity="'+(on?.28:1)+'" stroke="'+(on?'var(--accent)':'none')+'" stroke-width="2"/>';
  const label=windowUnit&&!on?'':'<g transform="translate('+labelX+' '+labelY+')" class="fixture-label" color="'+(on?'var(--surface)':'var(--accent)')+'"><rect x="'+(small?-42:-32)+'" y="'+(small?-16:-12)+'" width="'+(small?84:64)+'" height="'+(small?32:24)+'" rx="3" fill="'+(on?'var(--accent)':'var(--fixed-label-bg)')+'"/><g transform="translate('+(small?-25:-19)+' -2) scale('+(small?1:.73)+')">'+lock+'</g><text text-anchor="middle" x="'+(small?7:5)+'" y="0" dy=".35em" fill="currentColor" font-size="'+(small?18:12)+'">'+f.name+'</text></g>';
  return '<g class="fixture" data-object="'+id+'" role="button" tabindex="0" aria-label="'+f.name+'，固定设施，查看属性" aria-pressed="'+on+'">'+hit+label+'</g>';
 }).join('');
}
function drawPlan(){
 const all=shownPositions(),visible=shownIds();
 const order=visible.filter(id=>id!==selected);
 if(visible.includes(selected))order.push(selected);
 $('pieces').innerHTML=order.map(id=>furnitureMarkup(id,all[id])).join('');
 drawFixedPlan();if(view3d)paintModel();
}
function drawInventory(){
 const visible=shownIds();
 const tile=id=>'<button type="button" class="piece" data-select="'+id+'" aria-pressed="'+(id===selected)+'">'+studyDrawing(id,true)+'<span><span class="piece-name">'+items[id].name+'</span><span class="piece-price">'+cash(items[id].price)+'</span></span>'+(id===selected?'<span class="piece-tick">'+icon('checked')+'</span>':'')+'</button>';
 $('inventory').innerHTML=[true,false].map(owned=>{
  const members=visible.filter(id=>items[id].owned===owned);if(!members.length)return '';
  return '<div class="inventory-group"><h3>'+(owned?'已有家具':'拟购家具')+'</h3><div class="pieces-row">'+members.map(tile).join('')+'</div></div>';
 }).join('');
 $('count').textContent=visible.length+' 件';
 $('added-cost').textContent=cash(visible.reduce((n,id)=>n+(items[id].owned?0:items[id].price),0));
 $('total').textContent=cash(visible.reduce((n,id)=>n+items[id].price,0));
}
function drawInspector(){
 const fixed=fixtures[selected],obj=fixed||items[selected],p=fixed||shownPositions()[selected],a=fixed||bounds(selected,p);
 $('preview').innerHTML=fixed?fixedStudy(selected):studyDrawing(selected);
 $('object-status').innerHTML=icon(fixed||beforeMode?'lock':'move')+'<span>'+(fixed?'固定设施':beforeMode?'只读家具':'可移动')+'</span>';
 $('object-name').textContent=obj.name;$('material').textContent=obj.material;
 $('size').textContent=a.w+' × '+a.h+' cm';
 $('height-label').textContent=fixed?'示意高度':'家具高度';$('height').textContent=obj.height+' cm';
 $('angle').textContent=fixed?(selected==='north'?'北侧':selected==='west'?'西侧':'固定'):p.r+'°';
 $('price').textContent=fixed?'不计入预算':(obj.owned?'已有 · ':'拟购 · ')+cash(obj.price);
 document.querySelectorAll('[data-move],#rotate').forEach(b=>b.disabled=!canPlace());
}
function refresh(){
 drawPlan();drawInspector();drawInventory();updateStored();
 document.querySelectorAll('[data-scheme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scheme===active)));
}
function focusPiece(id){
 const target=view3d?$('model-faces').querySelector('[data-pick3="'+id+'"][tabindex]'):$('plan').querySelector('[data-object="'+id+'"]');
 target?.focus({preventScroll:true});
}
function select(id){
 if(!fixtures[id]&&!shownIds().includes(id))return;
 selected=id;feedback();drawPlan();drawInspector();drawInventory();
}
function commit(next){
 if(beforeMode)return;
 const s=session();if(same(next,s.positions))return;
 s.undo.push(clone(s.positions));if(s.undo.length>60)s.undo.shift();
 s.redo=[];s.positions=clone(next);drawPlan();drawInspector();updateStored();
}
function place(id,p,success){
 if(beforeMode||!items[id]){feedback();return false;}
 const reason=conflict(id,p,session().positions);
 if(reason){feedback('无法放置 · '+reason+'。',true);notify('无法放置 · '+reason);return false;}
 const copy=clone(session().positions);copy[id]=p;commit(copy);feedback(success);return true;
}
function move(direction){
 if(!canPlace()){feedback();return;}
 const p=session().positions[selected],delta=steps[direction];if(!delta)return;
 place(selected,{...p,x:p.x+delta[0],y:p.y+delta[1]},items[selected].name+'已'+({left:'左移',up:'上移',right:'右移',down:'下移'}[direction])+' 10 cm。');
}
function rotate(){
 if(!canPlace()){feedback();return;}
 const p=session().positions[selected],r=(p.r+90)%360;
 place(selected,{...p,r},items[selected].name+'已旋转至 '+r+'°。');
}
function historyStep(from,to){
 if(beforeMode)return;
 const s=session();if(!s[from].length)return;
 s[to].push(clone(s.positions));s.positions=s[from].pop();drawPlan();drawInspector();updateStored();feedback(from==='undo'?'已撤销上次摆放。':'已重做上次摆放。');
}
function setZoom(next){
 zoom=Math.max(1,Math.min(2,next));$('plan').style.width=zoom*100+'%';$('model-view').style.width=zoom*100+'%';
 $('zoom-reset').textContent=Math.round(zoom*100)+'%';$('zoom-in').disabled=zoom>=2;$('zoom-out').disabled=zoom<=1;
 if(zoom===1)$('viewport').scrollTo(0,0);
}
async function save(){
 const key=active,s=sessions[key];
 if(beforeMode||s.pending||s.conflict)return;
 const expected=s.saved?.time??null;
 const record=s.retry&&same(s.retry.positions,s.positions)?s.retry:{
  version:1,time:Math.max(Date.now(),(expected??0)+1),positions:clone(s.positions)
 };
 s.retry=record;s.pending=true;s.error='';updateStored();
 try{
  await layoutStorage.save(key,record,expected);
  s.saved=record;s.retry=null;
  notify('「'+schemes[key].name+'」已保存至本机');
 }catch(error){
  s.conflict=error?.name==='ConflictError';
  s.error='保存失败，当前摆放已保留，可再次保存。';
  notify(s.conflict?'另一页面已保存新版，请查看最新存档。':s.error);
 }finally{
  s.pending=false;updateStored();
 }
}
async function openRestore(){
 if(beforeMode||session().pending)return;
 const key=active,s=sessions[key];
 let saved;
 try{saved=await layoutStorage.read(key);}
 catch{notify('读取存档失败，当前摆放已保留，请重试。');return;}
 if(key!==active||s.pending||beforeMode||restoreRecord)return;
 if(!valid(saved)){notify('当前方案没有可用的本机存档。');return;}
 if(same(saved.positions,s.positions)){s.saved=saved;s.conflict=false;s.error='';s.retry=null;updateStored();notify('当前布局已与存档一致。');return;}
 restoreRecord={key,saved};
 const message='将「'+schemes[key].name+'」恢复到 '+dateStamp(saved.time)+' 的摆放位置。恢复后可用撤销返回当前布局。';
 if(window.roomLayoutFeedback){
  if(await window.roomLayoutFeedback.confirmRestore(message))applyRestore();
  finishRestore();
  return;
 }
 $('restore-message').textContent=message;
 $('restore-dialog').showModal();$('cancel-restore').focus();
}
function applyRestore(){
 if(!restoreRecord||restoreRecord.key!==active)return;
 const s=session();s.saved=restoreRecord.saved;s.conflict=false;s.error='';s.retry=null;
 commit(s.saved.positions);updateStored();feedback('已恢复存档中的家具位置。');notify('已恢复「'+schemes[active].name+'」');
}
function finishRestore(){
 restoreRecord=null;
 ($('restore').disabled?$('save'):$('restore')).focus({preventScroll:true});
}
const plan=$('plan'),room=$('room');
// Project the same centimetre coordinates used by the 2D collision model.
const camera = {yaw:32, tilt:33};
let orbitGesture=null, frameRequest=0;
const rad=degrees=>degrees*Math.PI/180;
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
function localToRoom(p,w,d,[x,y,z]){
 const turn=p.r===90?[d-y,x]:p.r===180?[w-x,d-y]:p.r===270?[y,w-x]:[x,y];
 return [p.x+turn[0],p.y+turn[1],z];
}
function sceneMesh(){
 const mesh=[];
 let transform=p=>p,owner='',layer=0;
 function surface(vertices,color,edges=true,edgeColor=null){
  mesh.push({v:vertices.map(transform),color,edges,edgeColor,owner,layer});
 }
 function prism(ring,z,h,color){
  const high=ring.map(([x,y])=>[x,y,z+h]);
  surface(high,color);
  for(let i=0;i<ring.length;i++){
   const j=(i+1)%ring.length;
   surface([[...ring[i],z],[...ring[j],z],high[j],high[i]],color);
  }
 }
 function box(x,y,z,w,d,h,color){
  prism([[x,y],[x+w,y],[x+w,y+d],[x,y+d]],z,h,color);
 }
 function soft(x,y,z,w,d,h,r,color){
  const ring=[];
  for(const [cx,cy,a] of [[x+w-r,y+r,-90],[x+w-r,y+d-r,0],[x+r,y+d-r,90],[x+r,y+r,180]]){
   for(let k=0;k<4;k++){const t=rad(a+30*k);ring.push([cx+r*Math.cos(t),cy+r*Math.sin(t)]);}
  }
  prism(ring,z,h,color);
 }
 function cylinder(x,y,z,r,h,color,n=20){
  prism(Array.from({length:n},(_,i)=>[x+r*Math.cos(i*2*Math.PI/n),y+r*Math.sin(i*2*Math.PI/n)]),z,h,color);
 }
 function line(a,b,color){
  surface([a,b],color,false);
 }
 const W=shellGeometry.w,D=shellGeometry.h;
 const wood='#d5bf9b',oak='#beaa88',linen='#e8dfcd',green='#aebb9e';
 layer=-1;box(-4,-4,-10,W+8,D+8,9,'#ccc5b3');
 layer=0;
 // Staggered boards retain the scale of the two-dimensional floor.
 for(let y=0,row=0;y<D;y+=21,row++){
  for(let x=-((row%2)*65);x<W;x+=164){
   const x1=Math.max(0,x),x2=Math.min(W,x+164),y2=Math.min(D,y+21);
   surface([[x1,y,0],[x2,y,0],[x2,y2,0],[x1,y2,0]],['#eee6d7','#f3ecde','#eae2d3'][(row+Math.floor((x+65)/164))%3],true,'#d4cdbc');
  }
 }
 const a=rad(camera.yaw),eyeX=Math.sin(a),eyeY=Math.cos(a);
 function shellWall(axis,x,y,length,opening,near,windowId){
  owner='';layer=near?3:1;
  const H=near?10:Math.min(214,shellGeometry.wallHeight);
  const segment=(s,len,z,h,thick=8,color='#e5e5d9')=>{
   if(len<=0||h<=0)return;
   axis==='x'?box(x+s,y-thick/2,z,len,thick,h,color):box(x-thick/2,y+s,z,thick,len,h,color);
  };
  if(!opening){segment(0,length,0,H);return;}
  const {at,size}=opening;
  segment(0,at,0,H);segment(at+size,length-at-size,0,H);
  if(!windowId)return;
  owner=windowId;
  const sill=85,head=sill+fixtures[windowId].height;
  segment(at,size,0,Math.min(sill,H));
  segment(at,size,Math.min(sill,H),3,11,'#b6b9a6');
  if(H>sill){
   segment(at,size,sill+3,Math.min(head,H)-sill-3,1,'#dbe8e2');
   for(const part of [0,.5,1])segment(at+part*(size-3),3,sill,Math.min(head,H)-sill,4,'#83978a');
   segment(at,size,head-3,3,4,'#83978a');
   segment(at,size,head,H-head);
  }
  owner='';
 }
 shellWall('x',0,0,W,{at:fixtures.north.x,size:fixtures.north.w},eyeY<0,'north');
 shellWall('y',0,0,D,{at:fixtures.west.y,size:fixtures.west.h},eyeX<0,'west');
 shellWall('x',0,D,W,{at:fixtures.door.x,size:fixtures.door.w},eyeY>0);
 shellWall('y',W,0,D,null,eyeX>0);
 layer=2;owner='door';
 const door=fixtures.door;
 box(door.x+door.w-3,door.y,0,3,door.h,eyeY>0?32:door.height,'#cfbda1');
 // The dashed arc on the floor marks the complete swing even in the cutaway.
 const hingeX=door.x+door.w;
 for(let i=0;i<16;i++){
  const a1=rad(180+i*90/16),a2=a1+rad(3.5);
  line([hingeX+door.w*Math.cos(a1),D+door.w*Math.sin(a1),1],[hingeX+door.w*Math.cos(a2),D+door.w*Math.sin(a2),1],'#8a927e');
 }
 const b=fixtures.bath;owner='bath';layer=.2;
 box(b.x,0,.1,b.w,b.h,.8,'#e0e4d8');
 for(let x=b.x+23;x<W;x+=23)line([x,0,1],[x,b.h,1],'#c5cebd');
 for(let y=23;y<b.h;y+=23)line([b.x,y,1],[W,y,1],'#c5cebd');
 layer=2;
 box(b.x-3,0,1,6,b.h,eyeX<0?12:99,'#e3e5da');
 box(b.x,b.h-3,1,21,6,eyeY>0?12:99,'#e3e5da');
 box(b.x+89,b.h-3,1,b.w-89,6,eyeY>0?12:99,'#e3e5da');
 soft(b.x+9,9,1,77,78,5,2,'#e9ece2');
 cylinder(b.x+47,47,6,3,.7,'#939b8f',12);
 box(b.x+85,9,6,2,78,78,'#cbdcd4');
 box(b.x+108,7,1,60,32,77,'#bebda8');
 soft(b.x+106,5,78,64,35,4,2,'#f1f1e7');
 soft(b.x+115,10,82,45,23,1,6,'#ccd7cb');
 soft(W-46,91,1,40,33,33,12,'#eeefe5');
 soft(W-14,90,33,11,35,27,2,'#e2e5dc');
 const k=fixtures.counter;owner='counter';
 box(k.x,k.y,1,k.w,k.h,k.height-4,'#d2c4a9');
 box(k.x-1,k.y-1,k.height-3,k.w+2,k.h+2,3,'#e5dfce');
 soft(k.x+7,k.y+8,k.height,38,36,1,4,'#bdc9be');
 box(k.x+40,k.y+12,k.height+1,2,2,12,'#8a958b');
 box(k.x+32,k.y+12,k.height+12,10,3,2,'#99a498');
 box(k.x+5,k.y+68,k.height,44,45,1,'#b0b9ab');
 for(const [dx,dy,r] of [[16,80,7],[35,99,8]])cylinder(k.x+dx,k.y+dy,k.height+1,r,.8,'#6e776b',16);
 for(const id of shownIds()){
  owner=id;layer=2;
  const obj=items[id],w=obj.w,d=obj.h,h=obj.height,p=shownPositions()[id];
  transform=v=>localToRoom(p,w,d,v);
  if(id===selected){
   layer=.5;surface([[-3,-3,1],[w+3,-3,1],[w+3,d+3,1],[-3,d+3,1]],'#bdcdb5',true,'#344b40');layer=2;
  }
  if(id==='bed'){
   for(const x of [6,w-12])for(const y of [8,d-16])box(x,y,0,6,6,12,oak);
   box(1,0,9,w-2,d,17,wood);box(1,0,23,w-2,6,h-23,wood);
   soft(3,6,26,w-6,d-9,16,5,'#f0ebdf');
   for(const x of [10,w/2+3])soft(x,15,42,w/2-14,30,7,6,'#f7f2e6');
   soft(3,52,40,w-6,d-55,6,3,linen);
   box(3,54,46,w-6,14,1.4,'#f4efdf');
   box(2,d-54,46,w-4,34,2,green);
   for(let y=d-52;y<d-22;y+=3)line([3,y,48.1],[w-3,y,48.1],'#96a487');
  }else if(id==='wardrobe'){
   box(2,2,0,w-4,d-4,5,'#ab9b80');box(0,0,5,w,d-2,h-5,wood);
   for(const x of [2,w/2+1]){
    box(x,d-2,7,w/2-3,2,h-9,'#dac9ae');
    for(let t=0;t<4;t++){const u=x+8+t*12;line([u,d+.1,23],[u+.7,d+.1,h-14],'#c7b599');}
   }
   for(const x of [w/2-6,w/2+4])box(x,d,82,2,1.6,18,'#7a7c68');
  }else if(id==='desk'){
   for(const x of [3,w-7])for(const y of [3,d-15])box(x,y,0,4,4,h-4,oak);
   box(5,4,h-15,w-10,d-22,11,wood);
   box(0,0,h-4,w,d-10,4,'#dac7a7');
   for(let x=10;x<w-8;x+=13)line([x,3,h+.1],[x+.4,d-13,h+.1],'#ccb99c');
   box(w*.23,d*.20,h,23,17,2,'#e7e6d9');box(w*.23+1,d*.20-1,h+2,21,17,1,'#fcf7e8');
   box(w*.60,d*.16,h,29,18,1.4,'#aeb9ae');box(w*.60,d*.16,h+1.4,29,1.4,15,'#c0cbc1');
   cylinder(13,15,h,5,9,'#cebaa0');cylinder(13,15,h+9,7,3,'#9aab89');
   for(let i=0;i<5;i++){const t=i*Math.PI*.4;soft(10+4*Math.cos(t),12+4*Math.sin(t),h+12,6,7,4,2,'#8f9e7d');}
   const sx=w/2-17,sy=d-26;
   for(const x of [sx+2,sx+29])for(const y of [sy+1,d-4])box(x,y,0,3,3,39,oak);
   soft(sx,sy,38,34,25,4,3,'#b8c2ab');
   for(const x of [sx+1,sx+30])box(x,d-3,40,3,3,17,oak);
   soft(sx,d-4,54,34,4,9,1,'#c3cbb6');
  }else{
   const cx=w/2,cy=d/2;
   for(const [dx,dy] of [[-18,-19],[20,-13],[-3,24]])box(cx+dx,cy+dy,0,4,4,h-4,oak);
   cylinder(cx,cy,h-4,w*.44,4,wood,36);
   for(const sy of [1,d-27]){
    for(const dx of [32,65])for(const dy of [1,21])box(dx,sy+dy,0,3,3,40,oak);
    soft(30,sy,39,40,25,4,3,'#c6b799');
    const back=sy===1?sy:sy+22;box(31,back,42,3,3,17,oak);box(66,back,42,3,3,17,oak);
    soft(30,back,55,40,4,8,1,wood);
   }
   cylinder(cx,cy,h,10,2,'#c4b699');cylinder(cx,cy,h+2,8,4,'#e3d9c3');
  }
  transform=v=>v;
 }
 return mesh;
}
// Order overlapping faces by depth on the same viewing ray. A long tabletop
// must sit behind a book on its far edge at every camera angle.
function orderedFaces(shapes){
 function inside(p,ring){
  if(ring.length<3)return false;
  let sign=0;
  for(let i=0;i<ring.length;i++){
   const a=ring[i],b=ring[(i+1)%ring.length],cross=(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
   if(Math.abs(cross)<.0001)continue;
   if(sign&&sign*cross<0)return false;
   sign=Math.sign(cross);
  }
  return true;
 }
 function intersection(a,b,c,d){
  const ux=b[0]-a[0],uy=b[1]-a[1],vx=d[0]-c[0],vy=d[1]-c[1],det=ux*vy-uy*vx;
  if(Math.abs(det)<.00001)return null;
  const dx=c[0]-a[0],dy=c[1]-a[1],t=(dx*vy-dy*vx)/det,u=(dx*uy-dy*ux)/det;
  return t>0&&t<1&&u>0&&u<1?[a[0]+t*ux,a[1]+t*uy]:null;
 }
 function overlapPoint(a,b){
  const x0=Math.max(a.x0,b.x0),x1=Math.min(a.x1,b.x1),y0=Math.max(a.y0,b.y0),y1=Math.min(a.y1,b.y1);
  if(x1<x0||y1<y0)return null;
  const mid=[(x0+x1)/2,(y0+y1)/2];
  if(inside(mid,a.points)&&inside(mid,b.points))return mid;
  for(const p of a.points)if(inside(p,b.points))return p;
  for(const p of b.points)if(inside(p,a.points))return p;
  for(let i=0;i<a.points.length;i++)for(let j=0;j<b.points.length;j++){
   const q=intersection(a.points[i],a.points[(i+1)%a.points.length],b.points[j],b.points[(j+1)%b.points.length]);if(q)return q;
  }
  return null;
 }
 const ordered=[];
 const layers=[...new Set(shapes.map(s=>s.layer))].sort((a,b)=>a-b);
 for(const layer of layers){
  const group=shapes.filter(s=>s.layer===layer).sort((a,b)=>a.depth-b.depth);
  group.forEach(s=>{s.after=[];s.incoming=0;s.drawn=false;});
  for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
   const a=group[i],b=group[j];
   if(a.x0>b.x1||b.x0>a.x1||a.y0>b.y1||b.y0>a.y1)continue;
   const q=overlapPoint(a,b);if(!q)continue;
   const delta=a.depthAt(q)-b.depthAt(q);
   if(Math.abs(delta)<.0001)continue;
   const first=delta>0?b:a,last=delta>0?a:b;
   first.after.push(last);last.incoming++;
  }
  for(let i=0;i<group.length;i++){
   const next=group.find(s=>!s.drawn&&!s.incoming)||group.find(s=>!s.drawn);
   next.drawn=true;ordered.push(next);next.after.forEach(s=>s.incoming--);
  }
 }
 return ordered;
}
const svgNum=x=>Math.round(x*10)/10;
function paintModel(){
 if(!view3d)return;
 const yaw=rad(camera.yaw),tilt=rad(camera.tilt),s=Math.sin(yaw),c=Math.cos(yaw),st=Math.sin(tilt),ct=Math.cos(tilt);
 const eye=[s*ct,c*ct,st],mesh=sceneMesh();
 const flat=([x,y,z])=>[c*x-s*y,(s*x+c*y)*st-z*ct];
 const extents=mesh.flatMap(f=>f.v.map(flat));
 const xs=extents.map(p=>p[0]),ys=extents.map(p=>p[1]);
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 const scale=Math.min(774/(right-left),397/(bottom-top));
 function project(point){const [x,y]=flat(point);return [svgNum(430+(x-(left+right)/2)*scale),svgNum(242+(y-(top+bottom)/2)*scale)];}
 const shapes=[];
 for(const f of mesh){
  const [v0,v1,v2]=f.v;const line=!v2;
  let shade=1;
  if(!line){
   const u=v1.map((a,i)=>a-v0[i]);
   // Use the last point as the second tangent, including on rounded prisms.
   const v=f.v.at(-1).map((a,i)=>a-v0[i]);
   const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
   const size=Math.hypot(...n)||1;
   if(n.reduce((k,a,i)=>k+a*eye[i],0)<=0)continue;
   shade=.87+.13*n[2]/size-.06*n[0]/size+.015*n[1]/size;
  }
  const h=parseInt(f.color.slice(1),16),rgb=[h>>16,(h>>8)&255,h&255].map(n=>clamp(Math.round(n*shade),0,255));
  const depth=f.v.reduce((sum,p)=>sum+p.reduce((k,x,i)=>k+x*eye[i],0),0)/f.v.length;
  const points=f.v.map(flat),pts=f.v.map(p=>project(p).join(',')).join(' '),tag=line?'polyline':'polygon';
  const depths=f.v.map(p=>p.reduce((n,x,i)=>n+x*eye[i],0));
  const [A,B]=points,C=points.at(-1),dx=B[0]-A[0],dy=B[1]-A[1],ux=C[0]-A[0],uy=C[1]-A[1];
  const det=dx*uy-dy*ux,dB=depths[1]-depths[0],dC=depths.at(-1)-depths[0];
  const length=dx*dx+dy*dy||1;
  const gx=Math.abs(det)<1e-8?dx*dB/length:(dB*uy-dC*dy)/det;
  const gy=Math.abs(det)<1e-8?dy*dB/length:(dx*dC-ux*dB)/det;
  const depthAt=q=>depths[0]+(q[0]-A[0])*gx+(q[1]-A[1])*gy;
  const xValues=points.map(p=>p[0]),yValues=points.map(p=>p[1]);
  const stroke=line?f.color:f.edgeColor||(f.owner===selected?'#506954':'#837e6e');
  shapes.push({layer:f.layer,depth,points,depthAt,x0:Math.min(...xValues),x1:Math.max(...xValues),y0:Math.min(...yValues),y1:Math.max(...yValues),owner:f.owner,svg:'<'+tag+(f.owner?' data-pick3="'+f.owner+'"':'')+' points="'+pts+'" fill="'+(line?'none':'rgb('+rgb.join(',')+')')+'" stroke="'+stroke+'" stroke-opacity="'+(line||f.edgeColor||f.owner===selected?1:.42)+'" stroke-width="'+(f.owner===selected?.9:.65)+'" stroke-linejoin="round"/>'});
 }
 const focusable=new Set();
 $('model-faces').innerHTML=orderedFaces(shapes).map(f=>{
  if(!f.owner||focusable.has(f.owner))return f.svg;
  focusable.add(f.owner);
  return f.svg.replace(' points=', ' tabindex="0" role="button" aria-label="选择'+(items[f.owner]||fixtures[f.owner]).name+'" aria-pressed="'+(f.owner===selected)+'" points=');
 }).join('');
 const dim=(p,q,text)=>{const [x,y]=project(p),[u,v]=project(q);return '<path d="M'+x+' '+y+'L'+u+' '+v+'"/><text x="'+(x+u)/2+'" y="'+((y+v)/2-4)+'">'+text+'</text>';};
 const dimX=s>0?shellGeometry.w+24:-24,dimY=c>0?shellGeometry.h+24:-24;
 $('model-dims').innerHTML=showDims?dim([0,dimY,0],[shellGeometry.w,dimY,0],'7.00 m')+dim([dimX,0,0],[dimX,shellGeometry.h,0],'4.00 m'):'';
 const fixed=fixtures[selected],spec=items[selected]||fixed,p=fixed||shownPositions()[selected],a=fixed||bounds(selected,p);
 const [x,y]=project([a.x+a.w/2,a.y+a.h/2,Math.min(spec.height,selected==='bath'?99:spec.height)+4]);
 const mobile=matchMedia('(max-width:600px)').matches,tagHeight=mobile?32:24,tagWidth=spec.name.length*(mobile?23:16)+18;
 const labelY=clamp(y-tagHeight-15,5,480-tagHeight);
 $('model-labels').innerHTML='<g data-pick3="'+selected+'"><path d="M'+x+' '+y+'L'+x+' '+(labelY+tagHeight)+'" stroke="var(--accent)"/><rect x="'+(x-tagWidth/2)+'" y="'+labelY+'" width="'+tagWidth+'" height="'+tagHeight+'" rx="4" fill="var(--accent)"/><text x="'+x+'" y="'+(labelY+tagHeight*.5)+'" dy=".35em" text-anchor="middle" fill="var(--surface)" font-size="'+(mobile?23:15)+'">'+spec.name+'</text></g>';
}
function scheduleModel(){if(!frameRequest)frameRequest=requestAnimationFrame(()=>{frameRequest=0;paintModel();});}
function turnCamera(delta){camera.yaw=(camera.yaw+delta+360)%360;paintModel();}
function bindOrbit(){
 const canvas=$('model-view');
 canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||orbitGesture)return;
  e.preventDefault();orbitGesture={id:e.pointerId,x:e.clientX,y:e.clientY,yaw:camera.yaw,tilt:camera.tilt,hit:e.target.closest('[data-pick3]')?.dataset.pick3,moved:false};
  canvas.setPointerCapture(e.pointerId);
 });
 canvas.addEventListener('pointermove',e=>{
  const g=orbitGesture;if(!g||g.id!==e.pointerId)return;
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(!g.moved&&Math.hypot(dx,dy)<4)return;
  g.moved=true;camera.yaw=(g.yaw+dx*.48+360)%360;camera.tilt=clamp(g.tilt+dy*.22,18,67);scheduleModel();
 });
 const end=(e,cancelled)=>{
  const g=orbitGesture;if(!g||g.id!==e.pointerId)return;orbitGesture=null;
  if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
  if(!cancelled&&!g.moved&&g.hit){select(g.hit);if(e.pointerType==='mouse')focusPiece(g.hit);}
 };
 canvas.addEventListener('pointerup',e=>end(e,false));
 canvas.addEventListener('pointercancel',e=>end(e,true));
 canvas.addEventListener('lostpointercapture',e=>end(e,true));
 canvas.addEventListener('click',e=>{const target=e.target.closest('[data-pick3]');if(e.detail===0&&target)select(target.dataset.pick3);});
}

function fixedStudy(id){
 const f=fixtures[id];
 if(id==='bath'||id==='counter'){
  const drawing=$(id==='bath'?'bath-drawing':'counter-drawing').innerHTML;
  return '<svg viewBox="'+[f.x-9,f.y-9,f.w+18,f.h+18].join(' ')+'" aria-hidden="true"><g fill="none" stroke="#7d8979" stroke-width="1.5">'+drawing+'</g></svg>';
 }
 if(id==='door')return '<svg viewBox="0 0 138 114" aria-hidden="true"><path d="M19 98a88 88 0 0 1 88-88" stroke="#858b80" stroke-width="1.4" stroke-dasharray="4 3" fill="none"/><path d="M103 10h5v88h-5z" fill="url(#oak)" stroke="#79715e"/><path d="M9 98h10m89 0h20" stroke="#344b40" stroke-width="5"/></svg>';
 return '<svg viewBox="0 0 180 106" aria-hidden="true"><rect x="21" y="16" width="138" height="74" fill="#d6e4db" stroke="#8b9888" stroke-width="4"/><path d="M89 17v71m-66-7h133" stroke="#879383" stroke-width="3"/><path d="M14 92h151" stroke="#b2a38a" stroke-width="5"/></svg>';
}
function updateModes(){
 $('plan').toggleAttribute('hidden',view3d);$('model-view').toggleAttribute('hidden',!view3d);
 $('view-plan').setAttribute('aria-pressed',String(!view3d));$('view-model').setAttribute('aria-pressed',String(view3d));
 $('current').setAttribute('aria-pressed',String(!beforeMode));$('before').setAttribute('aria-pressed',String(beforeMode));
 $('before-notice').hidden=!beforeMode;$('orbit-tools').hidden=!view3d;
 $('viewport').setAttribute('aria-label',view3d?'三维空间预览，拖动转动视角':'家具平面图，选择物件查看属性');
 document.body.classList.toggle('read-only',beforeMode);
 document.querySelectorAll('[data-scheme]').forEach(b=>b.disabled=beforeMode);
}
function switchMode(model,before){
 if(drag)finishDrag(null,true);
 if(orbitGesture){const id=orbitGesture.id;orbitGesture=null;if($('model-view').hasPointerCapture(id))$('model-view').releasePointerCapture(id);}
 if(before!==beforeMode){
  if(before){draftSelection=selected;if(!originalPositions[selected]&&!fixtures[selected])selected='bed';}
  else selected=draftSelection;
 }
 view3d=model;beforeMode=before;updateModes();feedback();refresh();
}
function fitPlanGeometry(){
 const R=shellGeometry,n=fixtures.north,w=fixtures.west,d=fixtures.door;
 const b=fixtures.bath,k=fixtures.counter;
 $('bath-drawing').setAttribute('transform','translate('+b.x+' '+b.y+') scale('+b.w/179+' '+b.h/170+') translate(-521 0)');
 $('counter-drawing').setAttribute('transform','translate('+k.x+' '+k.y+') scale('+k.w/55+' '+k.h/121+') translate(-645 -184)');
 $('wall-drawing').firstElementChild.setAttribute('d','M0 '+w.y+'V0H'+n.x+'M'+(n.x+n.w)+' 0H'+R.w+'V'+R.h+'H'+(d.x+d.w+2)+'M'+(d.x-2)+' '+R.h+'H0V'+(w.y+w.h));
 const windows=$('window-drawing').children;
 windows[0].setAttribute('d','M'+n.x+' '+n.y+'h'+n.w+'v'+n.h+'h-'+n.w+'zM'+w.x+' '+w.y+'h'+w.w+'v'+w.h+'h-'+w.w+'z');
 windows[1].setAttribute('d','M'+n.x+' 0h'+n.w+'M'+(n.x+n.w/2)+' '+n.y+'v'+n.h+'M0 '+w.y+'v'+w.h+'M'+w.x+' '+(w.y+w.h/2)+'h'+w.w);
 $('door-drawing').setAttribute('transform','translate('+d.x+' '+d.y+') scale('+d.w/92+' '+d.h/92+') translate(-586 -308)');
 $('room').querySelector(':scope > rect').setAttribute('width',R.w);$('room').querySelector(':scope > rect').setAttribute('height',R.h);
}
function roomPoint(e){
 const matrix=room.getScreenCTM();if(!matrix)return null;
 return new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
}
function finishDrag(e,cancelled){
 if(!drag||e&&drag.pointer!==e.pointerId)return;
 const d=drag;drag=null;
 if(plan.hasPointerCapture(d.pointer))plan.releasePointerCapture(d.pointer);
 if(d.moved&&!cancelled)place(d.id,d.candidate,'已移动'+items[d.id].name+'。');
 drawPlan();
 if(d.type==='mouse'&&!cancelled)focusPiece(d.id);
}
plan.addEventListener('pointerdown',e=>{
 const node=e.target.closest('[data-object]');if(!node||drag||e.button!==0)return;
 const point=roomPoint(e);if(!point)return;
 e.preventDefault();const id=node.dataset.object;select(id);
 if(!canPlace()){focusPiece(id);return;}
 const start={...session().positions[id]};
 drag={id,pointer:e.pointerId,type:e.pointerType,start,candidate:start,point,moved:false};
 plan.setPointerCapture(e.pointerId);
});
plan.addEventListener('pointermove',e=>{
 if(!drag||e.pointerId!==drag.pointer)return;
 const pt=roomPoint(e);if(!pt)return;
 // Snap displacement relative to the initial placement so taps never shift an object.
 const x=drag.start.x+Math.round((pt.x-drag.point.x)/10)*10;
 const y=drag.start.y+Math.round((pt.y-drag.point.y)/10)*10;
 if(x===drag.candidate.x&&y===drag.candidate.y)return;
 drag.moved=true;drag.candidate={...drag.start,x,y};
 const node=plan.querySelector('[data-object="'+drag.id+'"]');node.setAttribute('transform','translate('+x+' '+y+')');
 const problem=conflict(drag.id,drag.candidate,session().positions);
 const outline=node.querySelector('.selection');outline.style.stroke=problem?'#a9674f':'#344b40';outline.style.strokeDasharray=problem?'5 3':'none';
 feedback(problem?'无法放置 · '+problem+'。':'松开以放置'+items[drag.id].name+'。',Boolean(problem));
});
plan.addEventListener('pointerup',e=>finishDrag(e,false));
plan.addEventListener('pointercancel',e=>finishDrag(e,true));
plan.addEventListener('lostpointercapture',e=>{if(drag?.pointer===e.pointerId)finishDrag(e,true);});
window.addEventListener('blur',()=>{if(drag)finishDrag(null,true);});
plan.addEventListener('click',e=>{
 const obj=e.target.closest('[data-object]');
 if(e.detail===0&&obj){select(obj.dataset.object);focusPiece(selected);}
});
document.addEventListener('click',e=>{
 const button=e.target.closest('button');if(!button||button.disabled)return;
 if(button.dataset.scheme){
  if(beforeMode)return;
  if(drag)finishDrag(null,true);active=button.dataset.scheme;feedback();refresh();setZoom(1);return;
 }
 if(button.dataset.select){select(button.dataset.select);document.querySelector('[data-select="'+selected+'"]').focus({preventScroll:true});return;}
 if(button.dataset.move){move(button.dataset.move);return;}
 switch(button.id){
 case 'view-plan':switchMode(false,beforeMode);break;
 case 'view-model':switchMode(true,beforeMode);break;
 case 'before':switchMode(view3d,true);break;
 case 'current':case 'back-current':switchMode(view3d,false);break;
 case 'orbit-left':turnCamera(-30);break;
 case 'orbit-right':turnCamera(30);break;
 case 'orbit-reset':camera.yaw=32;camera.tilt=33;paintModel();break;
 case 'rotate':rotate();break;
 case 'undo':historyStep('undo','redo');break;
 case 'redo':historyStep('redo','undo');break;
 case 'dimensions':showDims=!showDims;$('dimensions-layer').style.display=showDims?'':'none';button.setAttribute('aria-pressed',String(showDims));if(view3d)paintModel();break;
 case 'zoom-in':setZoom(zoom+.25);break;case 'zoom-out':setZoom(zoom-.25);break;case 'zoom-reset':setZoom(1);break;
 case 'save':save();break;case 'restore':openRestore();break;
 case 'cancel-restore':$('restore-dialog').close();break;
 case 'confirm-restore':
   applyRestore();
   $('restore-dialog').close();break;
 }
});
$('restore-dialog').addEventListener('close',finishRestore);
document.addEventListener('keydown',e=>{
 if($('restore-dialog').open||drag||e.altKey||e.metaKey||e.ctrlKey)return;
 const obj=e.target.closest('[data-object],[data-pick3]');
 if(obj&&(e.key==='Enter'||e.key===' ')){e.preventDefault();select(obj.dataset.object||obj.dataset.pick3);focusPiece(selected);return;}
 const dir={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'}[e.key];
 if(!dir&&e.key.toLowerCase()!=='r')return;
 if(e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
 e.preventDefault();if(dir)move(dir);else rotate();if(obj)focusPiece(selected);
});
window.refreshRoomLayouts=layouts=>{
 for(const key of Object.keys(schemes)){
  const s=sessions[key],latest=layouts?.[key];
  if(!valid(latest)||s.pending||latest.time<=(s.saved?.time??0))continue;
  if(!same(s.positions,s.saved?.positions??schemes[key].positions)||(key===active&&(drag||restoreRecord))){
   s.conflict=true;
  }else{
   s.saved=latest;s.positions=clone(latest.positions);
   s.undo=[];s.redo=[];s.conflict=false;s.retry=null;s.error='';
  }
  if(key===active)refresh();
 }
};
matchMedia('(max-width:600px)').addEventListener('change',()=>{if(drag)finishDrag(null,true);drawPlan();});
fitPlanGeometry();bindOrbit();updateModes();feedback();refresh();
