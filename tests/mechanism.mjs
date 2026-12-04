import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {machine,CAPACITY,DRUM_PER_STROKE} from '../src/mechanism-state.js';
import {validateActuators} from '../src/mechanism-model.js';

const m=machine();
assert.equal(m.play(0),false);
assert.equal(m.down(0),true);
assert.equal(m.tick(600).frame,34);
assert.equal(m.tick(700).phase,'held');
m.release(700);
assert.equal(m.tick(1300).frame,65);
assert.equal(m.phase,'charged');
assert.equal(m.play(1300),true);
assert.equal(m.tick(1680).frame,70);
assert.equal(m.tick(5400).frame,110);
assert.equal(m.phase,'done');
m.seek(51.5);assert.equal(m.tick(5500).frame,51.5);
m.reset();assert.equal(m.frame,1);
m.down(6000,false);assert.equal(m.tick(6550).phase,'return');
assert.equal(m.tick(7150).phase,'charged');

// Manual and auto share a single persistent ratchet counter. The rotary
// output must remain locked until the fourteenth stroke has returned.
const v=machine();assert(v.down(0,false));assert.equal(v.tick(1100).stored,1);
assert(v.down(1200,false));assert.equal(v.tick(2300).stored,2);
assert(v.auto(2400));
const autoTicks=[];let countBeforePlay=0,fullSeen=false;
for(let t=2400;t<=26000;t+=10){
 const x=v.tick(t);
 if(x.phase==='full'){fullSeen=true;assert.equal(x.stored,CAPACITY);}
 if(x.phase==='playing'){assert(fullSeen);assert.equal(x.playingCount,CAPACITY);}
 if(['down','return','charged','full'].includes(x.phase)){
  assert.equal(x.angle,0);
  countBeforePlay=Math.max(countBeforePlay,x.stored);
 }
 autoTicks.push(x);
}
const end=autoTicks.at(-1);assert.equal(countBeforePlay,CAPACITY);
assert.equal(end.phase,'done');assert.equal(end.angle,CAPACITY*DRUM_PER_STROKE);
assert.equal(end.remaining,0);
const c=machine();assert(c.auto(0));c.tick(400);assert(c.cancelAuto());assert.equal(c.tick(1000).stored,1);
assert.equal(c.tick(6000).phase,'charged');assert(c.play(6050));
assert.equal(c.tick(9950).angle,27);
const d=machine();assert(d.auto(1));assert.equal(d.tick(50000).phase,'done');
assert.equal(d.tick(51000).angle,378);d.reset();assert.equal(d.tick(52000).stored,0);
const contacts=JSON.parse(fs.readFileSync(new URL('../public/assets/mechanism-contacts.json',import.meta.url)));
assert(Math.abs((contacts.states.length-1)*contacts.step-378)<.001);
assert(contacts.events.filter(e=>e[1]<contacts.states.length-1).length>=80);
for(const frame of contacts.states) for(const q of Object.values(frame))assert(q>=0&&q<.55);

