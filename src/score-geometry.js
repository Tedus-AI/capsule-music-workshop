import * as T from 'three';
import {profile} from './core.js';
let geom,mat;
// Rebuild the four rings of the V1.C pin (and apply the documented +0.20 mm
// radial trial). The editor's angle is the release datum minus score phase.
function shape(){
 const xyz=[],indices=[];
 for(const [y,r] of [[.01488,.00054],[.0159,.00054],[.01641,.00041],[.01664,.00017]]){
  const rise=y+.00020*(y-.01488)/(.01664-.01488);
  for(let j=0;j<10;j++){
   const a=j*2*Math.PI/10;xyz.push(r*Math.cos(a),rise,-r*Math.sin(a));
  }
 }
 for(let row=0;row<3;row++)for(let i=0;i<10;i++){
  const a=row*10+i,b=row*10+(i+1)%10;
  indices.push(a,b,b+10,a,b+10,a+10);
 }
 for(let i=1;i<9;i++)indices.push(30,30+i,31+i);
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));g.setIndex(indices);g.computeVertexNormals();
 return g;
}
export function setPins(parent,score){
 const old=parent.getObjectByName('InstalledScorePins');
 if(old){old.removeFromParent();old.dispose();}
 if(!score?.events.length)return null;
 geom??=shape();mat??=new T.MeshStandardMaterial({color:0xc7a161,roughness:.35,metalness:.65});
 const pins=new T.InstancedMesh(geom,mat,score.events.length);
 pins.name='InstalledScorePins';
 const o=new T.Object3D();
 for(const [i,event] of score.events.entries()){
  o.position.x=profile.teeth[event.tooth].xMm/1000;
  o.rotation.x=(profile.releaseDeg-event.phase)*Math.PI/180;
  o.updateMatrix();pins.setMatrixAt(i,o.matrix);
 }
 pins.computeBoundingSphere();parent.add(pins);return pins;
}
// Transfer the sampled V1.C tooth response to each new pin's release angle.
export function contactProfiles(contact){
 return profile.teeth.map(({index})=>{
  const lane=index+1;
  const event=contact.events.find(e=>e[3]===lane&&e[0]>0&&e[1]<contact.states.length-1);
  if(!event)return [0];
  return Array.from({length:event[1]-event[0]+3},(_,i)=>contact.states[event[0]-1+i]?.[lane]??0).reverse();
 });
}
export function scoreFlex(profiles,step,events,angle,result){
 result.fill(0);
 for(const {lane,angle:release} of events){
  const p=profiles[lane-1],x=(release-angle)/step;
  if(x<0||x>=p.length-1)continue;
  const n=Math.floor(x),t=x-n;
  result[lane-1]=Math.max(result[lane-1],p[n]*(1-t)+p[n+1]*t);
 }
 return result;
}
