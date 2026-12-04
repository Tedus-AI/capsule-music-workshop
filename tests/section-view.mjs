import assert from 'node:assert/strict';
import * as T from 'three';
import {sectionState,createSectionView} from '../src/section-view.js';
const state=sectionState(),plane=new T.Plane();
for(const axis of ['x','y','z']){
 assert(state.setAxis(axis));
 const scan=new T.Vector3();scan[axis]=state.high;
 assert(state.makePlane(plane).distanceToPoint(scan)<0);
 state.flip();assert(state.makePlane(plane).distanceToPoint(scan)>0);
 scan[axis]=state.position;assert(Math.abs(plane.distanceToPoint(scan))<1e-10);
 state.setPosition(95);assert.equal(state.position,state.high);
 state.setPosition(-95);assert.equal(state.position,state.low);
 state.setPosition(NaN);assert.equal(state.position,state.low);
}
assert(!state.setAxis('radial'));
class Field{
 hidden=true; style={};value=''; attrs={}; events={};dataset={};
 classList={add(){},remove(){}};
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,v){this.events[k]=v;}
 setPointerCapture(id){this.id=id;}
 hasPointerCapture(id){return this.id===id;}
 releasePointerCapture(){this.id=undefined;}
}
const fields=Object.fromEntries(['panel','handle','range','value','flip','reset'].map(k=>[k,new Field()]));
fields.axes=['z','x','y'].map(k=>Object.assign(new Field(),{dataset:{cutAxis:k}}));
const camera=new T.OrthographicCamera(-.18,.18,.15,-.15,.001,3);
camera.position.set(.13,.15,.23);camera.lookAt(0,.025,.01);camera.updateProjectionMatrix();camera.updateMatrixWorld();
const world=new T.Scene(),model=new T.Group();
const steel=new T.MeshBasicMaterial(),glass=new T.MeshBasicMaterial({transparent:true});
const part=new T.Mesh(new T.BoxGeometry(.08,.02,.02),steel), lid=new T.Mesh(new T.BoxGeometry(.10,.004,.05),glass);
model.add(part,lid);world.add(model);
const original=[new T.Plane(new T.Vector3(0,1,0),0.03)];steel.clippingPlanes=original;
const renderer={},controls={enabled:true};let aimed=0;
const mode=createSectionView({world,model,renderer,camera,controls,stage:{clientWidth:900,clientHeight:560},fields,onAim:()=>aimed++});
assert(renderer.localClippingEnabled);assert(fields.panel.hidden);assert(mode.keep(new T.Vector3(.3,.3,.3)));
mode.enable(true);mode.update();assert(!fields.panel.hidden);assert(!fields.handle.hidden);
assert.equal(fields.value.value,'52.0 mm');assert.equal(steel.clippingPlanes.length,2);assert.equal(glass.clippingPlanes.length,1);
const layer=world.children[1],stencil=layer.children.filter(o=>o.renderOrder===500||o.renderOrder===501);
assert.equal(stencil.length,2);assert(stencil.every(o=>o.material.clippingPlanes.length===1));
assert(stencil.some(o=>o.material.stencilZPass===T.IncrementWrapStencilOp));
assert(stencil.some(o=>o.material.stencilZPass===T.DecrementWrapStencilOp));
assert.equal(layer.children.find(o=>o.renderOrder===502).material.stencilFunc,T.NotEqualStencilFunc);
assert(mode.keep(new T.Vector3(0,.02,-.02)));assert(!mode.keep(new T.Vector3(0,.02,.03)));
fields.axes[0].onclick();fields.flip.onclick();assert.equal(aimed,2);assert(mode.keep(new T.Vector3(0,.02,.03)));
fields.range.value='820';fields.range.oninput();assert.equal(fields.value.value,'85.3 mm');
fields.reset.onclick();assert.equal(fields.value.value,'52.0 mm');
const ev=(x,y)=>({clientX:x,clientY:y,button:0,pointerId:4,preventDefault(){}});
fields.handle.events.pointerdown(ev(270,200));assert(!controls.enabled);
fields.handle.events.pointermove(ev(344,290));assert.notEqual(fields.value.value,'52.0 mm');
fields.handle.events.pointerup(ev(344,290));assert(controls.enabled);
fields.handle.events.keydown({key:'Home',preventDefault(){}});assert.equal(fields.value.value,'0.0 mm');
part.position.x=.12;mode.update();assert(stencil.every(o=>Math.abs(o.matrix.elements[12]-.12)<1e-9));
part.visible=false;mode.update();assert(stencil.every(o=>!o.visible));
mode.enable(false);assert(steel.clippingPlanes===original);assert.equal(glass.clippingPlanes,null);assert(fields.handle.hidden);
console.log('PASS: all cut axes, clipping and stencil fill, slider/drag/key/flip/reset, visibility tracking and uncut restoration');
