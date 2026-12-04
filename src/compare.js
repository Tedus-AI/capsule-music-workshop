import './style.css';
import { compile,samples } from './core.js';
import { createBox } from './scene.js';
const button=document.getElementById('pose');
const reference=document.getElementById('reference');
const status=document.getElementById('qa');
let open=false;
createBox(document.getElementById('actual'),()=>{}).then(box=>{
  box.setDrum({events:compile(samples[0].notes).events});
  if(box.fixed) document.getElementById('caption').textContent='Blender 模型渲染 · 定角';
  status.textContent=box.fixed?'可切換合蓋與開蓋。目前以定角模型渲染比對。':'可切換開蓋與合蓋。右圖可旋轉。';
  button.onclick=()=>{
    open=!open;
    reference.src='./assets/reference-'+(open?'open':'closed')+'.png';
    reference.alt=open?'原始開蓋外觀設定':'原始合蓋外觀設定';
    button.textContent=open?'切換到合蓋':'切換到開蓋';
    box.reset();
  };
  let last=performance.now();
  function frame(now){
    box.draw(now,Math.min(.05,(now-last)/1000),{open,phase:0,playing:false,compare:true});
    last=now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}).catch(()=>{status.textContent='模型載入失敗。';});
