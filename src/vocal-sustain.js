import {vocalContour} from './vocal-pitch.js';
import {vocalLevel} from './vocal-onset.js';

// A rejected new pluck is not always a rest. Use a continuously voiced
// bridge to recover the envelope length, without adding a pin or moving
// either neighboring attack. Refuse weak/broken bridges and intervening notes.
export function retainConnectedVocalTails(notes,tails,pcm,rate,period=pcm.length/rate){
  if(!tails.length)return {notes,extended:0};
  const contour=vocalContour(pcm,rate,55),extensions=new Map();
  const sample=(start,end)=>Array.from({length:Math.max(0,Math.floor((end-start)/.005)+1)},(_,i)=>{
    const t=start+i*.005;
    return {t,f:contour(t),level:vocalLevel(pcm,rate,t)};
  });
  const pitched=x=>x.f.midi!==null&&x.f.confidence>=.74;
  const pitchClassGap=(p,q)=>Math.abs((p-q+126)%12-6);
  for(const t of tails){
    const index=notes.findIndex(n=>n.id===t.owner);
    if(index<0)continue;
    const owner=notes[index],next=notes[index+1],oldEnd=owner.time+owner.duration;
    // Continuous phonation does not imply that one comb pitch should
    // continue sounding. A stable destination beyond a small bend must
    // not prolong the old tooth, even when it merits no new pluck.
    if(pitchClassGap(t.midi,owner.midi)>1.45)continue;
    if(t.time<owner.time+.080||t.time-oldEnd>.1||(next&&next.time<=t.time+.026))continue;
    const into=sample(t.time+.005,Math.min(t.time+t.duration,period));
    const localPeak=Math.max(0,...into.map(x=>x.level));
    if(localPeak<.003)continue;
    const path=sample(Math.max(owner.time+.030,Math.min(oldEnd-.012,t.time-.028)),t.time+.013);
    if(path.length<6||path.filter(pitched).length<Math.ceil(path.length*.66))continue;
    let quiet=0, broken=false;
    for(const x of path){
      quiet=x.level<localPeak*.31?quiet+1:0;
      if(quiet>=3){broken=true;break;}
    }
    if(broken)continue;
    const tailFrames=into.filter(x=>pitched(x)&&pitchClassGap(x.f.midi,t.midi)<.78&&x.level>=localPeak*.30);
    if(tailFrames.length<6)continue;
    const end=Math.min(period,next?.time??Infinity,t.time+t.duration,tailFrames.at(-1).t+.008);
    // Never expand a simple release if the pluck already spans it.
    if(end-oldEnd<.027)continue;
    extensions.set(owner.id,Math.max(extensions.get(owner.id)??0,end));
  }
  return {notes:notes.map(n=>extensions.has(n.id)?{...n,tailStart:n.tailStart??n.duration,duration:extensions.get(n.id)-n.time}:n),extended:extensions.size};
}
