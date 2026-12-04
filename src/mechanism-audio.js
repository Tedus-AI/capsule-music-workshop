// Synthetic preview mapped to each V1.C comb lane, not recorded product audio.
const pitches=[60,62,64,65,67,69,71,72,74,76,77,79,81,83,84,86,88,89];
export function soundEngine(enabled){
 let ctx,bus;
 function arm(){
  if(!enabled())return;
  try{
   const Audio=window.AudioContext||window.webkitAudioContext;
   if(!Audio)return;
   if(!ctx){
    ctx=new Audio();bus=ctx.createGain();bus.gain.value=.6;bus.connect(ctx.destination);
   }
   if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  }catch{/* Audio is optional; mechanical playback continues. */}
 }
 function pluck(lane,offset=0){
  if(!ctx||ctx.state!=='running'||!enabled())return;
  const f=440*2**((pitches[lane-1]-69)/12),t=ctx.currentTime+.009+offset;
  for(const [ratio,volume,decay] of [[1,.105,.62],[2.57,.036,.25],[5.12,.012,.095]]){
   const osc=ctx.createOscillator(),v=ctx.createGain();
   osc.frequency.value=f*ratio;v.gain.setValueAtTime(.0001,t);
   v.gain.linearRampToValueAtTime(volume,t+.004);
   v.gain.exponentialRampToValueAtTime(.0001,t+decay);
   osc.connect(v);v.connect(bus);osc.start(t);osc.stop(t+decay+.01);
  }
 }
 return {arm,pluck};
}
