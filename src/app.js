import './style.css';
import { clockText, compile, defaults, nameOf, profile, readScore, samples } from './core.js';
import { createDrumView, files } from './scene.js';

const by = id => document.getElementById(id);
import {saveDrum,DRUM_HANDOFF} from './drum-library.js';
import {createClipEditor} from './clip-editor.js';
import {planVocalPlayback} from './vocal-arrangement.js';
import {linkedVocalPeriod} from './vocal-timing.js';
import {startTabCapture,tabCaptureAvailable} from './tab-audio.js';
function message(id,text,error=false){
  by(id).textContent=text;
  by(id).classList.toggle('error',error);
}
let drumView;
let score=samples[0].notes.map(note=>({...note}));
let options={...defaults};
let vocalPeriod;
let result=compile(score,options);
let selected;
let importing=false;
let recordState='idle',session,backupFile,startedAt,interval;
let pinsOnMap=[];
const graph=by('angle-map');
const pitchSelector=by('note-pitch');
for (let midi=0; midi<=127; midi++) pitchSelector.add(new Option(nameOf(midi),midi));

function graphGrid() {
  const w=graph.clientWidth,h=graph.clientHeight;
  if (!w || !h) return;
  const resolution=Math.min(devicePixelRatio,2);
  graph.width=w*resolution; graph.height=h*resolution;
  const c=graph.getContext('2d');
  c.scale(resolution,resolution);
  const l=51,r=w-22,top=14,end=h-30, dx=(r-l)/360,dy=(end-top)/17;
  c.font='12px sans-serif'; c.textBaseline='middle'; c.textAlign='right';
  c.fillStyle='#62685e';
  for(const tooth of profile.teeth){
    const y=end-tooth.index*dy;
    c.strokeStyle=tooth.midi%12?'#e5e7df':'#bdc5b8';
    c.beginPath();c.moveTo(l,y);c.lineTo(r,y);c.stroke();c.fillText(nameOf(tooth.midi),l-8,y);
  }
  c.textAlign='center';
  for(let i=0;i<=360;i+=45){
    const x=l+i*dx;
    c.strokeStyle=i%90?'#edeee6':'#c9d0c3';
    c.beginPath();c.moveTo(x,top);c.lineTo(x,end);c.stroke();
    if(i%90===0) c.fillText(i+'°',x,end+17);
  }
  const flags=new Set(result.issues.flatMap(issue=>issue.ids));
  pinsOnMap=result.events.map(event=>({id:event.id,x:l+event.pinDeg*dx,y:end-event.tooth*dy}));
  for (const pin of pinsOnMap){
    c.fillStyle=flags.has(pin.id)?'#b66654':'#2d7c6e';
    c.beginPath();c.arc(pin.x,pin.y,pin.id===selected?6:3.15,0,Math.PI*2);c.fill();
    if(pin.id===selected){c.strokeStyle='#193d35';c.stroke();}
  }
}

function inspector() {
  const note=score.find(note=>note.id===selected);
  const pin=result.events.find(event=>event.id===selected);
  by('note-fields').hidden=by('delete-note').hidden=!note;
  if (note) {
    pitchSelector.value = note.midi;
    by('note-time').value=note.time.toFixed(3);
  }
  by('note-summary').textContent=pin ? nameOf(pin.midi)+' · 齒位 '+(pin.tooth+1)+' · '+pin.pinDeg.toFixed(1)+'°'
    : note ? nameOf(note.midi)+' · 待修正' : '從滾筒、展開圖或清單選取音符。';
}

function chooseNote(id,scroll=false) {
  if(!id) return;
  selected=id;
  const row=[...by('score').rows].find(row=>row.dataset.id===id);
  for(const candidate of by('score').rows) candidate.classList.toggle('selected',candidate===row);
  if(scroll&&row) {
    const area=by('score').closest('.score-scroll');
    area.scrollTop+=row.getBoundingClientRect().top-area.getBoundingClientRect().top-35;
  }
  inspector();
  drumView?.refresh(result.events,selected);
  graphGrid();
}

