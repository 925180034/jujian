'use strict';

// Shared vector masters for the furniture inspector and the inventory.
function studyDrawing(id,thumb=false){
 const project=(x,y,z)=>[(x-y)*.85,(x+y)*.33-z*.86];
 const points=vertices=>vertices.map(v=>project(...v).map(n=>n.toFixed(1)).join(',')).join(' ');
 const poly=(v,c)=>'<polygon points="'+points(v)+'" fill="'+c+'"/>';
 const box=(x,y,z,w,d,h,t='#d9c5a3',l='#bdaa8b',r='#c7b393')=>{
   const X=x+w,Y=y+d,Z=z+h;
   return poly([[x,Y,z],[X,Y,z],[X,Y,Z],[x,Y,Z]],l)+poly([[X,y,z],[X,Y,z],[X,Y,Z],[X,y,Z]],r)+poly([[x,y,Z],[X,y,Z],[X,Y,Z],[x,Y,Z]],t);
 };
 const stick=(x,y,z,h)=>box(x,y,z,4,4,h,'#d9c9ae','#ac9c80','#c4b192');
 const ellipse=(x,y,z,rx,ry,fill)=>{const p=project(x,y,z);return '<ellipse cx="'+p[0]+'" cy="'+p[1]+'" rx="'+rx+'" ry="'+ry+'" fill="'+fill+'"/>';};
 let g='',vb='';
 if(id==='desk'){
  vb='-62 -91 186 172';
  g=stick(3,3,0,69)+stick(110,3,0,69)+stick(4,49,0,69)+stick(110,49,0,69)+box(5,6,57,106,44,12)+box(0,0,69,120,57,4);
  g+=box(64,46,57,44,7,11,'#d5c19f','#c4b18f','#b6a483')+box(80,54,61,12,1,2,'#7e806e','#777c67','#757b69');
  g+=box(29,14,73,25,17,2,'#e4e3d3','#cbc9b8','#c1c2ad')+box(31,13,75,24,17,2,'#faf6e8','#d4ceba','#d3ccb9');
  g+=ellipse(96,15,74,7,3,'#b8ac8e')+stick(95,14,74,17);
  const lamp=project(97,15,94);g+='<path d="M'+(lamp[0]-9)+' '+lamp[1]+'l5-9h8l5 9q-9 5-18 0z" fill="#a0ae96"/>';
  g+=stick(47,58,0,35)+stick(72,58,0,35)+stick(47,78,0,34)+stick(72,78,0,34)+box(43,55,34,34,30,4,'#b5bea7','#9ba78e','#a2ae93')+stick(44,81,37,19)+stick(73,81,37,19)+box(43,80,52,35,4,10,'#c4cbb7','#b4bda4','#a1ae93');
 }else if(id==='bed'){
  vb='-180 -45 329 183';g=box(0,0,6,150,200,17)+box(0,0,22,150,7,27)+box(3,7,22,144,189,14,'#efeadd','#d7d0bf','#e2daca');
  g+=box(11,13,37,58,31,7,'#f7f1e1','#ded7c2','#e7decb')+box(79,13,37,58,31,7,'#f7f1e1','#dfd7c5','#e8e0cb');
  g+=box(2,51,35,146,144,4,'#ded7c4','#cec6af','#c8bfa9')+box(1,145,39,148,33,2,'#aeb99e','#94a486','#9fab92');
 }else if(id==='wardrobe'){
  vb='-67 -172 222 260';g=box(0,0,3,160,60,185)+box(2,60,7,77,2,176,'#d1bc9b','#d9c7aa','#c2ac8f')+box(81,60,7,77,2,176,'#d1bc9b','#d5c3a5','#c3ae90')+box(72,63,85,2,2,18,'#918d79','#847d68','#96917b')+box(87,63,85,2,2,18,'#918d79','#847d68','#96917b');
 }else{
  vb='-86 -82 173 159';g=stick(10,12,0,61)+stick(63,14,0,61)+stick(36,61,0,61)+ellipse(38,37,63,48,20,'#b8a586')+ellipse(38,37,67,48,20,'#d9c5a2');
  g+=stick(45,75,0,32)+stick(70,75,0,32)+stick(45,95,0,32)+stick(70,95,0,32)+box(43,73,32,32,25,4,'#c9b99b','#b5a487','#bda98a')+stick(44,94,35,19)+stick(70,94,35,19)+box(43,94,48,31,4,10);
  g+=ellipse(35,37,69,11,5,'#b9ac8d')+ellipse(35,37,72,10,4,'#e3d8bf');
 }
 return '<svg class="'+(thumb?'piece-art':'study-art')+'" viewBox="'+vb+'" aria-hidden="true"><g stroke="#827d6b" stroke-width="'+(id==='wardrobe'?1.4:1)+'" stroke-linejoin="round">'+g+'</g></svg>';
}
