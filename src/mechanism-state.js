// Demo limit calculated from the V1.C nominal held angle and 36:20 output.
// This is not an empirical spring capacity or a prediction of playback time.
export const CAPACITY=14, WIND_DEG=15, DRUM_PER_STROKE=27;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function machine({period=()=>null}={}){
  let frame=1,phase='ready',motion=null,pending=null,held=false,automatic=false;
  let stored=0,strokeBase=0,playingCount=0,angle=0;
  const ease=t=>t*t*(3-2*t);
  const to=(end,start,ms,done,curve=ease)=>{motion={from:frame,end,start,ms,done,curve};};
  function reset(){
    frame=1;phase='ready';motion=pending=null;held=automatic=false;
    stored=strokeBase=playingCount=angle=0;
  }
  function schedule(t,run){pending={t,run};}
  function complete(t){
    stored=Math.min(CAPACITY,stored+1);
    phase=stored===CAPACITY?'full':'charged';
    if(automatic){
      if(stored===CAPACITY)schedule(t+380,startPlay);
      else schedule(t+95,k=>startStroke(k,false));
    }
  }
  function up(now){phase='return';to(65,now,automatic?245:550,complete);}
  function startStroke(now,keep){
    strokeBase=stored;frame=1;angle=0;held=keep;phase='down';
    to(34,now,automatic?300:540,t=>{if(held)phase='held';else up(t);});
  }
  function down(now,keep=true){
    if(automatic||!['ready','charged','done','inspect'].includes(phase))return false;
    if(phase==='done'||phase==='inspect')reset();
    startStroke(now,keep);return true;
  }
  function release(now){
    held=false;
    if(phase==='held')up(now);
  }
  function startPlay(now){
    playingCount=stored;phase='unlock';frame=65;angle=0;
    to(70,now,380,t=>{
      phase='playing';
      const seconds=period();
      const duration=seconds?seconds*1000*playingCount*DRUM_PER_STROKE/360:
        playingCount===1?3300:Math.max(3800,playingCount*1050);
      to(110,t,duration,()=>{
        phase='done';stored=0;automatic=false;
      },u=>u);
    });
  }
  function play(now){
    if(automatic||!['charged','full'].includes(phase))return false;
    startPlay(now);return true;
  }
  function auto(now){
    if(!['ready','charged','full','done','inspect'].includes(phase)||automatic)return false;
    if(phase==='done'||phase==='inspect')reset();
    automatic=true;
    if(stored===CAPACITY)schedule(now+280,startPlay);
    else startStroke(now,false);
    return true;
  }
  function cancelAuto(){
    if(!automatic||['unlock','playing'].includes(phase))return false;
    automatic=false;pending=null;
    return true;
  }
  function seek(f){
    if(automatic||motion||phase==='held')return false;
    reset();frame=clamp(Number(f),1,110);phase='inspect';return true;
  }
  function tick(now){
    for(let iterations=0;iterations<64;iterations++){
      if(pending&&!motion&&now>=pending.t){const {t,run}=pending;pending=null;run(t);}
      if(!motion)break;
      const {from,end,start,ms,done,curve}=motion;
      const t=clamp((now-start)/ms,0,1);
      frame=from+(end-from)*curve(t);
      if(phase==='playing')angle=playingCount*DRUM_PER_STROKE*t;
      if(t<1)break;
      motion=null;done(start+ms);
    }
    const remaining=['unlock','playing','done'].includes(phase)
      ?Math.max(0,playingCount-angle/DRUM_PER_STROKE):stored;
    return {frame,phase,stored,automatic,strokeBase,playingCount,angle,remaining};
  }
  return {down,release,play,auto,cancelAuto,seek,reset,tick,get frame(){return frame;},get phase(){return phase;}};
}