function updateEditor() {
  clip.stop();
  result=compile(score,options);
  const byId=new Map(result.events.map(event=>[event.id,event]));
  const flags=new Set(result.issues.flatMap(issue=>issue.ids));
  const rows=document.createDocumentFragment();
  for (const note of [...score].sort((a,b)=>a.time-b.time||a.midi-b.midi)){
    const pin=byId.get(note.id), row=document.createElement('tr');
    row.dataset.id=note.id;
    row.tabIndex=0;
    row.classList.toggle('selected',selected===note.id);
    row.classList.toggle('flag',flags.has(note.id));
    const pitch=nameOf(note.midi)+(pin&&pin.midi!==note.midi?' → '+nameOf(pin.midi):'');
    for(const cell of [(pin?.time??note.time).toFixed(3)+' s',pitch,pin?pin.tooth+1:'—',pin?pin.pinDeg.toFixed(1)+'°':'待修正']) row.insertCell().textContent=cell;
    rows.append(row);
  }
  by('score').replaceChildren(rows);
  by('note-count').textContent=score.length+' 個音符';
  by('period-text').textContent=options.turn.toFixed(1)+' s／圈';
  by('check-summary').textContent=result.valid ? result.events.length+' 個釘位可試聽 · 實體公差待校正' :
    score.length ? result.issues.filter(issue=>issue.error).length+' 項需要修正。' : '匯入或新增音符後可產生釘位。';
  by('issues').replaceChildren(...result.issues.map(issue=>Object.assign(document.createElement('li'),{textContent:issue.text})));
  by('send').disabled=by('export').disabled=!result.valid;
  inspector();
  drumView?.refresh(result.events,selected);
  graphGrid();
}

function editNote(update) {
  const note=score.find(note=>note.id===selected);
  if (!note) return;
  Object.assign(note,update);
  updateEditor();
}

function loadScore(song,duration=0,{fit=false,vocal=false}={}){
  let arrangement;
  vocalPeriod=undefined;
  score=song.notes;
  selected=null;
  options={...defaults,turn:Math.min(240,Math.max(duration?4:24,Math.round(duration*10+1)/10,Math.ceil(score.at(-1).time+.3)))};
  if(vocal){
    options.turn=Math.min(240,Math.max(4,duration));
    arrangement=planVocalPlayback(score,options.turn,{minimumSpeed:1});
    if(arrangement.notes.length){
      score=arrangement.notes;
      options.transpose=arrangement.transpose;
      options.speed=arrangement.speed;
      options.turn=arrangement.turn;
      vocalPeriod=options.turn*options.speed;
    }
  }else if(fit){
    // Choose a single key for the whole phrase, preserving melodic intervals.
    const pitches=new Set(profile.teeth.map(t=>t.midi%12));
    const shifts=Array.from({length:13},(_,i)=>i-6);
    const rating=shift=>score.reduce((sum,n)=>sum+(pitches.has((n.midi+shift+120)%12)?1:0),0)-Math.abs(shift)*.25;
    options.transpose=shifts.reduce((best,shift)=>rating(shift)>rating(best)?shift:best,0);
    options.fold=true;
  }
  by('title').value=song.name;
  for(const key of ['turn','transpose','speed','spread'])by(key).value=options[key];
  by('fold').checked=options.fold;
  updateEditor();
  return arrangement;
}
const clip=createClipEditor({onScore:loadScore,previewData:()=>{
  if(!vocalPeriod)return {turn:options.turn,events:result.events};
  const durations=new Map(score.map(n=>[n.id,n]));
  const events=result.events.map(e=>({...e,duration:durations.get(e.id)?.duration/options.speed,tailStart:durations.get(e.id)?.tailStart/options.speed}));
  return {turn:options.turn,events,audition:'phrase'};
}});

