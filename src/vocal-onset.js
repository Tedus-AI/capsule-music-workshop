import {vocalContour} from './vocal-pitch.js';

export function pitchNear(f,midi,tolerance=.56){
  if(f.midi===null||f.confidence<.77)return false;
  return Math.abs(f.midi-midi)<tolerance;
}

export function alignVocalAttacks(notes,tracked,pcm,rate){
  const contour=vocalContour(pcm,rate);
  let aligned=0;
  const updated=notes.map((n,i)=>{
    const earlier=tracked.find(t=>t.midi===n.midi&&n.time-t.time>=.041&&n.time-t.time<=.103
      &&t.time+t.duration>n.time+.038);
    if(!earlier)return n;
    const time=earlier.time,prev=notes[i-1],offsets=ds=>ds.map(d=>contour(time+d));
    if(prev&&time-Math.max(prev.time+.065,prev.time+(prev.duration??.08))<-.018)return n;
    const lead=offsets([-.045,-.034,-.022]);
    const voiced=offsets([.004,.014,.024,.034,.044]);
    const after=offsets([.054,.064,.074]).filter(f=>pitchNear(f,n.midi));
    const peak=Math.max(...voiced.map(x=>x.power));
    if(peak<.002||lead.filter(f=>f.power<peak*.52).length<2
      ||voiced.filter(f=>pitchNear(f,n.midi,.68)&&f.power>peak*.48).length<3||after.length<2)return n;
    const later=Array.from({length:Math.max(0,Math.round((n.time-time-.025)/.010))},(_,j)=>contour(time+.028+j*.010));
    if(later.some(f=>f.power<peak*.34)||later.filter(f=>pitchNear(f,n.midi,.65)).length<Math.ceil(later.length*.68))return n;
    aligned++;
    return {...n,time,duration:n.time+n.duration-time};
  });
  return {aligned,notes:updated.map((n,i)=>({...n,duration:Math.min(n.duration,(updated[i+1]?.time??Infinity)-n.time)}))};
}

// Broadband energy is only an attack cue, not a pitch cue. Look on both
// sides because the candidate timestamp may represent the settled pitch.
export function vocalLevel(pcm,rate,time,width=.012){
  const start=Math.round((time-width*.5)*rate),count=Math.max(1,Math.round(width*rate));
  let power=0;
  for(let i=0;i<count;i++)power+=(pcm[start+i]??0)**2;
  return Math.sqrt(power/count);
}
export function hasFreshVocalAttack(pcm,rate,time){
  const e=t=>vocalLevel(pcm,rate,t);
  for(let d=-.032;d<=.009;d+=.004){
    const a=time+d;
    const pre=[-.025,-.017,-.009].map(x=>e(a+x)).sort((a,b)=>a-b)[1];
    const post=[.005,.013,.021].map(x=>e(a+x)).sort((a,b)=>a-b)[1];
    if(post>.003&&post>Math.max(.001,pre)*2.25)return true;
  }
  return false;
}

function octaveNear(midi,target){return midi+12*Math.round((target-midi)/12);}

