const clamp=(x,low,high)=>Math.min(high,Math.max(low,x));
const median=values=>{const a=[...values].sort((x,y)=>x-y);return a[Math.floor(a.length/2)]??0;};
const end=n=>n.time+(n.duration??.13);
const overlap=(a,b)=>Math.max(0,Math.min(end(a),end(b))-Math.max(a.time,b.time));

function pulseMap(samples,rate){
  const step=Math.max(1,Math.round(rate*.005)), n=Math.ceil(samples.length/step);
  const level=new Float32Array(n),bite=new Float32Array(n);
  let previous=0;
  for(let f=0;f<n;f++){
    let sum=0,edge=0,len=Math.min(step,samples.length-f*step);
    for(let i=0;i<len;i++){
      const cur=samples[f*step+i],diff=cur-previous;previous=cur;sum+=cur*cur;edge+=diff*diff;
    }
    level[f]=Math.sqrt(sum/len);bite[f]=Math.sqrt(edge/len);
  }
  const med=median(level),floor=Math.max(.00025,med*.12);
  const score=Float32Array.from(level,(v,i)=>{
    if(i<4||i+3>=n||level[i+1]<floor*2.2)return 0;
    const pre=(level[i-4]+level[i-3]+level[i-2])/3;
    const post=(level[i]+level[i+1]+level[i+2])/3;
    const preB=(bite[i-4]+bite[i-3]+bite[i-2])/3;
    const postB=(bite[i]+bite[i+1]+bite[i+2])/3;
    return Math.max(0,Math.log((post+floor)/(pre+floor)))+
      .28*Math.max(0,Math.log((postB+floor*.35)/(preB+floor*.35)));
  });
  return {step:step/rate,score};
}
// A lower f0 can be real even when the 2nd harmonic is louder than the
// fundamental: its odd harmonics occur between multiples of the upper octave.
function lowerOctaveEvidence(pcm,rate,n,lower){
  const frequency=440*2**((lower-69)/12), stride=Math.max(1,Math.floor(rate/11025));
  const count=Math.floor(.048*rate/stride), kernel=Float64Array.from({length:count},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(count-1)));
  function amplitude(center,hz){
    const from=Math.round(center*rate)-Math.floor(count/2)*stride,phi=2*Math.PI*hz*stride/rate;
    const k=2*Math.cos(phi);let a=0,b=0;
    for(let i=0;i<count;i++){const w=(pcm[from+i*stride]??0)*kernel[i]+k*a-b;b=a;a=w;}
    return Math.sqrt(Math.max(0,a*a+b*b-k*a*b));
  }
  let confirmed=0;
  for(const relative of [.27,.58,.78]){
    const center=n.time+.015+(n.duration-.022)*relative;
    let bestEven=0,bestOdd=0;
    for(const ratio of [.983,1,1.017]){
      const f=frequency*ratio;
      const even=amplitude(center,f*2)+amplitude(center,f*4);
      const third=amplitude(center,f*3),fifth=amplitude(center,f*5);
      const odd=Math.max(0,third-1.45*Math.max(amplitude(center,f*2.86),amplitude(center,f*3.14)))
        +.7*Math.max(0,fifth-1.45*Math.max(amplitude(center,f*4.8),amplitude(center,f*5.2)));
      if(even>bestEven){bestEven=even;bestOdd=odd;}
    }
    if(bestEven>.4&&bestOdd>bestEven*.18)confirmed++;
  }
  return confirmed>=2;
}
export function reconcileVocalPerformance(notes,tracked,pcm,rate){
  const {step,score}=pulseMap(pcm,rate), span=pcm.length/rate;
  const refined=notes.map(n=>({...n}));
  let octaveFixes=0,timingFixes=0;
  for(let i=1;i<refined.length-1;i++){
    const n=refined[i],before=notes[i-1],after=notes[i+1];
    if(n.time-before.time>.62||after.time-n.time>.62||Math.abs(before.midi-after.midi)>5)continue;
    const center=(before.midi+after.midi)/2;
    if(Math.abs(n.midi-center)<8||n.duration>.29)continue;
    const supports=m=>tracked.filter(t=>t.midi===m).reduce((s,t)=>s+overlap(t,n),0);
    const same=supports(n.midi);
    for(const alt of [n.midi-12,n.midi+12]){
      if(Math.abs(alt-center)>4)continue;
      const trackSupport=supports(alt)>=Math.max(.052,same*1.5);
      const harmonicSupport=alt<n.midi&&same<.052&&lowerOctaveEvidence(pcm,rate,n,alt);
      if(!trackSupport&&!harmonicSupport)continue;
      n.midi=alt;octaveFixes++;break;
    }
  }
  const offsets=refined.map((x,i)=>{
    if(i===0&&x.time<.035)return 0;
    const begin=Math.max(1,Math.ceil((x.time-.035)/step));
    const stop=Math.min(score.length-2,Math.floor((x.time+.026)/step));
    let best=-1,value=0,other=0;
    for(let j=begin;j<=stop;j++){
      if(score[j]<score[j-1]||score[j]<=score[j+1])continue;
      const weighted=score[j]-.28*Math.abs(j*step-x.time)/.035;
      if(weighted>value){other=Math.max(other,value);best=j;value=weighted;}
      else if(weighted>other)other=weighted;
    }
    if(best<0||value<.50||value-other<.11)return 0;
    const target=(best-.5)*step,d=target-x.time;
    if(Math.abs(d)<.010)return 0;
    const previous=notes[i-1]?.time??-1,next=notes[i+1]?.time??span+1;
    if(target-previous<.07||next-target<.07)return 0;
    return clamp(d,-.033,.024);
  });
  for(let i=0;i<refined.length;i++){
    const n=refined[i],time=n.time+offsets[i];
    if(offsets[i]){
      n.duration=Math.max(.025,end(n)-time);
      n.time=time;timingFixes++;
    }
  }
  for(let i=0;i+1<refined.length;i++)refined[i].duration=Math.max(.025,Math.min(refined[i].duration,refined[i+1].time-refined[i].time));
  return {notes:refined,octaveFixes,timingFixes};
}

export function previewAtRate(score,speed=1){
  if(!Number.isFinite(speed)||speed<=0)throw new Error('Invalid playback speed');
  return {...score,turn:score.turn/speed,events:score.events.map(n=>({
    ...n,time:n.time/speed,
    ...(Number.isFinite(n.duration)?{duration:n.duration/speed}:{}),
    ...(Number.isFinite(n.tailStart)?{tailStart:n.tailStart/speed}:{})
  }))};
}

export function linkedVocalPeriod(originalTurn,requestedSpeed){
  const speed=clamp(requestedSpeed,originalTurn/240,originalTurn/4);
  return {speed,turn:originalTurn/speed};
}
