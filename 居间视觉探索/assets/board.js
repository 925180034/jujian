'use strict';
const directions = {
  D: {en:'Modern Living Archive', cn:'现代居住档案', short:'设计系统基线', title:'一套房贯穿复看、签约与布置', desc:'用暖白和深苔绿托住日常操作。以少量宋体和窗框轮廓留下居间的生活气质。', colors:[['暖纸白','#F8F7F2'],['瓷白','#FFFEFC'],['深苔绿','#344B40'],['鼠尾草','#E2E9DE'],['陶土棕','#A9674F'],['炭黑绿','#252C28']], type:'少量宋体展示标题，业务内容使用系统黑体，数字等宽对齐。', motif:'双窗框用于品牌标识，平面几何用于房间尺寸和家具。', icon:'开放式线性图标搭配中文标签，实心主按钮指向下一项任务。', motion:'风险提示连接合同原句，提问可带入复看清单，布置方案可存回房屋档案。', edge:'首页留出生活感，合同页与空间工作台优先保证阅读和操作面积。D 已确定为设计系统基础。'},
  A: {en:'Living Editorial', cn:'居住手册', short:'编辑式阅读', title:'一本随身的居住手册', desc:'把下次复看放在扉页，将合同与房源资料编入目录。让第一次租房的人也能顺着页序找到下一步。', colors:[['纸白','#FAF6EB'],['窗光','#E6C685'],['砖红','#963F2D'],['墨色','#332E29']], type:'宋体刊题 × 系统黑体正文', motif:'窗扇与书脊构成扉页。砖红页码和细分隔线负责导航，长段落保留完整的阅读宽度。', icon:'翻页、书签与页码。线性图标使用圆端笔画，低频资料收在目录里。', motion:'从目录进入正文，从摘句读到提问。点击原文可查看未经裁切的整页与全文。', edge:'适合初次租房指引、合同解释和居住内容。参数很多时，另用对齐的字段呈现。'},
  B: {en:'Spatial Blueprint', cn:'空间图志', short:'图框与索引', title:'从一张平面图读懂空间', desc:'让户型先于照片出现。图框定位房源，尺寸线传递比例，检查项按索引逐条展开。', colors:[['图纸','#F0F4F6'],['细线','#AABFCE'],['图蓝','#254E86'],['深蓝','#182F4D']], type:'系统黑体 × 等宽数字', motif:'尺寸线只服务于平面图。剖面索引连接任务与条款，参数在固定基线上对齐。', icon:'直角图框、剖切符号和轴线箭头。实线表结构，虚线表尺寸或指引。', motion:'沿编号定位条款，按原文、缺口、问题逐格核对。切换页面时保持索引位置稳定。', edge:'适合看房复查、参数对照与未来的布局工具。没有实测数据时，图纸必须标明示意。'},
  C: {en:'Field Notes', cn:'租住手记', short:'档案与边注', title:'一份会慢慢变厚的档案', desc:'每套房有自己的档案袋。约看、照片和合同批注按记录次序保留，复看时继续补记。', colors:[['记录纸','#F4F2E7'],['袋纸','#C8B788'],['橄榄','#48563A'],['铅墨','#30372C']], type:'系统黑体 × 打字机式索引', motif:'签条只用于辨认档案，横线只用于记录。圈号把批注钉回原句，不给每个条目都套纸袋。', icon:'文件夹、方框勾选与编号脚注。记录用实点，待办用空框，同时标注文字状态。', motion:'点签条打开房源档案，点圈号往返原文与边注。待确认问题可以直接摘入复看清单。', edge:'适合持续看房、个人观察和交接留档。记录增多时，需按房源和时间归档。'}
};
const glyphs = {
  compare:'<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M9 4v16m6-16v16"/>',
  book:'<path d="M3 4.5c3.5-.8 6.2-.5 9 1.2 2.7-1.7 5.5-2 9-1.2v14c-3.4-.6-6.4 0-9 1.5-2.7-1.5-5.7-2.1-9-1.5zM12 6v14"/>',
  sample:'<rect x="3" y="4" width="18" height="16" rx="1.6"/><path d="m4 17 5-5 4 3 3-4 5 5"/><circle cx="8" cy="9" r="1"/>',
  home:'<path d="m3 11 9-8 9 8M5.5 9.5V21h5v-6h3v6h5V9.5"/>',
  doc:'<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6"/>',
  folder:'<path d="M3 7V5h6l2 2h9v12H3z"/><path d="M3 9h17"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>', up:'<path d="M6 18 18 6M6 6h12v12"/>',
  right:'<path d="m9 5 7 7-7 7"/>',back:'<path d="m14 5-7 7 7 7"/>',
  close:'<path d="m5 5 14 14M19 5 5 19"/>',plus:'<path d="M12 5v14M5 12h14"/>', check:'<path d="m4 12 5 5L20 6"/>',
  checkBox:'<rect x="3" y="3" width="18" height="18" rx="1"/><path d="m7 12 3.5 3.5 7-8"/>',
  risk:'<path d="m12 3 10 17H2zM12 9v4.5m0 2v.5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  save:'<path d="M6 3h12v18l-6-4-6 4z"/>',
  plan:'<path d="M3 4h18v16H3zM15 4v7h6m-6 3v6M3 14h7"/>',
  note:'<rect x="5" y="3" width="15" height="18" rx="1"/><path d="M8 3v18M3 7h3m-3 5h3m-3 5h3M11 8h6m-6 4h4"/>',
  clip:'<path d="m8 14 7-7a2.3 2.3 0 0 1 3.2 3.2l-9 9a4.2 4.2 0 0 1-6-6l10-10"/>',
  zoom:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',
  upload:'<path d="M4 16v4h16v-4M12 16V3m-5 5 5-5 5 5"/>',
  layers:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>'
};
function icon(name){return '<svg class="od-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+'</svg>';}
function brandMark(){return '<svg class="brand-mark" width="32" height="32" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="6" fill="currentColor"/><g fill="none" stroke="#fafaf7" stroke-width="2.3" stroke-linejoin="miter"><path d="M8 27V9h19v18h-7V13l-8 4v10Z"/><path d="M8 27h5m14-11h-6"/></g></svg>';}
const $ = (s,r=document)=>r.querySelector(s);
const $$ = (s,r=document)=>Array.from(r.querySelectorAll(s));
const ids = ['A','D','B','C'];
const issues = clauses.filter(x=>x.ask);
const materials = {
  flat:{title:'公寓起居室',file:'assets/flat-original.jpg',name:'《Flat》',w:4288,h:2848,note:'普通公寓起居区与小厨房的完整实拍，仅用于素材对照。',credit:'<a href="https://commons.wikimedia.org/wiki/File:Flat.jpg" target="_blank" rel="noopener">IFERREIRO · Flat</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a> · 原图未修改'},
  room:{title:'居室照片',file:'assets/room-original.jpg',name:'《Messy UVA dorm》',w:3024,h:4032,note:'杂乱居室实拍，用于检验缩略图与原件查看。',credit:'<a href="https://commons.wikimedia.org/wiki/File:Messy_UVA_dorm.jpg" target="_blank" rel="noopener">Packer1028 · Messy UVA dorm</a> · CC0'},
  contract:{title:'合同扫描件',file:'assets/contract-sample.jpg',name:'虚构住宅租赁合同',w:600,h:848,note:'完整单页共六条。低清扫描件与可读全文来自同一份虚构合同。'}
};
const localImages={room:null,contract:null};
const state={view:'compare',page:'home',direction:'D',scroll:{},dialog:null,history:[],opener:null};
let selected=[], done=[];
try {
 const saved=JSON.parse(localStorage.getItem('jujian-study-list-v1')||'{}');
 if(Array.isArray(saved.selected)) selected=[...new Set(saved.selected.filter(n=>issues.some(q=>q.n===n)))];
 if(Array.isArray(saved.done)) done=saved.done.filter(n=>['water','window',...selected].includes(n));
} catch {}
function persist(){try{localStorage.setItem('jujian-study-list-v1',JSON.stringify({selected,done}));}catch{}}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function button(action, label, inner, cls='',attrs=''){
  return '<button type="button" class="'+cls+'" data-act="'+action+'" aria-label="'+esc(label)+'" '+attrs+'>'+inner+'</button>';
}
function dots(d){return directions[d].colors.slice(1).map(c=>'<i style="--chip:'+c[1]+'"></i>').join('');}
function topApp(d,p){
 const brand=d==='A'?'<b class="a-word">居间<span>·</span></b>':d==='B'?'<span class="b-mark">'+icon('plan')+'</span><b>居间</b>':'<span class="c-mark">'+icon('note')+'</span><b>居间手记</b>';
 const text=d==='A'?'租住生活手册':d==='B'?'空间工作室':'个人租住档案';
 return '<header class="appbar">'+brand+'<span class="app-brand-sub">'+text+'</span>'+button('archive','打开房源档案',icon(d==='A'?'save':d==='B'?'layers':'folder'),'small-icon end')+'</header>';
}
function nav(d,p){return '<nav class="phone-nav" aria-label="'+directions[d].cn+'页面导航">'+[['home','home','首页'],['contract','doc','合同'],['archive','folder','档案']].map(([act,g,l])=>button(act,l,icon(g)+'<span>'+l+'</span>',p===act?'here':'',p===act?'aria-current="page"':'')).join('')+'</nav>';}
function art(d){
 if(d==='A')return '<figure class="window-art"><img src="assets/window-study.svg" class="od-media" width="600" height="306" alt="敞开的窗、盆栽与落在书页上的午后光影"><figcaption><span>窗边手记</span><span>WINDOW STUDY · 01</span></figcaption></figure>';
 if(d==='B')return button('plan','放大查看 28 平方米户型示意','<span class="drawing-tag"><span>住宅平面图</span><small>PLAN / 01</small></span><img class="od-media" src="assets/floor-plan.svg" width="540" height="300" alt="带有尺寸线、卫浴和起居室标注的一居户型草图"><span class="drawing-foot"><span>A—A  /  户型示意</span>'+icon('zoom')+'</span>','plan-art');
 return button('archive','打开桂花里 402 房源档案','<span class="folder-back"></span><span class="folder-paper"><i></i><i></i><i></i></span><span class="folder-tab">房源档案</span><span class="folder-cover"><span class="folder-code">RENTAL FILE <em>Nº 00402</em></span><span class="folder-label"><strong>'+propertyName+'</strong><small>28㎡ 一居　/　月租 2500 元</small></span><span class="folder-bottom"><span class="barcode"></span><span class="folder-stamp">待复看</span></span></span>','file-art');
}
function sec(title,caption){return '<div class="section-title"><h4>'+title+'</h4><span>'+caption+'</span></div>';}
function directory(d,rows){return '<div class="entries">'+rows.map(([n,act,t,meta])=>button(act,t+'，'+meta,'<span class="entry-id">'+n+'</span><strong>'+t+'</strong><span class="entry-meta">'+meta+'</span>'+icon(d==='A'?'up':'right'),'entry')).join('')+'</div>';}
function homeA(){return '<div class="a-home">'+art('A')+'<div class="sheet-in"><div class="rubric"><i></i> 本周复看</div>'+button('task','查看周六 14:30 复看任务','<span class="visit-title">周六，再去看看。</span>'+icon('up'),'story-link')+'<h3 class="a-property">'+propertyName+'</h3><p class="meta">28㎡ 一居<span>／</span>月租 2500 元</p>'+button('task','打开复看安排',icon('clock')+' 周六 14:30 <span>复看预约</span>','time-link')+sec('手册目录','CONTENTS')+directory('A',[['01','contract','合同细读','2 处待确认'],['02','task','看房任务','复看清单'],['03','archive','房源档案','房屋资料']])+'</div></div>';}
function homeB(){return '<div class="b-home"><div class="blue-head"><span>空间档案</span><span>DWG. 402</span></div>'+art('B')+'<div class="sheet-in"><div class="b-title"><span class="cross">⌖</span><h3>'+propertyName+'</h3></div><div class="spec-line"><div><small>建筑面积</small><b>28<span> ㎡</span></b></div><div><small>户型</small><b class="cn-value">一居</b></div><div><small>月租 / 元</small><b>2,500</b></div></div>'+sec('检查索引','SECTION INDEX')+directory('B',[['S–01','task','看房任务','周六 14:30'],['S–02','contract','合同检查','2 处待确认'],['S–03','archive','房源档案','空间记录']])+'</div></div>';}
function homeC(){return '<div class="c-home">'+art('C')+'<div class="sheet-in">'+sec('观察日志','FIELD LOG')+'<div class="journal">'+button('task','打开复看预约和清单','<small>预约记录</small><strong>周六 14:30 · 再去复看</strong><span>带上清单，现场逐项核对。</span>','log-item')+button('contract','查看合同原文和两条边注','<small>合同摘记</small><strong>签约前，留了两个问题。</strong><span>维修责任、押金退还</span>','log-item')+'</div>'+button(localImages.room?'local':'room','查看居室压力测试原图','<span class="print-thumb"><img src="'+(localImages.room?.url||materials.room.file)+'" alt="居室素材缩略图"></span><span class="od-field"><strong>影像夹</strong><small>居室素材对照</small></span>'+icon('up'),'photo-entry','data-kind="room"')+'</div></div>';}
function addBtn(q){const inList=selected.includes(q.n);return button('add',inList?'已加入，打开复看清单':'加入复看清单',icon(inList?'check':'plus')+(inList?'已加入复看清单':'加入复看清单'),'add-btn '+(inList?'is-added':''),'data-clause="'+q.n+'"');}
function riskLine(){return '<span class="risk-word">'+icon('risk')+'签约前待确认</span>';}
function sourceBar(){return button('source','查看完整合同，原图与全文',icon('doc')+'查看完整合同<span>原图与全文</span>'+icon('right'),'source-row');}
function contract(d){
 const title=d==='A'?'合同细读':d==='B'?'合同检查':'合同边注';
 const intro='<div class="contract-top"><div class="contract-eyebrow">'+(d==='A'?'手册第二章　/　READING':d==='B'?'审阅图框　/　S–02':'档案摘记　/　FILE 402')+'</div><h3>'+title+'</h3><p>'+propertyName+'</p><div class="risk-summary">'+icon('risk')+'<strong>2 处待确认</strong><span>签约前</span></div></div>';
 if(d==='C'){
  return '<div class="contract c-contract">'+intro+sourceBar()+'<div class="contract-pad">'+sec('原文摘录','MANUSCRIPT')+issues.map((q,i)=>'<div class="annotated" data-source="'+q.n+'" tabindex="-1"><small>第 '+q.n+' 条 · '+q.title+'</small><p>'+q.text.replace(q.anchor,'<mark>'+q.anchor+'</mark>')+button('anchor','查看第 '+(i+1)+' 条边注',i===0?'①':'②','anchor-cite','data-to="note" data-clause="'+q.n+'"')+'</p></div>').join('')+sec('页边批注','MARGIN NOTES')+issues.map((q,i)=>'<article class="margin-note" tabindex="-1" data-note="'+q.n+'"><header>'+button('anchor','回到第 '+q.n+' 条原文','<b>0'+(i+1)+'</b> ↖ §'+q.n,'cite-return','data-to="source" data-clause="'+q.n+'"')+riskLine()+'</header><h4>'+q.title+'</h4><small>为什么要问</small><p>'+q.why+'</p><small>复看时问</small><p>'+q.ask+'</p>'+addBtn(q)+'</article>').join('')+'</div></div>';
 }
 return '<div class="contract '+d.toLowerCase()+'-contract">'+intro+sourceBar()+'<div class="contract-pad">'+issues.map((q,i)=>'<article class="issue-block"><div class="issue-head"><span class="issue-no">'+(d==='B'?'S–0'+(i+1):'0'+(i+1))+'</span><h4>'+q.title+'</h4></div>'+riskLine()+'<div class="source-quote"><small>合同原文 · 第 '+q.n+' 条</small><blockquote>'+q.text+'</blockquote></div><h5>为什么要问</h5><p>'+q.why+'</p><h5>待确认事项</h5><p>'+q.ask+'</p>'+addBtn(q)+'</article>').join('')+'</div></div>';
}
function renderPhone(d){
 const app=$('#phone-'+d);
 if(d==='D'){
   const route=state.page==='contract'?'contract':'home';
   const frame=app.querySelector('iframe');
   if(frame && app.dataset.page===state.page)return;
   app.dataset.page=state.page;
   if(frame){frame.src='d.html?embed=1#'+route;return;}
   const preview=document.createElement('iframe');
   preview.title='现代居住档案 · 交互样板';preview.src='d.html?embed=1#'+route;
   preview.className='direction-d-frame';app.replaceChildren(preview);return;
 }
 const old=$('.od-scroll',app);
 if(old)state.scroll[d+'-'+app.dataset.page]=old.scrollTop;
 const p=state.page;
 app.dataset.page=p;
 app.innerHTML='<div class="od-screen">'+topApp(d,p)+'<div class="od-scroll" tabindex="0" aria-label="'+directions[d].cn+'可滚动样板">'+(p==='contract'?contract(d):d==='A'?homeA():d==='B'?homeB():homeC())+'</div>'+nav(d,p)+'</div>';
 $('.od-scroll',app).scrollTop=state.scroll[d+'-'+p]||0;
}
function renderStudyCards(){
 const tpl=$('#handset').content;
 for(const d of ids){
  const s=document.createElement('article');s.className='study theme-'+d;s.dataset.direction=d;
  s.innerHTML='<header class="study-heading"><span class="direction-key">'+d+'</span><div><h2>'+directions[d].en+'</h2><p>'+directions[d].cn+'<span> / </span>'+directions[d].short+'</p></div><div class="palette-mini" aria-hidden="true">'+dots(d)+'</div></header><div class="preview-dock"></div><footer class="study-foot"><span>'+({A:'书页 · 窗光 · 目录',B:'图框 · 尺寸 · 索引',C:'签条 · 日志 · 边注',D:'复看 · 条款 · 布置'}[d])+'</span>'+button('language','查看'+directions[d].cn+'设计说明','设计说明 '+icon('up'),'text-btn')+'</footer>';
  if(d==='D'){
    const link=document.createElement('a');link.href='d.html';link.className='d-study-link';
    link.textContent='独立预览 ↗';s.querySelector('.study-foot span').replaceWith(link);
  }
  const shell=tpl.cloneNode(true);$('[data-phone-content]',shell).id='phone-'+d;
  $('.preview-dock',s).append(shell);$('#study-grid').append(s);renderPhone(d);
 }
}
function languageBody(d){
 const a=directions[d];
 return '<div class="lang-intro"><h3>'+a.title+'</h3><p>'+a.desc+'</p></div><div class="lang-palette">'+a.colors.map(c=>'<div><i style="background:'+c[1]+'"></i><span>'+c[0]+'</span><code>'+c[1]+'</code></div>').join('')+'</div><dl class="spec-list">'+[['字体',a.type],['品牌母题',a.motif],['图标语言',a.icon],['交互节奏',a.motion],['适用边界',a.edge]].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>';
}
function renderLanguages(){
 $('#language-grid').innerHTML=ids.map(d=>'<article class="language-card theme-'+d+'" data-direction="'+d+'"><header><span class="direction-key">'+d+'</span><div><small>'+directions[d].en+'</small><h2>'+directions[d].cn+'</h2></div></header><div class="motif-strip motif-'+d+'">'+(d==='D'?'<img class="d-motif-art" src="assets/threshold.svg" alt="居间门窗空间线稿">':d==='A'?'<img src="assets/window-study.svg" alt="窗光母题局部">':d==='B'?'<img src="assets/floor-plan.svg" alt="图纸母题局部">':'<div class="folio-sign">租住手记 <span>FILE Nº 402</span></div>')+'</div>'+languageBody(d)+'</article>').join('');
}
function renderMaterials(){
 $('#material-grid').innerHTML=Object.entries(materials).map(([k,m])=>{
  if (k === 'flat') {
    return '<article class="material-card"><div class="material-stage room">'+button('flat','查看公寓实拍完整原图','<img src="'+m.file+'" width="'+m.w+'" height="'+m.h+'" alt="一间公寓的起居区、餐桌与小厨房"><span>'+icon('zoom')+'查看整张</span>','material-original')+'</div><div class="material-info"><small>PHOTO</small><h2>'+m.title+'</h2><p>'+m.note+'</p><p>'+m.credit+'</p></div></article>';
  }
  const l=localImages[k];
  return '<article class="material-card"><div class="material-stage '+k+'">'+button(k,'查看'+m.title+'完整原图','<img src="'+m.file+'" width="'+m.w+'" height="'+m.h+'" alt="'+m.name+'完整缩略图"><span>'+icon('zoom')+'查看整张</span>','material-original')+(l?button('local','查看本机对照图','<img src="'+l.url+'" alt="本机自选对照图"><span>'+icon('zoom')+'本机对照图</span>','material-original','data-kind="'+k+'"'):'')+'</div><div class="material-info"><small>'+(k==='room'?'PHOTO / 01':'SCAN / 02')+'</small><h2>'+m.title+'</h2><p>'+m.note+'</p>'+(l?'<p class="local-caption">已选择 · '+esc(l.name)+'</p>':'')+'<div class="action-row">'+button('choose','选择本机'+m.title,icon('upload')+(l?'更换对照图':'选择本机图片'),'outline-btn','data-kind="'+k+'"')+(l?button('reset-image','移除本机对照图','移除对照图','text-btn','data-kind="'+k+'"'):(k==='contract'?button('source','阅读虚构合同全文','阅读全文 '+icon('right'),'text-btn') : ''))+'</div></div></article>';
 }).join('');
}
function renderDirection(){
 document.body.dataset.direction=state.direction;
 $$('[data-act="direction"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.dir===state.direction)));
}
const viewCopy={
 compare:['视觉方向选型板','同一处房源，四种方向。可同步对照首页与合同分析。'],
 language:['四种设计语言','从品牌母题到使用边界，比较每种视觉方向的取舍。'],
 material:['原始素材对照','查看完整照片、低清扫描件与合同全文，也可加入本机图片对照。']
};
function switchView(view){
 state.view=view;$('#board-title').textContent=viewCopy[view][0];$('#board-subtitle').textContent=viewCopy[view][1];
 $$('[data-view-panel]').forEach(p=>p.hidden=p.dataset.viewPanel!==view);
 $$('[data-act="view"]').forEach(b=>b.setAttribute('aria-current',b.dataset.view===view?'page':'false'));
 $('#page-switch').hidden=view!=='compare';$('#direction-switch').hidden=view==='material';
 window.scrollTo({top:0,behavior:'instant'});
}
function setPage(p,from){
 const d=from?.closest('.study')?.dataset.direction;
 if(d)state.direction=d;
 state.page=p;const expanded=document.querySelector('.d-study-link');if(expanded)expanded.href='d.html#'+p;renderDirection();
 ids.forEach(renderPhone);
 $$('[data-act="page"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.page===p)));
 if(d)$('#phone-'+d+' .phone-nav [data-act="'+p+'"]')?.focus({preventScroll:true});
 if(!d&&from)from.focus({preventScroll:true});
}
function archivePanel(d){
 return '<p class="sheet-kicker">房源档案 · FILE 402</p><h3 class="property-big">'+propertyName+'</h3><p>28㎡ 一居　/　月租 2500 元</p>'+button('task','查看复看安排',icon('clock')+'周六 14:30 复看'+icon('right'),'panel-row')+button('plan','查看户型示意',icon('plan')+'28㎡ 户型示意'+icon('right'),'panel-row')+button('source','打开合同原文与全文',icon('doc')+'虚构合同原件'+icon('right'),'panel-row')+'<h4 class="panel-sub">影像资料</h4><p class="muted">以下为界面压力测试素材，与房源信息分开保存。</p><div class="attachment-grid">'+['room','contract'].map(k=>button(k,'查看完整'+materials[k].title,'<img src="'+materials[k].file+'" alt=""><span>'+materials[k].title+' '+icon('up')+'</span>','attachment')).join('')+'</div>'+(['room','contract'].filter(k=>localImages[k]).map(k=>button('local','打开本机'+materials[k].title,icon('sample')+'本机'+materials[k].title+icon('right'),'panel-row','data-kind="'+k+'"')).join(''));
}
function taskPanel(){
 const taskRows=[['water','检查厨房与卫生间的水压'],['window','核对窗扇开合与街面噪声'],...selected.map(n=>[n,issues.find(q=>q.n===n).short])];
 return '<div class="visit-banner"><small>复看预约</small><h3>周六 <b>14:30</b></h3><p>'+propertyName+'</p></div><div class="list-label"><h4>复看清单</h4><span>'+taskRows.filter(([n])=>done.includes(n)).length+' / '+taskRows.length+' 已核对</span></div>'+taskRows.map(([n,t])=>'<div class="check-row"><label><input type="checkbox" data-check="'+n+'" '+(done.includes(n)?'checked':'')+'><span><strong>'+t+'</strong><small>'+(n.length===2?'合同第 '+n+' 条 · 签约前待确认':'现场观察')+'</small></span></label>'+(n.length===2?button('unlist','移除'+t,icon('close'),'small-icon','data-clause="'+n+'"'):'')+'</div>').join('')+'<p class="task-foot">'+(selected.length?'已从合同摘入 '+selected.length+' 项问题。':'可在合同分析页把待确认的问题加入这里。')+'</p>';
}
function sourcePanel(){
 return '<p class="sheet-kicker">JJ–402　/　完整文本</p><h3 class="property-big">住宅租赁合同</h3><p class="muted">虚构样本 · 出租人为示例甲方，承租人为示例乙方。</p>'+button('contract-image','查看未经裁切的整张扫描件',icon('sample')+'查看整张扫描件'+icon('up'),'panel-row')+'<div class="transcript">'+clauses.map(q=>'<section><h4>第 '+q.n+' 条　'+q.title+'</h4><p>'+q.text+'</p></section>').join('')+'<p class="muted">出租人签名：____________<br>承租人签名：____________</p></div>';
}
function viewerPanel(kind,local){
 const m=materials[kind], custom=local?localImages[kind]:null, src=custom?.url||m.file;
 return '<div class="viewer-info"><span>'+esc(custom?.name||m.name)+'</span>'+button('zoom','切换实际尺寸与适屏显示',icon('zoom')+'实际尺寸','text-btn','aria-pressed="false"')+'</div><div class="viewer-window" tabindex="0" aria-label="完整图片，可放大后滚动查看"><img class="viewer-image" src="'+src+'" alt="'+esc(custom?.name||m.name)+'完整原图"></div><p class="muted">'+(custom?'本机对照图仅在当前打开的页面内使用。':m.note)+'</p>'+(!custom && m.credit?'<p class="viewer-credit">'+m.credit+'</p>':'')+(kind==='contract'?button('source','查看示例合同全文',icon('doc')+'阅读示例合同全文','outline-btn'):'');
}
function renderDialog(){
 const v=state.dialog, d=v.dir||'A', body=$('#dialog-body'), dlg=$('#panel');
 dlg.className='theme-'+d+(v.name==='viewer'?' image-dialog':'');
 const titles={task:'看房任务',archive:'房源档案',source:'合同全文',plan:'户型示意',language:'设计说明',viewer:materials[v.kind]?.title||'完整原图'};
 $('#dialog-title').textContent=titles[v.name];
 $('#dialog-back').hidden=state.history.length===0;
 $('#dialog-dir').textContent=v.name==='viewer'?'素材对照':d+' / '+directions[d].cn;
 if(v.name==='task')body.innerHTML=taskPanel();
 if(v.name==='archive')body.innerHTML=archivePanel(d);
 if(v.name==='source')body.innerHTML=sourcePanel();
 if(v.name==='plan')body.innerHTML='<p class="sheet-kicker">空间档案　/　DWG. 402</p><img class="full-plan" src="assets/floor-plan.svg" width="540" height="300" alt="七米乘四米的一居户型，标出起居室、厨房、卫浴和入口"><h3 class="property-big">28㎡ 一居 · 平面示意</h3><p>以 7 米 × 4 米的矩形空间演示图框、尺寸线与功能分区。此图用于设计比较，户型及尺寸均为假设。</p>';
 if(v.name==='language')body.innerHTML='<p class="sheet-kicker">'+directions[d].en+'</p>'+languageBody(d);
 if(v.name==='viewer')body.innerHTML=viewerPanel(v.kind,v.local);
 body.scrollTop=0;
}
function openPanel(name,dir,extra={},trigger){
 const dlg=$('#panel');
 if(!dlg.open){state.opener=trigger||document.activeElement;state.history=[];}
 else if(state.dialog?.name!==name || state.dialog?.kind!==extra.kind)state.history.push({...state.dialog});
 state.dialog={name,dir:dir||state.dialog?.dir||state.direction,...extra}; renderDialog();
 if(!dlg.open){dlg.showModal();document.body.classList.add('modal-open');}
 $('#dialog-close').focus({preventScroll:true});
}
function toast(msg){const t=$('#feedback');t.textContent=msg;t.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('show'),2100);}
function syncAdded(){
 $$('.add-btn').forEach(b=>{
 const on=selected.includes(b.dataset.clause);b.classList.toggle('is-added',on);
 b.innerHTML=icon(on?'check':'plus')+(on?'已加入复看清单':'加入复看清单');b.setAttribute('aria-label',on?'已加入，打开复看清单':'加入复看清单');
 });
}
function onAction(ev){
 const b=ev.target.closest('[data-act]');if(!b)return;
 const a=b.dataset.act, d=b.closest('.study')?.dataset.direction||state.dialog?.dir||state.direction;
 if(a==='view')return switchView(b.dataset.view);
 if(a==='direction'){state.direction=b.dataset.dir;renderDirection();return;}
 if(a==='page'||a==='home'||(a==='contract'&&!b.closest('#material-grid')&&!b.closest('#panel')))return setPage(a==='page'?b.dataset.page:a,b);
 if(a==='task'||a==='archive'||a==='language'||a==='plan'||a==='source')return openPanel(a,d,{},b);
 if(a==='flat')return openPanel('viewer',d,{kind:'flat',local:false},b);
 if(a==='room'||a==='contract'||a==='contract-image'||a==='local'){
   const kind=a==='room'?'room':a==='local'?b.dataset.kind:'contract';
   return openPanel('viewer',d,{kind,local:a==='local'},b);
 }
 if(a==='add'){
   const n=b.dataset.clause;
   if(selected.includes(n))return openPanel('task',d,{},b);
   selected.push(n);persist();syncAdded();toast('已加入复看清单');return;
 }
 if(a==='unlist'){
   const n=b.dataset.clause;selected=selected.filter(q=>q!==n);done=done.filter(q=>q!==n);
   persist();syncAdded();renderDialog();$('#dialog-close').focus({preventScroll:true});return;
 }
 if(a==='anchor'){
   const dest=b.closest('.od-scroll').querySelector('[data-'+b.dataset.to+'="'+b.dataset.clause+'"]');
   if(dest){dest.scrollIntoView({block:'nearest',behavior:'instant'});dest.focus({preventScroll:true});}
   return;
 }
 if(a==='close')return $('#panel').close();
 if(a==='dialog-back'){state.dialog=state.history.pop();renderDialog();$('#dialog-close').focus({preventScroll:true});return;}
 if(a==='zoom'){
   const on=$('.viewer-window').classList.toggle('enlarged');b.setAttribute('aria-pressed',String(on));b.innerHTML=icon('zoom')+(on?'适屏显示':'实际尺寸');return;
 }
 if(a==='choose'){const input=$('#pick-'+b.dataset.kind);input.value='';input.click();return;}
 if(a==='reset-image'){
   const k=b.dataset.kind, old=localImages[k];localImages[k]=null;renderMaterials();ids.forEach(renderPhone);if(old)URL.revokeObjectURL(old.url);
   $('[data-act="choose"][data-kind="'+k+'"]').focus();toast('已移除本机对照图');return;
 }
}
async function handleFile(input){
 const f=input.files?.[0],kind=input.dataset.kind;if(!f)return;
 const url=URL.createObjectURL(f),img=new Image();img.src=url;
 try{await img.decode();}catch{URL.revokeObjectURL(url);toast('无法读取图片，请选择 JPG、PNG 或 WebP 图片');return;}
 const old=localImages[kind];localImages[kind]={url,name:f.name};
 renderMaterials();ids.forEach(renderPhone);if(old)URL.revokeObjectURL(old.url);
 $('[data-act="choose"][data-kind="'+kind+'"]').focus({preventScroll:true});toast('已加入本机图片对照');
}
window.addEventListener('message',event=>{
 const frame=document.querySelector('#phone-D iframe');
 if(!frame || event.source!==frame.contentWindow || (location.protocol!=='file:' && event.origin!==location.origin))return;
 if(event.data?.type!=='jujian:d-route')return;
 const route=event.data.route;
 if(!['home','contract','space'].includes(route))return;
 frame.parentElement.dataset.page=route;
 if(route!=='space' && route!==state.page)setPage(route);
});
window.addEventListener('storage',event=>{
 if(event.key!=='jujian-study-list-v1')return;
 try {
  const saved=JSON.parse(event.newValue || '{}');
  if(!Array.isArray(saved.selected)||!Array.isArray(saved.done))return;
  selected=issues.map(q=>q.n).filter(n=>saved.selected.includes(n));
  done=['water','window',...selected].filter(n=>saved.done.includes(n));
  syncAdded();
  if(state.dialog?.name==='task')renderDialog();
 } catch {}
});
function init(){
 $('#brand-glyph').innerHTML=brandMark();
 $$('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
 $('#direction-switch').innerHTML=['A','B','C','D'].map(d=>button('direction','切换到'+directions[d].cn,'<b>'+d+'</b><span>'+({A:'居住手册',B:'空间图志',C:'租住手记',D:'居住档案'}[d])+'</span>','direction-choice','data-dir="'+d+'"')).join('');
 renderStudyCards();renderLanguages();renderMaterials();renderDirection();switchView('compare');
 document.addEventListener('click',onAction);
 document.addEventListener('change',e=>{
   if(e.target.matches('[data-check]')){
     const n=e.target.dataset.check;done=done.filter(v=>v!==n);if(e.target.checked)done.push(n);persist();
     $('.list-label span').textContent=done.filter(v=>['water','window',...selected].includes(v)).length+' / '+(selected.length+2)+' 已核对';
   }
   if(e.target.matches('.file-input'))handleFile(e.target);
 });
 $('#panel').addEventListener('close',()=>{
   document.body.classList.remove('modal-open');state.dialog=null;state.history=[];
   const t=state.opener;state.opener=null;(t?.isConnected?t:$('[data-act="view"][aria-current="page"]'))?.focus({preventScroll:true});
 });
 $('#panel').addEventListener('click',e=>{if(e.target===$('#panel')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
}
init();