const importButtons=['choose-midi','choose-audio','example-midi','example-audio'].map(by);
const record=by('tab-record');
function paintRecorder(){
  const capturing=recordState==='recording';
  by('tab-recording').hidden=!capturing;
  record.disabled=!tabCaptureAvailable()||importing||recordState==='choosing'||recordState==='finishing';
  record.textContent=capturing?'停止並匯入':recordState==='choosing'?'等待選擇分頁':recordState==='finishing'?'正在整理錄音':'錄製分頁音訊';
  record.classList.toggle('primary',capturing);
  importButtons.forEach(button=>{button.disabled=importing||recordState!=='idle';});
}
function reportCapture(text,error=false){message('tab-status',text,error);}
function tick(){
  by('tab-elapsed').textContent=clockText(Math.max(0,(performance.now()-startedAt)/1000));
}
record.onclick=async()=>{
  if(recordState==='recording'){
    session.stop();recordState='finishing';paintRecorder();return;
  }
  if(recordState!=='idle'||importing)return;
  recordState='choosing';paintRecorder();clip.stop();
  reportCapture('在瀏覽器視窗選分頁，確認分享該分頁的音訊。');
  try{
    session=await startTabCapture();
    startedAt=performance.now();recordState='recording';tick();paintRecorder();
    interval=setInterval(tick,250);
    reportCapture('正在錄分頁音訊。播完想要的段落，回來按「停止並匯入」。最長 8 分鐘。');
    const {blob,suffix,reason}=await session.done;
    recordState='idle';session=undefined;
    const file=new File([blob],'分頁錄音.'+suffix,{type:blob.type});
    backupFile=file;
    const ok=await importFile('audio',async()=>file,{recorded:true});
    if(ok){
      by('tab-backup').hidden=true;
      reportCapture(reason==='limit'?'已達 8 分鐘上限，錄音已匯入。':'錄音已匯入，可在波形上選段。');
    }else{
      by('tab-backup').hidden=false;
      reportCapture('錄音完成，但無法在此瀏覽器解碼。可先下載原始錄音。',true);
    }
  }catch(err){reportCapture(err.message||'分頁錄音失敗，請重試。',true);}
  finally{clearInterval(interval);session=undefined;recordState='idle';paintRecorder();}
};
by('tab-backup').onclick=()=>{
  if(!backupFile)return;
  const url=URL.createObjectURL(backupFile);
  Object.assign(document.createElement('a'),{href:url,download:backupFile.name}).click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
};
window.addEventListener('pagehide',()=>session?.stop('pagehide'));
if(!tabCaptureAvailable())reportCapture('目前瀏覽器不支援分頁錄音。可改用電腦版 Chrome／Edge，或直接匯入檔案。');
paintRecorder();

