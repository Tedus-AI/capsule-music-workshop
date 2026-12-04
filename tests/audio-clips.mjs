import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {clipBounds,peaks,suggestSections,melodyLine} from '../src/audio-segments.js';
import {readScore,compile} from '../src/core.js';
import {clipFile} from '../src/clip-export.js';
import {demoAudio} from './fixtures/repeated-melody.mjs';
assert.deepEqual(clipBounds(-10,4,30),[0,4]);
assert.deepEqual(clipBounds(10,180,30,'end'),[10,30]);
assert.deepEqual(clipBounds(10,3,30,'end'),[10,10.25]);
assert.deepEqual(clipBounds(40,30,30),[29.75,30]);
assert.deepEqual(peaks(Float32Array.of(-1,.5,-.5,.25),2),[[-1,.5],[-.5,.25]]);
assert.deepEqual(await suggestSections(new Float32Array(22050*20),22050),[]);
assert.deepEqual(await suggestSections(new Float32Array(22050*2),22050),[]);
const audio=demoAudio();
const candidates=await suggestSections(audio.getChannelData(0),audio.sampleRate);
for(const t of [8,36])assert(candidates.some(x=>Math.abs(x.start-t)<=2&&Math.abs(x.end-(t+16))<=3),JSON.stringify(candidates));
const notes=Array.from({length:3},(_,i)=>[
 {pitchMidi:72+i,startTimeSeconds:i*.5,durationSeconds:.42,amplitude:.8},
 {pitchMidi:48,startTimeSeconds:i*.5+.01,durationSeconds:.15,amplitude:.35},
]).flat();
assert.deepEqual(melodyLine(notes).map(n=>n.pitchMidi),[72,73,74]);
const mp3=await clipFile(audio,8,13);
assert.equal(mp3.blob.type,'audio/mpeg');
assert.equal(mp3.ext,'mp3');
const bytes=new Uint8Array(await mp3.blob.arrayBuffer());
assert.equal(bytes[0],255);
assert.equal(bytes[1]&0xe0,0xe0);
const dir=mkdtempSync(join(tmpdir(),'clip-test-'));
try{
 const f=join(dir,'clip.mp3');
 writeFileSync(f,bytes);
 let info;
 try{info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_name','-of','json',f],{encoding:'utf8'}));}
 catch(err){if(err.code!=='ENOENT')throw err;}
 if(info){assert.equal(info.streams[0].codec_name,'mp3');assert(Math.abs(Number(info.format.duration)-5)<.2);}
}finally{rmSync(dir,{recursive:true,force:true});}
const midi=new Blob([readFileSync(new URL('../public/assets/sample.mid',import.meta.url))]);
midi.name='示範.mid';
const parsed=await readScore(midi,'midi');
assert(parsed.notes.length>0&&compile(parsed.notes).valid);
console.log('Verified manual range boundaries, waveform, two repeated sections, melody ranking, playable MP3 export, and MIDI regression.',candidates);
