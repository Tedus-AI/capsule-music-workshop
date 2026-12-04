const stopTracks=stream=>stream?.getTracks().forEach(track=>track.stop());
export const captureOptions={
  video:{displaySurface:'browser'},
  audio:true,
  selfBrowserSurface:'exclude',
  monitorTypeSurfaces:'exclude',
  systemAudio:'exclude',
  windowAudio:'exclude',
  surfaceSwitching:'exclude'
};

export function tabCaptureAvailable(api=globalThis){
  return typeof api.navigator?.mediaDevices?.getDisplayMedia==='function'&&typeof api.MediaRecorder==='function'&&typeof api.MediaStream==='function';
}

export async function startTabCapture(api=globalThis,limitMs=8*60*1000){
  if(!tabCaptureAvailable(api))throw new Error('請用電腦版 Chrome 或 Edge 開啟工坊；也可以直接匯入檔案。');
  let shared,recorder;
  try {
    shared=await api.navigator.mediaDevices.getDisplayMedia(captureOptions);
    const v=shared.getVideoTracks()[0],audio=shared.getAudioTracks()[0];
    if(v?.getSettings().displaySurface!=='browser'){
      throw new Error('請選「分頁」，不要選整個螢幕或視窗。');
    }
    if(!audio||audio.readyState==='ended')throw new Error('沒有收到分頁音訊。請重新分享並開啟「分享分頁音訊」。');
    const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus']
      .find(type=>api.MediaRecorder.isTypeSupported(type));
    // The browser's picker supplies a video track, but only the audio track enters the encoder.
    const audioOnly=new api.MediaStream([audio]);
    recorder=mime?new api.MediaRecorder(audioOnly,{mimeType:mime}):new api.MediaRecorder(audioOnly);
    const chunks=[];
    let timer,reason='manual',failure,resolve,reject,requestingStop=false;
    const done=new Promise((a,b)=>{resolve=a;reject=b;});
    const release=()=>{api.clearTimeout(timer);stopTracks(shared);};
    function stop(why='manual'){
      if(requestingStop)return;
      requestingStop=true;reason=why;
      try{
        if(recorder.state!=='inactive')recorder.stop();
      }catch(err){failure=err;reject(err);}
      finally{release();}
    }
    recorder.addEventListener('dataavailable',e=>{if(e.data?.size)chunks.push(e.data);});
    recorder.addEventListener('stop',()=>{
      release();
      if(failure){reject(failure);return;}
      if(!chunks.length){reject(new Error('這次沒有錄到資料。請先播放影片，再錄一小段。'));return;}
      const type=recorder.mimeType||chunks[0].type||'audio/webm';
      const suffix=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
      resolve({blob:new Blob(chunks,{type}),suffix,reason});
    });
    recorder.addEventListener('error',e=>{
      failure=e.error??new Error('瀏覽器錄音中斷，請重試。');
      release();reject(failure);
    });
    v.addEventListener('ended',()=>stop('share-ended'),{once:true});
    audio.addEventListener('ended',()=>stop('share-ended'),{once:true});
    recorder.start(1000);
    timer=api.setTimeout(()=>stop('limit'),limitMs);
    return {done,stop};
  }catch(err){
    stopTracks(shared);
    if(err.name==='NotAllowedError'||err.name==='AbortError'){
      throw new Error('沒有開始分享。如果是你取消的，可直接重試；若沒有選擇畫面，可能是瀏覽器或公司政策阻擋。');
    }
    if(err.name==='NotReadableError')throw new Error('瀏覽器無法擷取該分頁。請換一個分頁或匯入本機檔案。');
    throw err;
  }
}
