import {vocalContour} from './vocal-pitch.js';

function aligned(pitch,reference){
  return pitch+12*Math.round((reference-pitch)/12);
}
export function suppressGlidePlucks(notes,pcm,rate){
  const contour=vocalContour(pcm,rate);
  const removed=new Set(),joins=new Map();
  for(let i=0;i<notes.length-1;i++){
    const n=notes[i],next=notes[i+1],dt=next.time-n.time,delta=next.midi-n.midi;
    if(dt<.060||dt>.138||n.duration>.104||n.duration<dt-.036||
      Math.abs(delta)<1||Math.abs(delta)>4)continue;
    const middle=(n.midi+next.midi)*.5,sign=Math.sign(delta);
    const frames=Array.from({length:10},(_,j)=>{
      const t=next.time+(j-5)*.010,p=contour(t);
      return {...p,t,pitch:p.midi===null?null:aligned(p.midi,middle)};
    });
    const isVoiced=f=>f.pitch!==null&&f.confidence>=.72;
    const transition=frames.filter(f=>{
      if(!isVoiced(f))return false;
      const step=(f.pitch-n.midi)*sign;
      return step>=.32&&step<=Math.abs(delta)-.26;
    });
    const early=frames.slice(0,4).filter(isVoiced),late=frames.slice(-3).filter(isVoiced);
    if(transition.length<3||early.length<3||!late.some(f=>Math.abs(f.pitch-next.midi)<.40))continue;
    // An actual new articulation (level dip/restart, unvoiced consonant,
    // hard step etc.) keeps both notes, even if pitch slides briefly.
    const maxEarly=Math.max(...early.map(f=>f.power)),maxLate=Math.max(...late.map(f=>f.power));
    const comparable=Math.min(maxEarly,maxLate);
    if(comparable<=0||frames.slice(2,9).some(f=>!isVoiced(f)||f.power<comparable*.50))continue;
    const lead=early[0].pitch,tail=late.at(-1).pitch;
    if((tail-lead)*sign<Math.abs(delta)*.58)continue;
    // Keep the heard syllable attack when the earlier candidate marks it.
    // Otherwise leave the surviving note at its own onset.
    const pre=[-.04,-.03,-.02].map(d=>contour(n.time+d));
    const post=[.01,.02,.03].map(d=>contour(n.time+d));
    const hasAttack=Math.min(...pre.map(f=>f.power))<Math.max(...post.map(f=>f.power))*.38
      &&post.filter(f=>f.confidence>=.72).length>=2;
    if(joins.has(n.id))continue;
    if(hasAttack)joins.set(next.id,{...next,time:n.time,duration:next.time+next.duration-n.time});
    removed.add(n.id);
  }
  return {notes:notes.filter(n=>!removed.has(n.id)).map(n=>joins.get(n.id)??n),removed:notes.filter(n=>removed.has(n.id))};
}

