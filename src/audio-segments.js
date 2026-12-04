export const MAX_CLIP = 239.5;
export function clipBounds(start,end,duration,edge='start'){
  const min=Math.min(.25,duration);
  if(edge==='end'){
    start=Math.min(Math.max(0,start),duration-min);
    end=Math.min(duration,Math.max(start+min,end));
  }else{
    end=Math.min(duration,Math.max(min,end));
    start=Math.max(0,Math.min(start,end-min));
  }
  return [start,end];
}
export function peaks(samples,columns){
  const out=[];
  for(let x=0;x<columns;x++){
    let lo=0,hi=0;
    const a=Math.floor(x*samples.length/columns),b=Math.floor((x+1)*samples.length/columns);
    for(let i=a;i<b;i++){lo=Math.min(lo,samples[i]);hi=Math.max(hi,samples[i]);}
    out.push([lo,hi]);
  }
  return out;
}
function spectrum(r,i){
  for(let a=1,b=0;a<r.length;a++){
    let bit=r.length>>1;
    for(;b&bit;bit>>=1)b^=bit;
    b^=bit;
    if(a<b)[r[a],r[b]]=[r[b],r[a]];
  }
  for(let span=2;span<=r.length;span*=2){
    const cr=Math.cos(-2*Math.PI/span),ci=Math.sin(-2*Math.PI/span);
    for(let a=0;a<r.length;a+=span){
      let ar=1,ai=0;
      for(let b=a;b<a+span/2;b++){
        const j=b+span/2,x=r[j]*ar-i[j]*ai,y=i[j]*ar+r[j]*ai;
        r[j]=r[b]-x;i[j]=i[b]-y;r[b]+=x;i[b]+=y;
        [ar,ai]=[ar*cr-ai*ci,ar*ci+ai*cr];
      }
    }
  }
}
// Recurrence of time-varying harmony and timbre; a candidate is not a semantic chorus label.
export async function suggestSections(samples,rate,pause=async()=>{}){
  const duration=samples.length/rate, hop=Math.max(.5,duration/640), size=rate>=40000?8192:4096;
  const count=Math.floor(duration/hop), features=[], energy=[];
  if(duration<16)return [];
  const r=new Float64Array(size),i=new Float64Array(size);
  const window=Float64Array.from(r,(_,j)=>.5-.5*Math.cos(j*2*Math.PI/(size-1)));
  const norm=(arr)=>Math.hypot(...arr)||1;
  for(let step=0;step<count;step++){
    const f=new Float64Array(20);
    let power=0;
    for(const frac of [.2,.5,.8]){
      const from=Math.round((step+frac)*hop*rate-size/2);
      for(let j=0;j<size;j++){
        const v=samples[from+j]||0;
        r[j]=v*window[j];i[j]=0;power+=r[j]*r[j];
      }
      spectrum(r,i);
      for(let k=Math.ceil(75*size/rate);k<Math.min(size/2,Math.floor(5000*size/rate));k++){
        const hz=k*rate/size,midi=69+12*Math.log2(hz/440),mag=Math.hypot(r[k],i[k]);
        if(hz<2100){
          const key=Math.round(midi);
          f[key%12]+=mag*(1-Math.abs(midi-key));
        }
        f[12+Math.min(7,Math.max(0,Math.floor(Math.log2(hz/75)*1.22)))]+=mag;
      }
    }
    const a=f.slice(0,12),b=f.slice(12);
    const am=a.reduce((s,v)=>s+v,0)/12,bm=b.reduce((s,v)=>s+v,0)/8;
    const av=a.map(v=>v-am),bv=b.map(v=>v-bm),an=norm(av),bn=norm(bv);
    features.push([...av.map(v=>v/an),...bv.map(v=>v/bn)]);
    energy.push(Math.sqrt(power/(3*size)));
    if(step%24===0)await pause();
  }
  const q=energy.slice().sort((a,b)=>a-b)[Math.floor(count*.8)];
  if(q<.0001)return [];
  const matrix=new Float32Array(count*count);
  for(let a=0;a<count;a++)for(let b=a+1;b<count;b++){
    if(Math.min(energy[a],energy[b])<q*.18)continue;
    let sim=0;
    for(let j=0;j<20;j++)sim+=features[a][j]*features[b][j]*(j<12?.8:.2);
    matrix[a*count+b]=sim;
  }
  const lengths=[8,12,16,20,24,28].map(seconds=>Math.round(seconds/hop));
  const variation=new Map(lengths.map(n=>[n,Array.from({length:count-n+1},(_,a)=>{
    if(a+n>count)return 0;
    let max=0;
    for(let j=a+1;j<a+n;j+=2){
      let sim=0;
      for(let k=0;k<12;k++)sim+=features[a][k]*features[j][k];
      max=Math.max(max,1-sim);
    }
    return max;
  })]));
  const opts=[];
  for(let offset=Math.ceil(8/hop);offset<count;offset++){
    let sum=0;
    const prefix=[0];
    for(let a=0;a+offset<count;a++){sum+=matrix[a*count+a+offset];prefix.push(sum);}
    for(const n of lengths){
      if(n>offset||n>=prefix.length)continue;
      for(let a=0;a+n<prefix.length;a+=Math.max(1,Math.floor(1/hop))){
        const b=a+offset, sim=(prefix[a+n]-prefix[a])/n;
        if(sim<.67)continue;
        if(variation.get(n)[a]<.23)continue;
        const vol=(energy[a+Math.floor(n/2)]+energy[b+Math.floor(n/2)])/(2*q);
        const before=a>3?matrix[(a-3)*count+b-3]:sim;
        const score=sim*.68+Math.min(1,vol)*.13+Math.min(.25,Math.max(0,sim-before))*.35+(n*hop/28)*.08;
        opts.push({start:a*hop,end:(a+n)*hop,match:b*hop,score});
      }
    }
    if(offset%48===0)await pause();
  }
  opts.sort((a,b)=>b.score-a.score);
  const chosen=[];
  for(const o of opts.slice(0,60))for(const start of [o.start,o.match]){
    const end=Math.min(duration,start+o.end-o.start);
    if(chosen.length<3&&!chosen.some(c=>Math.abs(c.start-start)<5||Math.max(0,Math.min(end,c.end)-Math.max(start,c.start))>.45*Math.min(end-start,c.end-c.start)))chosen.push({start,end});
  }
  return chosen.sort((a,b)=>a.start-b.start);
}
export function melodyLine(raw){
  if(!raw.length)return [];
  const notes=[...raw].sort((a,b)=>a.startTimeSeconds-b.startTimeSeconds);
  const groups=[];
  for(const note of notes){
    const g=groups.at(-1);
    if(!g||note.startTimeSeconds-g[0].startTimeSeconds>.08)groups.push([note]);
    else g.push(note);
  }
  // Prefer an audible, sustained and connected single line over chord or percussion peaks.
  const scoring=n=>1.9*(n.amplitude??.5)+Math.min(.48,(n.durationSeconds??.15)*1.24)
    +.1*Math.max(-1,1-Math.abs(n.pitchMidi-69)/17);
  const ranked=groups.map(g=>g.sort((a,b)=>scoring(b)-scoring(a)).slice(0,8));
  const dp=[];
  ranked.forEach((g,i)=>dp.push(g.map(n=>{
    if(!i)return {value:scoring(n),prev:0};
    let value=-Infinity,prev=0;
    ranked[i-1].forEach((p,j)=>{
      const jump=Math.abs(n.pitchMidi-p.pitchMidi),over=p.startTimeSeconds+(p.durationSeconds??0)-n.startTimeSeconds;
      const trial=dp[i-1][j].value+scoring(n)-Math.min(.85,jump*.045)-Math.min(.6,Math.max(0,over)*.9);
      if(trial>value){value=trial;prev=j;}
    });
    return {value,prev};
  })));
  let idx=dp.at(-1).reduce((best,v,j,row)=>v.value>row[best].value?j:best,0);
  const line=[];
  for(let i=ranked.length-1;i>=0;i--){line.push(ranked[i][idx]);idx=dp[i][idx].prev;}
  return line.reverse().filter((n,i,line)=>{
    const p=line[i-1];
    if(!p)return true;
    const gap=n.startTimeSeconds-p.startTimeSeconds;
    if(gap<.11&&n.pitchMidi===p.pitchMidi)return false;
    const under=p.startTimeSeconds+(p.durationSeconds??0)-n.startTimeSeconds;
    return !(under>.06&&p.pitchMidi-n.pitchMidi>=10
      && ((n.durationSeconds??1)<.55*(p.durationSeconds??0)||(n.amplitude??1)<.74*(p.amplitude??0)));
  });
}
