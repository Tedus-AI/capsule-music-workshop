import assert from 'node:assert/strict';
import * as T from 'three';
import {displayTranslations,createPartDrag} from '../src/part-drag.js';
const root=new T.Group();
root.rotation.set(.5,-.9,.4);root.scale.set(2,.6,4);
const child=new T.Group();child.position.set(.5,.2,-.1);root.add(child);
const saved=child.position.clone();
const start=child.getWorldPosition(new T.Vector3());
const delta=new T.Vector3(.12,.07,-.09);
const t=displayTranslations();
t.set(child,delta);
for(let i=0;i<100;i++){
 t.apply();
 assert(child.getWorldPosition(new T.Vector3()).distanceTo(start.clone().add(delta))<1e-8);
 t.undo();
 assert(child.position.distanceTo(saved)<1e-8);
}
t.clear();t.apply();assert.equal(t.count,0);
assert(child.position.distanceTo(saved)<1e-8);

const callbacks=new Map(),capture=new Set();
const canvas={
 style:{},getBoundingClientRect:()=>({left:0,top:0,width:400,height:400}),
 addEventListener(k,f){callbacks.set(k,f);},
 setPointerCapture(id){capture.add(id);},hasPointerCapture:id=>capture.has(id),releasePointerCapture:id=>capture.delete(id)
};
const mesh=new T.Mesh(new T.BoxGeometry(.2,.2,.2),new T.MeshBasicMaterial());
mesh.name='Load_part';const model=new T.Group();model.add(mesh);
const world=new T.Scene();world.add(model);world.updateMatrixWorld(true);
const camera=new T.OrthographicCamera(-1,1,1,-1,.1,12);
camera.position.set(0,0,4);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
let active=true,msg=null,total=0;const controls={enabled:true};
const drag=createPartDrag({canvas,world,model,camera,controls,isExploded:()=>active,onSelect:(val,count)=>{msg=val;total=count;}});
const event=(x,y,more={})=>({pointerId:1,pointerType:'mouse',button:0,clientX:x,clientY:y,preventDefault(){},stopImmediatePropagation(){},...more});
callbacks.get('pointerdown')(event(47,50));assert(controls.enabled,'empty-space orbit not intercepted');
callbacks.get('pointerdown')(event(200,200));
assert(!controls.enabled);assert(capture.has(1));assert(msg);
callbacks.get('pointermove')(event(240,180));drag.render(true);world.updateMatrixWorld(true);
assert(Math.abs(mesh.position.x-.20)<1e-9&&Math.abs(mesh.position.y-.10)<1e-9);
assert.equal(total,1);
callbacks.get('pointerup')(event(240,180));assert(controls.enabled);
callbacks.get('pointerdown')(event(240,180,{shiftKey:true}));
callbacks.get('pointermove')(event(240,210,{shiftKey:true}));
drag.undo();drag.render(true);world.updateMatrixWorld(true);
assert(Math.abs(mesh.position.z+.15)<1e-9,'Shift moves along camera depth');
active=false;drag.changeView();drag.undo();drag.render(false);
assert(mesh.position.length()<1e-9,'non-explosion view has authored geometry');
active=true;drag.render(true);assert(mesh.position.length()>.20,'returning to explosion preserves moves');
drag.clear();drag.undo();drag.render(true);assert(mesh.position.length()<1e-9,'restore button returns authored parts');
mesh.visible=false;world.updateMatrixWorld(true);callbacks.get('pointerdown')(event(200,200));
assert(controls.enabled&&!capture.has(1),'hidden meshes are not selectable');
console.log('PASS: part picking, empty-space orbit, 2D/3D drag, nested transforms, assembled-view isolation and reset');
