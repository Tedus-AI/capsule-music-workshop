import {profile} from './core.js';
const pc=n=>((n%12)+12)%12;
const available=new Set(profile.teeth.map(t=>pc(t.midi)));
const shifts=Array.from({length:13},(_,i)=>i-6);

export function fitVocalArrangement(notes,turn,speed=1){
  const ordered=notes.slice().sort((a,b)=>a.time-b.time);
  // Use one key per phrase and prioritize sustained notes, then minimize the
  // number of pitches that the mechanical comb cannot represent.
  const scoreKey=shift=>ordered.reduce((s,n)=>s+(available.has(pc(n.midi+shift))?
    .55+Math.min(.45,(n.duration??.2)*1.8):0),0)-Math.abs(shift)*.18;
  const key=shifts.reduce((best,x)=>scoreKey(x)>scoreKey(best)?x:best,0);
  // Shift the entire phrase one octave before folding individual notes;
  // local octave jumps change the melody contour, even if the pitch class is unchanged.
  const low=profile.teeth[0].midi,high=profile.teeth.at(-1).midi;
  const registerCost=x=>ordered.reduce((s,n)=>s+Math.max(0,low-n.midi-x,n.midi+x-high),0)+Math.abs(x)*.14;
  const transpose=[key-24,key-12,key,key+12,key+24]
    .reduce((best,x)=>registerCost(x)<registerCost(best)?x:best,key);
  const bins=new Map(),arranged=[];
  const gap=Math.max(profile.resetSeconds,profile.minPitchMm*turn/(Math.PI*profile.diameterMm))+1e-6;
  let shifted=0,folded=0,omitted=0;
  for(const note of ordered){
    const playedAt=note.time/speed;
    if(playedAt<0||playedAt>=turn){omitted++;continue;}
    const target=note.midi+transpose;
    const pitchCandidates=[0,-1,1].filter(d=>available.has(pc(target+d)));
    // If the correct pitch is representable, do not invent a different pitch
    // merely to fit a repeated pluck: on that tooth it must settle first.
    const deltas=pitchCandidates.includes(0)?[0]:pitchCandidates;
    const candidates=deltas.map(d=>{
      const nearest=profile.teeth.filter(t=>pc(t.midi)===pc(target+d))
        .reduce((best,t)=>best===null||Math.abs(t.midi-target-d)<Math.abs(best.midi-target-d)?t:best,null);
      return {output:nearest.midi,d,cost:Math.abs(d)*3+Math.abs(nearest.midi-target-d)};
    }).sort((a,b)=>a.cost-b.cost||a.output-b.output);
    const ok=candidates.find(({output})=>{
      const list=bins.get(output);
      return !list||playedAt-list.at(-1)>=gap&&turn+list[0]-playedAt>=gap;
    });
    if(!ok){omitted++;continue;}
    if(ok.d)shifted++;
    if(ok.output!==target+ok.d)folded++;
    const times=bins.get(ok.output)??[];times.push(playedAt);bins.set(ok.output,times);
    arranged.push({...note,midi:ok.output-transpose});
  }
  return {notes:arranged,transpose,shifted,folded,omitted};
}


// The same scale factor applies to every interval and the full revolution.
// No event is nudged independently to satisfy a manufacturing check.
export function planVocalPlayback(notes,sourceTurn,{minimumSpeed=.55,maximumSpeed=1}={}){
  const floor=Math.max(minimumSpeed,sourceTurn/240),ceiling=Math.min(1,Math.max(floor,maximumSpeed));
  let best;
  for(let k=Math.round(ceiling*100);k>=Math.ceil(floor*100);k--){
    const speed=k/100,turn=Math.min(240,Math.ceil(sourceTurn/speed*1000)/1000);
    const candidate={...fitVocalArrangement(notes,turn,speed),speed,turn};
    if(!best||candidate.omitted<best.omitted||candidate.omitted===best.omitted&&candidate.shifted<best.shifted)best=candidate;
    if(best.omitted===0&&k===Math.floor(best.speed*100+.5)&&best.shifted===candidate.shifted)break;
  }
  if(best)return best;
  const speed=floor,turn=Math.min(240,Math.ceil(sourceTurn/speed*1000)/1000);
  return {...fitVocalArrangement(notes,turn,speed),speed,turn};
}
