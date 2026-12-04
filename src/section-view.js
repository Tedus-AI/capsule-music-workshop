import * as T from 'three';

const dimensions={x:{low:-.124,high:.105,title:'左右'},y:{low:.008,high:.061,title:'上下'},z:{low:-.045,high:.059,title:'前後'}};
const unit={x:new T.Vector3(1,0,0),y:new T.Vector3(0,1,0),z:new T.Vector3(0,0,1)};
const bound=(x,min,max)=>Math.min(max,Math.max(min,x));


export function sectionState(){
 let axis='z',side=1,t=.5;
 return {
  get axis(){return axis;},get side(){return side;},get t(){return t;},get title(){return dimensions[axis].title;},
  setAxis(value){if(!Object.hasOwn(dimensions,value))return false;axis=value;t=.5;side=1;return true;},
  setPosition(value){if(Number.isFinite(value))t=bound(value,0,1);},flip(){side*=-1;},
  get low(){return dimensions[axis].low;},get high(){return dimensions[axis].high;},
  get position(){const {low,high}=dimensions[axis];return T.MathUtils.lerp(low,high,t);},
  get offsetMM(){return (this.position-this.low)*1000;},
  makePlane(plane){
   // Positive signed distance is kept by Three's clipping shader.
   plane.normal.copy(unit[axis]).multiplyScalar(-side);
   plane.constant=side*this.position;
   return plane;
  },
  getEye(){
   if(axis==='x')return [side*.18,.105,.115];
   if(axis==='y')return [.065,side*.205,.112];
   return [.11,.105,side*.21];
  }
 };
}
function visibleUp(node,root){
 for(let o=node;o;o=o.parent){if(!o.visible)return false;if(o===root)return true;}
 return false;
}
export function createSectionView({world,model,renderer,camera,controls,stage,fields,onAim,initialCut}){
 const state=sectionState(),plane=new T.Plane(), group=new T.Group();
 if(initialCut!=null&&initialCut!==''&&Number.isFinite(Number(initialCut)))state.setPosition(Number(initialCut)/100);
 group.name='Section visualization';world.add(group);
 const planeSize=.6,parallel=new T.Vector3(),center=new T.Vector3(.5*(-.124+.105),.0345,.007);
 const pos=new T.Vector3(), project=new T.Vector3(), v=new T.Vector3(), w=new T.Vector3();
 const normal=new T.Vector3(0,0,1);const caches=new Map(),materials=new Map();
 const stencilBase={
  clippingPlanes:[plane],colorWrite:false,depthWrite:false,depthTest:false,
  stencilWrite:true,stencilFunc:T.AlwaysStencilFunc
 };
 const mask=(side,op)=>new T.MeshBasicMaterial({...stencilBase,side,stencilFail:op,stencilZFail:op,stencilZPass:op});
 const back=mask(T.BackSide,T.IncrementWrapStencilOp);
 const front=mask(T.FrontSide,T.DecrementWrapStencilOp);
 const capMat=new T.MeshBasicMaterial({color:0xf0ba72,side:T.DoubleSide,stencilWrite:true,stencilWriteMask:0,
  stencilRef:0,stencilFunc:T.NotEqualStencilFunc,toneMapped:false});
 capMat.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 vCutUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvCutUV=uv;');
  shader.fragmentShader='varying vec2 vCutUV;\n'+shader.fragmentShader.replace('#include <color_fragment>',
   '#include <color_fragment>\nfloat h = abs(fract((vCutUV.x+vCutUV.y)*235.0)-0.5); diffuseColor.rgb *= mix(0.72,1.0,smoothstep(0.08,0.18,h));');
 };
 const cap=new T.Mesh(new T.PlaneGeometry(planeSize,planeSize),capMat);
 cap.renderOrder=502;cap.frustumCulled=false;group.add(cap);
 const guideMat=new T.LineDashedMaterial({color:0x94e6ea,transparent:true,opacity:.80,depthTest:false,depthWrite:false,dashSize:.0035,gapSize:.0018});
 const guide=new T.LineLoop(new T.BufferGeometry(),guideMat);
 guide.geometry.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(12),3));
 guide.frustumCulled=false;guide.renderOrder=520;group.add(guide);
 let active=false,drag=null,handle=fields.handle;
 renderer.localClippingEnabled=true;
 function describe(){
  fields.range.value=String(Math.round(state.t*1000));
  fields.range.setAttribute('aria-valuetext',state.offsetMM.toFixed(1)+' 毫米');
  fields.value.value=state.offsetMM.toFixed(1)+' mm';
  for(const button of fields.axes)button.setAttribute('aria-pressed',String(button.dataset.cutAxis===state.axis));
 }
 function refresh(){
  state.makePlane(plane);
  pos.copy(center).setComponent({x:0,y:1,z:2}[state.axis],state.position);
  cap.position.copy(pos).addScaledVector(plane.normal,-.000045); // show face just ahead of retained wall
  cap.quaternion.setFromUnitVectors(normal,plane.normal);
  const points=guide.geometry.attributes.position;
  const bounds=Object.entries(dimensions).filter(([k])=>k!==state.axis);
  for(let i=0;i<4;i++){
   const q=pos.clone();
   q[bounds[0][0]]=(i===1||i===2?bounds[0][1].high+.009:bounds[0][1].low-.009);
   q[bounds[1][0]]=i>=2?bounds[1][1].high+.009:bounds[1][1].low-.009;
   points.setXYZ(i,q.x,q.y,q.z);
  }
  points.needsUpdate=true;guide.computeLineDistances();describe();
 }
 function restoreMaterial(){
  for(const [m,list] of materials){m.clippingPlanes=list;}
  materials.clear();
 }
 function enable(value){
  if(active===value)return;
  if(!value){finish();restoreMaterial();}
  active=value;group.visible=value;handle.hidden=!value;fields.panel.hidden=!value;
  if(value)refresh();
 }
 function update(){
  if(!active)return;
  model.updateMatrixWorld(true);
  for(const item of caches.values())item.seen=false;
  model.traverse(o=>{
   if(!o.isMesh||!o.geometry?.attributes?.position||!visibleUp(o,model))return;
   const ms=Array.isArray(o.material)?o.material:[o.material];
   for(const m of ms){
    if(m&&!materials.has(m)){materials.set(m,m.clippingPlanes);m.clippingPlanes=[...(m.clippingPlanes??[]),plane];}
   }
   // Smoked glass is clipped, but does not mask the opaque parts' section faces.
   if(ms.every(m=>m?.transparent))return;
   let item=caches.get(o);
   if(!item){
    const pair=[back,front].map((m,i)=>{
     const shell=new T.Mesh(o.geometry,m);shell.matrixAutoUpdate=false;shell.frustumCulled=false;shell.renderOrder=500+i;
     group.add(shell);return shell;
    });
    item={pair,seen:true};caches.set(o,item);
   }
   item.seen=true;
   for(const shell of item.pair){
    shell.visible=true;shell.matrix.copy(o.matrixWorld);shell.matrixWorldNeedsUpdate=true;
    if(o.morphTargetInfluences)shell.morphTargetInfluences=o.morphTargetInfluences;
   }
  });
  for(const [o,item] of caches){if(!item.seen){
   for(const shell of item.pair)shell.visible=false;
   if(!o.parent){for(const shell of item.pair)group.remove(shell);caches.delete(o);}
  }}
  const points=guide.geometry.attributes.position, width=stage.clientWidth,height=stage.clientHeight;
  // Snap the grip to the highest visible projected corner of the blue guide,
  // away from the cut face so the pointer never hides the detail being reviewed.
  let x=width*.5,y=height*.5,best=Infinity;
  for(let i=0;i<4;i++){
   project.fromBufferAttribute(points,i).project(camera);
   const xx=(project.x+1)*width/2,yy=(1-project.y)*height/2;
   const weight=yy+xx*.13+Math.max(0,54-yy,yy-height+85)*2;
   if(weight<best){best=weight;x=xx;y=yy;}
  }
  handle.style.left=bound(x,30,width-30)+'px';
  handle.style.top=bound(y,68,height-76)+'px';
 }
 function finish(event){
  if(!drag||(event&&event.pointerId!==drag.id))return;
  const last=drag;drag=null;controls.enabled=last.controls;handle.classList.remove('dragging');
  if(event&&handle.hasPointerCapture(event.pointerId))handle.releasePointerCapture(event.pointerId);
 }
 handle.addEventListener('pointerdown',e=>{
  if(!active||drag||e.button!==0)return;
  const delta=state.high-state.low;
  parallel.copy(unit[state.axis]).multiplyScalar(delta);
  v.copy(pos).project(camera);w.copy(pos).add(parallel).project(camera);
  let dx=(w.x-v.x)*stage.clientWidth/2,dy=(v.y-w.y)*stage.clientHeight/2;
  if(dx*dx+dy*dy<32*32){dx=0;dy=-Math.max(110,stage.clientHeight*.60);}
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx,dy,initial:state.t,controls:controls.enabled};
  controls.enabled=false;handle.setPointerCapture(e.pointerId);handle.classList.add('dragging');
  e.preventDefault();
 });
 handle.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const {x,y,dx,dy,initial}=drag;
  state.setPosition(initial+((e.clientX-x)*dx+(e.clientY-y)*dy)/(dx*dx+dy*dy));refresh();
 });
 for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,finish);
 handle.addEventListener('keydown',e=>{
  const delta={ArrowLeft:-.01,ArrowDown:-.01,ArrowRight:.01,ArrowUp:.01,Home:-1,End:1}[e.key];
  if(delta===undefined)return;e.preventDefault();state.setPosition(state.t+delta);refresh();
 });
 for(const b of fields.axes)b.onclick=()=>{state.setAxis(b.dataset.cutAxis);refresh();onAim();};
 fields.flip.onclick=()=>{state.flip();refresh();onAim();};
 fields.reset.onclick=()=>{state.setPosition(.5);refresh();};
 fields.range.oninput=()=>{state.setPosition(Number(fields.range.value)/1000);refresh();};
 group.visible=false;describe();
 return {enable,update,finish,eye:()=>state.getEye(),keep:p=>!active||plane.distanceToPoint(p)>=-.00001};
}
