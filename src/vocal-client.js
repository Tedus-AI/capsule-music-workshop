import {auditionStem} from './vocal-separation.js';
let w,sequence=0;
export function extractVocalNotes(audio,start,end,{signal,progress}={}){
  signal?.throwIfAborted();
  const {channels:[left,right],start:offset,length,rate}=auditionStem(audio,start,end);
  w??=new Worker(new URL('./vocal-worker.js',import.meta.url),{type:'module'});
  return new Promise((resolve,reject)=>{
    const worker=w,id=++sequence;
    const timeout=setTimeout(()=>fail('人聲分離等候過久，請縮短選段再試。'),480000);
    function cleanup(){
      clearTimeout(timeout);
      signal?.removeEventListener('abort',abort);
      worker.removeEventListener('message',message);
      worker.removeEventListener('error',failed);
    }
    function terminate(){
      worker.terminate();if(w===worker)w=undefined;
    }
    function fail(reason){
      cleanup();terminate();reject(new Error(reason));
    }
    function abort(){cleanup();terminate();reject(signal.reason);}
    function failed(){fail('無法啟動人聲模型。請用新版桌面 Chrome／Edge，或關閉「先分離人聲」。');}
    function message(e){
      if(e.data?.id!==id)return;
      if(e.data.progress){progress?.(e.data.progress);return;}
      if(e.data.error){fail(e.data.error);return;}
      cleanup();resolve(e.data.result);
    }
    worker.addEventListener('message',message);
    worker.addEventListener('error',failed);
    signal?.addEventListener('abort',abort,{once:true});
    worker.postMessage({id,left,right,offset,length,rate},[left.buffer,right.buffer]);
  });
}