// A stable destination can be recognized late when a singer arrives
// through a softer attack. Anchor only to a real quiet-to-voiced boundary,
// never to a beat grid, background impulse, or noisy lead-in alone.
export function anchorSungLeadIns(notes,pcm,rate){
  const pitch=vocalContour(pcm,rate,55);
  const energy=t=>vocalLevel(pcm,rate,t);
  let aligned=0;
  const out=notes.map((n,i)=>{
    const previous=notes[i-1],origin=Math.max(.035,n.time-.163,previous?previous.time+previous.duration+.012:0);
    if(n.time-origin<.081||n.duration<.11)return n;
    const localPeak=Math.max(...Array.from({length:17},(_,j)=>energy(n.time-.07+j*.007)));
    if(localPeak<.003)return n;
    for(let t=origin;t<=n.time-.071;t+=.004){
      const before=[-.032,-.024,-.016,-.008].map(x=>energy(t+x));
      if(before.filter(x=>x<localPeak*.22).length<3||energy(t)<localPeak*.29)continue;
      const strong=Array.from({length:Math.ceil((n.time+.055-t)/.005)},(_,j)=>({t:t+j*.005,v:energy(t+j*.005),f:pitch(t+j*.005)}));
      if(strong.slice(4).filter(x=>x.v<localPeak*.30).length>2)continue;
      const voiced=strong.filter(x=>x.f.midi!==null&&x.f.confidence>=.77)
        .map(x=>({t:x.t,m:octaveNear(x.f.midi,n.midi-1)}));
      const earlier=voiced.filter(x=>x.t>=t+.013&&x.t<=n.time-.016&&n.midi-x.m>=.93&&n.midi-x.m<=2.32);
      if(earlier.length<8||earlier[0].t-t>.050||earlier.at(-1).t-earlier[0].t<.035)continue;
      const shelf=earlier.some((x,i)=>{
        const frames=earlier.slice(i,i+10);
        if(frames.length<8||frames.at(-1).t-x.t>.063)return false;
        const sorted=frames.map(y=>y.m).sort((a,b)=>a-b),m=sorted[Math.floor(sorted.length/2)];
        return frames.filter(y=>Math.abs(y.m-m)<.27).length>=8;
      });
      if(!shelf)continue;
      const atPitch=voiced.filter(x=>x.t>=n.time-.015&&Math.abs(x.m-n.midi)<.50);
      if(atPitch.length<5)continue;
      if(strong.some((x,j)=>j>7&&x.v>1.65*Math.max(localPeak*.27,...strong.slice(j-4,j).map(y=>y.v))))continue;
      aligned++;
      return {...n,time:t,duration:n.time+n.duration-t,
        ...(Number.isFinite(n.tailStart)?{tailStart:n.tailStart+n.time-t}:{})};
    }
    return n;
  });
  return {notes:out,aligned};
}

// After a real breath, use a short, sustained voiced pickup rather than
// waiting for a later settled target. Noise or a separate attack in between
// is not a pickup. Only the attack moves; the target pitch is unchanged.
export function alignVoicedPickups(notes,pcm,rate){
  const pitch=vocalContour(pcm,rate,55), energy=t=>vocalLevel(pcm,rate,t);
  let aligned=0;
  const out=notes.map((n,i)=>{
    const prev=notes[i-1],priorEnd=prev?prev.time+prev.duration:0;
    if(n.time-priorEnd<.156||n.duration<.103)return n;
    const frame=(a,b)=>Array.from({length:Math.max(0,Math.floor((b-a)/.005)+1)},(_,j)=>{
      const t=a+j*.005,f=pitch(t);
      return {t,e:energy(t),m:f.midi!==null&&f.confidence>=.75?octaveNear(f.midi,n.midi-1):null};
    });
    const search=frame(n.time-.100,n.time-.025),landing=frame(n.time+.012,n.time+.066);
    const ref=Math.max(0,...landing.map(x=>x.e));
    if(ref<.004||landing.filter(x=>x.m!==null&&Math.abs(x.m-n.midi)<.52).length<5)return n;
    const breath=frame(Math.max(priorEnd,n.time-.203),n.time-.124);
    if(breath.filter(x=>x.e<ref*.22&&x.m===null).length<5)return n;
    for(const [j,x] of search.entries()){
      if(x.m===null||n.midi-x.m<1.4||n.midi-x.m>2.60||x.e<ref*.43)continue;
      const shelf=search.slice(j,j+9);
      if(shelf.length<8||shelf.filter(y=>y.m!==null&&Math.abs(y.m-x.m)<.36&&y.e>=ref*.35).length<6)continue;
      const bridge=frame(x.t,n.time+.025);
      if(bridge.filter(y=>y.e<ref*.31).length>1||n.time-x.t<.052)continue;
      const time=Math.max(priorEnd+.016,x.t-.005);
      aligned++;
      return {...n,time,duration:n.time+n.duration-time,
        ...(Number.isFinite(n.tailStart)?{tailStart:n.tailStart+n.time-time}:{})};
    }
    return n;
  });
  return {notes:out,aligned};
}
