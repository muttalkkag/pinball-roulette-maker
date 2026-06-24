const canvas=document.getElementById('game'),ctx=canvas.getContext('2d'),mini=document.getElementById('minimap'),mctx=mini.getContext('2d');
const wrap=document.getElementById('stageWrap'),score=document.getElementById('scoreBoard'),statusEl=document.getElementById('status');
const DEFAULT_SETTINGS={names:'수박*2, 키위*2, 귤*2',ballCount:6,gravity:.18,ballRadius:13,bouncePower:.86,spawnX:750,spawnY:90,mapWidth:1600,mapHeight:4500,winCondition:'first',scoreVisibleCount:15,spinnerImpulse:false,slowFinal:true,showShortcutGuide:true,advanced:false};
let mapApi=null;try{mapApi=require('electron').ipcRenderer}catch(e){mapApi=null}
const IS_ELECTRON=!!mapApi;
let WEB_MAPS=[];
async function loadWebMapManifest(){
  if(IS_ELECTRON)return [];
  try{
    const res=await fetch('map/manifest.json',{cache:'no-store'});
    if(!res.ok)throw new Error('manifest not found');
    const list=await res.json();
    WEB_MAPS=sortMapItems((list||[]).map(m=>({name:m.name||m.file,file:m.file,type:'web'})));
    return WEB_MAPS;
  }catch(e){
    // GitHub Pages에서 manifest가 누락되었을 때도 기본맵을 시도한다.
    WEB_MAPS=sortMapItems([
      {name:'막대기맵v1',file:'bar_basic_v1.json',type:'web'},
      {name:'슬라이드맵v1',file:'slide_basic_v1.json',type:'web'}
    ]);
    return WEB_MAPS;
  }
}
async function fetchWebMap(file){
  const safe=String(file||'').replace(/^\/+/, '').replace(/\.\./g, '');
  const candidates=[`map/${safe}`, `./map/${safe}`, `map/${encodeURI(safe)}`];
  let lastErr=null;
  for(const url of candidates){
    try{
      const res=await fetch(url,{cache:'no-store'});
      if(res.ok)return await res.json();
      lastErr=new Error('HTTP '+res.status+' '+url);
    }catch(e){lastErr=e}
  }
  throw lastErr||new Error('web map load failed');
}
const state={running:false,follow:true,glow:true,showCenterLines:false,editor:false,tool:'select',selected:null,drag:false,transformMode:null,transformStart:null,last:{x:0,y:0},cam:{x:0,y:0,scale:.72},settings:{...DEFAULT_SETTINGS},objects:[],balls:[],finishOrder:[],clipboard:null,winner:null,speed:1,tempSpeed:false,frame:0,editorTab:'map',history:[],historyIndex:-1};
const $=id=>document.getElementById(id); let nextId=1;
const BALL_IMAGE_CACHE={};
function uid(){return nextId++}
function clone(v){return JSON.parse(JSON.stringify(v))}
function applyMapSize(){canvas.width=Number(state.settings.mapWidth)||1600;canvas.height=Number(state.settings.mapHeight)||4500;mini.height=Math.max(270,Math.min(520,Math.round(canvas.height/canvas.width*mini.width)));}
function parseNames(){const out=[];state.settings.names.split(',').map(s=>s.trim()).filter(Boolean).forEach(v=>{const [n,c]=v.split('*');const name=(n||'참가자').trim();const count=Math.max(1,Math.min(200,Number(c)||1));for(let i=0;i<count;i++)out.push(name)});return out.length?out:['참가자'];}
function setStatus(t){statusEl.textContent=t}
function ensureOneSlot(){const slots=state.objects.filter(o=>o.type==='slot');if(slots.length<=1)return;const first=slots[0];state.objects=state.objects.filter(o=>o.type!=='slot');state.objects.push(first)}
function neonPreset(){applyMapSize();state.objects=[];nextId=1;const H=canvas.height,W=canvas.width,C=W/2;const add=o=>state.objects.push({...o,id:uid()});
[[280,160,0,760],[W-280,160,0,760],[230,950,-28,650],[W-230,950,28,650],[260,1750,22,780],[W-260,1750,-22,780],[220,2700,-16,800],[W-220,2700,16,800],[300,3600,24,760],[W-300,3600,-24,760]].forEach(a=>add({type:'wall',x:a[0],y:a[1],angle:a[2],size:a[3],thick:12,color:'#ffffff',name:'외벽'}));
[[C-300,520,-18],[C+300,520,18],[C-320,980,23],[C+290,1180,-35],[C-180,1600,-65],[C+160,1750,65],[C-330,2300,28],[C+330,2550,-28],[C-180,3100,-50],[C+210,3350,50],[C-330,3850,18],[C+330,4000,-18]].forEach(a=>add({type:'rail',x:a[0],y:a[1],angle:a[2],size:300,thick:16,color:'#00f5ff',name:'가이드'}));
[[C-280,700,1.8],[C+250,760,-1.8],[C-280,1400,-1.5],[C+240,1500,1.5],[C-250,2200,1.6],[C+260,2400,-1.6],[C-230,3150,-1.4],[C+250,3250,1.4]].forEach(a=>add({type:'spinner',x:a[0],y:a[1],angle:-25,size:250,thick:22,color:'#4cff62',speed:a[2],name:a[2]>0?'회전막대':'반대회전막대'}));
[[C-90,650],[C+140,980],[C-160,1320],[C+260,1900],[C,2200],[C-240,2820],[C+220,3000],[C-80,3600]].forEach(a=>add({type:'bumper',x:a[0],y:a[1],size:34,thick:20,color:'#b84cff',name:'바운스볼'}));
[[C-320,1120],[C+320,2050],[C-260,3450]].forEach(a=>add({type:'bomb',x:a[0],y:a[1],size:38,thick:20,color:'#ff3333',name:'폭발볼'}));
[[C-120,900,-55,3.5],[C+180,2050,55,3.2],[C-220,2950,-45,3.8]].forEach(a=>add({type:'boost',x:a[0],y:a[1],angle:a[2],size:220,thick:18,color:'#00e6ff',speed:a[3],name:'가속패드'}));
[[C+250,2600,25],[C-240,3800,-25]].forEach(a=>add({type:'reverseGate',x:a[0],y:a[1],angle:a[2],size:220,thick:16,color:'#ffcc33',name:'역전게이트'}));
addGoalFunnel(W,H,C,null,1);
state.selected=null; saveLocal(); setStatus('긴 네온 기본맵 생성됨');}

