import * as T from 'three';

const V=()=>new T.Vector3();
function visible(o){
 for(let cur=o;cur;cur=cur.parent)if(!cur.visible)return false;
 return true;
}
function partOf(mesh){
 // Pin geometry is instanced and stays on the interchangeable cylinder.
 if(mesh.isInstancedMesh){
  for(let p=mesh;p;p=p.parent)if(p.name==='DrumPivot')return p;
 }
 // A tagged GLB object can contain multiple primitives (different materials).
 // Move that authored part together rather than tearing its primitives apart.
 for(let p=mesh;p;p=p.parent){
  if(p.userData.review_visibility||p.userData.control||p.userData.comb)return p;
  if(p.type==='Scene')break;
 }
 return mesh;
}
function label(o){
 const n=o.name;
 for(const [pat,title] of [
  [/surround|trim_keeper/i,'壓板框蓋／固定件'],[/capsule_moulded/i,'盒殼'],[/fa[cs]sia/i,'木飾板'],
  [/LidGlass|capsule_lid/i,'上蓋'],[/winder|winding_rocker/i,'上弦壓板'],[/grille/i,'出音網／固定柱'],
  [/CombTooth/i,'音梳齒'],[/Drum|score_cylinder/i,'滾筒'],[/wheel|pinion|ratchet|gear/i,'傳動齒輪'],
  [/screw|shank/i,'固定螺絲'],[/foot/i,'防滑腳墊'],[/bearing|journal/i,'軸承座']
 ])if(pat.test(n))return title;
 return '零件';
}
export function displayTranslations(){
 const edits=new Map(),applied=new Map();
 const inv=new T.Matrix4(),linear=new T.Matrix3();
 return {
  get:o=>edits.get(o)?.clone()??V(),
  set:(o,v)=>{if(v.lengthSq()<1e-14)edits.delete(o);else edits.set(o,v.clone());},
  get count(){return edits.size;},
  clear(){edits.clear();},
  undo(){
   for(const [o,v] of applied)o.position.sub(v);
   applied.clear();
  },
  apply(){
   for(const [o,d] of edits){
    const next=d.clone();
    if(o.parent){
     o.parent.updateWorldMatrix(true,false);
     inv.copy(o.parent.matrixWorld).invert();
     next.applyMatrix3(linear.setFromMatrix4(inv));
    }
    o.position.add(next);applied.set(o,next);
   }
  }
 };
}
export function createPartDrag({canvas,world,model,camera,controls,isExploded,onSelect}){
 const trans=displayTranslations(),ray=new T.Raycaster(),ndc=new T.Vector2(),point=V(),normal=V();
 const outline=new T.BoxHelper(new T.Object3D(),0xd7ee86);
 outline.material.depthTest=false;outline.material.transparent=true;outline.material.opacity=.78;
 outline.renderOrder=8;outline.visible=false;world.add(outline);
 let gesture=null,selected=null,hover=null;
 function cast(e){
  const r=canvas.getBoundingClientRect();
  ndc.set((e.clientX-r.left)/Math.max(1,r.width)*2-1,1-(e.clientY-r.top)/Math.max(1,r.height)*2);
  ray.setFromCamera(ndc,camera);
 }
 function pick(e){
  cast(e);
  const q=ray.intersectObject(model,true).find(h=>h.object.isMesh&&visible(h.object));
  return q?{part:partOf(q.object),point:q.point.clone()}:null;
 }
 function announce(){onSelect?.(selected?label(selected):null,trans.count);}
 function release(){
  if(!gesture)return;
  const {id}=gesture;gesture=null;controls.enabled=true;
  if(canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
  if(isExploded())canvas.style.cursor=hover?'grab':'';
 }
 canvas.addEventListener('pointerdown',e=>{
  if(!isExploded()||e.button!==0||gesture)return;
  const hit=pick(e);
  if(!hit){selected=null;announce();return;}
  selected=hit.part;hover=hit.part;
  camera.getWorldDirection(normal);
  const plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,hit.point);
  const rect=canvas.getBoundingClientRect();
  const unit=(camera.top-camera.bottom)/(Math.max(1,rect.height)*camera.zoom);
  gesture={id:e.pointerId,part:hit.part,normal:normal.clone(),plane,anchor:hit.point,
           base:trans.get(hit.part),startY:e.clientY,depth:e.shiftKey,unit};
  controls.enabled=false;canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor='grabbing';announce();
  e.preventDefault();e.stopImmediatePropagation();
 },true);
 canvas.addEventListener('pointermove',e=>{
  if(!isExploded())return;
  if(!gesture){
   if(e.pointerType==='mouse'){hover=pick(e)?.part??null;canvas.style.cursor=hover?'grab':'';}
   return;
  }
  if(gesture.id!==e.pointerId)return;
  if(gesture.depth){
   point.copy(gesture.normal).multiplyScalar((e.clientY-gesture.startY)*gesture.unit);
  }else{
   cast(e);if(!ray.ray.intersectPlane(gesture.plane,point))return;
   point.sub(gesture.anchor);
  }
  trans.set(gesture.part,point.add(gesture.base));announce();
  e.preventDefault();e.stopImmediatePropagation();
 },true);
 for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>{
  if(e.pointerId!==gesture?.id)return;
  release();e.stopImmediatePropagation();
 },true);
 return {
  undo:()=>trans.undo(),
  render:(active)=>{
   if(active){
    trans.apply();
    if(selected&&visible(selected)){
     selected.updateWorldMatrix(true,true);outline.setFromObject(selected);outline.visible=true;
    }else outline.visible=false;
   }else outline.visible=false;
  },
  changeView(){release();hover=null;canvas.style.cursor='';},
  clear(){release();trans.clear();selected=null;hover=null;outline.visible=false;announce();},
  stop:release
 };
}
