import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {CAPACITY,WIND_DEG,machine} from './mechanism-state.js';
import {soundEngine} from './mechanism-audio.js';
import {builtIn,readLibrary,plucks,DRUM_HANDOFF} from './drum-library.js';
import {contactProfiles,scoreFlex,setPins} from './score-geometry.js';
import {explosionOffset,cylinderOffset} from './exploded.js';
import {createPartDrag} from './part-drag.js';
import {createSectionView} from './section-view.js';
import {validateActuators} from './mechanism-model.js';
import './mechanism.css';

const el=id=>document.getElementById(id);
const handmade=new URLSearchParams(location.search).get('edition')!=='standard';
if(handmade){
 document.title='手作框蓋試作｜音樂盒工坊';
 el('finish-link').textContent='原標準版';
 el('finish-link').href='./?edition=standard';
 el('edition-label').textContent='V1.C · 齊平窄縫整合版';
 el('edition-intro').textContent='取消獨立塑膠底板，音梳與滾筒軸承改鎖在殼底的一體螺絲柱。切到「整機剖面」可查看殼底局部支撐。';
 el('standard-assembly').hidden=true;
 el('handmade-assembly').hidden=false;
 el('poster').src='./assets/handmade-poster.webp';
}else{
 el('finish-link').textContent='回新版';el('finish-link').href='./';
}
let songs=[...builtIn];
try{songs.push(...readLibrary(localStorage));}catch{}
const handoff=new URLSearchParams(location.search).get('install');
const choices=el('song');
choices.replaceChildren(...songs.map(d=>new Option(d.name,d.id)));
choices.value=handoff&&songs.some(d=>d.id===handoff)?handoff:songs[0].id;
let installed=songs[0],lidOpen=false,lidAngle=0;
const state=machine({period:()=>installed.turn});
function songStatus(text){el('song-status').textContent=text;}
function setLid(open){
 lidOpen=open;
 el('lid').textContent=open?'合蓋':'開蓋';
}
function installSong(id){
 const d=songs.find(d=>d.id===id);
 if(!d)return false;
 state.reset();installed=d;choices.value=d.id;
 setPins(drum,d);
 releaseEvents=plucks(d,CAPACITY*27+5);
 songStatus('已裝入「'+d.name+'」 · '+d.turn+' 秒／圈');
 return true;
}
const audio=soundEngine(()=>el('sound').checked);
const instructions={
 ready:['等待上弦','按住「按壓上弦」再鬆手。想看壓板本體，可自行開蓋或切到壓板近景。'],
 down:['壓板下行','齒條推動上弦小齒輪；發條外鼓和滾筒仍由止動機構鎖住。'],
 held:['按住中','壓板已到 8° 底端；鬆手回彈。可用時間軸停在第 34 格檢查。'],
 return:['壓板回彈','齒條復位，止回棘爪接住發條；滾筒先不轉。'],
 charged:['等待放行','止回爪已保住上弦。可以繼續手動按壓，或按右側「開始播放」。'],
 full:['達到示範滿弦','手動模式可按右側「開始播放」；自動模式會接著播放。'],
 unlock:['播放撥片移開','止擋退出，發條外鼓才能轉動。'],
 playing:['發條驅動滾筒','青色是被針頂開的梳齒。切到「音梳特寫」查看。'],
 done:['播放完成','示範發條已放完。可重新按壓或再跑一次自動模式。'],
 inspect:['逐格檢視','滑桿檢視原始單下動作，不會累計發條；重新操作可開始上弦。']
};
const shots={
 front:{center:[-.010,.019,.053],eye:[.085,.031,.155],span:.214},
 body:{center:[0,.027,.003],eye:[.099,.096,.201],span:.253},
 section:{center:[-.008,.033,.006],eye:[.11,.105,.21],span:.273},
 explode:{center:[.010,.074,.008],eye:[.115,.130,.220],span:.44},
 press:{center:[.055,.039,.008],eye:handmade?[-.033,.165,.084]:[-.047,.091,.109],span:.104},
 drive:{center:[.055,.033,.005],eye:[.105,.097,.109],span:.093},
 comb:{center:[-.021,.025,.007],eye:[.119,.089,.102],span:.105}
};
const viewQuery=new URLSearchParams(location.search);
const requestedView=viewQuery.get('view');
let gl,view=Object.hasOwn(shots,requestedView)?requestedView:'body',action,model,clip,mixer,controls,camera,partDrag,sectionView,pointer=null,lastPhase='',lastFrame=-2;
let flags=[],pinTines=[],hits=[],drum,winding,barrel,arbor,sleeve,governors=[],profiles,step,lidPivot;
const flex=new Float64Array(18),offsets=[];
let spread=0,despread=0;
let releaseEvents=[],eventCursor=0,heardAngle=0,playRun=false;
const ray=new T.Raycaster();
const ndc=new T.Vector2();
const highlight=new T.MeshStandardMaterial({color:0x42dab6,roughness:.34,metalness:.38,emissive:0x06483f,emissiveIntensity:.6});
function readyUI(v){
 for(const id of ['reset','frame','auto','lid','install','song'])el(id).disabled=!v;
 el('push').disabled=!v;el('run').disabled=true;
}
function aim(which){
 partDrag?.changeView();
 view=which;
 sectionView?.enable(view==='section');
 for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===view));
 if(!gl)return;
 const shot=shots[view];
 controls.target.fromArray(shot.center);
 camera.position.copy(controls.target).add(new T.Vector3(...(view==='section'&&sectionView?sectionView.eye():shot.eye)));
 camera.zoom=1;
 el('explode-controls').hidden=view!=='explode';
 for(const [o,part] of flags){
  if(/Post-installed_winder_surround|Flush_trim_keeper|Trim_keeper_shank/.test(o.name)){
   o.visible=view!=='drive'&&view!=='comb';continue;
  }
  const shellView=view==='body'||view==='front'||view==='section'||view==='explode';
  const outer=/(Graphite_capsule|Lower_shell_joint|Front_recessed|Rear_recessed|(?:Front|Rear)_inner.wall_perforated_grille|Recessed_hinge|Hinge_pivot|Recessed_winder|Soft_shell|Concealed_short|Flush_capsule|Flush_hinge|LidGlass)/.test(o.name);
  o.visible=o.userData.drive_cover ? view!=='drive'&&view!=='comb' :
   part==='cut' ? (shellView&&(outer||view==='explode'))||view==='press' :
   part==='focus' ? view!=='comb':true;
 }
 resize();controls.update();
}
function resize(){
 if(!gl)return;
 const {clientWidth:w,clientHeight:h}=el('stage');
 if(!w||!h)return;
 gl.setSize(w,h,false);
 const aspect=w/h;
 const minHeight=view==='body'?(lidOpen?.15:.122):shots[view].span/(view==='explode'?1.45:1.62);
 const width=Math.max(shots[view].span,aspect*minHeight),height=width/aspect;
 camera.left=-width/2;camera.right=width/2;camera.top=height/2;camera.bottom=-height/2;camera.updateProjectionMatrix();
}
const deg=o=>2*Math.atan2(o.quaternion.x,o.quaternion.w)*180/Math.PI;
const add=(o,d)=>o.rotateX(d*Math.PI/180);
const signed=x=>Math.abs(x)<.005?'0.00°':x.toFixed(2)+'°';
let lastSignature='';
function ui(live){
 const {frame:f,phase,stored,automatic,strokeBase,playingCount,angle,remaining}=live;
 const playing=['unlock','playing','done'].includes(phase);
 if(phase!==lastPhase){
  const lastPhaseBefore=lastPhase;
  lastPhase=phase;
  const [label,note]=instructions[phase];
  el('stageName').textContent=label;el('hint').textContent=note;
  if(phase==='unlock'||(phase==='playing'&&lastPhaseBefore!=='unlock')){
   const wasOpen=lidOpen;
   setLid(false);
   if(view!=='body'&&view!=='section')aim('body');
   else if(wasOpen)resize();
  }
 }
 const key=[phase,automatic,stored].join('/');
 if(key!==lastSignature){
  lastSignature=key;
  el('auto').textContent=automatic&&!playing?'停止自動上弦':'自動上弦並播放';
  el('auto').disabled=playing&&phase!=='done'||(!automatic&&['down','held','return'].includes(phase));
  el('push').classList.toggle('is-down',phase==='down'||phase==='held');
  // Do not disable an active pointer-captured button mid-stroke.
  el('push').disabled=automatic||['full','unlock','playing'].includes(phase);
  el('run').disabled=automatic||!['charged','full'].includes(phase);
  const busy=automatic||['down','held','return','unlock','playing'].includes(phase);
  for(const id of ['lid','install','song'])el(id).disabled=busy;
  el('frame').disabled=automatic||stored>0||['down','held','return','unlock','playing'].includes(phase);
 }
 el('chargeText').textContent=(playing?Math.ceil(remaining):stored)+' / '+CAPACITY+' 下';
 el('chargeLevel').value=remaining;
 // The animation clip has only a single stroke/27° release. Apply the
 // measured gear ratios to continue rotating the actual 3D parts.
 action.time=(f-1)/109*clip.duration;
 mixer.update(0);
 let degrees=deg(drum);
 let turns=deg(barrel);
 if(phase!=='inspect'){
  const carried=playing?Math.max(0,playingCount-1):strokeBase;
  add(arbor,-carried*WIND_DEG); // one 24-tooth ratchet index each full stroke
  if(playing){
   const dTheta=angle-degrees;
   const db=-angle/1.8-turns;
   add(drum,dTheta);add(sleeve,dTheta);add(barrel,db);
   let ratio=-36/14;
   for(const g of governors){add(g,db*ratio);ratio*=-3;}
   degrees=angle;turns=-angle/1.8;
  }
 }
 el('read').textContent=f.toFixed(1)+' / 110';
 el('frame').value=f;
 el('deg').textContent=signed(degrees);
 el('windDeg').textContent=signed(deg(winding));el('barrelDeg').textContent=signed(turns);
 if(playing&&f>=70)scoreFlex(profiles,step,releaseEvents,angle,flex);
 else flex.fill(0);
 const moving=[];
 for(const t of pinTines){
  const morph=t.mesh.morphTargetInfluences;
  if(playing&&f>=70)morph[0]=flex[Number(t.id)-1];
  const active=(morph?.[0]??0)>.02;
  if(active)moving.push(t.id);
  t.mesh.material=active?highlight:t.material;
 }
 el('teeth').textContent=moving.length?[...new Set(moving)].join('、'):'無';
 if(phase==='unlock'||!playing){playRun=false;eventCursor=0;heardAngle=0;}
 if(phase==='playing'||(phase==='done'&&playRun)){
  if(!playRun){playRun=true;eventCursor=0;heardAngle=-.001;}
  let audible=0;
  while(eventCursor<releaseEvents.length&&releaseEvents[eventCursor].angle<=angle){
   const e=releaseEvents[eventCursor++];
   if(angle-heardAngle<12&&audible<5)audio.pluck(e.lane,audible++*.009);
  }
  heardAngle=angle;
 }
}
function target(event){
 const r=gl.domElement.getBoundingClientRect();
 ndc.set((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2);
 ray.setFromCamera(ndc,camera);
 const intersections=ray.intersectObjects(model.children,true);
 for(const i of intersections){
  let n=i.object, control=null,visible=true;
  while(n){
   if(!n.visible)visible=false;
   if(n.userData.control)control=n.userData.control;
   n=n.parent;
  }
  if(visible&&(!sectionView||sectionView.keep(i.point)))return control; // respected cover/occlusion, not click-through
 }
 return null;
}
function capture(canvas){
 canvas.addEventListener('pointerdown',event=>{
  if(pointer!==null||event.button!==0)return;
  const kind=target(event),now=performance.now();
  if(view==='explode')return;
  const started=kind==='wind'?state.down(now):kind==='run'?state.play(now):false;
  if(!started)return;
  if(kind==='run')audio.arm();
  pointer=event.pointerId;controls.enabled=false;
  canvas.setPointerCapture(event.pointerId);
  event.preventDefault();event.stopImmediatePropagation();
 },true);
 const finish=e=>{
  if(pointer!==e.pointerId)return;
  pointer=null;state.release(performance.now());controls.enabled=true;
 };
 for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,finish,true);
 canvas.addEventListener('pointermove',e=>{
  if(view!=='explode'&&e.pointerType==='mouse'&&pointer===null)canvas.style.cursor=target(e)?'pointer':'grab';
 },{passive:true});
}
async function start(){
 const stage=el('stage');
 gl=new T.WebGLRenderer({antialias:true,alpha:false,stencil:true});
 gl.setPixelRatio(Math.min(devicePixelRatio,1.75));
 gl.outputColorSpace=T.SRGBColorSpace;
 gl.toneMapping=T.ACESFilmicToneMapping;gl.toneMappingExposure=1.12;
 const world=new T.Scene();world.background=new T.Color(0x192b37);
 const env=new RoomEnvironment(),pmrem=new T.PMREMGenerator(gl);
 world.environment=pmrem.fromScene(env,.06).texture;
 world.environmentIntensity=.92;
 env.dispose();pmrem.dispose();
 world.add(new T.HemisphereLight(0xcfe9ff,0x6b665a,1.3));
 for(const [xyz,color,power] of [[[.15,.34,.18],0xffe6c6,2.2],[[-.22,.26,-.16],0xb7d7ff,1.4]]){
  const l=new T.DirectionalLight(color,power);l.position.fromArray(xyz);world.add(l);
 }
 camera=new T.OrthographicCamera(-.1,.1,.1,-.1,.002,3);
 controls=new OrbitControls(camera,gl.domElement);
 controls.enableDamping=true;controls.enablePan=true;controls.minZoom=.66;controls.maxZoom=3.8;
 const asset=new URL(handmade?'./assets/mechanism-handmade.glb?v=lid-edge-arc':'./assets/mechanism-v1c.glb',document.baseURI).href;
 const contacts=new URL('./assets/mechanism-contacts.json',document.baseURI);
 const [data,raw]=await Promise.all([new GLTFLoader().loadAsync(asset),fetch(contacts).then(r=>{if(!r.ok)throw new Error('Missing contact data');return r.json();})]);
 step=raw.step;profiles=contactProfiles(raw);
 if(profiles.some(p=>p.length<10))throw new Error('Incomplete comb map');
 model=data.scene;clip=data.animations[0];world.add(model);
 if(!clip)throw new Error('Missing drive animation');
 model.traverse(o=>{
  if(o.userData.review_visibility)flags.push([o,o.userData.review_visibility]);
  if(o.userData.metric==='winding')winding=o;
  if(o.userData.metric==='barrel')barrel=o;
  if(o.name.startsWith('W16_')||o.name.startsWith('18-tooth_linear_winding_rack')){
   const teal=new T.MeshStandardMaterial({color:0x3de2c2,roughness:.38,metalness:.35});
   o.traverse(m=>{if(m.isMesh)m.material=teal;});
  }
  if(o.userData.control)hits.push(o);
  if(o.name==='DrumPivot')drum=o;
  if(o.name==='LidPivot')lidPivot=o;
  if(o.name==='Drive_rotor_-_keyed_sleeve')sleeve=o;
  if(o.name==='Drive_rotor_-_winding_arbor')arbor=o;
  const governor=/^Governor_compound_rotor_([1-4])$/.exec(o.name);
  if(governor)governors[Number(governor[1])-1]=o;
  if(o.userData.comb){
   const id=String(o.userData.comb).padStart(2,'0');
   o.traverse(m=>{if(m.isMesh&&m.morphTargetInfluences)pinTines.push({mesh:m,id,material:m.material});});
  }
 });
 if(!lidPivot||!drum||!winding||!barrel||!arbor||!sleeve||governors.filter(Boolean).length!==4||pinTines.length<18)throw new Error('Missing fingers or pivot');
 validateActuators(hits,{externalPlaybackControl:!handmade});
 const demo=model.getObjectByName('DemoPins');
 if(!demo)throw new Error('Missing stock cylinder pin datum');
 demo.visible=false;
 for(const o of model.children){
  const vector=new T.Vector3(...explosionOffset(o.name));
  if(vector.lengthSq())offsets.push({o,vector});
 }
 const cylinder=model.getObjectByName('DrumAssembly');
 offsets.push({o:cylinder,vector:new T.Vector3(...cylinderOffset)});
 installSong(installed.id);
 if(handoff&&songs.some(d=>d.id===handoff)){
  choices.value=handoff;
  songStatus('自製滾筒已就緒。按「更換滾筒」裝入。');
  try{sessionStorage.removeItem(DRUM_HANDOFF);}catch{}
  const url=new URL(location.href);url.searchParams.delete('install');history.replaceState(null,'',url);
 }
 mixer=new T.AnimationMixer(model);
 action=mixer.clipAction(clip);action.play();action.paused=true;
 partDrag=createPartDrag({
  canvas:gl.domElement,world,model,camera,controls,isExploded:()=>view==='explode',
  onSelect:(name,count)=>{
   const status=(name?'已選取'+name:'未選取零件')+(count?' · 已移動 '+count+' 件':'');
   if(el('part-status').textContent!==status)el('part-status').textContent=status;
   el('restore-parts').disabled=count===0;
  }
 });
 el('restore-parts').onclick=()=>partDrag.clear();
 capture(gl.domElement);
 stage.replaceChildren(gl.domElement);
 sectionView=createSectionView({stage,world,model,renderer:gl,camera,controls,onAim:()=>aim('section'),initialCut:viewQuery.get('cutAt'),
  fields:{panel:el('section-controls'),handle:el('section-grip'),range:el('section-plane'),
   value:el('section-pos'),axes:[...document.querySelectorAll('[data-cut-axis]')],flip:el('section-flip'),reset:el('section-reset')}});

 new ResizeObserver(resize).observe(stage);
 readyUI(true);aim(view);
 el('load').textContent='可操作 · 拖曳旋轉';
 let last=0;
 gl.setAnimationLoop(now=>{
  const dt=Math.min(.08,Math.max(0,(now-last)/1000));last=now;
  partDrag.undo();
  // Undo display-only offsets before sampling the authored transform again.
  for(const {o,vector} of offsets)o.position.addScaledVector(vector,-spread);
  ui(state.tick(now));
  const explodeView=view==='explode';
  spread=view==='section'?0:T.MathUtils.damp(spread,explodeView?despread:0,13,dt);
  const bodyLid=lidOpen?92:0;
  lidAngle=T.MathUtils.damp(lidAngle,explodeView?T.MathUtils.lerp(bodyLid,16,despread):(view==='body'||view==='section'?bodyLid:view==='front'?0:82),14,dt);
  lidPivot.rotation.set(0,0,T.MathUtils.degToRad(lidAngle));
  for(const {o,vector} of offsets)o.position.addScaledVector(vector,spread);
  partDrag.render(explodeView);
  controls.update(dt);camera.updateMatrixWorld();sectionView.update();gl.render(world,camera);
 });
 for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>aim(b.dataset.view);
 el('recenter').onclick=()=>aim(view);
 el('lid').onclick=()=>{setLid(!lidOpen);aim(view==='section'?'section':'body');};
 choices.onchange=()=>songStatus(choices.value===installed.id?'目前已裝入「'+installed.name+'」':'選定「'+songs.find(d=>d.id===choices.value).name+'」。按「更換滾筒」裝入。');
 el('install').onclick=()=>{
  if(choices.value===installed.id){songStatus('目前已裝入「'+installed.name+'」');return;}
  if(installSong(choices.value)){setLid(true);aim('body');}
 };
 const slider=el('explode');
 const setSpread=()=>{
  despread=Number(slider.value)/100;
  el('explode-read').textContent=slider.value+'%';
 };
 slider.oninput=setSpread;setSpread();
}
readyUI(false);
el('push').addEventListener('pointerdown',e=>{
 if(e.button!==0)return;
 if(state.down(performance.now())){
  el('push').setPointerCapture(e.pointerId);
  e.preventDefault();
 }
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])el('push').addEventListener(name,()=>state.release(performance.now()));
el('push').onclick=e=>{if(e.detail===0)state.down(performance.now(),false);};
el('run').onclick=()=>{if(state.play(performance.now()))audio.arm();};
el('auto').onclick=()=>{
 if(state.cancelAuto())return;
 if(state.auto(performance.now()))audio.arm();
};
el('sound').onchange=()=>audio.arm();
el('reset').onclick=()=>state.reset();
el('frame').oninput=e=>state.seek(e.currentTarget.value);
window.addEventListener('blur',()=>{sectionView?.finish();partDrag?.stop();state.release(performance.now());pointer=null;if(controls)controls.enabled=true;});
start().catch(e=>{console.error(e);readyUI(false);el('load').textContent='3D 無法載入';el('hint').textContent='3D 模型未能完整載入。請重新整理後再試；若持續發生，請回報此問題。';});