// Same GLTFLoader and animation evaluation as the web entry. Material image
// decoding is browser-only; strip texture references for the Node geometry test.
globalThis.self=globalThis;
const raw=fs.readFileSync(new URL('../public/assets/'+(process.argv.includes('--handmade')?'mechanism-handmade.glb':'mechanism-v1c.glb'),import.meta.url));
const jlen=raw.readUInt32LE(12);
const asset=JSON.parse(raw.subarray(20,20+jlen).toString());
const bin=raw.subarray(20+jlen);
assert.equal(asset.animations.length,1);
assert(asset.nodes.filter(n=>n.extras?.comb).length===18);
assert(asset.nodes.some(n=>n.extras?.control==='wind'));
assert.equal(asset.nodes.some(n=>n.extras?.control==='run'),!process.argv.includes('--handmade'));
assert(asset.textures.length>0);
delete asset.images;delete asset.textures;delete asset.samplers;
for(const material of asset.materials){
 for(const k of Object.keys(material))if(/Texture$/.test(k))delete material[k];
 for(const k of Object.keys(material.pbrMetallicRoughness??{}))if(/Texture$/.test(k))delete material.pbrMetallicRoughness[k];
 delete material.extensions;
}
const body=Buffer.from(JSON.stringify(asset));
const length=(body.length+3)&~3;
const output=Buffer.alloc(20+length+bin.length,32);
raw.copy(output,0,0,20);output.writeUInt32LE(output.length,8);output.writeUInt32LE(length,12);
body.copy(output,20);bin.copy(output,20+length);
const scene=await new GLTFLoader().parseAsync(output.buffer.slice(output.byteOffset,output.byteOffset+output.byteLength),'');
const a=scene.scene;
// Exercise the same startup validation as the page with the actual GLB.
// The new cover has only a wind target; the standard edition also has run.
const actuators=[];
a.traverse(o=>{if(o.userData.control)actuators.push(o);});
const externalPlaybackControl=!process.argv.includes('--handmade');
validateActuators(actuators,{externalPlaybackControl});
const withoutRun=actuators.filter(o=>o.userData.control!=='run');
assert.doesNotThrow(()=>validateActuators(withoutRun));
assert.throws(()=>validateActuators(withoutRun,{externalPlaybackControl:true}),/Missing run actuator/);
assert.throws(()=>validateActuators(actuators.filter(o=>o.userData.control!=='wind'),{externalPlaybackControl}),/Missing wind actuator/);
console.log('PASS: edition-specific startup controls; missing winding control remains invalid');
const mx=new T.AnimationMixer(a), clip=scene.animations[0], ac=mx.clipAction(clip);
ac.play();ac.paused=true;
const drum=a.getObjectByName('DrumPivot'),rock=a.getObjectByName('WinderPivot');
const stop=a.getObjectByName('Playback_slide_-_mechanical_stop');
let winding,barrel; a.traverse(o=>{if(o.userData.metric==='winding')winding=o;if(o.userData.metric==='barrel')barrel=o;});
assert(winding&&barrel);
for(const n of ['Drive_rotor_-_keyed_sleeve','Drive_rotor_-_winding_arbor',...Array.from({length:4},(_,i)=>'Governor_compound_rotor_'+(i+1))])assert(a.getObjectByName(n),n);
function advance(f){ac.time=(f-1)/109*clip.duration;mx.update(0);a.updateMatrixWorld(true);}
function deg(o){return 2*Math.atan2(o.quaternion.x,o.quaternion.w)*180/Math.PI;}
advance(1);assert(Math.abs(deg(rock))<.04);
advance(34);assert(Math.abs(deg(winding)+27.91)<.2); assert(Math.abs(deg(barrel))<.05);assert(Math.abs(deg(rock)-8)<.04);assert(Math.abs(deg(drum))<.04);
advance(65);assert(Math.abs(deg(rock))<.04);assert(Math.abs(deg(drum))<.04);
if(stop){const prior=stop.position.x;advance(70);assert(Math.abs((stop.position.x-prior)-.0024)<.0001);}
advance(110);assert(Math.abs(deg(barrel)+15)<.2);assert(Math.abs(deg(drum)-27)<.05);
let count=0;
for(let f=71;f<=110;f++){
 advance(f);a.traverse(o=>{if(o.morphTargetInfluences?.[0]>.08)count++;});
}
assert(count>25);
// Check that the same view the owner lands on can select the pad and stop tab.
advance(1);
const camera=new T.OrthographicCamera(-.052,.052,.032,-.032,.002,3);
const pt=new T.Vector3(.055,.039,.008);
camera.position.copy(pt).add(new T.Vector3(...(process.argv.includes('--handmade')?[-.033,.165,.084]:[-.047,.091,.109])));camera.lookAt(pt);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
const caster=new T.Raycaster();
const hitCounts={wind:0,run:0};
for(let h=0;h<=30;h++)for(let w=0;w<=35;w++){
 caster.setFromCamera(new T.Vector2(w/35*2-1,h/30*2-1),camera);
 const hits=caster.intersectObjects(a.children,true);
 let o=hits[0]?.object;
 while(o&&!o.userData.control)o=o.parent;
 if(o)hitCounts[o.userData.control]++;
}
assert(hitCounts.wind>15,JSON.stringify(hitCounts));
if(process.argv.includes('--handmade')){
 let stopHit=0;
 for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
  caster.set(new T.Vector3(.0616+i*.00020,.095,.037+j*.00014),new T.Vector3(0,-1,0));
  let o=caster.intersectObjects(a.children,true)[0]?.object;
  while(o&&!o.userData.control)o=o.parent;
  if(o?.userData.control==='run')stopHit++;
 }
 assert.equal(stopHit,0,'the integrated cover has no outside stop control');
}else assert(hitCounts.run>0,JSON.stringify(hitCounts));
console.log('PASS: stock animation, single press and release, separate playback, tine motion, first-view ray targets',hitCounts);