// Structural notes in a phrase are not every local quantized pitch. Check
// continuous voicing, independent attacks, and a measurable intermediate
// pitch trajectory before interpreting a fast up/down excursion as one pluck.
export function groupSungArticulations(notes,pcm,rate){
  const contour=vocalContour(pcm,rate,55), removed=[],groups=[];
  const offsets=(t,a,b)=>Array.from({length:Math.round((b-a)/.005)+1},(_,i)=>{
    const time=t+a+i*.005;
    return {...contour(time),time};
  });
  const voiced=f=>f.midi!==null&&f.confidence>=.75;
  const coord=(f,m)=>voiced(f)?aligned(f.midi,m):null;
  const peak=fs=>Math.max(0,...fs.map(f=>f.power));
  function portamento(a,b){
    const d=b.midi-a.midi,dt=b.time-a.time,center=(a.midi+b.midi)/2;
    if(Math.abs(d)<1||Math.abs(d)>3||dt<.067||dt>.192||a.time+a.duration<b.time-.045)return false;
    const frames=offsets(b.time,-.041,.059), m=Math.abs(d),sign=Math.sign(d);
    const old=frames.filter(f=>{const p=coord(f,center);return p!==null&&Math.abs(p-a.midi)<.44;});
    const fresh=frames.filter(f=>{const p=coord(f,center);return p!==null&&Math.abs(p-b.midi)<.40;});
    if(old.length<2||fresh.length<3)return false;
    const from=old[0].time,to=fresh.at(-1).time;
    if(to-from<.042)return false;
    const move=frames.filter(f=>{
      const p=coord(f,center), step=(p-a.midi)*sign;
      return p!==null&&f.time>from&&f.time<to&&step>.23&&step<m-.19;
    });
    if(move.length<3||move.at(-1).time-move[0].time<.014)return false;
    let src=old.filter(f=>f.time<move[0].time).at(-1), dst=fresh.find(f=>f.time>move.at(-1).time);
    if(!src||!dst)return false;
    if(dst.time-src.time>.063)return false;
    const joined=frames.filter(f=>f.time>=src.time-.01&&f.time<=dst.time+.015);
    const floor=Math.min(peak(old),peak(fresh))*.60;
    if(joined.length<6||joined.filter(f=>!voiced(f)||f.power<floor).length>1)return false;
    // A sharp consonant or release/re-entry can produce a new pluck despite
    // a pitch bend. Only continuous energy, without restart, qualifies.
    if(joined.some((f,i)=>i>=3&&f.power>1.55*Math.min(...joined.slice(i-3,i).map(x=>x.power))&&f.power>floor*1.44))return false;
    return true;
  }
  for(let i=0;i<notes.length;i++){
    const a=notes[i],b=notes[i+1],c=notes[i+2];
    if(b&&c&&c.time-a.time<=.38&&(b.midi-a.midi)*(c.midi-b.midi)<0&&portamento(a,b)&&portamento(b,c)){
      const end=c.time+c.duration;
      const longest=[a,b,c].reduce((p,n)=>n.duration>p.duration?n:p);
      groups.push({...longest,id:a.id,time:a.time,duration:end-a.time});
      removed.push(b,c);i+=2;
    }else groups.push(a);
  }
  // Real attacks can precede the settled pitch. Re-anchor only if there is
  // a quiet lead-in, a continuous upward path, and no second articulation.
  let reanchored=0;
  const final=groups.map((n,i)=>{
    const prev=groups[i-1];
    const from=Math.max(0,n.time-.139,prev?prev.time+prev.duration-.016:0);
    if(n.time-from<.076)return n;
    const fs=offsets(from,0,n.time-from+.045);
    const p=peak(fs), early=fs.findIndex((f,j)=>j>=4&&f.power>p*.38&&voiced(f)
      &&fs.slice(j-4,j).filter(x=>x.power<p*.42).length>=3);
    if(early<0)return n;
    const first=fs[early], delay=n.time-first.time;
    if(delay<.072||delay>.134)return n;
    const path=fs.slice(early,fs.findIndex(f=>f.time>=n.time+.030)+1);
    const head=coord(first,n.midi-1.6);
    if(head===null||n.midi-head<1.35||n.midi-head>3.95)return n;
    const approach=path.filter(f=>f.time<=n.time-.016).map(f=>coord(f,n.midi-1.5));
    const hasPitchShelf=approach.some((x,i)=>{
      if(x===null||n.midi-x<1.6||i+6>=approach.length)return false;
      const set=approach.slice(i,i+7);
      const stable=set.filter(y=>y!==null&&Math.abs(y-x)<.35);
      return stable.length>=6;
    });
    if(!hasPitchShelf)return n;
    const mid=path.filter(f=>{const x=coord(f,n.midi-1.4);return x!==null&&x>head+.30&&x<n.midi-.33;});
    if(mid.length<4||path.filter(f=>f.power<p*.34).length>1
      ||path.filter(f=>voiced(f)).length<Math.ceil(path.length*.70))return n;
    if(path.some((f,j)=>j>=4&&f.power>1.7*Math.min(...path.slice(j-4,j).map(x=>x.power))))return n;
    if(!fs.slice(-5).some(f=>{const x=coord(f,n.midi);return x!==null&&Math.abs(x-n.midi)<.52;}))return n;
    reanchored++;
    return {...n,time:first.time,duration:n.time+n.duration-first.time};
  });
  return {notes:final,removed,reanchored};
}

// Long falling releases can be split into two events by the pitch model.
// Require a clear trajectory that passes through the intervening pitches
// on the same breath, not merely a difference of a few semitones.
export function suppressFallingReleases(notes,pcm,rate,attack){
  const contour=vocalContour(pcm,rate,55);
  const removed=[],out=[];
  for(let i=0;i<notes.length;i++){
    const a=notes[i], b=notes[i+1];
    if(!b||b.time-a.time<.148||b.time-a.time>.248||a.midi-b.midi<3||a.midi-b.midi>5
      ||b.duration>.135||a.time+a.duration<b.time-.080||attack(pcm,rate,b.time)){out.push(a);continue;}
    const f=Array.from({length:32},(_,j)=>{
      const at=b.time-.105+j*.005, x=contour(at);
      return {...x,t:at,m:x.midi!==null&&x.confidence>=.74?aligned(x.midi,(a.midi+b.midi)/2):null};
    });
    const first=f.slice(0,12),last=f.slice(-11);
    const old=first.filter(x=>x.m!==null&&Math.abs(x.m-a.midi)<.55);
    const landing=last.filter(x=>x.m!==null&&Math.abs(x.m-b.midi)<.52);
    const between=f.slice(7,24).filter(x=>x.m!==null&&x.m<a.midi-.40&&x.m>b.midi+.48);
    const share=Math.min(Math.max(...first.map(x=>x.power)),Math.max(...last.map(x=>x.power)));
    const noBreath=share>.002&&f.slice(7,26).filter(x=>x.power<share*.43).length<=1;
    if(old.length<2||landing.length<3||between.length<5||!noBreath||
      !between.some(x=>x.m>=a.midi-1.8)||!between.some(x=>x.m<=b.midi+1.8)){
      out.push(a);continue;
    }
    out.push({...a,tailStart:a.tailStart??a.duration,duration:b.time+b.duration-a.time});
    removed.push(b);i++;
  }
  return {notes:out,removed};
}
