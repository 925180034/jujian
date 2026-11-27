'use strict';
const ui = (selector, root = document) => root.querySelector(selector);
const issuesD = clauses.filter(clause => clause.ask);
const routes = ['home', 'contract', 'space'];
const embedded = new URLSearchParams(location.search).get('embed') === '1';
if (embedded) document.body.classList.add('embedded');

const pictograms = {
  home:'<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>',
  archive:'<path d="M3 7h7l2 2h9v11H3zM3 7V4h7l2 2h8v3"/>',
  space:'<path d="M3 3h18v18H3zM14 3v6h7M3 14h6m3 0h2v7"/>',
  user:'<circle cx="12" cy="8" r="3.4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
  list:'<rect x="5" y="4.5" width="15" height="17" rx="1.5"/><path d="M9 3h7v4H9zM8 12l1.5 1.5 2-2.5m2 2h3m-8 4h8"/>',
  contract:'<path d="M5 3h9l5 5v12H5zM14 3v6h5M8 12h7m-7 3h5"/>',
  compare:'<rect x="3" y="5" width="7" height="14" rx="1"/><rect x="14" y="5" width="7" height="14" rx="1"/><path d="M5 15h3m8-4h3"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>', next:'<path d="m9 5 7 7-7 7"/>',
  up:'<path d="M5 18 18 5M6 5h12v12"/>', clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  size:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>', pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z"/><circle cx="12" cy="10" r="2"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="1"/><circle cx="9" cy="9" r="1.5"/><path d="m4 17 5-4 3 2 4-5 5 7"/>',
  back:'<path d="m14 5-7 7 7 7"/>', alert:'<path d="m12 3 10 17H2zM12 9v5m0 2v1"/>',
  add:'<path d="M12 5v14M5 12h14"/>', check:'<path d="m4 12 5 5L20 6"/>',
  chat:'<path d="M4 4h16v12H9l-5 4zM8 8h8m-8 4h5"/>', calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h3"/>'
};
function iconD(key) {
  return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">'+pictograms[key]+'</svg>';
}
document.addEventListener('error',event=>{
  const button=event.target.closest?.('button.room-image');
  if(!button || event.target.tagName!=='IMG')return;
  const fallback=document.createElement('div');
  fallback.className='room-image linework-tile';
  fallback.innerHTML=windowStudy()+'<span>暂无房源照片</span>';
  button.replaceWith(fallback);
},true);
function escapeD(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function action(name, content, className='text-button', attrs='') {
  return '<button type="button" data-action="'+name+'" class="'+className+'" '+attrs+'>'+content+'</button>';
}
function link(route, content, className='text-button') {
  return '<a href="#'+route+'" class="'+className+'">'+content+'</a>';
}
const listKey='jujian-study-list-v1', spaceKey='jujian-modern-saved-layout-v1';
let volatileList={selected:[],done:[]}, savedLayout='', activeSource='text', modal='';
const onsite=[['water','检查厨房与卫生间的水压'],['window','核对窗扇开合与街面噪声']];
function listData(){
  try {
    const raw=localStorage.getItem(listKey);
    if(raw){
      const data=JSON.parse(raw);
      const selected=issuesD.map(c=>c.n).filter(n=>data?.selected?.includes(n));
      const done=[...onsite.map(row=>row[0]),...selected].filter(n=>data?.done?.includes(n));
      volatileList={selected,done};
    }
  } catch {}
  return volatileList;
}
function storeList(list){
  volatileList=list;
  try {localStorage.setItem(listKey,JSON.stringify(list));} catch {}
}
function layoutName(){
  try {return localStorage.getItem(spaceKey)||savedLayout;} catch {return savedLayout;}
}
function windowStudy() {
  return '<img class="window-geometry" src="assets/threshold.svg" alt="">';
}
const stages = {
  prepare:{name:'租房准备', lead:'先算一笔入住账', detail:'明确月租上限与首月费用', action:'制定租房预算', destination:'stage-tasks', tasks:['写下可接受的月租上限','预留押金、搬家与首月杂费','列出看房前要核实的费用']},
  viewing:{name:'正在看房', lead:'周六 14:30', detail:'预约复看', action:'打开复看清单', destination:'list'},
  signing:{name:'即将签约', lead:'签约前核对', detail:'维修责任与押金条款', action:'核对合同条款', destination:'contract'},
  movein:{name:'刚刚入住', lead:'入住交接', detail:'与出租人当面核对并留档', action:'打开交接清单', destination:'stage-tasks', tasks:['拍照记录房间现状','核对水电表读数','清点钥匙、家具与家电']},
  living:{name:'正在居住', lead:'调整家具位置', detail:'先试放，再添置', action:'继续空间布置', destination:'space'},
  leaving:{name:'即将退租', lead:'退租交接', detail:'对照入住记录，核对押金', action:'打开退租清单', destination:'stage-tasks', tasks:['对照入住照片核对房屋现状','结清水电并记录最后读数','核对押金结算明细与退款时间']}
};
const phaseKey='jujian-d-stage-v1', taskKey='jujian-d-stage-tasks-v1', reviewKey='jujian-d-clause-reviews-v1';
let sessionState={};
function readState(key, fallback) {
  try { const value=localStorage.getItem(key); if(value!==null)return JSON.parse(value) ?? fallback; } catch {}
  return sessionState[key] ?? fallback;
}
function writeState(key,value) {
  sessionState[key]=value;
  try {localStorage.setItem(key,JSON.stringify(value));} catch {}
}
function phaseId() {
  const id=readState(phaseKey,'viewing');
  return Object.hasOwn(stages,id)?id:'viewing';
}
function reviewRecords() {
  const saved=readState(reviewKey,{});
  return Object.fromEntries(issuesD.filter(c=>Number.isFinite(saved?.[c.n]?.time)).map(c=>[c.n,saved[c.n]]));
}
function pendingCount() {return issuesD.length-Object.keys(reviewRecords()).length;}
function reviewSummary() {
  const n=pendingCount();
  return n?n+' 处待确认':'2 处均已核实';
}
const reviewDetails={
  '04':{level:'warn',label:'需要确认',legal:'《中华人民共和国民法典》第七百一十二、七百一十三条',url:'https://wb.flk.npc.gov.cn/flfg/PDF/bd53dd912c1048f2aecbaa229238334b.pdf',rule:'通常由出租人履行维修义务，双方另有约定的除外。承租人可要求在合理期限内维修。故障因承租人过错造成的，维修责任另有规定。',step:'请对方写明自然损坏时的报修联系人、响应期限与费用承担方式。'},
  '05':{level:'danger',label:'重点关注',legal:'《住房租赁条例》第十条',url:'https://xzfg.moj.gov.cn/front/law/detail?LawID=1774',rule:'出租人收取押金的，应在合同中约定金额、返还时间和扣减情形。本条例适用于城镇国有土地上的住房租赁活动。',step:'对照第三条约定的 ¥2,500 押金，补充退款期限、可以扣款的项目和凭证。'}
};
let activeClause='04';
const stateIcons={warn:'clock',danger:'alert',success:'check',info:'info'};
pictograms.info='<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>';
pictograms.down='<path d="m6 9 6 6 6-6"/>';
function tag(level,label){return '<span class="state-tag '+level+'">'+iconD(stateIcons[level])+label+'</span>';}
const datesKey='jujian-modern-event-dates-v1';
let eventDates={};
function recordDate(kind){
  try{eventDates=JSON.parse(localStorage.getItem(datesKey)||'{}')||{};}catch{}
  eventDates[kind]=Date.now();
  try{localStorage.setItem(datesKey,JSON.stringify(eventDates));}catch{}
}
function timeline(inArchive=false){
  const saved=listData().selected.length, layout=layoutName();
  try{eventDates=JSON.parse(localStorage.getItem(datesKey)||'{}')||{};}catch{}
  const latestReview=Math.max(0,...Object.values(reviewRecords()).map(r=>r.time));
  const recent=[
    ...(latestReview?[{title:'合同确认记录',detail:reviewSummary(),dest:'contract',ico:'contract',time:latestReview}]:[]),
    ...(layout?[{title:'布置方案已保存',detail:layout,dest:'space',ico:'space',time:eventDates.space||0}]:[]),
    ...(saved?[{title:'复看清单已更新',detail:saved+' 个合同问题已加入',dest:'list',ico:'list',time:eventDates.list||0}]:[])
  ].sort((a,b)=>b.time-a.time);
  const records=[...recent,
    {title:'预约复看',detail:'周六 14:30，现场核对房屋情况',dest:'list',ico:'calendar',stamp:'11.26 · 18:40'},
    {title:'合同已整理',detail:reviewSummary(),dest:'contract',ico:'contract',stamp:'11.26 · 17:20'},
    {title:'房源已归档',detail:'桂花里 3 号楼 · 402',dest:inArchive?'photo':'archive',ico:'archive',stamp:'11.25 · 12:10'}
  ];
  const clock=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  return '<ol class="timeline">'+records.map(r=>{
    const stamp=r.stamp||(r.time?clock.format(new Date(r.time)):'此设备');
    const text='<span class="record-heading"><strong>'+r.title+'</strong><small>'+escapeD(stamp)+'</small></span><small>'+escapeD(r.detail)+'</small>';
    return '<li>'+iconD(r.ico)+(routes.includes(r.dest)?link(r.dest,text,'record'):action(r.dest,text,'record'))+'</li>';
  }).join('')+'</ol>';
}
function heading(title, sub){
  return '<div class="page-title"><div><h1>'+title+'</h1><p>'+sub+'</p></div>'+windowStudy()+'</div>';
}
function homePage(){
  const id=phaseId(), phase=stages[id], prep=id==='prepare';
  const features=[
    ['list','list','看房清单','现场逐项核对'],
    ['contract','contract','合同分析',reviewSummary()],
    ['compare','compare','房源对比','并排查看条件'],
    ['space','space','空间布置','试放与估价']
  ];
  const tools=features.map(([dest,ico,title,sub])=>{
    const content='<span class="feature-icon">'+iconD(ico)+'</span><span><strong>'+title+'</strong><small>'+sub+'</small></span>'+iconD('next');
    return routes.includes(dest)?link(dest,content,'feature'):action(dest,content,'feature');
  }).join('');
  const media=prep?'<div class="room-image linework-tile">'+windowStudy()+'</div>':'<button class="room-image" data-action="photo" aria-label="打开公寓参考照片"><img src="assets/flat-original.jpg" alt="起居区的餐桌与厨房"><span>'+iconD('photo')+' 参考照片</span></button>';
  const switcher=action('phase',phase.name+iconD('down'),'phase-switch','aria-label="切换租房阶段，当前'+phase.name+'"');
  const cta=phase.action+' '+iconD('arrow');
  const note=id==='signing'?reviewSummary():phase.detail;
  const overview=prep?'<h3>我的租房预算</h3><p class="specs">预计入住费用</p><p class="price budget-price">'+budgetText(readState('jujian-d-budget-v1',{}))+'</p>':'<h3>'+propertyName+'</h3><p class="specs">一居室 <span></span> 28 ㎡</p><p class="price"><span>¥</span>2,500 <small>/ 月</small></p>';
  return heading('住进自己的生活<span class="editorial-dot">。</span>','每一次看房，每一份合同，每一处空间。')+
    '<div class="home-columns"><section class="plan-section"><div class="section-label"><h2>当前租房计划</h2>'+switcher+'</div>'+
    '<div class="plan-card"><div class="plan-info">'+(prep?'<small class="plan-kicker">预算规划</small>':action('archive','房源档案 '+iconD('up'),'plan-kicker'))+overview+'</div>'+media+
    '<div class="visit"><div class="next-task"><span>'+iconD(id==='viewing'?'calendar':'list')+escapeD(note)+'</span><strong>'+phase.lead+'</strong></div>'+
    (routes.includes(phase.destination)?link(phase.destination,cta,'plan-cta'):action(phase.destination,cta,'plan-cta'))+'</div></div></section>'+
    '<section class="activity"><div class="section-label"><h2>最近记录</h2></div>'+timeline()+'</section>'+
    '<section class="features"><div class="section-label"><h2>租住工具</h2></div><div class="features-grid">'+tools+'</div></section></div>';
}
function contractPage(){
  const selected=listData().selected, records=reviewRecords(), pending=pendingCount();
  const cards=issuesD.map(c=>{
    const d=reviewDetails[c.n], checked=records[c.n], included=selected.includes(c.n);
    return '<article id="issue-'+c.n+'" class="issue"><header><h2>'+c.title+'</h2>'+tag(checked?'success':d.level,checked?'已确认':d.label)+'</header>'+
      '<div class="clause-quote">'+action('locate','合同原文 · 第 1 页 / 第 '+Number(c.n)+' 条 '+iconD('up'),'clause-origin','data-ref="'+c.n+'"')+
      '<blockquote>'+escapeD(c.text).replace(c.anchor,'<mark>'+c.anchor+'</mark>')+'</blockquote></div>'+
      '<p class="interpretation">'+c.why+'</p>'+
      action('basis',iconD('info')+' 查看判断依据','basis-link','data-for="'+c.n+'"')+
      '<div class="question"><span>'+iconD('chat')+' 签约前问清</span><p>'+c.ask+'</p></div>'+
      (checked?'<p class="confirmation">'+iconD('check')+' '+escapeD(new Date(checked.time).toLocaleDateString('zh-CN'))+' 已核实'+(checked.note?' · '+escapeD(checked.note):'')+'</p>':'')+
      '<div class="issue-buttons">'+action('add',iconD(included?'check':'add')+(included?'已加入 · 查看清单':'加入复看清单'),'issue-action','data-clause="'+c.n+'"')+
      action('review',checked?'更新确认记录':'记录已确认','review-link','data-for="'+c.n+'"')+'</div></article>';
  }).join('');
  return '<div class="contract-title"><div class="breadcrumb">'+link('home','首页')+' <span>/</span> 合同分析</div><h1>合同分析</h1><p>'+propertyName+' <span>·</span> 住宅租赁合同</p></div><div class="review-grid"><div class="review-main"><div class="summary '+(pending?'warn':'success')+'"><div class="alert-square">'+iconD(pending?'alert':'check')+'</div><div><strong>'+(pending?'签约前有 '+pending+' 处需要确认':'两处条款均已核实')+'</strong><p>'+(pending?issuesD.filter(c=>!records[c.n]).map(c=>c.title).join('、'):'确认记录可在下方查看或更新。')+'</p></div></div>'+cards+'</div><aside class="review-aside"><h2>合同原件</h2><div class="document-item"><img src="assets/contract-sample.jpg" alt="示例合同扫描件"><div><strong>住宅租赁合同</strong><small>示例扫描件 · 1 页 6 条</small></div></div>'+action('source','查看原文与扫描件 '+iconD('up'),'line-action')+'<h2 class="aside-sub">复看准备</h2><p>已将 <b>'+selected.length+' / 2</b> 个合同问题加入清单。</p>'+action('list','查看复看清单 '+iconD('next'),'line-action')+'</aside></div>';
}
function navMarkup(route){
  return [['home','home','首页'],['archive','archive','档案'],['space','space','空间'],['profile','user','我的']].map(([dest,ico,title])=>{
    const content=iconD(ico)+'<span>'+title+'</span>';
    return routes.includes(dest)?'<a href="#'+dest+'" '+(dest===route?'aria-current="page"':'')+'>'+content+'</a>':action(dest,content,'nav-button');
  }).join('');
}
function currentRoute(){const key=location.hash.slice(1);return routes.includes(key)?key:'home';}
function draw(){
  const route=currentRoute();
  document.body.dataset.route=route;
  const nav=navMarkup(route);ui('.top-nav').innerHTML=nav;ui('.bottom-nav').innerHTML=nav;
  const main=ui('#content');
  if(route==='space') {
    main.innerHTML='<div class="workspace-loading" role="status">'+windowStudy()+'<span>正在打开空间画布…</span></div><iframe id="space-frame" title="空间布置工作台"></iframe>';
    const frame=ui('#space-frame');
    frame.addEventListener('load',()=>ui('.workspace-loading')?.remove(),{once:true});
    frame.src='d-space.html';
  }
  else main.innerHTML=route==='contract'?contractPage():homePage();
  document.title=({home:'首页',contract:'合同分析',space:'空间布置'}[route])+' · 现代居住档案 · 居间';
}
const titles={phase:'当前租房阶段','stage-tasks':'阶段清单',review:'确认记录',basis:'判断依据',list:'复看清单',archive:'房屋档案',photo:'公寓实拍参考',compare:'房源对比',profile:'我的记录',source:'合同原件'};
let returnFocus=null,activeReview='04';
function budgetText(obj){
  const total=['rent','deposit','extras'].reduce((sum,k)=>sum+(Number(obj[k])||0),0);
  return Object.keys(obj).length?'¥'+total.toLocaleString('zh-CN'):'待核算';
}
function modalBody(name){
  const list=listData();
  if(name==='phase'){
    const id=phaseId();
    return '<div class="empty-guide">'+windowStudy()+'<p>选择目前的进度，首页会显示这个阶段要做的第一件事。</p></div><div class="stage-list">'+Object.entries(stages).map(([key,phase])=>action('set-phase','<span><strong>'+phase.name+'</strong><small>'+phase.action+'</small></span>'+iconD(key===id?'check':'next'),'stage-choice','data-stage="'+key+'" aria-pressed="'+(key===id)+'"')).join('')+'</div>';
  }
  if(name==='stage-tasks'){
    const id=phaseId(), phase=stages[id], done=readState(taskKey,{})[id]||[];
    const budget=id==='prepare'?readState('jujian-d-budget-v1',{}):null;
    const budgetField=(key,label)=>'<label>'+label+'<input type="number" min="0" max="9999999" step="1" inputmode="numeric" placeholder="0" value="'+(Number.isFinite(budget[key])?budget[key]:'')+'" data-budget="'+key+'"></label>';
    const inputs=budget?'<div class="budget-fields">'+budgetField('rent','首月租金（元）')+budgetField('deposit','押金（元）')+budgetField('extras','搬家及杂费（元）')+'</div><div class="budget-total">预计入住费用 <strong id="budget-total">'+budgetText(budget)+'</strong></div>':'';
    return inputs+'<h3>'+phase.name+'</h3><div class="check-list">'+(phase.tasks||[]).map((label,i)=>'<label><input type="checkbox" data-stage-check="'+i+'" '+(done.includes(i)?'checked':'')+'><span>'+label+'</span></label>').join('')+'</div>';
  }
  if(name==='basis'){
    const clause=issuesD.find(c=>c.n===activeReview), d=reviewDetails[clause.n];
    return tag('info','依据说明')+'<h3 class="dialog-title">'+clause.title+'</h3><p class="legal-title">'+d.legal+'</p><p class="legal-copy">'+d.rule+'</p><a class="basis-link" href="'+d.url+'" target="_blank" rel="noopener">查看官方全文 '+iconD('up')+'</a><div class="basis-next"><h4>结合本份合同</h4><p>'+d.step+'</p></div>'+action('locate','定位至本合同第 '+Number(clause.n)+' 条 '+iconD('up'),'line-action','data-ref="'+clause.n+'"');
  }
  if(name==='review'){
    const clause=issuesD.find(c=>c.n===activeReview), saved=reviewRecords()[activeReview];
    return '<p class="drawer-sub">'+propertyName+' · 第 '+Number(clause.n)+' 条</p><h3>'+clause.title+'</h3><p class="legal-copy">'+clause.ask+'</p><label class="note-field">已核实的约定 <small>选填</small><textarea maxlength="400" rows="3" placeholder="例如，双方约定的期限或处理方式">'+escapeD(saved?.note||'')+'</textarea></label><div class="drawer-actions review-actions">'+action('save-review',iconD('check')+(saved?'保存记录':'标记为已确认'),'solid-button')+(saved?action('reopen-review','恢复待确认','review-link'):'')+'</div>';
  }
  if(name==='list'){
    const rows=[...onsite,...issuesD.filter(c=>list.selected.includes(c.n)).map(c=>[c.n,c.short])];
    return '<p class="drawer-sub">'+iconD('calendar')+' 周六 14:30 · '+propertyName+'</p><p class="progress-text">已核对 <b>'+list.done.length+' / '+rows.length+'</b> 项</p><div class="check-list">'+rows.map(([id,label])=>'<label><input type="checkbox" data-check="'+id+'" '+(list.done.includes(id)?'checked':'')+'><span>'+label+'</span></label>').join('')+'</div>';
  }
  if(name==='archive')return '<h3>'+propertyName+'</h3><p class="drawer-sub">28 ㎡ · 一居室 · ¥2,500 / 月</p><h4>档案时间线</h4>'+timeline(true)+'<div class="drawer-actions">'+link('contract','合同分析 '+iconD('next'),'line-action')+link('space','空间布置 '+iconD('next'),'line-action')+'</div>';
  if(name==='photo')return '<img src="assets/flat-original.jpg" class="full-photo" alt="公寓起居区，未经裁切的原始照片"><p class="credit">照片用于房源样板展示。<a href="https://commons.wikimedia.org/wiki/File:Flat.jpg" target="_blank" rel="noopener">IFERREIRO · Flat</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a></p>';
  if(name==='source')return '<p class="drawer-sub">住宅租赁合同 · 虚构样本</p><div class="source-tabs" role="group" aria-label="原件格式">'+['text','scan'].map((s,i)=>action('source-tab',['可读全文','完整扫描件'][i],'tab','data-source="'+s+'" aria-pressed="'+(s===activeSource)+'"')).join('')+'</div>'+(activeSource==='scan'?'<a href="assets/contract-sample.jpg" target="_blank" rel="noopener" aria-label="查看扫描件原尺寸"><img src="assets/contract-sample.jpg" class="full-photo" alt="未经裁切的完整单页示例合同"></a>':'<p class="transcript-meta">出租人：示例甲方　承租人：示例乙方</p>'+clauses.map(c=>'<section class="transcript" tabindex="-1" id="original-'+c.n+'"><h4>第 '+c.n+' 条 · '+c.title+'</h4><p>'+c.text+'</p></section>').join('')+'<p class="transcript-meta">出租人签名：____________<br>承租人签名：____________</p>');
  if(name==='compare')return '<p class="drawer-sub">两套示例房源的复看条件</p><table class="compare-table"><thead><tr><th scope="col">条件</th><th scope="col">桂花里 402</th><th scope="col">松荫路 203</th></tr></thead><tbody>'+[['月租','¥2,500','¥2,750'],['面积','28 ㎡','32 ㎡'],['户型','一居室','一居室'],['复看','周六 14:30','待预约']].map(r=>'<tr><th scope="row">'+r[0]+'</th><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')+'</tbody></table>';
  const empty=!layoutName()?'<div class="empty-guide">'+windowStudy()+'<div><strong>还没有空间方案</strong><p>在工作台试放家具，保存后可以在这里找回。</p>'+link('space','打开空间工作台 '+iconD('arrow'),'basis-link')+'</div></div>':'';
  return empty+'<p class="drawer-sub">此设备上的租住记录</p><dl class="profile-stats"><div><dt>已摘入的合同问题</dt><dd>'+list.selected.length+' 项</dd></div><div><dt>已核对的复看事项</dt><dd>'+list.done.length+' 项</dd></div><div><dt>最近保存的空间方案</dt><dd>'+escapeD(layoutName()||'尚未保存')+'</dd></div></dl>';
}
function showModal(name, opener){
  const dlg=ui('#drawer');
  if(!dlg.open)returnFocus=opener||document.activeElement;
  modal=name;
  ui('#drawer-heading').textContent=name==='stage-tasks'?stages[phaseId()].action:titles[name];ui('#drawer-content').innerHTML=modalBody(name);
  if(!dlg.open)dlg.showModal();
}
let noticeTimer;
function notice(text){let el=ui('#notice');el.textContent=text;el.classList.add('visible');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>el.classList.remove('visible'),2100);}
document.addEventListener('click',event=>{
  const btn=event.target.closest('[data-action]');
  if(!btn){
    if(event.target.closest('a[href^="#"]') && ui('#drawer').open)ui('#drawer').close();
    return;
  }
  const act=btn.dataset.action;
  if(act==='close')return ui('#drawer').close();
  if(act==='set-phase'){
    const id=btn.dataset.stage;
    if(!Object.hasOwn(stages,id))return;
    writeState(phaseKey,id);ui('#drawer').close();draw();ui('.phase-switch').focus({preventScroll:true});return;
  }
  if(act==='basis'||act==='review'){
    if(!issuesD.some(c=>c.n===btn.dataset.for))return;
    activeReview=btn.dataset.for;return showModal(act,btn);
  }
  if(act==='save-review'||act==='reopen-review'){
    const records=reviewRecords(), id=activeReview;
    if(!issuesD.some(c=>c.n===id))return;
    if(act==='save-review')records[id]={time:Date.now(),note:ui('.note-field textarea').value.trim().slice(0,400)};
    else delete records[id];
    writeState(reviewKey,records);ui('#drawer').close();draw();
    ui('[data-action="review"][data-for="'+id+'"]').focus({preventScroll:true});
    notice(act==='save-review'?'已更新条款确认记录':'已恢复为待确认');return;
  }
  if(act==='locate'){
    activeSource='text';showModal('source',btn);
    const original=ui('#original-'+btn.dataset.ref);
    original.focus({preventScroll:true});original.scrollIntoView({block:'center'});return;
  }
  if(act==='source-tab'){
    activeSource=btn.dataset.source;showModal('source');ui('[data-source="'+activeSource+'"]').focus();return;
  }
  if(act==='add'){
    const n=btn.dataset.clause,list=listData();
    if(list.selected.includes(n))return showModal('list',btn);
    storeList({...list,selected:[...list.selected,n]});recordDate('list');draw();ui('[data-clause="'+n+'"]').focus({preventScroll:true});notice('已加入周六复看清单');return;
  }
  if(titles[act]){if(act==='source')activeSource='text';showModal(act,btn);}
});
document.addEventListener('change',event=>{
  if(event.target.matches('[data-stage-check]')){
    const id=phaseId(), n=Number(event.target.dataset.stageCheck), all=readState(taskKey,{});
    const done=(all[id]||[]).filter(i=>i!==n);if(event.target.checked)done.push(n);
    writeState(taskKey,{...all,[id]:done});return;
  }
  const input=event.target.closest('input[data-check]');if(!input)return;
  const n=input.dataset.check, list=listData();const done=list.done.filter(val=>val!==n);if(input.checked)done.push(n);
  storeList({...list,done});ui('.progress-text b').textContent=done.length+' / '+(onsite.length+list.selected.length);
});
document.addEventListener('input',event=>{
  if(!event.target.matches('[data-budget]'))return;
  const el=event.target, key=el.dataset.budget;
  if(!el.validity.valid)return;
  const state=readState('jujian-d-budget-v1',{});
  if(el.value==='')delete state[key];else state[key]=el.valueAsNumber;
  writeState('jujian-d-budget-v1',state);
  ui('#budget-total').textContent=budgetText(state);
  if(ui('.budget-price'))ui('.budget-price').textContent=budgetText(state);
});
ui('#drawer').addEventListener('close',()=>{modal='';if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});});
window.addEventListener('hashchange',()=>{
  if(ui('#drawer').open)ui('#drawer').close();
  draw();window.scrollTo(0,0);ui('#content').focus({preventScroll:true});
  if(embedded && parent!==window)parent.postMessage({type:'jujian:d-route',route:currentRoute()},location.protocol==='file:'?'*':location.origin);
});
window.addEventListener('storage',event=>{
  if(![listKey,spaceKey,datesKey,reviewKey,phaseKey,taskKey,'jujian-d-budget-v1'].includes(event.key))return;
  if(currentRoute()!=='space')draw();
  if(modal)showModal(modal);
});
window.addEventListener('message',event=>{
  if(event.source!==ui('#space-frame')?.contentWindow||(location.protocol!=='file:' && event.origin!==location.origin))return;
  if(event.data?.type!=='jujian:space-saved'||typeof event.data.name!=='string')return;
  savedLayout=event.data.name.slice(0,80);recordDate('space');
  try {localStorage.setItem(spaceKey,savedLayout);} catch {}
});
draw();
