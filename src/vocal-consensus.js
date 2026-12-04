import {vocalContour} from './vocal-pitch.js';
import {pitchNear,hasFreshVocalAttack} from './vocal-onset.js';
// The spectral note/onset model supplies attacks and pitch; the independently
// tracked fundamental confirms sustain and fills clear gaps. Preserve original
// key here; a second step handles the limits of the physical comb.
export function combineVocalTracks(detected,tracked,duration){
  const spectral=detected.filter(n=>Number.isFinite(n.midi)&&n.time>=0&&n.time<duration)
    .sort((a,b)=>a.time-b.time);
  const timed=tracked.map(n=>({...n,end:n.time+n.duration})), confirmed=[];
  const overlap=(a,b)=>Math.max(0,Math.min(a.time+(a.duration??.08),b.time+b.duration)-Math.max(a.time,b.time));
  for(const n of spectral){
    const support=timed.filter(t=>overlap(n,t)>.02);
    const agrees=support.some(t=>t.midi===n.midi);
    const octaves=support.filter(t=>Math.abs(t.midi-n.midi)===12);
    // Use the spectral octave when the class agrees. A strong fundamental
    // candidate alone can lock to the second harmonic or a subharmonic.
    if(!agrees&&!octaves.length&&n.duration<.055&&(n.amplitude??.5)<.34)continue;
    confirmed.push({...n});
  }
  for(const t of timed){
    if(t.duration<.12||t.time>=duration)continue;
    const near=confirmed.filter(n=>Math.abs(n.time-t.time)<.145||overlap(n,t)>.025);
    if(near.length)continue;
    const neighbors=confirmed.filter(n=>Math.abs(n.time-t.time)<.85);
    if(neighbors.length&&!neighbors.some(n=>Math.abs(n.midi-t.midi)<=7))continue;
    confirmed.push({...t,duration:Math.min(t.duration,duration-t.time)});
  }
  confirmed.sort((a,b)=>a.time-b.time);
  const chosen=[];
  for(const n of confirmed){
    const prior=chosen.at(-1);
    if(prior&&n.time-prior.time<.065){
      if((n.amplitude??.35)>(prior.amplitude??.35)*1.2)chosen[chosen.length-1]=n;
      continue;
    }
    chosen.push(n);
  }
  return chosen.map((n,i)=>{
    const next=chosen[i+1]?.time??duration;
    return {midi:n.midi,time:n.time,id:'vocal-'+i,duration:Math.max(.025,Math.min(n.duration??.13,next-n.time,duration-n.time))};
  });
}

// Recover short, independently voiced notes that the spectral onset model
// can skip. A fundamental run alone is not enough: require harmonic energy
// to follow the vocal stem rather than the residual accompaniment.
export function recoverShortVocalNotes(phrase,tracked,voice,residual,rate,onTail=()=>{}){
  if(!residual?.length)return phrase;
  const contour=vocalContour(voice,rate);
  const stride=Math.max(1,Math.floor(rate/11025));
  const size=Math.floor(rate*.040/stride);
  const window=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)));
  function bands(time,f){
    const from=Math.round(time*rate)-Math.floor(size/2)*stride;
    const k=2*Math.cos(2*Math.PI*f*stride/rate);
    let va=0,vb=0,ra=0,rb=0;
    for(let i=0;i<size;i++){
      const j=from+i*stride;
      const v=(voice[j]??0)*window[i]+k*va-vb;
      const r=(residual[j]??0)*window[i]+k*ra-rb;
      vb=va;va=v;rb=ra;ra=r;
    }
    return [Math.max(0,va*va+vb*vb-k*va*vb),Math.max(0,ra*ra+rb*rb-k*ra*rb)];
  }
  const added=[];
  for(const n of tracked){
    if(n.duration<.078||n.duration>=.12||n.time<.04)continue;
    const before=phrase.filter(p=>p.time<=n.time).at(-1);
    const after=phrase.find(p=>p.time>n.time);
    if(!before||!after||Math.abs(n.midi-before.midi)>7||Math.abs(n.midi-after.midi)>7)continue;
    const same=n.midi===before.midi||n.midi===after.midi;
    const inside=[.17,.30,.43,.56,.69,.82].map(x=>contour(n.time+n.duration*x));
    const peak=Math.max(...inside.map(f=>f.power));
    const tail=[-.012,.004,.018,.030].map(x=>contour(n.time+n.duration+x));
    const head=[-.040,-.030,-.020,-.012].map(x=>contour(n.time+x));
    const weak=f=>f.power<peak*.48;
    // A stable voiced island with a distinct start and drop-off can also
    // be a repeated pitch. Never infer a repeat from pitch alone.
    const isolated=peak>.002&&inside.filter(f=>pitchNear(f,n.midi,.63)&&f.power>peak*.46).length>=4
      &&head.filter(f=>!pitchNear(f,n.midi,.65)||weak(f)).length>=3
      &&tail.filter(weak).length>=2
      &&(head.some(weak)||n.time-before.time-before.duration>.045);
    if(same&&!isolated)continue;
    if(n.time-before.time<.094||after.time-n.time<.075||
      n.time<before.time+before.duration-.023)continue;
    if(added.some(a=>Math.abs(a.time-n.time)<.085))continue;
    // A pitch island close to the previous release can be its fading tail.
    // Demand a fresh onset there; a more separated independently voiced
    // pickup can still be recovered by its pitch and harmonic evidence.
    const possibleTail=n.time-before.time-before.duration<.098&&!hasFreshVocalAttack(voice,rate,n.time);
    const f=440*2**((n.midi-69)/12);
    let confirmed=0,quietConfirmed=0;
    for(const where of [.25,.52,.75]){
      const time=n.time+n.duration*where;
      let match=0,quietMatch=0,sum=0;
      for(let h=1;h<=5;h++){
        const scores=[.983,1,1.017].map(r=>bands(time,f*h*r)).sort((a,b)=>b[0]-a[0]);
        const [v,r]=scores[0];sum+=v;
        if(v>.22&&v>Math.max(.25,3.1*r))match++;
        if(v>.038&&v>Math.max(.04,2.2*r))quietMatch++;
      }
      if(match>=2&&sum>1.3)confirmed++;
      if(quietMatch>=1&&sum>.35)quietConfirmed++;
    }
    if((!same&&confirmed>=2)||(isolated&&quietConfirmed>=2)){
      if(possibleTail)onTail({owner:before.id,time:n.time,duration:n.duration,midi:n.midi});
      else added.push({...n,id:'vocal-recovered-'+added.length});
    }
  }
  if(!added.length)return phrase;
  const sorted=[...phrase,...added].sort((a,b)=>a.time-b.time);
  return sorted.map((n,i)=>({...n,duration:Math.min(n.duration,(sorted[i+1]?.time??Infinity)-n.time)}));
}
