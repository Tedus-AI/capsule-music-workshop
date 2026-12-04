// Monophonic pitch tracker for a separated vocal waveform. The note grid here
// is chromatic; the physical 18-tooth mapping is a later, separate operation.
const RATE=11025, HOP=110, MIN_RUN=8;
const askPeak=(values,start,end)=>{
  let best=-Infinity;for(let i=start;i<end;i++)best=Math.max(best,values[i]);return best;
};
function framePitch(data,center,fast=false){
  const start=center-(fast?96:286), segment=fast?140:330,minLag=11,maxLag=fast?74:137;
  const curve=new Float64Array(maxLag+1);
  let sum=0,power=0;
  for(let i=0;i<segment;i++)power+=(data[start+i]??0)**2;
  if(power/segment<1e-8)return {power:Math.sqrt(power/segment),midi:null,confidence:0};
  for(let lag=1;lag<=maxLag;lag++){
    let diff=0;
    for(let i=0;i<segment;i++){const n=start+i,d=(data[n]??0)-(data[n+lag]??0);diff+=d*d;}
    sum+=diff;curve[lag]=sum?diff*lag/sum:1;
  }
  let selected=0;
  for(let lag=minLag;lag<maxLag;lag++){
    if(curve[lag]<.18){
      while(lag+1<=maxLag&&curve[lag+1]<curve[lag])lag++;
      selected=lag;break;
    }
  }
  if(!selected){
    for(let lag=minLag;lag<maxLag;lag++)if(curve[lag]<Math.min(.31,selected?curve[selected]:1))selected=lag;
  }
  if(!selected)return {power:Math.sqrt(power/segment),midi:null,confidence:0};
  const a=curve[selected-1]||curve[selected],b=curve[selected],c=curve[selected+1]??b;
  const offset=a+c===2*b?0:Math.max(-.5,Math.min(.5,(a-c)/(2*(a+c-2*b))));
  const midi=69+12*Math.log2(RATE/(selected+offset)/440);
  return {power:Math.sqrt(power/segment),midi,confidence:1-b};
}
const median=values=>{const s=[...values].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
export function trackVocalNotes(pcm,sampleRate=44100){
  const length=Math.floor(pcm.length*RATE/sampleRate), low=new Float32Array(length),stride=sampleRate/RATE;
  for(let i=0;i<low.length;i++){
    const idx=Math.floor(i*stride),end=Math.min(pcm.length,Math.floor((i+1)*stride));
    for(let j=idx;j<end;j++)low[i]+=pcm[j]/(end-idx);
  }
  const frames=Array.from({length:Math.ceil(low.length/HOP)},(_,i)=>framePitch(low,i*HOP));
  const power=frames.map(f=>f.power),q=[...power].sort((a,b)=>a-b)[Math.floor(power.length*.76)]??0;
  const midi=frames.map(f=>f.power>Math.max(.0012,q*.11)&&f.confidence>.70?f.midi:null);
  // Remove one- to two-frame wobbles without erasing stable transitions.
  const smooth=midi.map((v,i)=>{
    if(v===null)return null;
    const candidates=midi.slice(Math.max(0,i-2),i+3).filter(n=>n!==null);
    const m=median(candidates);
    return Math.round(m??v);
  });
  const runs=[];
  for(let i=0;i<smooth.length;){
    const pitch=smooth[i];let end=i+1;
    while(end<smooth.length&&smooth[end]===pitch)end++;
    runs.push({pitch,start:i,end});i=end;
  }
  const sustained=[];
  for(const r of runs){
    if(r.pitch===null||r.end-r.start<MIN_RUN)continue;
    const prev=sustained.at(-1);
    if(prev?.pitch===r.pitch&&r.start-prev.end<=8){
      const valley=Math.min(...power.slice(prev.end,r.start),power[prev.end-1],power[r.start]);
      const shoulder=Math.min(askPeak(power,Math.max(0,prev.end-12),prev.end),askPeak(power,r.start,r.end));
      if(valley>=shoulder*.34){prev.end=r.end;continue;}
    }
    sustained.push({...r});
  }
  return sustained.map(({pitch,start,end},i)=>({midi:pitch,time:start*HOP/RATE,
    duration:(end-start)*HOP/RATE,id:'vocal-'+i}));
}

// Used only around suspected transitions, not to quantize note onsets.
export function vocalContour(pcm,sampleRate,hop=HOP){
  const low=new Float32Array(Math.floor(pcm.length*RATE/sampleRate));
  const stride=sampleRate/RATE;
  for(let i=0;i<low.length;i++){
    const a=Math.floor(i*stride),b=Math.min(pcm.length,Math.floor((i+1)*stride));
    for(let j=a;j<b;j++)low[i]+=pcm[j]/Math.max(1,b-a);
  }
  const cache=new Map();
  return time=>{
    const index=Math.round(time*RATE/hop);
    if(!cache.has(index))cache.set(index,framePitch(low,index*hop,true));
    return cache.get(index);
  };
}
