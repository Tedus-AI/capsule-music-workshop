import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startTabCapture,tabCaptureAvailable} from '../src/tab-audio.js';
class Track extends EventTarget{
  constructor(kind,displaySurface){super();this.kind=kind;this.surface=displaySurface;this.readyState='live';this.stops=0;}
  getSettings(){return {displaySurface:this.surface};}
  stop(){this.stops++;this.readyState='ended';}
  end(){this.readyState='ended';this.dispatchEvent(new Event('ended'));}
}
class Stream{
  constructor(tracks){this.tracks=tracks;}
  getTracks(){return this.tracks;}
  getVideoTracks(){return this.tracks.filter(x=>x.kind==='video');}
  getAudioTracks(){return this.tracks.filter(x=>x.kind==='audio');}
}
function rig({surface='browser',audio=true,denied=false,empty=false}={}){
  let request,recorded,when, ms;
  const video=new Track('video',surface);
  const sound=new Track('audio');
  class Recorder extends EventTarget{
    static isTypeSupported(mime){return mime==='audio/webm;codecs=opus';}
    constructor(stream,{mimeType}){
      super();recorded=stream;this.mimeType=mimeType;this.state='inactive';
    }
    start(){this.state='recording';}
    stop(){
      this.state='inactive';
      queueMicrotask(()=>{
        const event=new Event('dataavailable');
        event.data=new Blob(empty?[]:['audio-bytes'],{type:this.mimeType});
        this.dispatchEvent(event);
        this.dispatchEvent(new Event('stop'));
      });
    }
  }
  const api={
    navigator:{mediaDevices:{getDisplayMedia: async options=>{
      request=options;
      if(denied)throw new DOMException('Denied','NotAllowedError');
      return new Stream(audio?[video,sound]:[video]);
    }}},
    MediaRecorder:Recorder, MediaStream:Stream,
    setTimeout(fn,duration){when=fn;ms=duration;return 1;},
    clearTimeout(){when=undefined;}
  };
  return {api,video,sound,options:()=>request,recorded:()=>recorded,timeout:()=>when?.(),duration:()=>ms};
}
assert.equal(tabCaptureAvailable({}),false);
const good=rig(), session=await startTabCapture(good.api);
assert.equal(good.options().systemAudio,'exclude');
assert.equal(good.options().video.displaySurface,'browser');
assert.deepEqual(good.recorded().getTracks(),[good.sound]);
assert.equal(good.duration(),480000);
session.stop();
let result=await session.done;
assert.equal(result.reason,'manual');
assert.equal(result.suffix,'webm');
assert.equal(await result.blob.text(),'audio-bytes');
assert.equal(good.video.readyState,'ended');assert.equal(good.sound.readyState,'ended');
const stopped=rig(), ended=await startTabCapture(stopped.api);
stopped.video.end();
assert.equal((await ended.done).reason,'share-ended');
const bounded=rig(), timeout=await startTabCapture(bounded.api,2000);
assert.equal(bounded.duration(),2000);
bounded.timeout();
assert.equal((await timeout.done).reason,'limit');
const wrong=rig({surface:'monitor'});
await assert.rejects(startTabCapture(wrong.api),/請選「分頁」/);
assert.equal(wrong.video.readyState,'ended');assert.equal(wrong.sound.readyState,'ended');
const missing=rig({audio:false});
await assert.rejects(startTabCapture(missing.api),/沒有收到分頁音訊/);
assert.equal(missing.video.readyState,'ended');
await assert.rejects(startTabCapture(rig({denied:true}).api),/沒有開始分享/);
const bad=await startTabCapture(rig({empty:true}).api);
bad.stop();
await assert.rejects(bad.done,/沒有錄到資料/);
const editor=readFileSync(new URL('../editor.html',import.meta.url),'utf8');
for(const id of ['tab-record','tab-recording','tab-elapsed','tab-status','tab-backup'])assert.equal(editor.split('id="'+id+'"').length,2);
console.log('Verified consent, tab-only capture, audio-only encoding, stopping, time cap, no-audio/denied handling and editor controls.');