function makeSeededRandom(seedText){
  let seed=0;
  const text=String(seedText||Date.now());
  for(let i=0;i<text.length;i++) seed=(seed*31+text.charCodeAt(i))>>>0;
  return function(){ seed=(seed*1664525+1013904223)>>>0; return seed/4294967296; };
}
function randomChoice(rng,arr){return arr[Math.floor(rng()*arr.length)]}
function randomRange(rng,min,max){return min+(max-min)*rng()}
function addObj(o){state.objects.push({...o,id:uid()})}
function addStartFunnel(W,H,C,shape){
  const ballD=(state.settings.ballRadius||20)*2;
  const wallT=18,color='#ffffff';
  const mouthY=115, throatY=430;
  const mouthHalf=Math.min(W/2-130,Math.max(ballD*11,560));
  const throatHalf=Math.max(ballD*4.2,210);
  // 시작부는 반드시 “한 개의 중앙 통로”로만 내려가게 만든다.
  addObj({type:'wall',x:C-mouthHalf,y:mouthY,angle:90,size:260,thick:wallT,color,name:'시작 외벽 L'});
  addObj({type:'wall',x:C+mouthHalf,y:mouthY,angle:90,size:260,thick:wallT,color,name:'시작 외벽 R'});
  const lx=C-(mouthHalf+throatHalf)/2, rx=C+(mouthHalf+throatHalf)/2, my=(mouthY+throatY)/2;
  const len=Math.hypot(mouthHalf-throatHalf,throatY-mouthY)+130;
  addObj({type:'wall',x:lx,y:my,angle:32,size:len,thick:wallT,color,name:'시작 깔때기 L'});
  addObj({type:'wall',x:rx,y:my,angle:-32,size:len,thick:wallT,color,name:'시작 깔때기 R'});
  // 윗부분 탈출 방지용 뚜껑. 중앙 스폰 영역만 열려 있다.
  addObj({type:'wall',x:C-mouthHalf*.52,y:35,angle:0,size:mouthHalf*.75,thick:wallT,color,name:'상단 막힘 L'});
  addObj({type:'wall',x:C+mouthHalf*.52,y:35,angle:0,size:mouthHalf*.75,thick:wallT,color,name:'상단 막힘 R'});
  return {mouthHalf,throatHalf,endY:throatY};
}
function addGoalFunnel(W,H,C,rng,exitCount=1){
  const ballD=(state.settings.ballRadius||20)*2;
  const railColor='#ffffff', wallT=18;
  // 출구는 1개 고정. 턱/가로막대 없이 넓은 병목이 작은 골인지점으로 자연스럽게 연결된다.
  const throatWidth=Math.max(ballD*4.2,260);
  const mouthHalf=Math.min(W/2-170,Math.max(ballD*10.5,620));
  const neckTop=H-1180;
  const neckBottom=H-355;
  const goalY=H-205;
  const goalRadius=Math.max(64,ballD*1.25);
  const leftMidX=C-(mouthHalf+throatWidth/2)/2;
  const rightMidX=C+(mouthHalf+throatWidth/2)/2;
  const midY=(neckTop+neckBottom)/2-70;
  const len=Math.hypot(mouthHalf-throatWidth/2,neckBottom-neckTop)+120;
  addObj({type:'wall',x:leftMidX,y:midY,angle:50,size:len,thick:wallT,color:railColor,name:'최종 넓은 깔때기 L'});
  addObj({type:'wall',x:rightMidX,y:midY,angle:-50,size:len,thick:wallT,color:railColor,name:'최종 넓은 깔때기 R'});
  addObj({type:'wall',x:C-throatWidth/2,y:(neckBottom+goalY)/2-40,angle:90,size:Math.max(360,goalY-neckBottom+170),thick:wallT,color:railColor,name:'골인 직선 통로 L'});
  addObj({type:'wall',x:C+throatWidth/2,y:(neckBottom+goalY)/2-40,angle:90,size:Math.max(360,goalY-neckBottom+170),thick:wallT,color:railColor,name:'골인 직선 통로 R'});
  addObj({type:'slot',x:C,y:goalY,size:goalRadius,thick:20,hitRadius:Math.max(goalRadius*1.2,ballD*1.7),color:'#ffe85c',name:'골인지점'});
}
function shapeWidthAt(kind,t,base){
  // 좁은 맵 금지: 모든 구간은 다수의 공이 동시에 흐를 수 있는 폭을 유지한다.
  if(kind==='vase') return base*(0.88 + 0.50*Math.sin(Math.PI*t));
  if(kind==='jar') return base*(1.05 + (t>.18&&t<.78?0.35:0) - (t>.82?0.12:0));
  if(kind==='hourglass') return base*(1.18 - 0.18*Math.sin(Math.PI*t));
  if(kind==='wideBottle') return base*(1.28 - 0.25*t + 0.16*Math.sin(Math.PI*2*t));
  if(kind==='chamber') return base*(0.96 + (t>.22&&t<.45?0.42:0) + (t>.58&&t<.82?0.34:0));
  if(kind==='zigzagWide') return base*(1.00 + 0.20*Math.sin(Math.PI*4*t));
  return base;
}
function shapeCenterAt(kind,t,C,amp,phase){
  if(kind==='jar') return C + Math.sin(Math.PI*1.35*t+phase)*amp*.25;
  if(kind==='vase') return C + Math.sin(Math.PI*2.05*t+phase)*amp*.30;
  if(kind==='hourglass') return C + Math.sin(Math.PI*1.55*t+phase)*amp*.34;
  if(kind==='wideBottle') return C + Math.sin(Math.PI*2.4*t+phase)*amp*.32;
  if(kind==='chamber') return C + Math.sin(Math.PI*2.8*t+phase)*amp*.38;
  if(kind==='zigzagWide') return C + Math.sin(Math.PI*2.7*t+phase)*amp*.55;
  return C;
}
function randomMapPreset(){
  if(!canEdit())return;
  applyMapSize();
  state.running=false;
  state.objects=[];
  nextId=1;
  const seedInput=$('randomSeed');
  const seed=(seedInput?.value||String(Date.now())).trim();
  if(seedInput&&!seedInput.value)seedInput.value=seed;
  const rng=makeSeededRandom(seed);
  const diff=$('randomDifficulty')?.value||'normal';
  const W=canvas.width,H=canvas.height,C=W/2;
  const ballD=(state.settings.ballRadius||20)*2;
  const wallThick=18;
  const colorRail='#00f5ff', colorWall='#ffffff', colorSpin='#4cff62';
  const cfg={
    easy:{nodes:8,spinners:2,bumpers:2,bombs:0,boosts:2,reverses:1,amp:120,speed:1.0},
    normal:{nodes:9,spinners:3,bumpers:3,bombs:1,boosts:2,reverses:1,amp:160,speed:1.18},
    hard:{nodes:10,spinners:4,bumpers:4,bombs:1,boosts:3,reverses:2,amp:190,speed:1.32}
  }[diff]||{nodes:9,spinners:3,bumpers:3,bombs:1,boosts:2,reverses:1,amp:160,speed:1.18};

  // 공이 많을수록 통로가 자동으로 더 넓어진다.
  const totalBalls=parseNames().length;
  const sideMargin=Math.max(70,ballD*1.6);
  const requiredByBalls=Math.min(W-sideMargin*2-120, Math.max(ballD*8.5, Math.sqrt(Math.max(totalBalls,1))*ballD*3.6));
  const baseWidth=Math.max(requiredByBalls, ballD*11.5, 720);
  const minWidth=Math.max(ballD*8.5, 620);
  const maxWidth=W-sideMargin*2-120;

  const shapes=['vase','jar','hourglass','wideBottle','chamber','zigzagWide'];
  const shape=randomChoice(rng,shapes);
  const phase=randomRange(rng,-.45,.45);

  // 맵 밖 탈출 방지용 외곽벽. 랜덤 내부 경로와 별개로 항상 닫힌다.
  addObj({type:'wall',x:sideMargin/2,y:H/2,angle:90,size:H+700,thick:wallThick,color:colorWall,name:'외곽벽 L'});
  addObj({type:'wall',x:W-sideMargin/2,y:H/2,angle:90,size:H+700,thick:wallThick,color:colorWall,name:'외곽벽 R'});
  addObj({type:'wall',x:W/2,y:H-32,angle:0,size:W,thick:wallThick,color:colorWall,name:'하단 외곽벽'});

  state.settings.spawnX=C;
  state.settings.spawnY=86;
  if($('spawnX'))$('spawnX').value=Math.round(state.settings.spawnX);
  if($('spawnY'))$('spawnY').value=Math.round(state.settings.spawnY);
  const startInfo=addStartFunnel(W,H,C,shape);

  // 하나의 닫힌 중앙 경로를 먼저 만든 뒤, 그 안에만 장애물을 넣는다.
  const points=[];
  const startY=startInfo.endY+90;
  const endY=H-1250;
  for(let i=0;i<cfg.nodes;i++){
    const t=i/(cfg.nodes-1||1);
    const y=startY+(endY-startY)*t;
    let width=Math.max(minWidth,Math.min(maxWidth,shapeWidthAt(shape,t,baseWidth)));
    let cx=shapeCenterAt(shape,t,C,cfg.amp,phase)+randomRange(rng,-20,20);
    const half=width/2;
    cx=Math.max(sideMargin+half+24,Math.min(W-sideMargin-half-24,cx));
    points.push({x:cx,y,width,t});
  }

  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
    const nx=-dy/len,ny=dx/len;
    const midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
    const ang=Math.atan2(dy,dx)*180/Math.PI;
    const w=(a.width+b.width)/4;
    // 큰 겹침으로 옆구리 구멍을 막는다. 내부 통로를 막는 세로막대는 만들지 않는다.
    addObj({type:'wall',x:midX+nx*w,y:midY+ny*w,angle:ang,size:len+240,thick:wallThick,color:colorWall,name:`${shape} 경로벽 R`});
    addObj({type:'wall',x:midX-nx*w,y:midY-ny*w,angle:ang,size:len+240,thick:wallThick,color:colorWall,name:`${shape} 경로벽 L`});
  }

  const inner=points.slice(1,-2);
  function safePoint(){return randomChoice(rng,inner.length?inner:points)}
  function safeSize(p,ratio,max){return Math.min(max,Math.max(ballD*2.0,p.width*ratio));}
  function safeOffset(p,ratio){return randomRange(rng,-p.width*ratio,p.width*ratio)}
  // 장애물은 “중앙 길 전체를 막지 않게” 짧고 적게 배치한다.
  for(let i=0;i<cfg.spinners;i++){
    const p=safePoint();
    const speed=(rng()>.5?1:-1)*randomRange(rng,cfg.speed*.75,cfg.speed*1.1);
    addObj({type:'spinner',x:p.x+safeOffset(p,.22),y:p.y+randomRange(rng,-95,95),angle:randomRange(rng,-38,38),size:safeSize(p,.20,170),thick:16,color:colorSpin,speed,name:speed>0?'랜덤 회전막대':'랜덤 반대회전막대'});
  }
  for(let i=0;i<cfg.bumpers;i++){
    const p=safePoint();
    addObj({type:'bumper',x:p.x+safeOffset(p,.32),y:p.y+randomRange(rng,-120,120),size:randomRange(rng,20,28),thick:15,color:'#b84cff',name:'랜덤 바운스볼'});
  }
  for(let i=0;i<cfg.bombs;i++){
    const p=points[Math.max(2,Math.min(points.length-3,Math.floor(randomRange(rng,2,points.length-3))))];
    addObj({type:'bomb',x:p.x+safeOffset(p,.26),y:p.y+randomRange(rng,-105,105),size:randomRange(rng,22,28),thick:15,color:'#ff3333',name:'랜덤 폭발볼'});
  }
  for(let i=0;i<cfg.boosts;i++){
    const p=safePoint();
    const side=rng()>.5?1:-1;
    addObj({type:'boost',x:p.x+safeOffset(p,.22),y:p.y+randomRange(rng,-100,100),angle:side*randomRange(rng,28,48),size:safeSize(p,.18,150),thick:13,color:'#00e6ff',speed:randomRange(rng,2.0,3.2),name:'랜덤 가속패드'});
  }
  const reverseBase=points[points.length-2]||points[points.length-1];
  for(let i=0;i<cfg.reverses;i++){
    addObj({type:'reverseGate',x:reverseBase.x+safeOffset(reverseBase,.18),y:reverseBase.y-randomRange(rng,80,230),angle:randomChoice(rng,[-16,16]),size:safeSize(reverseBase,.18,150),thick:13,color:'#ffcc33',speed:0,name:'랜덤 역전게이트'});
  }

  addGoalFunnel(W,H,C,rng,1);
  ensureOneSlot();
  state.selected=null;
  syncInputs();
  resetBalls();
  saveLocal();
  setStatus(`안전 경로 랜덤맵 생성됨 / 형태 ${shape} / 출구 1개 / 통로폭 ${Math.round(minWidth)}px 이상 / 시드 ${seed}`);
}