async function importFile(kind,from,{recorded=false,instrumental=false}={}){
  if(importing||recordState!=='idle')return false;
  importing=true;paintRecorder();
  message('import-message','正在讀取檔案');
  try {
    const file=await from();
    if(kind==='audio'){
      message('import-message','正在解碼音軌');
      await clip.open(file,{recorded,instrumental});
      message('import-message','已載入，請選擇要轉的片段。');
    }else{
      const song=await readScore(file,kind);
      clip.close();
      loadScore(song);
      message('import-message','已讀取 '+score.length+' 個音符。');
    }
  return true;
  } catch(error) {
    message('import-message',error.message||'匯入失敗。',true);
    return false;
  } finally {
    importing=false;paintRecorder();
  }
}
for(const kind of ['midi','audio']){
  by('choose-'+kind).onclick=()=>by(kind+'-file').click();
  by(kind+'-file').onchange=event=>{
    const file=event.target.files?.[0];
    event.target.value='';
    if(file) importFile(kind,async()=>file);
  };
  by('example-'+kind).onclick=()=>importFile(kind,async()=>{
    const suffix=kind==='midi'?'.mid':'.mp3';
    const response=await fetch(files(kind==='midi'?'sample'+suffix:'audio-sections-demo.mp3'));
    if(!response.ok) throw new Error('示範檔無法載入。');
    return new File([await response.blob()],(kind==='midi'?'短曲示範':'雙副歌示範')+suffix);
  }, {instrumental:kind==='audio'});
}
for (const key of ['turn','transpose','speed']) {
  by(key).onchange=event=>{
    const value=event.target.valueAsNumber;
    if(Number.isFinite(value)) options[key]=Math.min(Number(event.target.max),Math.max(Number(event.target.min),key==='transpose'?Math.round(value):value));
    if(vocalPeriod!==undefined&&key==='speed'){
      Object.assign(options,linkedVocalPeriod(vocalPeriod,options.speed));
      by('turn').value=Number(options.turn.toFixed(4));
    }else if(vocalPeriod!==undefined&&key==='turn')vocalPeriod=options.turn*options.speed;
    event.target.value=Number(options[key].toFixed(4));
    updateEditor();
  };
}
by('spread').onchange=event=>{options.spread=Number(event.target.value);updateEditor();};
by('fold').onchange=event=>{options.fold=event.target.checked;updateEditor();};
pitchSelector.onchange=event=>editNote({midi:Number(event.target.value)});
by('note-time').onchange=event=>{
  if(Number.isFinite(event.target.valueAsNumber)) editNote({time:Math.max(0,event.target.valueAsNumber)});
  else inspector();
};
by('score').onclick=event=>chooseNote(event.target.closest('tr')?.dataset.id);
by('score').onkeydown=event=>{
  if(event.key==='Enter'||event.key===' ') {event.preventDefault();chooseNote(event.target.closest('tr')?.dataset.id);}
};
graph.onclick=event=>{
  const bounds=graph.getBoundingClientRect();
  let closest, distance=11;
  for(const pin of pinsOnMap){
    const d=Math.hypot(pin.x-event.clientX+bounds.left,pin.y-event.clientY+bounds.top);
    if(d<distance){closest=pin;distance=d;}
  }
  if(closest) chooseNote(closest.id,true);
};
by('add-note').onclick=()=>{
  const note=score.find(n=>n.id===selected);
  selected=crypto.randomUUID();
  score.push({ id:selected,midi:note?.midi??72,time:note?note.time+.55:.32 });
  updateEditor();
  chooseNote(selected,true);
};
by('delete-note').onclick=()=>{score=score.filter(note=>note.id!==selected);selected=undefined;updateEditor();};
new ResizeObserver(graphGrid).observe(graph);
function makeDrum() {
  return {id:crypto.randomUUID(),name:by('title').value.trim()||'自製滾筒',turn:options.turn,events:result.events};
}
by('send').onclick=()=>{
  if(!result.valid) return;
  const drum=makeDrum();
  try{
    saveDrum(drum);
    sessionStorage.setItem(DRUM_HANDOFF,drum.id);
    location.href='./?install='+encodeURIComponent(drum.id);
  }catch{
    message('import-message','瀏覽器無法儲存滾筒。請先下載釘位資料。',true);
  }
};
by('export').onclick=()=>{
  if(!result.valid) return;
  const drum=makeDrum(), payload=JSON.stringify({...drum,profile,units:{length:'mm',phase:'deg',time:'s'},calibration:'demo'},null,2);
  const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
  const anchor=Object.assign(document.createElement('a'),{href:url,download:drum.name+'.json'});
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};


updateEditor();
createDrumView(by('drum-view'),id=>chooseNote(id,true)).then(view=>{drumView=view;drumView.refresh(result.events,selected);});
function animate(){clip.frame();drumView?.draw();requestAnimationFrame(animate);}
requestAnimationFrame(animate);
