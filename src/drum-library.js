import {compile, defaults, profile, samples} from './core.js';
export const DRUM_KEY='capsule-music-workshop.drums';
export const DRUM_HANDOFF='capsule-music-workshop.install';
export const builtIn=samples.map(s=>({...s,turn:defaults.turn,events:compile(s.notes).events}));
const mod=x=>((x%360)+360)%360;
export function readLibrary(storage){
 try{
  const rows=JSON.parse(storage.getItem(DRUM_KEY)??'[]');
  if(!Array.isArray(rows))return [];
  return rows.filter(d=>d&&typeof d.id==='string'&&typeof d.name==='string'&&
   Number.isFinite(d.turn)&&d.turn>=4&&d.turn<=240&&Array.isArray(d.events)&&d.events.length&&
   d.events.every(e=>e&&Number.isFinite(e.time)&&e.time>=0&&e.time<d.turn&&profile.teeth[e.tooth]?.midi===e.midi))
   .map(d=>({...d,events:d.events.map(e=>{
    const phase=e.time/d.turn*360;
    return {...e,phase,xMm:profile.teeth[e.tooth].xMm,pinDeg:mod(profile.releaseDeg-phase)};
   }).sort((a,b)=>a.time-b.time)}));
 }catch{return [];}
}
export function saveDrum(d,storage=localStorage){
 storage.setItem(DRUM_KEY,JSON.stringify([...readLibrary(storage).filter(x=>x.id!==d.id),d]));
}
export function plucks(drum,maxAngle){
 if(!drum)return [];
 const notes=[];
 for(let turn=0;turn*360<=maxAngle;turn++)for(const e of drum.events){
  const angle=e.phase+turn*360;
  if(angle<=maxAngle)notes.push({angle,lane:e.tooth+1});
 }
 return notes.sort((a,b)=>a.angle-b.angle||a.lane-b.lane);
}