function barSpinnerPreset(){
  if(!canEdit())return;
  state.running=false;
  state.settings={...state.settings,mapWidth:1600,mapHeight:4500,spawnX:800,spawnY:90};
  applyMapSize();
  state.objects=[];nextId=1;
  const W=canvas.width,H=canvas.height,C=W/2;
  const add=o=>state.objects.push({...o,id:uid()});
  const wall='#ffffff', rail='#00f5ff', spin='#4cff62', rev='#ffcc33';
  // 닫힌 외곽 + 하나의 시작 통로 + 하나의 골인 통로
  add({type:'wall',x:80,y:H/2,angle:90,size:H+500,thick:18,color:wall,name:'외곽벽 L'});
  add({type:'wall',x:W-80,y:H/2,angle:90,size:H+500,thick:18,color:wall,name:'외곽벽 R'});
  add({type:'wall',x:W/2,y:H-34,angle:0,size:W,thick:18,color:wall,name:'하단 외곽벽'});
  add({type:'wall',x:C-380,y:250,angle:31,size:760,thick:18,color:wall,name:'시작 깔때기 L'});
  add({type:'wall',x:C+380,y:250,angle:-31,size:760,thick:18,color:wall,name:'시작 깔때기 R'});
  // 막대기 중심 코스: 막대/회전막대만 사용
  const left=[
    [C-280,760,-24,500],[C-360,1240,23,520],[C-260,1720,-34,460],[C-350,2220,27,520],
    [C-240,2760,-28,500],[C-360,3260,23,480]
  ];
  const right=[
    [C+300,900,26,520],[C+250,1420,-21,500],[C+370,1980,34,470],[C+250,2440,-26,520],
    [C+380,2980,25,490],[C+260,3500,-22,500]
  ];
  [...left,...right].forEach(a=>add({type:'rail',x:a[0],y:a[1],angle:a[2],size:a[3],thick:18,color:rail,name:'고정 막대'}));
  const spinners=[
    [C,620,8,300,1.45],[C-160,1120,-28,260,-1.55],[C+190,1540,28,270,1.65],
    [C-150,2100,18,300,1.35],[C+170,2550,-18,300,-1.45],[C,3060,0,340,1.25],
    [C-220,3650,-20,260,-1.2],[C+220,3820,20,260,1.2]
  ];
  spinners.forEach(a=>add({type:'spinner',x:a[0],y:a[1],angle:a[2],size:a[3],thick:22,color:spin,speed:a[4],name:a[4]>0?'회전 막대':'반대 회전 막대'}));
  // 마지막은 턱 없이 넓게 모아 하나의 골인만 허용
  add({type:'wall',x:C-420,y:H-850,angle:42,size:760,thick:18,color:wall,name:'최종 깔때기 L'});
  add({type:'wall',x:C+420,y:H-850,angle:-42,size:760,thick:18,color:wall,name:'최종 깔때기 R'});
  add({type:'wall',x:C-170,y:H-470,angle:90,size:430,thick:18,color:wall,name:'골인 통로 L'});
  add({type:'wall',x:C+170,y:H-470,angle:90,size:430,thick:18,color:wall,name:'골인 통로 R'});
  add({type:'spinner',x:C-150,y:H-850,angle:15,size:230,thick:18,color:rev,speed:-1.1,name:'최종 역전 막대 L'});
  add({type:'spinner',x:C+150,y:H-850,angle:-15,size:230,thick:18,color:rev,speed:1.1,name:'최종 역전 막대 R'});
  add({type:'slot',x:C,y:H-190,size:88,thick:18,hitRadius:125,color:'#ffe85c',name:'골인지점'});
  ensureOneSlot();syncInputs();resetBalls();saveLocal();setStatus('막대기 전용맵 생성됨');
}

function makeRandomSeed(){const text=Date.now().toString(36)+'-'+Math.floor(Math.random()*999999).toString(36);$('randomSeed').value=text;setStatus('랜덤 시드 생성됨: '+text)}



function escapeHtml(v){return String(v??'').replace(/[&<>'"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]));}
function extMime(ext){return ext==='png'?'image/png':ext==='webp'?'image/webp':'image/jpeg'}
async function loadBallImage(name){
  const key=String(name||'').trim();
  if(!key||BALL_IMAGE_CACHE[key])return BALL_IMAGE_CACHE[key]||null;
  BALL_IMAGE_CACHE[key]={loading:true,img:null};
  const setImg=(src)=>{
    const img=new Image();
    img.onload=()=>{BALL_IMAGE_CACHE[key]={loading:false,img};};
    img.onerror=()=>{BALL_IMAGE_CACHE[key]={loading:false,img:null};};
    img.src=src;
  };
  try{
    const localData=localStorage.getItem('ballImage:'+key);
    if(localData){setImg(localData);return null;}
    if(mapApi){
      const data=await mapApi.invoke('balls:image',key);
      if(data){setImg(data);return null;}
    }
    const exts=['jpg','jpeg','png','webp'];
    let i=0;
    const tryNext=()=>{
      if(i>=exts.length){BALL_IMAGE_CACHE[key]={loading:false,img:null};return;}
      const ext=exts[i++];
      const img=new Image();
      img.onload=()=>{BALL_IMAGE_CACHE[key]={loading:false,img};};
      img.onerror=tryNext;
      img.src=`ball/${encodeURIComponent(key)}.${ext}`;
    };
    tryNext();
  }catch(e){BALL_IMAGE_CACHE[key]={loading:false,img:null};}
  return null;
}
function getBallImage(name){const key=String(name||'').trim();const c=BALL_IMAGE_CACHE[key];if(!c){loadBallImage(key);return null;}return c.img||null;}
const NAME_COLORS={};
const DISTINCT_PALETTE=['#ff2f4f','#00e5ff','#ffe600','#7c4dff','#00ff66','#ff8a00','#ff3bd4','#2f6bff','#9dff00','#ff5e9a','#00b894','#b100ff','#ff1744','#00ffc8','#ffea00','#3d5afe','#ff6d00','#64ffda','#d500f9','#76ff03','#f50057','#18ffff','#ffd600','#651fff'];
function colorDistance(a,b){
  const pa=parseInt(a.slice(1),16),pb=parseInt(b.slice(1),16);
  const ar=(pa>>16)&255,ag=(pa>>8)&255,ab=pa&255,br=(pb>>16)&255,bg=(pb>>8)&255,bb=pb&255;
  return Math.hypot(ar-br,ag-bg,ab-bb);
}
function hslToHex(h,s,l){
  s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l);
  const f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));
  return '#'+[f(0),f(8),f(4)].map(x=>Math.round(255*x).toString(16).padStart(2,'0')).join('');
}
function colorForName(name){
  const text=String(name||'참가자').trim();
  if(NAME_COLORS[text])return NAME_COLORS[text];
  const used=Object.values(NAME_COLORS);
  let best=null,bestScore=-1;
  const candidates=[...DISTINCT_PALETTE];
  for(let i=0;i<48;i++)candidates.push(hslToHex((i*137.508+23)%360,88,58));
  for(const c of candidates){
    if(used.includes(c))continue;
    const score=used.length?Math.min(...used.map(u=>colorDistance(c,u))):999;
    if(score>bestScore){best=c;bestScore=score;}
  }
  NAME_COLORS[text]=best||hslToHex((Object.keys(NAME_COLORS).length*137.508)%360,90,58);
  return NAME_COLORS[text];
}
function centerText(text,x,y,color,size=22){
  ctx.save();ctx.font=`bold ${size}px Arial`;ctx.textAlign='center';ctx.textBaseline='bottom';
  ctx.lineWidth=4;ctx.strokeStyle='rgba(0,0,0,.85)';ctx.strokeText(text,x,y);
  ctx.fillStyle=color;ctx.fillText(text,x,y);ctx.restore();
}