// Same GLB must contain repaired shell, hinge hardware, and rebuilt winding.
const productPart=(re)=>{let result;a.traverse(o=>{if(re.test(o.name))result=o;});return result;};
const required={
 shell:/Graphite_capsule_moulded_shell/,
 fascia:/Flush_laser-engraved_maple_fascia/,
 grille:/Front_inner.wall_perforated_grille/,
 hinge:/Concealed_short_hinge_arm/,
 hingeSeat:/Recessed_hinge_seat/,
 rocker:/Graphite_winding_rocker/,
 rack:/18-tooth_linear_winding_rack/,
 ratchet:/Anti-reverse_ratchet/,
 drum:/^DrumAssembly$/,
 comb:/^CombTooth_18$/,
 lid:/^LidPivot$/
};
for(const [name,pattern] of Object.entries(required))assert(productPart(pattern),name);
assert(!productPart(/projection|optical.*dock|Hologram|dock_foot/i),'no holographic dock');
if(process.argv.includes('--handmade')){
 const rail=productPart(/^Steel_comb_root_and_clamping_rail$/);
 const shell=productPart(/^Graphite_capsule_moulded_shell$/);
 assert(rail&&shell);
 assert(!productPart(/^Solid_comb_support$/)&&!productPart(/^Movement_floor_insert$/),'neither standalone plastic piece remains');
 a.updateMatrixWorld(true);
 // Pack the complete load path: rotating shafts remain with their gears,
 // and the stationary supports never join either animation rotor.
 const silverShaft=productPart(/^Governor_compound_spindle_4_-_continuous_to_parking_disk$/);
 const silverDisk=productPart(/^Governor_parking_disk_with_twelve_notches$/);
 const silverBush=productPart(/^Governor_parking_spindle_flanged_bronze_bushing$/);
 const silverMount=productPart(/^Governor_parking_spindle_outboard_bracket$/);
 const goldSleeve=productPart(/^Barrel_output_sleeve$/);
 const goldBush=productPart(/^Winding_arbor_bridge.*B36_stationary_flanged_bushing$/);
 const goldRing=productPart(/^Output_sleeve.*B36_external_retaining_circlip$/);
 assert(silverShaft&&silverDisk&&silverBush&&silverMount&&goldSleeve&&goldBush&&goldRing,'bearing hardware ships in the handmade GLB');
 assert.equal(silverShaft.parent,silverDisk.parent,'parking disk and shaft remain on the same rotor');
 assert.notEqual(silverBush.parent,silverShaft.parent,'stationary bushing');
 assert.equal(goldSleeve.parent,goldRing.parent,'circlip goes with the rotating barrel');
 assert.notEqual(goldSleeve.parent,goldBush.parent,'stationary drive-barrel bushing');
 const box=o=>new T.Box3().setFromObject(o,true);
 const through=(shaft,bearing)=>box(shaft).min.x<box(bearing).min.x&&box(shaft).max.x>box(bearing).max.x;
 assert(through(silverShaft,silverBush)&&through(silverShaft,silverDisk)&&through(goldSleeve,goldBush),'both shafts pass through their intended seats');
 console.log('PASS: exported supports, through-shafts, and rotating/stationary separation');
 // The shipped floor triangles must stay coplanar and receive exact planar normals.
 let floorArea=0;
 shell.traverse(mesh=>{
  if(!mesh.isMesh)return;
  const g=mesh.geometry, p=g.attributes.position, n=g.attributes.normal;
  const ix=g.index;
  const nm=new T.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const vs=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
  const outward=new T.Vector3(0,1,0),normal=new T.Vector3(),pv=new T.Vector3(),qw=new T.Vector3(),cx=new T.Vector3();
  for(let i=0;i<(ix?.count??p.count);i+=3){
   const ids=vs.map((v,k)=>{const o=ix?ix.getX(i+k):i+k;v.fromBufferAttribute(p,o).applyMatrix4(mesh.matrixWorld);return o;});
   if(!vs.every(v=>Math.abs(v.y-.0131)<.000003))continue;
   pv.subVectors(vs[1],vs[0]);qw.subVectors(vs[2],vs[0]);cx.crossVectors(pv,qw);
   if(cx.y<1e-12)continue;
   if(cx.y/cx.length()<.99998)continue; // exclude the intentional shallow transition into the grille seat
   floorArea+=cx.length()/2;
   for(const o of ids)assert(normal.fromBufferAttribute(n,o).applyNormalMatrix(nm).dot(outward)>.99998,'floor normals may not inherit rib wall slopes');
  }
 });
 assert(floorArea>.010,'most of the interior floor is a flat datum');

 a.updateMatrixWorld(true);
 const deck=new T.Raycaster(new T.Vector3(-.110,.060,.037),new T.Vector3(0,-1,0));
 assert(Math.abs(deck.intersectObject(shell,true)[0]?.point.y-.036118)<.00012,'original seating rim remains under the closed lid at the repaired corner');
 const cr=new T.Raycaster(new T.Vector3(-.055,.022,.025),new T.Vector3(0,-1,0));
 assert(Math.abs(cr.intersectObject(shell,true)[0]?.point.y-.0109)<.00010,'comb boss has a blind pilot');
 cr.ray.origin.set(-.05340,.022,.025);
 assert(Math.abs(cr.intersectObject(shell,true)[0]?.point.y-.0202)<.00010,'comb rail seats at the original datum');
 assert(productPart(/^Comb_rail_retaining_screw_1$/)&&productPart(/^Comb_rail_retaining_screw_2$/));
 assert(!productPart(/^Comb_rail_screw_slot/),'slots are cut into the screw heads rather than floating surfaces');
}
const {explosionOffset}=await import('../src/exploded.js');
for(const [re,axis] of [[required.fascia,2],[/Deck_slope/,1],[required.hingeSeat,0],[/Rack_slider/,0],[/Drive_rotor_-_spring_barrel/,0],[/Governor_compound_rotor_1/,2],[/Soft_shell_foot/,1]]){
 const part=productPart(re);assert(part?.parent===a,part?.name);
 assert(Math.abs(explosionOffset(part.name)[axis])>.02,part.name);
}
const {builtIn,plucks,readLibrary,saveDrum}=await import('../src/drum-library.js');
const {contactProfiles,setPins,scoreFlex}=await import('../src/score-geometry.js');
const {readScore,compile}=await import('../src/core.js');
const e2=await readScore(new File([fs.readFileSync(new URL('../public/assets/sample.mid',import.meta.url))], 'sample.mid'),'midi',()=>{});
const custom={id:'custom',name:'匯入測試',turn:24,events:compile(e2.notes).events};
assert(custom.events.length>0);
const mock=new Map();const storage={getItem:k=>mock.get(k),setItem:(k,v)=>mock.set(k,v)};
saveDrum(custom,storage);assert.equal(readLibrary(storage)[0].name,custom.name);
const first=plucks(builtIn[0],378),second=plucks(builtIn[1],378);
assert.notDeepEqual(first,second);
assert(first.some(e=>e.angle>=360));
assert.equal(setPins(drum,builtIn[0]).count,builtIn[0].events.length);
assert.equal(setPins(drum,custom).count,custom.events.length);
assert.equal(drum.children.filter(o=>o.name==='InstalledScorePins').length,1);
const profiles=contactProfiles(contacts), flex=new Float64Array(18);
assert(profiles.every(p=>Math.max(...p)>.1));
const note=first.find(e=>e.angle>10);
scoreFlex(profiles,contacts.step,first,note.angle-1,flex);
assert(flex[note.lane-1]>.05);
scoreFlex(profiles,contacts.step,[note],note.angle+.2,flex);
assert.equal(flex[note.lane-1],0);
const tuned=machine({period:()=>24});
tuned.down(0,false);tuned.tick(1100);assert(tuned.play(1100));
assert.equal(tuned.tick(1480+900).angle,13.5);
assert.equal(tuned.tick(3280).angle,27);
const home=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
for(const id of ['auto','push','song','install','explode','reset'])assert(home.includes('id="'+id+'"'));
assert(home.includes('data-view="explode"')&&home.includes('./editor.html'));
console.log('PASS: same-model shell + hinge + movement, explosion groups, MIDI handoff, score pins / comb phase, route and playback period');
assert(!productPart(/Front_grille_bridge/),'no vertical grille obstructions');
assert(!productPart(/Front_grille_edge_seat|Lower_shell_joint/));
for(const label of ['Front','Rear']){
 assert(productPart(new RegExp(label+'_inner.wall_perforated_grille')));
 assert.equal(a.children.filter(o=>o.name.startsWith(label+'_grille_formed_stake_head')).length,6);
 assert.equal(a.children.filter(o=>o.name.startsWith(label+'_grille_retained_stake_stem')).length,6);
}
assert.equal(a.children.filter(o=>o.name.startsWith('Soft_shell_foot')).length,4);
for(const [prefix,num] of [[/^Rack_guide_fixed_post/,4],[/^Rocker_pivot_bearing_stanchion/,2],[/^Stop_slider_saddle_stanchion/,1]]){
 const group=a.children.filter(o=>prefix.test(o.name));
 assert.equal(group.length,num);
 for(const o of group){
  const b=new T.Box3().setFromObject(o);
  assert(Math.abs(b.min.y-.01783)<.0001,o.name+' anchored to tray level');
 }
}
const bodySource=fs.readFileSync(new URL('../src/mechanism.js',import.meta.url),'utf8');
assert(/phase==='unlock'[^]*?setLid\(false\)[^]*?aim\('body'\)/.test(bodySource));
assert(!bodySource.includes("aim('comb')"),'playback never switches to a comb macro automatically');
const webCss=fs.readFileSync(new URL('../src/mechanism.css',import.meta.url),'utf8');
assert(webCss.includes('100svh - 133px')&&webCss.includes('3vw,68px'));
console.log('PASS: sealed-play presentation, desktop viewport, fixed-support accessory meshes and open grille');
assert(!productPart(/^Lid_release_tab$/));
const liftLip=productPart(/^Integrated_low_lid_lift_lip$/);
assert(liftLip?.parent===productPart(/^LidPivot$/),'lift lip is integrated into the moving lid');
assert.equal(a.children.filter(o=>/^Stop_slider_guide_lip/.test(o.name)).length,2);
advance(1);a.updateMatrixWorld(true);
const externalTab=productPart(/^Internal_manual_play-stop_tab$/);
const handmade=process.argv.includes('--handmade');
assert.equal(Boolean(externalTab),!handmade);
for(const part of [productPart(/^Stop_slider_fixed_saddle$/),...(externalTab?[externalTab]:[])]){
 assert(part);
 part.traverse(o=>{
  if(!o.isMesh)return;
  const v=new T.Vector3(), ps=o.geometry.attributes.position;
  for(let i=0;i<ps.count;i++){
   v.fromBufferAttribute(ps,i).applyMatrix4(o.matrixWorld);
   assert(v.y<.0467-.286*v.z-.00035,part.name+' is recessed');
  }
 });
}
const exterior=productPart(/^Graphite_capsule_moulded_shell$/);
assert(exterior?.geometry.getAttribute('normal').count>1000);
if(process.argv.includes('--handmade')){
 const cap=productPart(/^Post-installed_winder_surround_and_bridge$/);
 assert(cap);
 a.updateMatrixWorld(true);
 const capRay=new T.Raycaster(new T.Vector3(.062,.065,.0377),new T.Vector3(0,-1,0));
 assert(capRay.intersectObject(cap,true).length>0,'solid at the former stop slot');
 const nearFace=productPart(/^Front_inner-wall_perforated_grille$/);
 assert(Math.abs(new T.Box3().setFromObject(nearFace).max.z-.05381)<.00012,'grille center front is at the half-depth seat');
 let peak=-Infinity;
 const q=new T.Vector3();
 cap.traverse(o=>{
  if(!o.isMesh)return;
  const pts=o.geometry.attributes.position;
  for(let i=0;i<pts.count;i++){
   q.fromBufferAttribute(pts,i).applyMatrix4(o.matrixWorld);
   peak=Math.max(peak,q.y+.286*q.z-.0467);
  }
 });
 assert(Math.abs(peak)<.000035, 'flush cap must meet the original sloped deck');
 const c3=productPart(/^Governor_compound_rotor_3$/).getWorldPosition(new T.Vector3());
 const c4=productPart(/^Governor_compound_rotor_4$/).getWorldPosition(new T.Vector3());
 assert(Math.abs(Math.hypot(c3.y-c4.y,c3.z-c4.z)-.0084)<1e-6);

 assert.equal(a.children.filter(o=>o.name.startsWith('Flush_trim_keeper')).length,2);
 assert.equal(a.children.filter(o=>o.name.startsWith('Trim_keeper_shank')).length,2);
}
console.log('PASS: integrated lift lip and internal stop guide; no external stop tab in current model');
