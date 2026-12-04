import * as ort from 'onnxruntime-web/wasm';
import {isolateChannels,supportedSlice,subtractVocal,VOCAL_MODEL,MODEL_BYTES,MODEL_WINDOW} from './vocal-separation.js';
import {trackVocalNotes} from './vocal-pitch.js';

ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
ort.env.wasm.wasmPaths={
  mjs:new URL('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',import.meta.url).href,
  wasm:new URL('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',import.meta.url).href
};
async function loadWeights(progress){
  let cache,cached;
  try{cache=await caches.open('capsule-vocals-v1');cached=await cache.match(VOCAL_MODEL);}catch{}
  if(cached){
    const weights=await cached.arrayBuffer();
    if(weights.byteLength===MODEL_BYTES){progress('從快取載入人聲模型');return weights;}
    await cache.delete(VOCAL_MODEL).catch(()=>{});
  }
  const response=await fetch(VOCAL_MODEL);
  if(!response.ok)throw new Error('無法下載人聲模型。請檢查網路，或關閉「先分離人聲」。');
  const save=cache?.put(VOCAL_MODEL,response.clone()).catch(()=>{});
  if(!response.body){
    const weights=await response.arrayBuffer();
    if(weights.byteLength!==MODEL_BYTES)throw new Error('人聲模型檔案不完整，請重試。');
    return weights;
  }
  const reader=response.body.getReader(),chunks=[];
  const total=Number(response.headers.get('Content-Length'))||MODEL_BYTES;
  let size=0,bucket=-1;
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    chunks.push(value);size+=value.length;
    const p=Math.min(99,Math.round(size/total*100));
    if(Math.floor(p/5)!==bucket){bucket=Math.floor(p/5);progress('正在下載人聲模型 '+p+'%');}
  }
  await save;
  if(size!==MODEL_BYTES){await cache?.delete(VOCAL_MODEL).catch(()=>{});throw new Error('人聲模型檔案不完整，請重試。');}
  return new Blob(chunks).arrayBuffer();
}
let session;
self.onmessage=async(e)=>{
  const {id,left,right,offset,length,rate}=e.data;
  const progress=message=>self.postMessage({id,progress:message});
  try{
    if(!session){
      const weights=await loadWeights(progress);
      progress('正在初始化人聲模型');
      session=await ort.InferenceSession.create(weights,{executionProviders:['wasm'],graphOptimizationLevel:'disabled'});
    }
    const vocals=await isolateChannels(left,right,async data=>{
      const input=new ort.Tensor('float32',data,[1,2,MODEL_WINDOW]);
      let output;
      try{
        output=(await session.run({mix:input})).stems;
        const source=output.data;
        return [source.slice(6*MODEL_WINDOW,7*MODEL_WINDOW),source.slice(7*MODEL_WINDOW,8*MODEL_WINDOW)];
      }finally{input.dispose();output?.dispose();}
    },p=>progress('正在分離人聲 '+Math.round(p*100)+'%'));
    progress('正在找人聲旋律');
    const centered=vocals[0].map((left,i)=>(left+vocals[1][i])*.5);
    const sourcePeak=centered.subarray(offset,offset+length).reduce((m,x)=>Math.max(m,Math.abs(x)),0);
    const voiceGain=Math.min(4,.82/sourcePeak);
    const pcm=supportedSlice(centered,offset,length,rate),notes=trackVocalNotes(pcm,rate);
    const residual=subtractVocal([left,right],vocals,offset,length);
    self.postMessage({id,result:{pcm,notes,rate,residual,voiceGain}},[pcm.buffer,...residual.map(x=>x.buffer)]);
  }catch(err){self.postMessage({id,error:err.message||'分離人聲失敗。'});}
};