function ballLinePos(i,total){
  const gap=Math.max(state.settings.ballRadius*2+6,34);
  const maxPerRow=Math.max(4,Math.min(18,Math.floor((state.settings.mapWidth-240)/gap)));
  const row=Math.floor(i/maxPerRow),col=i%maxPerRow,countInRow=Math.min(maxPerRow,total-row*maxPerRow);
  return {x:state.settings.spawnX+(col-(countInRow-1)/2)*gap,y:state.settings.spawnY-row*gap*1.12};
}
function resetBalls(){
  const names=parseNames();state.settings.ballCount=names.length;$('ballCount').value=names.length;state.finishOrder=[];state.winner=null;state.balls=[];
  for(let i=0;i<names.length;i++){loadBallImage(names[i]);const p=ballLinePos(i,names.length);state.balls.push({x:p.x,y:p.y,vx:0,vy:0,r:state.settings.ballRadius,color:colorForName(names[i]),name:names[i],done:false,rank:0})}
  updateScore();updateWinner();
}
function shuffleBalls(){
  state.running=false;
  const names=parseNames().sort(()=>Math.random()-.5);state.settings.ballCount=names.length;$('ballCount').value=names.length;state.finishOrder=[];state.winner=null;state.balls=[];
  for(let i=0;i<names.length;i++){loadBallImage(names[i]);const p=ballLinePos(i,names.length);state.balls.push({x:p.x+(Math.random()-.5)*8,y:p.y+(Math.random()-.5)*5,vx:0,vy:0,r:state.settings.ballRadius,color:colorForName(names[i]),name:names[i],done:false,rank:0})}
  updateScore();updateWinner();setStatus('공섞기 완료 / 정지됨');
}
function drawGlowLine(x1,y1,x2,y2,w,c){ctx.save();ctx.strokeStyle=c;ctx.lineWidth=w;ctx.shadowBlur=state.glow?18:0;ctx.shadowColor=c;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.restore()}
function endpoints(o){const a=(o.angle||0)*Math.PI/180,dx=Math.cos(a)*o.size/2,dy=Math.sin(a)*o.size/2;return [o.x-dx,o.y-dy,o.x+dx,o.y+dy]}
function drawObj(o){ctx.save();ctx.shadowBlur=state.glow?14:0;ctx.shadowColor=o.color;ctx.strokeStyle=o.color;ctx.fillStyle=o.color;ctx.lineWidth=o.thick||10;if(['wall','rail','spinner','boost','reverseGate'].includes(o.type)){const e=endpoints(o);drawGlowLine(e[0],e[1],e[2],e[3],o.thick||10,o.color);if(o.type==='spinner'){ctx.fillStyle=o.color;ctx.beginPath();ctx.arc(o.x,o.y,(o.thick||10)*.7,0,Math.PI*2);ctx.fill()}
      if(o.type==='boost'){ctx.fillStyle=o.color;ctx.font='bold 24px Arial';ctx.fillText('➜',o.x-14,o.y+8)}
      if(o.type==='reverseGate'){ctx.fillStyle=o.color;ctx.font='bold 24px Arial';ctx.fillText('↯',o.x-10,o.y+9)}}else{ctx.beginPath();ctx.arc(o.x,o.y,o.size||25,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=.25;ctx.fill();ctx.globalAlpha=1;if(o.type==='bomb'){ctx.fillStyle='#ff6b33';ctx.font='bold 24px Arial';ctx.fillText('✹',o.x-13,o.y+9)}if(o.type==='slot'){ctx.font='bold 28px Arial';ctx.fillStyle=o.color;ctx.fillText('GOAL',o.x-42,o.y+10)}}if(o.id===state.selected){drawTransformBox(o);ctx.fillStyle='#ffe85c';ctx.font='bold 18px Arial';ctx.fillText(String(o.id),o.x+12,o.y-12)}ctx.restore()}
function draw(){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();ctx.fillStyle='#06102b';ctx.fillRect(0,0,canvas.width,canvas.height);if(state.showCenterLines){ctx.strokeStyle='#32eaff';ctx.lineWidth=2;ctx.globalAlpha=.38;ctx.setLineDash([10,14]);ctx.beginPath();ctx.moveTo(canvas.width/2,0);ctx.lineTo(canvas.width/2,canvas.height);ctx.stroke();ctx.setLineDash([]);for(let y=300;y<canvas.height;y+=300){ctx.beginPath();ctx.moveTo(canvas.width/2-110,y);ctx.lineTo(canvas.width/2+110,y);ctx.stroke()}ctx.globalAlpha=1;}ctx.font='bold 36px Arial';ctx.fillStyle='#5fffff';ctx.shadowBlur=state.glow?16:0;ctx.shadowColor='#00f5ff';ctx.fillText('NEON PINBALL ROULETTE',540,70);ctx.fillText('▼  ▼  ▼',690,130);state.objects.forEach(drawObj);state.balls.forEach(b=>{if(b.done)return;ctx.save();ctx.shadowBlur=state.glow?16:0;ctx.shadowColor=b.color;ctx.fillStyle=b.color;ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fill();const img=getBallImage(b.name);if(img){ctx.save();ctx.beginPath();ctx.arc(b.x,b.y,b.r-1,0,Math.PI*2);ctx.clip();ctx.drawImage(img,b.x-b.r,b.y-b.r,b.r*2,b.r*2);ctx.restore();}else{ctx.fillStyle='#fff';ctx.globalAlpha=.5;ctx.beginPath();ctx.arc(b.x-b.r*.35,b.y-b.r*.42,b.r*.35,0,Math.PI*2);ctx.fill();}ctx.restore();centerText(b.name,b.x,b.y-b.r-4,b.color,Math.max(16,Math.min(24,b.r*1.1)))});ctx.restore();drawMini();}

function objectBounds(o){
  if(['wall','rail','spinner','boost','reverseGate'].includes(o.type))return {w:(o.size||120),h:Math.max(28,(o.thick||10)*2.2)};
  const r=(o.size||30);return {w:r*2,h:r*2};
}
function rotatePoint(x,y,cx,cy,ang){const a=ang*Math.PI/180,dx=x-cx,dy=y-cy;return {x:cx+dx*Math.cos(a)-dy*Math.sin(a),y:cy+dx*Math.sin(a)+dy*Math.cos(a)}}
function selectedHandlePoints(o){const b=objectBounds(o),a=o.angle||0,w=b.w/2,h=b.h/2,corners=[[-w,-h],[w,-h],[w,h],[-w,h]].map(p=>rotatePoint(o.x+p[0],o.y+p[1],o.x,o.y,a));const rot=rotatePoint(o.x,o.y-h-38,o.x,o.y,a);return {corners,rot};}
function drawTransformBox(o){ctx.save();ctx.shadowBlur=0;ctx.strokeStyle='#ffe85c';ctx.lineWidth=2;ctx.setLineDash([7,4]);const pts=selectedHandlePoints(o).corners;ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#ffe85c';pts.forEach(p=>ctx.fillRect(p.x-6,p.y-6,12,12));const hp=selectedHandlePoints(o).rot;ctx.beginPath();ctx.arc(hp.x,hp.y,8,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.moveTo((pts[0].x+pts[1].x)/2,(pts[0].y+pts[1].y)/2);ctx.lineTo(hp.x,hp.y);ctx.stroke();ctx.restore();}
function hitTransformHandle(o,x,y){if(!o)return null;const h=selectedHandlePoints(o);for(let i=0;i<h.corners.length;i++){if(Math.hypot(x-h.corners[i].x,y-h.corners[i].y)<14)return 'resize'}if(Math.hypot(x-h.rot.x,y-h.rot.y)<16)return 'rotate';return null;}
function openObjectPanel(){document.querySelectorAll('.editorTabBtn').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.editorTabBtn').forEach(x=>{if(x.dataset.tab==='object')x.classList.add('active')});const panel=$('editorPanel');if(panel)panel.classList.remove('hidden');fillProps();}
function snapshot(label='작업'){
  const snap={label,time:Date.now(),settings:clone(state.settings),objects:clone(state.objects),nextId,showCenterLines:state.showCenterLines,glow:state.glow};
  if(state.historyIndex<state.history.length-1)state.history=state.history.slice(0,state.historyIndex+1);
  state.history.push(snap); if(state.history.length>30)state.history.shift(); state.historyIndex=state.history.length-1; renderHistory();
}
function restoreSnapshot(idx,commit=false){const h=state.history[idx];if(!h)return;state.settings={...DEFAULT_SETTINGS,...clone(h.settings)};state.objects=clone(h.objects);nextId=h.nextId||100;state.showCenterLines=!!h.showCenterLines;state.glow=h.glow!==false;state.historyIndex=idx;state.running=false;applyMapSize();syncInputs();resetBalls();fillProps();saveLocal();renderHistory();setStatus(commit?'작업내역 복원됨':'작업내역 미리보기');}
function undo(){if(state.historyIndex>0)restoreSnapshot(state.historyIndex-1,true)}
function renderHistory(){const el=$('historyList');if(!el)return;const recent=state.history.slice(-10);const offset=state.history.length-recent.length;el.innerHTML=recent.map((h,i)=>`<div class="historyItem ${offset+i===state.historyIndex?'active':''}" data-i="${offset+i}">${offset+i+1}. ${escapeHtml(h.label)}<br><small>${new Date(h.time).toLocaleTimeString()}</small></div>`).join('');el.querySelectorAll('.historyItem').forEach(it=>{it.onclick=()=>restoreSnapshot(+it.dataset.i,false);it.ondblclick=()=>restoreSnapshot(+it.dataset.i,true);});}
function flipSelected(axis){if(!canEdit())return;const o=state.objects.find(x=>x.id===state.selected);if(!o)return;snapshot(axis==='x'?'가로반전':'세로반전');if(axis==='x')o.angle=(180-(o.angle||0)+360)%360;else o.angle=(-(o.angle||0)+360)%360;fillProps();saveLocal();}
function maybeShowShortcuts(){const disabled=localStorage.getItem('hideShortcutGuide')==='1';if(state.settings.showShortcutGuide!==false&&!disabled){$('shortcutModal')?.classList.remove('hidden')}}
function updateAdvancedUI(){
  const on=!!state.settings.advanced;
  document.body.classList.toggle('advancedOn',on);
  document.body.classList.toggle('advancedOff',!on);
  document.querySelectorAll('.advancedOnly').forEach(el=>el.classList.toggle('advancedHidden',!on));
  const btn=$('btnAdvanced');
  if(btn){btn.textContent=on?'고급설정 ON':'고급설정 OFF';btn.classList.toggle('advancedOn',on);}
  if(!on){$('editorPanel')?.classList.add('hidden');$('historyPanel')?.classList.add('hidden');}
  setTimeout(()=>{if(!state.running)centerGameView();},0);
}
function centerGameView(){
  state.cam.x=(wrap.clientWidth-canvas.width*state.cam.scale)/2;
  state.cam.y=0;
  applyCam();
}


function drawMini(){
  mctx.clearRect(0,0,mini.width,mini.height);
  mctx.fillStyle='rgba(0,0,0,.62)';
  mctx.fillRect(0,0,mini.width,mini.height);
  const sx=mini.width/canvas.width,sy=mini.height/canvas.height;
  state.objects.forEach(o=>{
    const c=o.color||'#fff';
    if(['wall','rail','spinner','boost','reverseGate'].includes(o.type)){
      const e=endpoints(o);
      mctx.save();
      mctx.strokeStyle=c;
      mctx.globalAlpha=o.type==='wall'?1:.9;
      mctx.lineWidth=Math.max(1.5,(o.thick||10)*sx*.42);
      mctx.lineCap='round';
      mctx.beginPath();
      mctx.moveTo(e[0]*sx,e[1]*sy);
      mctx.lineTo(e[2]*sx,e[3]*sy);
      mctx.stroke();
      if(o.type==='spinner'){
        mctx.fillStyle=c;
        mctx.beginPath();
        mctx.arc(o.x*sx,o.y*sy,Math.max(2.2,(o.thick||10)*sx*.42),0,Math.PI*2);
        mctx.fill();
      }
      mctx.restore();
    }else{
      mctx.save();
      mctx.strokeStyle=c;
      mctx.fillStyle=c;
      mctx.lineWidth=1.5;
      const r=Math.max(o.type==='slot'?4:2.6,(o.size||24)*sx*.35);
      mctx.beginPath();
      mctx.arc(o.x*sx,o.y*sy,r,0,Math.PI*2);
      if(o.type==='slot')mctx.stroke(); else mctx.fill();
      mctx.restore();
    }
  });
  state.balls.filter(b=>!b.done).forEach(b=>{mctx.fillStyle=b.color;mctx.beginPath();mctx.arc(b.x*sx,b.y*sy,2.4,0,Math.PI*2);mctx.fill()});
  mctx.strokeStyle='#fff';
  mctx.lineWidth=1.2;
  mctx.strokeRect(-state.cam.x*sx/state.cam.scale,-state.cam.y*sy/state.cam.scale,wrap.clientWidth*sx/state.cam.scale,wrap.clientHeight*sy/state.cam.scale);
}
function applyCam(){canvas.style.transform=`translate(${state.cam.x}px,${state.cam.y}px) scale(${state.cam.scale})`}
function followBall(){if(!state.follow||!state.balls.length)return;const active=state.balls.filter(x=>!x.done);const b=(active.sort((a,b)=>a.y-b.y)[0])||state.balls[0];const targetX=wrap.clientWidth/2-b.x*state.cam.scale;const targetY=wrap.clientHeight*.28-b.y*state.cam.scale;const smooth=.085;state.cam.x+=(targetX-state.cam.x)*smooth;state.cam.y+=(targetY-state.cam.y)*smooth;applyCam()}
function distPointLine(px,py,x1,y1,x2,y2){const A=px-x1,B=py-y1,C=x2-x1,D=y2-y1,dot=A*C+B*D,len=C*C+D*D||1,t=Math.max(0,Math.min(1,dot/len));const x=x1+C*t,y=y1+D*t;return {d:Math.hypot(px-x,py-y),nx:(px-x),ny:(py-y)}}
function collideLine(b,o){
  const e=endpoints(o),r=b.r+(o.thick||10)/2,h=distPointLine(b.x,b.y,e[0],e[1],e[2],e[3]);
  if(h.d<r&&h.d>0){
    let nx=h.nx/h.d,ny=h.ny/h.d;

    // 회전막대는 "자석"처럼 공을 계속 끌고 가면 안 된다.
    // 접촉점의 막대 표면 속도를 계산한 뒤, 공의 상대속도가 막대를 향할 때만 충돌 반응을 준다.
    // 이미 막대에서 벗어나는 방향이면 위치만 살짝 밀어내고 기존 속도/관성을 유지한다.
    let surfaceVX=0, surfaceVY=0, isSpinner=o.type==='spinner';
    if(isSpinner){
      const cx=(e[0]+e[2])/2, cy=(e[1]+e[3])/2;
      const contactX=b.x-nx*b.r, contactY=b.y-ny*b.r;
      const rx=contactX-cx, ry=contactY-cy;
      const dist=Math.max(20,Math.hypot(rx,ry));
      const omega=(o.speed||0)*Math.PI/180;
      const tangentX=-ry/dist, tangentY=rx/dist;
      const surfaceV=omega*dist;
      const transfer=state.settings.spinnerImpulse?.72:.48;
      surfaceVX=tangentX*surfaceV*transfer;
      surfaceVY=tangentY*surfaceV*transfer;
    }

    const rvx=b.vx-surfaceVX, rvy=b.vy-surfaceVY;
    const relNormal=rvx*nx+rvy*ny;

    // 겹침만 먼저 제거한다. 너무 강하게 밀면 끝부분에서 붙는 것처럼 보여서 보정값을 제한한다.
    const push=Math.min(r-h.d+.25, Math.max(2,(o.thick||10)*0.45));
    b.x+=nx*push; b.y+=ny*push;

    // 상대적으로 막대/벽을 향해 들어오는 경우에만 튕김 처리.
    if(relNormal<0){
      const bounce=Math.max(.05,Math.min(1.05,state.settings.bouncePower||.86));
      b.vx-= (1+bounce)*relNormal*nx;
      b.vy-= (1+bounce)*relNormal*ny;

      if(isSpinner){
        // 회전막대 속도에 따른 운동량은 충돌 순간에만 더한다.
        // 접촉 유지 중 매 프레임 누적하지 않도록 쿨다운을 둔다.
        const key='spinHit_'+o.id;
        const now=performance.now();
        if(!b[key] || now-b[key]>70){
          b[key]=now;
          b.vx+=surfaceVX*.55;
          b.vy+=surfaceVY*.55;
        }
      }
    }

    // 끝부분에 걸려 멈추는 현상 방지: 아주 작은 속도는 접선 방향으로 풀어준다.
    if(isSpinner && Math.hypot(b.vx,b.vy)<0.35){
      const tx=-(e[3]-e[1]), ty=(e[2]-e[0]);
      const tl=Math.hypot(tx,ty)||1;
      b.vx+=(tx/tl)*0.18*Math.sign(o.speed||1);
      b.vy+=(ty/tl)*0.18*Math.sign(o.speed||1);
    }

    const maxV=22;
    const v=Math.hypot(b.vx,b.vy);
    if(v>maxV){b.vx=b.vx/v*maxV;b.vy=b.vy/v*maxV;}

    if(o.type==='boost'){
      const a=(o.angle||0)*Math.PI/180;
      const p=o.speed||3.5;
      b.vx+=Math.cos(a)*p; b.vy+=Math.sin(a)*p;
    }
    if(o.type==='reverseGate'){
      const key='rg'+o.id;
      if(!b[key]){
        b[key]=true;
        b.vx+=(Math.random()>.5?1:-1)*(4+Math.random()*4);
        b.vy-=7+Math.random()*5;
        setTimeout(()=>{b[key]=false},700);
      }
    }
    return true;
  }
  return false;
}
function collideCircle(b,o){const d=Math.hypot(b.x-o.x,b.y-o.y),r=b.r+(o.size||25);if(d<r&&d>0){let nx=(b.x-o.x)/d,ny=(b.y-o.y)/d;const pow=o.type==='bomb'?8:4;b.vx=nx*pow+(o.type==='bomb'?(Math.random()-.5)*8:0);b.vy=ny*pow-2;b.x=o.x+nx*(r+.4);b.y=o.y+ny*(r+.4);return true}return false}
function checkGoal(b){const goal=state.objects.find(o=>o.type==='slot');if(!goal||b.done)return;const hit=goal.hitRadius||Math.max(46,(goal.size||100)*.52);const d=Math.hypot(b.x-goal.x,b.y-goal.y);const neckWidth=Math.max((state.settings.ballRadius||20)*2*4.2,260);if(d<hit+b.r*.35 || (b.y>goal.y-(goal.size||80)*1.45 && Math.abs(b.x-goal.x)<neckWidth/2)){b.done=true;b.rank=state.finishOrder.length+1;state.finishOrder.push({name:b.name,color:b.color,rank:b.rank});if(state.settings.winCondition==='first'&&!state.winner)setWinner(b,'첫 번째 통과');updateScore();updateWinner();}}
function updateSpinners(scale=1){state.objects.forEach(o=>{if(o.type==='spinner')o.angle=(o.angle||0)+(o.speed||1)*scale})}
function physicsStep(scale=1){const sub=5;for(let s=0;s<sub;s++){state.balls.forEach(b=>{if(b.done)return;b.vy+=state.settings.gravity*scale/sub;b.x+=b.vx*scale/sub;b.y+=b.vy*scale/sub;b.vx*=.999;b.vy*=.999;for(let k=0;k<3;k++){state.objects.forEach(o=>{if(['wall','rail','spinner','boost','reverseGate'].includes(o.type))collideLine(b,o);if(['bumper','bomb'].includes(o.type))collideCircle(b,o);});}
      // 공끼리 서로 밀어내기: 겹치거나 통과되는 현상 방지
      for(const other of state.balls){if(other===b||other.done)continue;const dx=b.x-other.x,dy=b.y-other.y,d=Math.hypot(dx,dy)||0.001,min=b.r+other.r;if(d<min){const nx=dx/d,ny=dy/d,over=(min-d)/2;b.x+=nx*over; b.y+=ny*over; other.x-=nx*over; other.y-=ny*over;const rel=(b.vx-other.vx)*nx+(b.vy-other.vy)*ny;if(rel<0){const imp=-rel*.9;b.vx+=nx*imp; b.vy+=ny*imp; other.vx-=nx*imp; other.vy-=ny*imp;}}}
      checkGoal(b);if(b.x<b.r){b.x=b.r;b.vx=Math.abs(b.vx)*.8}if(b.x>canvas.width-b.r){b.x=canvas.width-b.r;b.vx=-Math.abs(b.vx)*.8}if(b.y>canvas.height-b.r){b.y=canvas.height-b.r;b.vy=-Math.abs(b.vy)*.35}})}}
function effectiveSpeed(){if(state.tempSpeed)return 3;if(state.settings.winCondition==='last'&&state.settings.slowFinal){const left=state.balls.filter(b=>!b.done).length;if(state.running&&left>0&&left<=3)return Math.min(state.speed,.2);}return state.speed||1;}
function runPhysicsBySpeed(){const sp=effectiveSpeed();if(sp>=1){for(let i=0;i<Math.floor(sp);i++)physicsStep(1);const frac=sp-Math.floor(sp);if(frac>0)physicsStep(frac);}else{physicsStep(sp);}}
function step(){const sp=state.running?effectiveSpeed():1;updateSpinners(sp);if(state.running){runPhysicsBySpeed();followBall();updateWinner()}draw();requestAnimationFrame(step)}
function updateScore(){let html='<div class="title">통과 순서</div>';if(!state.finishOrder.length)html+='<div class="wait">아직 통과 없음</div>';const limit=Math.max(5,Number(state.settings.scoreVisibleCount)||15);state.finishOrder.slice(-limit).forEach(x=>html+=`<div style="color:${x.color}">${x.rank}. ${escapeHtml(x.name)}</div>`);score.innerHTML=html}
function setWinner(ball,reason){if(!ball||state.winner)return;state.winner={name:ball.name,color:ball.color,reason};const el=$('winnerOverlay');if(el){el.innerHTML=`<div>🏆 우승</div><strong style="color:${ball.color}">${escapeHtml(ball.name)}</strong><small>${reason}</small>`;el.classList.remove('hidden');}setStatus('우승: '+ball.name+' / '+reason)}
function updateWinner(){if(!state.balls.length)return;const el=$('winnerOverlay');if(!state.winner&&el)el.classList.add('hidden');if(state.winner)return;if(state.settings.winCondition==='last'){const active=state.balls.filter(b=>!b.done);if(active.length===1&&state.finishOrder.length>0)setWinner(active[0],'마지막으로 남은 공');else if(active.length===0&&state.finishOrder.length){const last=state.finishOrder[state.finishOrder.length-1];setWinner({name:last.name,color:last.color},'마지막 통과');}}}
function setSpeed(v){state.speed=v;document.querySelectorAll('.speedBtn').forEach(b=>b.classList.toggle('active',Number(b.dataset.speed)===v));setStatus(v+'배속')}

function screenToWorld(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)/state.cam.scale,y:(e.clientY-r.top)/state.cam.scale}}
function hit(x,y){for(let i=state.objects.length-1;i>=0;i--){const o=state.objects[i];if(['wall','rail','spinner','boost','reverseGate'].includes(o.type)){const e=endpoints(o),h=distPointLine(x,y,e[0],e[1],e[2],e[3]);if(h.d<(o.thick||10)+10)return o} else if(o.type==='slot'){if(Math.abs(x-o.x)<(o.size||120)/2+15&&Math.abs(y-o.y)<(o.thick||80)/2+15)return o} else if(Math.hypot(x-o.x,y-o.y)<(o.size||25)+15)return o}return null}
function canEdit(){if(state.running){setStatus('진행 중에는 구조물을 수정할 수 없음');return false}return true}
function makeObj(type,x,y){if(!canEdit())return;let o={id:uid(),type,x,y,angle:0,size:150,thick:12,color:'#00f5ff',speed:0,name:type};if(type==='wall')Object.assign(o,{size:240,thick:12,color:'#ffffff',name:'벽'});if(type==='rail')Object.assign(o,{size:220,thick:16,color:'#00f5ff',name:'가이드'});if(type==='bumper')Object.assign(o,{size:34,thick:20,color:'#b84cff',name:'바운스볼'});if(type==='bomb')Object.assign(o,{size:38,thick:20,color:'#ff3333',name:'폭발볼'});if(type==='spinner')Object.assign(o,{size:240,thick:22,color:'#4cff62',speed:1.8,name:'회전막대'});if(type==='spinnerReverse')Object.assign(o,{type:'spinner',size:240,thick:22,color:'#4cff62',speed:-1.8,name:'반대회전막대'});if(type==='boost')Object.assign(o,{size:220,thick:18,color:'#00e6ff',speed:3.5,angle:55,name:'가속패드'});if(type==='reverseGate')Object.assign(o,{size:220,thick:16,color:'#ffcc33',speed:0,angle:25,name:'역전게이트'});if(type==='slot'){state.objects=state.objects.filter(x=>x.type!=='slot');Object.assign(o,{type:'slot',size:110,thick:90,hitRadius:65,color:'#ffe85c',name:'골인지점'});}state.objects.push(o);ensureOneSlot();state.selected=o.id;fillProps();saveLocal()}
canvas.addEventListener('mousedown',e=>{
  if(state.running){state.tempSpeed=true;setStatus('길게 누르는 동안 3배속');return;}
  const p=screenToWorld(e);
  const selected=state.objects.find(x=>x.id===state.selected);
  const handle=selected?hitTransformHandle(selected,p.x,p.y):null;
  if(handle){snapshot(handle==='rotate'?'회전 조절':'크기 조절');state.transformMode=handle;state.transformStart={x:p.x,y:p.y,obj:clone(selected),dist:Math.hypot(p.x-selected.x,p.y-selected.y),angle:Math.atan2(p.y-selected.y,p.x-selected.x)};state.drag=true;return;}
  if(e.ctrlKey){const o=hit(p.x,p.y);state.selected=o?.id||null;state.drag=!!o;state.last=p;if(o){snapshot('선택/이동');openObjectPanel()}else fillProps();return;}
  if(state.tool==='select'){const o=hit(p.x,p.y);state.selected=o?.id||null;state.drag=!!o;state.last=p;if(o){snapshot('선택/이동');openObjectPanel()}else fillProps();}
  else {snapshot('장애물 추가');makeObj(state.tool,p.x,p.y);openObjectPanel();}
});
window.addEventListener('mousemove',e=>{
  if(!state.drag||state.running)return;
  const p=screenToWorld(e),o=state.objects.find(x=>x.id===state.selected);if(!o)return;
  if(state.transformMode==='rotate'&&state.transformStart){const a=Math.atan2(p.y-o.y,p.x-o.x)*180/Math.PI+90;o.angle=(a+360)%360;fillProps();return;}
  if(state.transformMode==='resize'&&state.transformStart){const start=state.transformStart,obj=state.transformStart.obj;const d=Math.hypot(p.x-obj.x,p.y-obj.y);const ratio=Math.max(.15,d/(start.dist||1));o.size=Math.max(8,(obj.size||100)*ratio);if(!['wall','rail','spinner','boost','reverseGate'].includes(o.type))o.thick=Math.max(6,(obj.thick||12)*ratio);fillProps();return;}
  o.x+=p.x-state.last.x;o.y+=p.y-state.last.y;state.last=p;fillProps();
});
window.addEventListener('mouseup',()=>{state.tempSpeed=false;if(state.drag){state.drag=false;state.transformMode=null;state.transformStart=null;ensureOneSlot();saveLocal();renderHistory();}});
mini.addEventListener('mousedown',e=>{const r=mini.getBoundingClientRect(),x=(e.clientX-r.left)/mini.width*canvas.width,y=(e.clientY-r.top)/mini.height*canvas.height;state.follow=false;$('btnFollow').textContent='🎯 공 따라가기 OFF';state.cam.x=wrap.clientWidth/2-x*state.cam.scale;state.cam.y=wrap.clientHeight/2-y*state.cam.scale;applyCam()});
function fillProps(){const o=state.objects.find(x=>x.id===state.selected);['propName','propX','propY','propSize','propThick','propAngle','propSpeed'].forEach(id=>$(id).value='');if(!o){if($('propAngleSlider'))$('propAngleSlider').value=0;return;}$('propName').value=o.name||'';$('propX').value=Math.round(o.x);$('propY').value=Math.round(o.y);$('propSize').value=o.size||0;$('propThick').value=o.thick||0;$('propAngle').value=Math.round(o.angle||0);if($('propAngleSlider'))$('propAngleSlider').value=Math.round(o.angle||0);$('propSpeed').value=o.speed||0;$('propColor').value=o.color||'#00f5ff'}
function applyProp(){if(!canEdit())return;const o=state.objects.find(x=>x.id===state.selected);if(!o)return;snapshot('선택값 적용');o.name=$('propName').value;o.x=+$('propX').value;o.y=+$('propY').value;o.size=+$('propSize').value;o.thick=+$('propThick').value;o.angle=+$('propAngle').value;o.speed=+$('propSpeed').value;o.color=$('propColor').value;ensureOneSlot();saveLocal()}
function rotateSelected(delta){if(!canEdit())return;const o=state.objects.find(x=>x.id===state.selected);if(!o)return;snapshot('회전');if(!['wall','rail','spinner','boost','reverseGate'].includes(o.type)){setStatus('선형 구조물만 회전할 수 있음');return;}o.angle=((o.angle||0)+delta+3600)%360;fillProps();saveLocal();setStatus('선택 구조물 회전: '+Math.round(o.angle)+'°')}
function copy(){const o=state.objects.find(x=>x.id===state.selected);if(o)state.clipboard=clone(o)}
function paste(){if(!canEdit())return;if(!state.clipboard)return;snapshot('붙여넣기');let o={...clone(state.clipboard),id:uid(),x:state.clipboard.x+30,y:state.clipboard.y+30};if(o.type==='slot')state.objects=state.objects.filter(x=>x.type!=='slot');state.objects.push(o);ensureOneSlot();state.selected=o.id;fillProps();saveLocal()}
function del(){if(!canEdit())return;snapshot('삭제');state.objects=state.objects.filter(o=>o.id!==state.selected);state.selected=null;fillProps();saveLocal()}
function saveLocal(){ensureOneSlot();localStorage.setItem('neonPinballMaker',JSON.stringify({settings:state.settings,objects:state.objects,nextId,glow:state.glow,showCenterLines:state.showCenterLines}));}
function loadLocal(){const raw=localStorage.getItem('neonPinballMaker');if(!raw){neonPreset();return}try{const d=JSON.parse(raw);state.settings={...DEFAULT_SETTINGS,...(d.settings||{})};applyMapSize();state.objects=d.objects||[];nextId=d.nextId||100;if(typeof d.glow==='boolean')state.glow=d.glow;if(typeof d.showCenterLines==='boolean')state.showCenterLines=d.showCenterLines;ensureOneSlot();syncInputs();if($('btnGlow'))$('btnGlow').textContent=state.glow?'💡 라이트 ON':'💡 라이트 OFF';if($('btnCenterLines'))$('btnCenterLines').textContent=state.showCenterLines?'📏 중심선 ON':'📏 중심선 OFF';updateAdvancedUI();}catch{neonPreset();updateAdvancedUI()}}
function syncInputs(){ $('namesInput').value=state.settings.names;$('ballCount').value=state.settings.ballCount;$('gravity').value=state.settings.gravity;$('ballRadius').value=state.settings.ballRadius;$('bouncePower').value=state.settings.bouncePower;$('spawnX').value=state.settings.spawnX;$('spawnY').value=state.settings.spawnY;$('mapWidth').value=state.settings.mapWidth||1600;$('mapHeight').value=state.settings.mapHeight||4500;if($('winCondition'))$('winCondition').value=state.settings.winCondition||'first';if($('scoreVisibleCount'))$('scoreVisibleCount').value=state.settings.scoreVisibleCount||15;if($('spinnerImpulse'))$('spinnerImpulse').checked=!!state.settings.spinnerImpulse;if($('slowFinal'))$('slowFinal').checked=state.settings.slowFinal!==false;if($('showShortcutGuide'))$('showShortcutGuide').checked=state.settings.showShortcutGuide!==false;}
function applySettings(){const parsedNames=$('namesInput').value;const oldNames=state.settings.names;state.settings.names=parsedNames;const parsedCount=parseNames().length;state.settings.names=oldNames;state.settings={...state.settings,names:parsedNames,ballCount:parsedCount,gravity:+$('gravity').value,ballRadius:+$('ballRadius').value,bouncePower:+$('bouncePower').value,spawnX:+$('spawnX').value,spawnY:+$('spawnY').value,mapWidth:+$('mapWidth').value,mapHeight:+$('mapHeight').value,winCondition:$('winCondition')?.value||'first',scoreVisibleCount:+($('scoreVisibleCount')?.value||15),spinnerImpulse:!!$('spinnerImpulse')?.checked,slowFinal:!!$('slowFinal')?.checked,showShortcutGuide:!!$('showShortcutGuide')?.checked};state.running=false;if(state.settings.showShortcutGuide)localStorage.removeItem('hideShortcutGuide');else localStorage.setItem('hideShortcutGuide','1');applyMapSize();resetBalls();updateAdvancedUI();saveLocal();setStatus('게임설정 적용됨')}
function resetDefaultSettings(){state.settings={...DEFAULT_SETTINGS};state.running=false;applyMapSize();syncInputs();resetBalls();updateAdvancedUI();saveLocal();setStatus('게임설정 기본값 초기화됨')}
function mapPayload(){return {settings:clone(state.settings),gameSettings:clone(state.settings),objects:clone(state.objects),nextId,showCenterLines:state.showCenterLines,glow:state.glow}}
function savedMaps(){try{return JSON.parse(localStorage.getItem('neonPinballSavedMaps')||'[]')}catch{return[]}}
function writeMaps(list){localStorage.setItem('neonPinballSavedMaps',JSON.stringify(sortMapItems(list)));refreshMapList()}
const mapNameCollator = new Intl.Collator('ko-KR', { numeric: true, sensitivity: 'base' });
function sortMapItems(list){return [...(list||[])].sort((a,b)=>mapNameCollator.compare(String(a.name||''),String(b.name||'')));}
async function getAllMapsForBrowser(){
  const web=WEB_MAPS.length?WEB_MAPS:await loadWebMapManifest();
  const local=savedMaps().map((m,i)=>({...m,type:'local',localIndex:i,file:'local:'+i}));
  return sortMapItems([...web,...local]);
}
async function refreshMapList(){
  const sels=[$('mapList'),$('gameMapList')].filter(Boolean);
  sels.forEach(sel=>sel.innerHTML='');
  function addOpt(sel,value,name,kind){const opt=document.createElement('option');opt.value=value;opt.textContent=kind?`[${kind}] ${name}`:name;sel.appendChild(opt)}
  if(mapApi){
    try{
      const files=sortMapItems(await mapApi.invoke('maps:list'));
      sels.forEach(sel=>files.forEach(m=>addOpt(sel,m.file,m.name,'map')));
      return;
    }catch(e){console.log(e)}
  }
  const all=await getAllMapsForBrowser();
  sels.forEach(sel=>all.forEach((m)=>addOpt(sel,`${m.type}:${m.file}`,m.name,m.type==='web'?'기본맵':'저장맵')));
}
async function saveNamedMap(){const name=($('mapName').value||'새 맵 '+new Date().toLocaleString()).trim();const item={name,date:Date.now(),data:mapPayload()};if(mapApi){try{await mapApi.invoke('maps:save',name,item.data);await refreshMapList();setStatus('map 폴더에 맵 저장됨: '+name);return}catch(e){setStatus('파일 저장 실패, 내부 저장소로 저장됨')}}const list=savedMaps();const idx=list.findIndex(m=>m.name===name);if(idx>=0)list[idx]=item;else list.push(item);writeMaps(list);setStatus('맵 저장됨: '+name)}
function applyLoadedMapData(d,label='맵 불러옴'){
  // 맵 파일에는 저장 당시의 고급설정 값이 들어있을 수 있지만,
  // 사용자가 현재 켜둔 고급설정 ON/OFF 상태는 맵 불러오기 후에도 유지한다.
  const keepAdvanced = !!state.settings.advanced;
  state.settings={...DEFAULT_SETTINGS,...(d.settings||d.gameSettings||{}), advanced: keepAdvanced};
  applyMapSize();
  state.objects=d.objects||[];
  nextId=d.nextId||100;
  if(typeof d.showCenterLines==='boolean')state.showCenterLines=d.showCenterLines;
  if(typeof d.glow==='boolean')state.glow=d.glow;
  ensureOneSlot();
  state.running=false;
  applyMapSize();
  syncInputs();
  updateAdvancedUI();
  if($('btnGlow'))$('btnGlow').textContent=state.glow?'💡 라이트 ON':'💡 라이트 OFF';
  if($('btnCenterLines'))$('btnCenterLines').textContent=state.showCenterLines?'📏 중심선 ON':'📏 중심선 OFF';
  resetBalls();
  saveLocal();
  centerGameView();
  setStatus(label);
}
async function loadNamedMap(selectId='mapList'){
  const sel=$(selectId)||$('mapList');
  if(mapApi){
    const file=sel?.value;if(!file)return;
    try{const d=await mapApi.invoke('maps:load',file);applyLoadedMapData(d,'map 폴더에서 맵 불러옴');return}catch(e){setStatus('맵 불러오기 실패');return}
  }
  const value=sel?.value||'';
  if(value.startsWith('web:')){
    const file=value.slice(4);
    try{const d=await fetchWebMap(file);applyLoadedMapData(d,'기본맵 불러옴: '+(WEB_MAPS.find(m=>m.file===file)?.name||file));return}catch(e){console.error(e);setStatus('웹 기본맵 불러오기 실패: map/manifest.json 또는 map 파일 경로 확인');return}
  }
  if(value.startsWith('local:')){
    const idx=Number(value.slice(6));const list=savedMaps();if(!list[idx])return;
    applyLoadedMapData(list[idx].data,'저장맵 불러옴: '+list[idx].name);return;
  }
  const idx=+(value||0),list=sortMapItems(savedMaps());if(!list[idx])return;
  applyLoadedMapData(list[idx].data,'맵 불러옴: '+list[idx].name);
}
async function loadTopSavedMapOnStart(){
  if(mapApi){
    try{
      const files=sortMapItems(await mapApi.invoke('maps:list'));
      if(files.length){
        const d=await mapApi.invoke('maps:load',files[0].file);
        applyLoadedMapData(d,'기본맵 불러옴: '+files[0].name);
        await refreshMapList();
        ['mapList','gameMapList'].forEach(id=>{const el=$(id); if(el) el.value=files[0].file;});
        return true;
      }
    }catch(e){console.log(e)}
  }
  const all=await getAllMapsForBrowser();
  if(all.length){
    const first=all[0];
    if(first.type==='web'){
      const d=await fetchWebMap(first.file);
      applyLoadedMapData(d,'기본맵 불러옴: '+first.name);
      await refreshMapList();
      ['mapList','gameMapList'].forEach(id=>{const el=$(id); if(el) el.value='web:'+first.file;});
      return true;
    }
    if(first.type==='local'){
      applyLoadedMapData(first.data,'저장맵 불러옴: '+first.name);
      await refreshMapList();
      ['mapList','gameMapList'].forEach(id=>{const el=$(id); if(el) el.value='local:'+first.localIndex;});
      return true;
    }
  }
  return false;
}
async function deleteNamedMap(){
  if(mapApi){const file=$('mapList').value;if(!file)return;await mapApi.invoke('maps:delete',file);await refreshMapList();setStatus('map 폴더의 맵 삭제됨');return}
  const value=$('mapList').value||'';
  if(value.startsWith('web:')){setStatus('웹에 포함된 기본맵은 삭제할 수 없습니다');return}
  const idx=value.startsWith('local:')?Number(value.slice(6)):+value;
  const list=savedMaps();if(!list[idx])return;const name=list[idx].name;list.splice(idx,1);writeMaps(list);setStatus('맵 삭제됨: '+name)
}
document.querySelectorAll('.tool').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tool').forEach(x=>x.classList.remove('active'));b.classList.add('active');state.tool=b.dataset.tool});document.querySelectorAll('.editorTabBtn').forEach(b=>b.onclick=()=>{document.querySelectorAll('.editorTabBtn').forEach(x=>x.classList.remove('active'));b.classList.add('active');document.querySelectorAll('.editorSection').forEach(x=>x.classList.add('hidden'));const sec=$('section_'+b.dataset.tab);if(sec)sec.classList.remove('hidden');});
$('btnSettings').onclick=()=>{ $('settingsPanel').classList.toggle('hidden'); setTimeout(()=>{if(!state.running)centerGameView();},0); };$('btnAdvanced').onclick=()=>{state.settings.advanced=!state.settings.advanced;updateAdvancedUI();saveLocal();setStatus(state.settings.advanced?'고급설정 ON':'고급설정 OFF')};$('btnEditor').onclick=()=>{if(!state.settings.advanced)return;$('editorPanel').classList.toggle('hidden');setTimeout(()=>{if(!state.running)centerGameView();},0);};$('btnHistory').onclick=()=>{if(!state.settings.advanced)return;$('historyPanel').classList.toggle('hidden');setTimeout(()=>{if(!state.running)centerGameView();},0);};$('btnShortcuts').onclick=()=>$('shortcutModal').classList.remove('hidden');$('btnCloseShortcuts').onclick=()=>{if($('dontShowShortcuts')?.checked){localStorage.setItem('hideShortcutGuide','1');state.settings.showShortcutGuide=false;if($('showShortcutGuide'))$('showShortcutGuide').checked=false;saveLocal();}$('shortcutModal').classList.add('hidden')};
$('btnPlay').onclick=()=>{if(!state.balls.length)resetBalls();state.running=true;state.follow=true;$('btnFollow').textContent='🎯 공 따라가기 ON';setStatus('진행 중')};$('btnPause').onclick=()=>{state.running=false;setStatus('정지')};$('btnRestart').onclick=()=>{resetBalls();state.running=true;state.follow=true;$('btnFollow').textContent='🎯 공 따라가기 ON';setStatus('재시작')};$('btnShuffle').onclick=shuffleBalls;$('btnFollow').onclick=()=>{state.follow=!state.follow;$('btnFollow').textContent=state.follow?'🎯 공 따라가기 ON':'🎯 공 따라가기 OFF'};$('btnGlow').onclick=()=>{state.glow=!state.glow;$('btnGlow').textContent=state.glow?'💡 라이트 ON':'💡 라이트 OFF';saveLocal()};$('btnCenterLines').onclick=()=>{state.showCenterLines=!state.showCenterLines;$('btnCenterLines').textContent=state.showCenterLines?'📏 중심선 ON':'📏 중심선 OFF';saveLocal()};
document.querySelectorAll('.speedBtn').forEach(b=>b.onclick=()=>setSpeed(Number(b.dataset.speed)||1));if($('propAngleSlider'))$('propAngleSlider').oninput=e=>{if(!canEdit())return;const o=state.objects.find(x=>x.id===state.selected);if(!o)return;o.angle=+e.target.value;$('propAngle').value=o.angle;saveLocal()};$('btnApplySettings').onclick=applySettings;$('btnResetSettings').onclick=resetDefaultSettings;$('btnApplyProp').onclick=applyProp;$('btnRotateL5').onclick=()=>rotateSelected(-5);$('btnRotateR5').onclick=()=>rotateSelected(5);$('btnRotateL15').onclick=()=>rotateSelected(-15);$('btnRotateR15').onclick=()=>rotateSelected(15);$('btnCopy').onclick=copy;$('btnPaste').onclick=paste;$('btnDelete').onclick=del;$('btnFlipX').onclick=()=>flipSelected('x');$('btnFlipY').onclick=()=>flipSelected('y');$('btnNeonPreset').onclick=()=>{if(!canEdit())return;neonPreset();resetBalls()};$('btnBarSpinnerPreset').onclick=barSpinnerPreset;if($('btnRandomMap'))$('btnRandomMap').onclick=randomMapPreset;if($('btnRandomSeed'))$('btnRandomSeed').onclick=makeRandomSeed;$('btnClearMap').onclick=()=>{if(!canEdit())return;state.objects=[];saveLocal()};$('btnSaveMap').onclick=saveNamedMap;$('btnLoadMap').onclick=()=>loadNamedMap('mapList');if($('btnGameLoadMap'))$('btnGameLoadMap').onclick=()=>loadNamedMap('gameMapList');$('btnDeleteMap').onclick=deleteNamedMap;
$('btnExport').onclick=()=>{const blob=new Blob([JSON.stringify(mapPayload(),null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='neon-pinball-map.json';a.click()};$('fileImport').onchange=e=>{const f=e.target.files[0];if(!f)return;const rd=new FileReader();rd.onload=()=>{const d=JSON.parse(rd.result);const keepAdvanced=!!state.settings.advanced;state.settings={...DEFAULT_SETTINGS,...(d.settings||{}),advanced:keepAdvanced};applyMapSize();state.objects=d.objects||[];nextId=d.nextId||100;if(typeof d.glow==='boolean')state.glow=d.glow;if(typeof d.showCenterLines==='boolean')state.showCenterLines=d.showCenterLines;ensureOneSlot();syncInputs();if($('btnGlow'))$('btnGlow').textContent=state.glow?'💡 라이트 ON':'💡 라이트 OFF';if($('btnCenterLines'))$('btnCenterLines').textContent=state.showCenterLines?'📏 중심선 ON':'📏 중심선 OFF';resetBalls();saveLocal()};rd.readAsText(f)};
window.addEventListener('keydown',e=>{const tag=(e.target?.tagName||'').toLowerCase();if(['input','textarea','select'].includes(tag))return;if(e.ctrlKey&&e.key.toLowerCase()==='c')copy();if(e.ctrlKey&&e.key.toLowerCase()==='v')paste();if(e.ctrlKey&&e.key.toLowerCase()==='z'){e.preventDefault();undo();}if(['1','2','3'].includes(e.key)){setSpeed(Number(e.key));}if(e.key.toLowerCase()==='q')rotateSelected(e.shiftKey?-15:-5);if(e.key.toLowerCase()==='e')rotateSelected(e.shiftKey?15:5);if(e.key==='Delete')del()});
(async()=>{
  applyMapSize();
  loadLocal();
  await refreshMapList();
  await loadTopSavedMapOnStart();
  resetBalls();
  snapshot('초기 상태');
  updateAdvancedUI();
  centerGameView();
  maybeShowShortcuts();
  step();
})();
