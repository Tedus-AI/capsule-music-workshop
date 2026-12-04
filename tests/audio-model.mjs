// Use the shipped model and weights with a minimal stand-in for browser PCM resampling.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readAudioSegment} from '../src/core.js';
import {demoAudio} from './fixtures/repeated-melody.mjs';
globalThis.document={baseURI:'https://test.invalid/'};
globalThis.fetch=async url=>{
  const file=new URL(String(url)).pathname.split('/').at(-1);
  return new Response(readFileSync(new URL('../public/basic-pitch/'+file,import.meta.url)),{headers:{
    'Content-Type':file.endsWith('.json')?'application/json':'application/octet-stream'
  }});
};
globalThis.OfflineAudioContext=class{
  constructor(c,n,rate){this.count=n;this.rate=rate;}
  createBuffer(c,n,rate){const data=new Float32Array(n);return {getChannelData:()=>data,sampleRate:rate,numberOfChannels:c};}
  createBufferSource(){this.node={connect(){},start(){}};return this.node;}
  async startRendering(){
    const from=this.node.buffer,src=from.getChannelData(0),out=this.createBuffer(1,this.count,this.rate);
    const a=out.getChannelData(0);
    for(let i=0;i<a.length;i++)a[i]=src[Math.floor(i*from.sampleRate/this.rate)];
    return out;
  }
};
const updates=[];
const song=await readAudioSegment(demoAudio(44100),'終端測試.mp3',8,12,{progress:m=>updates.push(m),melody:true});
assert.match(song.name,/00:08–00:12/);
assert(song.notes.every(n=>n.time>=0&&n.time<4));
assert.deepEqual(song.notes.filter(n=>n.midi>=60).map(n=>n.midi),[67,72,69,76,74,72,71,67]);
assert(updates.some(x=>x.includes('100%')));
console.log('Verified selected 8–12 s, time rebasing, shipped audio transcription, and eight main melody notes.');
