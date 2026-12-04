import {vocalContour} from './vocal-pitch.js';
import {hasFreshVocalAttack,vocalLevel} from './vocal-onset.js';

const comparablePitch=(p,m)=>p+12*Math.round((m-p)/12);

// A return to the same note after a small sung turn is not a new pluck
// unless the phonation actually restarts. Restrict to close pairs and
// require level and pitch evidence through the connection.
export function mergeUnarticulatedRepeats(notes,pcm,rate){
  const contour=vocalContour(pcm,rate,55);
  const out=[],removed=[];
  const frames=(start,end)=>Array.from({length:Math.max(0,Math.floor((end-start)/.005)+1)},(_,i)=>{
    const t=start+i*.005,p=contour(t);
    return {t,e:vocalLevel(pcm,rate,t,.009),m:p.midi,confidence:p.confidence};
  });
  const pitchIs=(x,m)=>x.m!==null&&x.confidence>=.75&&Math.abs(comparablePitch(x.m,m)-m)<.68;
  for(let i=0;i<notes.length;i++){
    const a=notes[i],b=notes[i+1],dt=b?b.time-a.time:0;
    if(!b||a.midi!==b.midi||dt<.082||dt>.162||b.duration>.185||a.time+a.duration<b.time-.032
      ||hasFreshVocalAttack(pcm,rate,b.time)){out.push(a);continue;}
    const from=frames(a.time+.016,a.time+.065);
    const to=frames(b.time+.024,b.time+Math.min(.119,b.duration-.008));
    const bridge=frames(a.time+.035,b.time+.044);
    const prior=Math.max(0,...from.map(x=>x.e)),later=Math.max(0,...to.map(x=>x.e));
    const floor=Math.min(prior,later);
    const firstShelf=from.filter(x=>pitchIs(x,a.midi)),lastShelf=to.filter(x=>pitchIs(x,b.midi));
    if(floor<.003||firstShelf.length<2||lastShelf.length<4){out.push(a);continue;}
    let quiet=0,blocked=false;
    for(const [j,x] of bridge.entries()){
      quiet=x.e<floor*.43?quiet+1:0;
      if(quiet>=3){blocked=true;break;}
      if(j>=3&&x.t>b.time-.052&&x.t<b.time+.030&&
        x.e>1.55*Math.min(...bridge.slice(j-3,j).map(y=>y.e))&&x.e>floor*1.06){
        blocked=true;break;
      }
    }
    const voiced=bridge.filter(x=>x.m!==null&&x.confidence>=.73);
    const safe=voiced.filter(x=>Math.abs(comparablePitch(x.m,a.midi)-a.midi)<=3.15);
    // Strong shelves on both sides allow some ambiguous frames in a glide.
    // Still require matching pitch evidence and a genuinely uninterrupted level.
    const coverage=firstShelf.length>=5&&lastShelf.length>=8?.24:.41;
    if(blocked||voiced.length<Math.ceil(bridge.length*coverage)||safe.length<voiced.length*.85){
      out.push(a);continue;
    }
    const valid=to.filter(x=>pitchIs(x,b.midi)&&x.e>=floor*.33);
    const end=Math.min(b.time+b.duration,notes[i+2]?.time??Infinity,valid.at(-1).t+.012);
    if(end-a.time<a.duration+.026){out.push(a);continue;}
    out.push({...a,tailStart:a.tailStart??a.duration,duration:end-a.time});
    removed.push(b);i++;
  }
  return {notes:out,removed};
}
