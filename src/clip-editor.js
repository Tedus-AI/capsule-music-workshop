import {decodeScoreAudio,mixAudio,readAudioSegment,Player,renderOriginalTone} from './core.js';
import {MAX_CLIP,clipBounds,peaks,suggestSections} from './audio-segments.js';
import {MAX_VOCAL_CLIP} from './vocal-separation.js';
import {makeVocalScore} from './vocal-pipeline.js';
import {previewAtRate} from './vocal-timing.js';

const el=id=>document.getElementById(id);
const stamp=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const delay=()=>new Promise(r=>setTimeout(r,0));
export function createClipEditor({onScore,previewData}){
  const panel=el('clip-editor'),wave=el('clip-wave');
  let audio,file,start,end,mixed,ctx,source,started,dragging,sourceNonce=0,clipNonce=0,revision=0,converted=false,analysis=0,reading,stem,backing,raw,rawExporting,playMode,sourceMode;
  const player=new Player(()=>paintButtons(),()=>{});
  const report=(text,error=false)=>{
    el('clip-status').textContent=text;
    el('clip-status').classList.toggle('error',error);
  };
  const vocal=()=>el('clip-vocals').checked;
  const limit=()=>vocal()?MAX_VOCAL_CLIP:MAX_CLIP;
  const promptRange=()=>end-start>limit()
    ? '請將選段縮到 '+limit()+' 秒內再轉換；仍可試聽與下載。'
    :'選好後按「轉成音樂盒」。';
  function paintButtons(){
    el('clip-raw-export').disabled=!raw?.events.length||rawExporting===raw;
    const listening=!!source&&sourceMode==='original',listeningStem=!!source&&sourceMode==='stem';
    for(const [id,active,label,enabled] of [
      ['clip-listen',listening,'循環聽原曲片段',!!audio],
      ['clip-vocal-listen',listeningStem,'聽分離人聲',!!stem],
      ['clip-backing-listen',!!source&&sourceMode==='backing','聽去人聲伴奏',!!backing],
      ['clip-raw-listen',player.playing&&playMode==='raw','聽原調旋律（保留節奏）',!!raw?.events.length],
      ['clip-box-listen',player.playing&&playMode==='box','試聽 18 齒音樂盒',converted]
    ]){
      el(id).textContent=active?'停止播放':label;
      el(id).setAttribute('aria-pressed',String(active));
      el(id).disabled=!enabled;
    }
  }
  function stopSource(){
    sourceNonce++;
    if(source){source.stop();source.disconnect();source=undefined;}
    el('clip-head').setAttribute('visibility','hidden');
    paintButtons();
  }
  function stop(){
    stopSource();player.stop();
  }
  function draw(){
    const x=t=>t/audio.duration*720;
    el('clip-band').setAttribute('x',x(start));el('clip-band').setAttribute('width',x(end-start));
    for(const [id,time] of [['clip-a',start],['clip-b',end]]){
      el(id).setAttribute('x1',x(time));el(id).setAttribute('x2',x(time));
    }
    // Preserve exact endpoints separately from the 0.01 s display.
    el('clip-start').value=start.toFixed(2);
    el('clip-end').value=end.toFixed(2);
    el('clip-length').textContent=(end-start).toFixed(2)+' 秒';
    el('clip-convert').disabled=Boolean(reading)||end-start>limit();
    el('clip-cancel').hidden=!reading;
    el('clip-melody').disabled=vocal();
  }
  function clearConversion(){
    if(reading){reading.abort();reading=undefined;}
    revision++;converted=false;stem=undefined;backing=undefined;raw=undefined;stop();
    el('clip-result').textContent='';
    el('clip-convert').disabled=!audio||end-start>limit();
    el('clip-cancel').hidden=true;
  }
  function range(a,b,edge='end'){
    if(!audio)return;
    const values=clipBounds(a,b,audio.duration,edge);
    if(Math.abs(values[0]-start)>1e-5||Math.abs(values[1]-end)>1e-5){
      [start,end]=values;clearConversion();
      for(const btn of el('clip-candidates').children)btn.setAttribute('aria-pressed','false');
      report(promptRange());
    }
    draw();
  }
  for(const edge of ['start','end']){
    el('clip-'+edge).addEventListener('change',e=>{
      const v=e.target.valueAsNumber;
      if(!Number.isFinite(v)){if(audio)draw();return;}
      if(edge==='start')range(v,v>=end?Math.min(audio.duration,v+end-start):end,'start');
      else range(v<=start?Math.max(0,v-(end-start)):start,v,'end');
    });
  }
  const timeAt=e=>{
    const box=wave.getBoundingClientRect();
    return Math.min(audio.duration,Math.max(0,(e.clientX-box.left)/box.width*audio.duration));
  };
  wave.addEventListener('pointerdown',e=>{
    if(!audio||e.button!==0)return;
    const time=timeAt(e),pad=audio.duration*10/wave.getBoundingClientRect().width;
    wave.setPointerCapture(e.pointerId);
    if(time>start+pad&&time<end-pad){dragging={edge:'move',offset:time-start,length:end-start};return;}
    dragging={edge:Math.abs(time-start)<=Math.abs(time-end)?'start':'end'};
    if(dragging.edge==='start')range(time,end,'start');else range(start,time,'end');
  });
  wave.addEventListener('pointermove',e=>{
    if(!dragging||!wave.hasPointerCapture(e.pointerId))return;
    if(dragging.edge==='start')range(timeAt(e),end,'start');
    else if(dragging.edge==='end')range(start,timeAt(e),'end');
    else{
      const a=Math.max(0,Math.min(audio.duration-dragging.length,timeAt(e)-dragging.offset));
      range(a,a+dragging.length);
    }
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])wave.addEventListener(event,()=>{dragging=undefined;});
  async function listenSource(mode){
    if(source&&sourceMode===mode){stopSource();return;}
    stop();
    const isOriginal=mode==='original',buffer=isOriginal?audio:mode==='stem'?stem:backing;
    if(!buffer)return;
    const nonce=sourceNonce;
    try{
      const Audio=window.AudioContext??window.webkitAudioContext;
      ctx??=new Audio();await ctx.resume();
      if(nonce!==sourceNonce)return;
      const good=ctx.createBufferSource();
      good.buffer=buffer;good.loop=true;
      good.loopStart=isOriginal?start:0;good.loopEnd=isOriginal?end:buffer.duration;
      good.connect(ctx.destination);started=ctx.currentTime;
      good.start(started,good.loopStart);source=good;sourceMode=mode;paintButtons();
    }catch{report('瀏覽器無法播放這段音訊，請再試一次。',true);}
  }
  el('clip-listen').onclick=()=>listenSource('original');
  el('clip-vocal-listen').onclick=()=>listenSource('stem');
  el('clip-backing-listen').onclick=()=>listenSource('backing');
  el('clip-detect').onclick=async()=>{
    if(!audio)return;
    const token=++analysis,open=clipNonce;
    const candidates=el('clip-candidates');
    candidates.replaceChildren();
    el('clip-detect').disabled=true;
    report('正在找歌曲裡重複出現的段落…');
    try{
      const result=await suggestSections(mixed,audio.sampleRate,async()=>{
        await delay();
        if(open!==clipNonce||token!==analysis)throw new DOMException('cancelled','AbortError');
      });
      if(open!==clipNonce||token!==analysis)return;
      result.forEach(({start:a,end:b},i)=>{
        const button=document.createElement('button');
        button.type='button';button.className='button';
        button.textContent='候選 '+(i+1)+' · '+stamp(a)+'–'+stamp(b);
        button.onclick=()=>{
          range(a,b);
          for(const other of candidates.children)other.setAttribute('aria-pressed',String(other===button));
          report('已套用候選，可以試聽或手動微調。');
        };
        button.setAttribute('aria-pressed','false');candidates.append(button);
      });
      report(result.length?'找到可能的副歌或重複段，按候選套用範圍。':'沒有找到明顯的重複段，仍可手動選取。');
    }catch(err){if(open===clipNonce&&token===analysis&&err.name!=='AbortError')report('無法推薦段落，請改用手動選段。',true);}
    finally{if(open===clipNonce&&token===analysis)el('clip-detect').disabled=false;}
  };
  for(const id of ['clip-melody','clip-vocals'])el(id).onchange=()=>{
    clearConversion();if(audio){draw();report(promptRange());}
  };
  el('clip-cancel').onclick=()=>{
    clearConversion();if(audio)draw();report('已取消轉換，原始音訊和選段仍保留。');
  };
  el('clip-convert').onclick=async()=>{
    if(!audio||reading||end-start>limit())return;
    clearConversion();
    const token=revision,m=clipNonce,job=new AbortController(),isVocal=vocal(),period=end-start;
    const progress=text=>{if(token===revision&&m===clipNonce)report(text);};
    reading=job;draw();
    try{
      let song;
      if(isVocal){
        progress('正在準備人聲分離');
        const {extractVocalNotes}=await import('./vocal-client.js');
        const {pcm,notes,rate,residual,voiceGain}=await extractVocalNotes(audio,start,end,{signal:job.signal,progress});
        if(token!==revision||m!==clipNonce)return;
        stem=new AudioBuffer({length:pcm.length,numberOfChannels:1,sampleRate:rate});
        stem.copyToChannel(pcm,0);
        backing=new AudioBuffer({length:pcm.length,numberOfChannels:residual.length,sampleRate:rate});
        residual.forEach((channel,i)=>backing.copyToChannel(channel,i));paintButtons();
        const name=file.name.replace(/\.[^.]+$/,'').slice(0,32)+' '+stamp(start)+'–'+stamp(end);
        let spectral=[],fallback=false;
        try{
          const analysis=await readAudioSegment(stem,file.name,0,stem.duration,{
            melody:true,signal:job.signal,progress:t=>progress('分離完成。'+t)
          });
          spectral=analysis.notes;
        }catch(err){job.signal.throwIfAborted();fallback=true;}
        job.signal.throwIfAborted();
        const score=makeVocalScore({spectral,tracked:notes,pcm,voiceGain,residual,rate,period});
        if(!score.notes.length)throw new Error('可試聽分離人聲，但這段沒有抓到穩定旋律。請縮短或換段再試。');
        song={name,fallback,...score};
      }else{
        song=await readAudioSegment(audio,file.name,start,end,{melody:el('clip-melody').checked,signal:job.signal,progress});
      }
      if(token!==revision||m!==clipNonce)return;
      raw={turn:period,audition:isVocal?'phrase':'default',events:song.notes.map(n=>({time:n.time,midi:n.midi,duration:n.duration,tailStart:n.tailStart}))};
      el('clip-preview-rate').value='1';
      const arrangement=onScore(song,period,{fit:el('clip-melody').checked,vocal:isVocal});
      converted=true;paintButtons();
      report((song.fallback?'辨音模型未完成，已用基頻追蹤備用結果。':'')+'抓到 '+song.notes.length+' 個音。'+(song.glides?'已合併 '+song.glides+' 處連續滑音的多餘撥音。':'')+'可先聽原調旋律，再試聽 18 齒版本。');
      el('clip-result').textContent=arrangement?.notes.length
        ? '18 齒編排：整段 '+Math.round(arrangement.speed*100)+'% 速度，所有拍距等比例保留；整段移調 '+arrangement.transpose+' 半音。個別微調 '+arrangement.shifted+' 音、換八度 '+arrangement.folded+' 音、略過 '+arrangement.omitted+' 音。未套音梳的試聽不受這些改動。'
        :'未套音梳版保留辨識到的音高與起音；排釘前請查看右側警告。';
    }catch(err){if(token===revision&&m===clipNonce)report(err.message||'音檔轉換失敗。',true);}
    finally{if(reading===job){reading=undefined;draw();}}
  };
  async function listenNotes(mode){
    if(player.playing&&playMode===mode){player.stop();return;}
    const score=mode==='raw'?raw:converted?previewData():undefined;
    const data=score&&previewAtRate(score,Number(el('clip-preview-rate').value));
    if(!data?.events.length){report('目前沒有可試聽的音符，請先調整移調或音符。',true);return;}
    stop();
    const nonce=sourceNonce;
    playMode=mode;player.setDrum(data);player.wind=1;
    try{await player.start(()=>sourceNonce===nonce);}
    catch{report('瀏覽器無法播放合成撥音，請再試一次。',true);}
  }
  el('clip-preview-rate').onchange=()=>{if(player.playing)stop();};
  el('clip-raw-listen').onclick=()=>listenNotes('raw');
  el('clip-box-listen').onclick=()=>listenNotes('box');
  el('clip-raw-export').onclick=async()=>{
    if(!raw?.events.length||rawExporting===raw)return;
    const token=revision, snapshot=raw, filename=file.name.replace(/\.[^.]+$/,'');
    rawExporting=snapshot;paintButtons();
    try{
      const {clipFile}=await import('./clip-export.js');
      const data=renderOriginalTone(snapshot);
      const {blob}=await clipFile(data,0,snapshot.turn);
      if(token!==revision)return;
      const url=URL.createObjectURL(blob);
      Object.assign(document.createElement('a'),{href:url,download:filename+'-原速原調.mp3'}).click();
      setTimeout(()=>URL.revokeObjectURL(url),1500);
    }catch{if(token===revision)report('無法下載原調音檔，請重試。',true);}
    finally{if(rawExporting===snapshot)rawExporting=undefined;if(token===revision)paintButtons();}
  };

  el('clip-export').onclick=async()=>{
    if(!audio)return;
    const job=clipNonce,data=audio,begin=start,finish=end,filename=file.name;
    const btn=el('clip-export');btn.disabled=true;
    try{
      const {clipFile}=await import('./clip-export.js');
      const {blob,ext}=await clipFile(data,begin,finish);
      if(job!==clipNonce)return;
      const url=URL.createObjectURL(blob);
      Object.assign(document.createElement('a'),{href:url,download:filename.replace(/\.[^.]+$/,'')+'-選段.'+ext}).click();
      setTimeout(()=>URL.revokeObjectURL(url),1500);
    }catch{if(job===clipNonce)report('音檔無法下載，請縮短選段再試。',true);}
    finally{if(job===clipNonce)btn.disabled=false;}
  };
  return {
    async open(f,{recorded=false,instrumental=false}={}){
      this.close();
      if(f.size>128*1024*1024)throw new Error('檔案超過 128 MB，請改用音檔或較短的影片。');
      const token=clipNonce;
      const decoded=await decodeScoreAudio(f);
      if(token!==clipNonce)return;
      audio=decoded;file=f;mixed=mixAudio(audio);
      if(audio.duration<.25){this.close();throw new Error('音檔至少要有 0.25 秒。');}
      start=0;end=recorded?audio.duration:Math.min(24,audio.duration);
      el('clip-vocals').checked=!instrumental;
      const waveform=peaks(mixed,360);
      el('clip-peaks').setAttribute('d',waveform.map(([a,b],i)=>'M'+(i*2+1)+' '+(45-a*42).toFixed(1)+'V'+(45-b*42).toFixed(1)).join(''));
      el('clip-filename').textContent=f.name;
      el('clip-duration').textContent='全長 '+stamp(audio.duration);
      for(const edge of ['start','end'])el('clip-'+edge).max=audio.duration.toFixed(3);
      el('clip-detect').disabled=false;el('clip-export').disabled=false;
      panel.hidden=false;
      draw();paintButtons();
      const max=waveform.reduce((m,[a,b])=>Math.max(m,-a,b),0);
      if(recorded&&max<.00015)report('錄音幾乎沒有聲音。請確認影片正在播放，並分享同一個分頁的音訊。',true);
      else if(end-start>limit())report(promptRange());
      else report('可手動選段，也可先找可能的副歌。');
      panel.scrollIntoView({block:'nearest'});
    },
    close(){
      clipNonce++;clearConversion();audio=undefined;mixed=undefined;panel.hidden=true;
      el('clip-candidates').replaceChildren();
    },
    stop,
    frame(){
      if(source){
        const pos=start+(ctx.currentTime-started)%(end-start);
        const head=el('clip-head'),x=720*pos/audio.duration;
        head.setAttribute('visibility','visible');head.setAttribute('x1',x);head.setAttribute('x2',x);
      }
      player.frame();
    }
  };
}
