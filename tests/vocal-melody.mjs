import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isolateStem,isolateChannels,subtractVocal,contextBounds,VOCAL_MODEL,MODEL_BYTES,supportedSlice} from '../src/vocal-separation.js';
import {trackVocalNotes} from '../src/vocal-pitch.js';
import {fitVocalArrangement,planVocalPlayback} from '../src/vocal-arrangement.js';
import {combineVocalTracks,recoverShortVocalNotes} from '../src/vocal-consensus.js';
import {reconcileVocalPerformance,previewAtRate} from '../src/vocal-timing.js';
import {compile,defaults,phraseEnvelope} from '../src/core.js';
const left=Float32Array.from({length:90},(_,i)=>i/100),right=left.map(v=>v/2);
const relayed=await isolateStem(left,right,async data=>data.slice(0,data.length/2),()=>{},20);
for(let i=0;i<90;i++)assert(Math.abs(left[i]-relayed[i])<1e-6);
const calls=[];
const stereo=await isolateChannels(left,right,async data=>{
 calls.push(data[0]);return [data.slice(0,20),data.slice(20)];
},()=>{},20);
assert(Math.abs(calls.at(-1)-left[70])<1e-6); // End-aligned: no zero padded tail.
stereo.forEach((channel,c)=>channel.forEach((sample,i)=>assert(Math.abs(sample-[left,right][c][i])<1e-6)));
assert(subtractVocal([left,right],stereo,5,10).flatMap(x=>[...x]).every(v=>Math.abs(v)<1e-6));
assert.deepEqual(contextBounds(44100*10,2,4),{from:44100,to:220500,a:88200,b:176400});
assert.deepEqual(contextBounds(44100,0,1),{from:0,to:44100,a:0,b:44100});
assert.throws(()=>supportedSlice(new Float32Array(100),0,100),/沒有分離/);
assert.match(VOCAL_MODEL,/\/resolve\/[a-f0-9]{40}\//);assert(MODEL_BYTES>150000000);
const rate=22050,pcm=new Float32Array(rate*8);
const expected=[72,74,76,79,77,76,74,72,67,69,72,74,76,74,72,67].map((midi,i)=>({midi,time:.24+i*.44}));
for(const {midi,time} of expected){
 const dur=.36,hz=440*2**((midi-69)/12);
 for(let i=0;i<rate*dur;i++){
   const t=i/rate,env=Math.min(1,t/.07,(dur-t)/.08);
   const phase=2*Math.PI*hz*t+.2*Math.sin(t*34);
   pcm[Math.floor(time*rate)+i]=.27*env*(Math.sin(phase)+.34*Math.sin(2*phase)+.16*Math.sin(3*phase));
 }
}
const vocal=trackVocalNotes(pcm,rate);
assert.equal(vocal.length,16);
assert.deepEqual(vocal.map(n=>n.midi),expected.map(n=>n.midi));
assert(vocal.every((n,i)=>Math.abs(n.time-expected[i].time)<.05));
assert.deepEqual(trackVocalNotes(new Float32Array(rate),rate),[]);
const base=fitVocalArrangement(vocal,8);
assert.equal(base.shifted+base.omitted+base.folded,0);
const varied=[{midi:72,time:.02,id:'one'},{midi:72,time:.17,id:'twice'},{midi:73,time:.45,id:'different'},...vocal.slice(2)];
const modified=fitVocalArrangement(varied,8);
assert(compile(modified.notes,{...defaults,transpose:modified.transpose,turn:8}).valid);
assert(modified.omitted>=1);
assert.equal(varied[2].midi,73);
const tracked=[{midi:72,time:.23,duration:.14},{midi:84,time:.53,duration:.13},{midi:75,time:.79,duration:.16}];
const spectral=[{midi:69,time:.11,duration:.08,amplitude:.8},{midi:72,time:.24,duration:.10,amplitude:.8},
  {midi:72,time:.51,duration:.11,amplitude:.9},{midi:73,time:.532,duration:.037,amplitude:.24}];
const phrase=combineVocalTracks(spectral,tracked,1);
assert.deepEqual(phrase.map(n=>n.midi),[69,72,72,75]);
assert.deepEqual(phrase.map(n=>n.time),[.11,.24,.51,.79]);
assert(phrase.every(n=>n.time+n.duration<=1));
assert.notEqual(phrase[2].midi,84);
const acrossRange=fitVocalArrangement([
  {midi:58,time:.25,id:'low'},{midi:67,time:.5,id:'mid'},{midi:72,time:.9,id:'high'}
],4);
assert.equal(acrossRange.folded,0);
assert.equal(acrossRange.omitted,0);
const full=[{midi:72,id:'a',time:.12,duration:.06},{midi:72,id:'b',time:.3,duration:.07},{midi:74,id:'c',time:.55,duration:.09}];
const original=planVocalPlayback(full,4,{minimumSpeed:1});
assert.equal(original.speed,1);assert.equal(original.omitted,1);
const p=planVocalPlayback(full,4);
assert(p.speed<1&&p.speed>=.78);
assert.equal(p.omitted,0);
assert(compile(p.notes,{...defaults,turn:p.turn,speed:p.speed,transpose:p.transpose}).valid);
assert.equal(p.notes[1].time,full[1].time);
const slow=previewAtRate({turn:1,events:full},.8);
assert.equal(slow.turn,1.25);
for(let i=0;i<full.length;i++){
 assert.equal(slow.events[i].midi,full[i].midi);
 assert(Math.abs(slow.events[i].time*.8-full[i].time)<1e-8);
 assert(Math.abs(slow.events[i].duration*.8-full[i].duration)<1e-8);
}
const long=planVocalPlayback(full,20);
assert.equal(long.omitted,1); // Too close on the circumference, not just in time.
assert.equal(long.speed,1); // Slowing cannot fix constant spatial spacing.
const three=[{midi:67,time:.15,duration:.12},{midi:80,time:.35,duration:.11},{midi:69,time:.55,duration:.11}];
const proof=[{midi:68,time:.355,duration:.105}];
const fixed=reconcileVocalPerformance(three,proof,new Float32Array(22050),22050);
assert.deepEqual(fixed.notes.map(n=>n.midi),[67,68,69]);
assert.equal(fixed.octaveFixes,1);
const realLeap=reconcileVocalPerformance(three,[{...proof[0],midi:80}],new Float32Array(22050),22050);
assert.equal(realLeap.notes[1].midi,80);
const odd=new Float32Array(22050);
const f0=440*2**((68-69)/12);
for(let i=0;i<odd.length;i++){
 const t=i/22050;
 if(t>=.355&&t<=.47)odd[i]=.2*Math.sin(4*Math.PI*f0*t)+.12*Math.sin(6*Math.PI*f0*t)+.08*Math.sin(8*Math.PI*f0*t);
}
assert.equal(reconcileVocalPerformance(three,[],odd,22050).notes[1].midi,68);
const sameOctave=new Float32Array(22050);
for(let i=0;i<sameOctave.length;i++){
 const t=i/22050;
 if(t>=.355&&t<=.47)sameOctave[i]=.2*Math.sin(4*Math.PI*f0*t)+.08*Math.sin(8*Math.PI*f0*t);
}
assert.equal(reconcileVocalPerformance(three,[],sameOctave,22050).notes[1].midi,80);
const phraseStub=[{id:'a',midi:65,time:.2,duration:.08},{id:'b',midi:69,time:.53,duration:.09}];
const candidate={id:'short',midi:67,time:.37,duration:.09};
const short=Float32Array.from({length:rate},(_,i)=>{
 const t=i/rate-candidate.time, phase=2*Math.PI*(440*2**((67-69)/12))*t;
 return t>=0&&t<.09?.17*(Math.sin(phase)+.55*Math.sin(2*phase)+.35*Math.sin(3*phase)):0;
});
const silence=new Float32Array(rate);
assert.equal(recoverShortVocalNotes(phraseStub,[candidate],short,silence,rate)[1].midi,67);
assert.equal(recoverShortVocalNotes(phraseStub,[candidate],short,short,rate).length,2);
assert(phraseEnvelope({time:.37,duration:.09},{time:.46}).release<.020);
const html=readFileSync(new URL('../editor.html',import.meta.url),'utf8');
for(const id of ['clip-vocals','clip-vocal-listen','clip-backing-listen','clip-raw-listen','clip-box-listen','clip-cancel'])assert(html.includes('id="'+id+'"'));
console.log('Verified overlap edges, clean 16-note pitch fidelity (±50 ms), stable rests, separate chromatic/comb scores and playable arrangement.');

// A clear short legato glide is a single pluck; a breath-separated pair
// and two articulated pitches must remain two plucks at original tempo.
const {suppressGlidePlucks}=await import('../src/vocal-articulation.js');
const approach={id:'approach',midi:70,time:.30,duration:.083};
const landing={id:'landing',midi:72,time:.39,duration:.16};
function pairSignal(mode){
 let phase=0;
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate;
  const delta=mode==='step'?(t<.39?0:1):Math.min(1,Math.max(0,(t-.367)/.061));
  const midi=70+2*delta;
  phase+=2*Math.PI*440*2**((midi-69)/12)/rate;
  const gain=Math.max(0,Math.min(1,(t-.292)/.015,(.62-t)/.03));
  const gap=mode==='two'&&t>.361&&t<.402?0:1;
  return .23*gain*gap*(Math.sin(phase)+.42*Math.sin(2*phase)+.22*Math.sin(3*phase));
 });
}
const single=suppressGlidePlucks([approach,landing],pairSignal('glide'),rate);
assert.deepEqual(single.notes.map(n=>[n.midi,n.time]),[[72,.30]]);
for(const mode of ['step','two'])assert.deepEqual(suppressGlidePlucks([approach,landing],pairSignal(mode),rate).notes,[approach,landing]);

// A quieter true re-entry is different from a remainder of the same held
// note. A bigger accompaniment harmonic must not manufacture a pluck.
const {alignVocalAttacks}=await import('../src/vocal-onset.js');
const label=.30, misplaced={id:'late',midi:67,time:.365,duration:.17};
const voiceAt=(t,at,d,midi,gain)=>{
 const x=t-at;
 if(x<0||x>d)return 0;
 const phi=2*Math.PI*440*2**((midi-69)/12)*x;
 return gain*Math.min(1,x/.012,(d-x)/.014)*(Math.sin(phi)+.46*Math.sin(2*phi)+.28*Math.sin(3*phi));
};
const lead=Float32Array.from({length:rate},(_,i)=>voiceAt(i/rate,label,.24,67,.10));
const trackStart=[{time:label,duration:.229,midi:67}];
assert.equal(alignVocalAttacks([misplaced],trackStart,lead,rate).notes[0].time,label);
const noisyLead=Float32Array.from(lead,(x,i)=>x+voiceAt(i/rate,.24,.07,67,.10));
assert.equal(alignVocalAttacks([misplaced],trackStart,noisyLead,rate).notes[0].time,misplaced.time);
const anchors=[{id:'r0',midi:67,time:.20,duration:.081},{id:'r1',midi:69,time:.56,duration:.12}];
const gapNote={id:'repeat',midi:67,time:.37,duration:.091};
const tail=Float32Array.from({length:rate},(_,i)=>voiceAt(i/rate,.37,.086,67,.026));
assert(recoverShortVocalNotes(anchors,[gapNote],tail,silence,rate).some(n=>n.id.startsWith('vocal-recovered')));
assert.equal(recoverShortVocalNotes(anchors,[gapNote],tail,tail,rate).length,2);
const continuous=Float32Array.from({length:rate},(_,i)=>voiceAt(i/rate,.18,.36,67,.027));
assert.equal(recoverShortVocalNotes(anchors,[gapNote],continuous,silence,rate).length,2);

const {groupSungArticulations}=await import('../src/vocal-articulation.js');
const voicedTurn=[{id:'d',time:.22,midi:71,duration:.123},{id:'e',time:.35,midi:73,duration:.137},{id:'f',time:.49,midi:72,duration:.100}];
function curveSignal(mode){
 const clamp=x=>Math.min(1,Math.max(0,x));
 let phase=0;
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate;
  const pick=mode==='steps'?+(t>=.35):clamp((t-.330)/.036);
  const fall=mode==='steps'?+(t>=.49):clamp((t-.475)/.040);
  const m=71+2*pick-fall;
  phase+=2*Math.PI*440*2**((m-69)/12)/rate;
  const gate=mode==='separate'&&((t>.339&&t<.369)||(t>.470&&t<.504))?0:1;
  return .18*gate*clamp((t-.211)/.013)*clamp((.626-t)/.03)*(Math.sin(phase)+.39*Math.sin(2*phase)+.21*Math.sin(3*phase));
 });
}
assert.deepEqual(groupSungArticulations(voicedTurn,curveSignal('slide'),rate).notes.map(n=>[n.time,n.midi]),[[.22,73]]);
for(const mode of ['separate','steps'])assert.deepEqual(groupSungArticulations(voicedTurn,curveSignal(mode),rate).notes,voicedTurn);

const {makeVocalScore}=await import('../src/vocal-pipeline.js');
const {renderOriginalTone}=await import('../src/core.js');
const aVoice=curveSignal('slide');
const pulseEvents=makeVocalScore({spectral:voicedTurn,tracked:[],pcm:aVoice,voiceGain:1,residual:[silence],rate,period:1});
assert(pulseEvents.notes.length===1);
const exported=renderOriginalTone({turn:1,audition:'phrase',events:pulseEvents.notes},rate);
assert.equal(exported.length,rate);
assert(exported.getChannelData().subarray(0,Math.floor(.20*rate)).every(x=>x===0));
assert(exported.getChannelData().subarray(Math.ceil(.26*rate)).some(x=>Math.abs(x)>.01));
assert(html.includes('id="clip-raw-export"'));

const {vocalLevel,hasFreshVocalAttack,anchorSungLeadIns}=await import('../src/vocal-onset.js');
const {suppressFallingReleases}=await import('../src/vocal-articulation.js');
assert(vocalLevel(tail,rate,.392)>.01);
assert(hasFreshVocalAttack(tail,rate,.37));
assert(!hasFreshVocalAttack(continuous,rate,.37));
const fallNotes=[{id:'g',midi:67,time:.30,duration:.153},{id:'e',midi:63,time:.511,duration:.125}];
function sweep(mode){
 let phase=0;
 const clamp=x=>Math.max(0,Math.min(1,x));
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate;
  const rel=mode==='fall'||mode==='return'?clamp((t-.440)/.075):+(t>=.51);
  const m=67-4*rel;
  const gap=mode==='return'&&t>.481&&t<.51?0:1;
  phase+=2*Math.PI*440*2**((m-69)/12)/rate;
  return .12*gap*clamp((t-.285)/.011)*clamp((.66-t)/.03)*(Math.sin(phase)+.41*Math.sin(2*phase)+.22*Math.sin(3*phase));
 });
}
assert.equal(suppressFallingReleases(fallNotes,sweep('fall'),rate,hasFreshVocalAttack).notes.length,1);
for(const mode of ['step','return'])assert.equal(suppressFallingReleases(fallNotes,sweep(mode),rate,hasFreshVocalAttack).notes.length,2);
const leadIn=(hasGap)=>{
 let phase=0;
 const clamp=x=>Math.max(0,Math.min(1,x));
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate;
  const m=63+2*clamp((t-.405)/.06);
  phase+=2*Math.PI*440*2**((m-69)/12)/rate;
  return .12*clamp((t-(hasGap?.322:.11))/.012)*clamp((.70-t)/.02)*(Math.sin(phase)+.40*Math.sin(2*phase)+.18*Math.sin(3*phase));
 });
};
const settled=[{id:'f',midi:65,time:.46,duration:.18}];
const shiftedLead=anchorSungLeadIns(settled,leadIn(true),rate);
assert.equal(shiftedLead.aligned,1);
assert(Math.abs(shiftedLead.notes[0].time-.326)<.014);
assert.equal(anchorSungLeadIns(settled,leadIn(false),rate).aligned,0);

const {retainConnectedVocalTails}=await import('../src/vocal-sustain.js');
const onlyAttacks=[fallNotes[0],{id:'fresh',time:.70,midi:65,duration:.15}];
const quietTail={owner:'g',time:.514,midi:67,duration:.104};
function samePitchTail(withGap){
 let phase=0;
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate, m=67+.21*Math.sin(15*Math.PI*t);
  phase+=2*Math.PI*440*2**((m-69)/12)/rate;
  const breath=withGap&&t>.476&&t<.507?0:1;
  return .12*breath*Math.max(0,Math.min(1,(t-.291)/.015,(.64-t)/.03))*(Math.sin(phase)+.4*Math.sin(2*phase));
 });
}
const sustained=retainConnectedVocalTails(onlyAttacks,[quietTail],samePitchTail(false),rate);
assert.equal(sustained.extended,1);
assert.equal(sustained.notes.length,2);
assert.deepEqual(sustained.notes.map(n=>[n.time,n.midi]),onlyAttacks.map(n=>[n.time,n.midi]));
assert(sustained.notes[0].duration>.28);
assert(sustained.notes[0].time+sustained.notes[0].duration<.64);
assert.equal(retainConnectedVocalTails(onlyAttacks,[quietTail],samePitchTail(true),rate).extended,0);
assert.equal(retainConnectedVocalTails(onlyAttacks,[{...quietTail,midi:63}],sweep('fall'),rate).extended,0);
assert.equal(retainConnectedVocalTails([{...fallNotes[0]},{id:'interrupt',time:.49,midi:67,duration:.06}], [quietTail],samePitchTail(false),rate).extended,0);

const {alignVoicedPickups}=await import('../src/vocal-onset.js');
const waiting=[{id:'old',midi:70,time:.19,duration:.12},{id:'next',midi:75,time:.57,duration:.14}];
function pickupSignal(stop){
 const cap=x=>Math.min(1,Math.max(0,x));let phi=0;
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate, midi=73+2*cap((t-.532)/.041);
  phi+=2*Math.PI*440*2**((midi-69)/12)/rate;
  const gate=t>=.548&&t<.567&&stop?0:1;
  return .13*gate*cap((t-.482)/.009)*cap((.75-t)/.028)*(Math.sin(phi)+.36*Math.sin(2*phi)+.21*Math.sin(3*phi));
 });
}
assert.equal(alignVoicedPickups(waiting,pickupSignal(false),rate).aligned,1);
assert.equal(alignVoicedPickups(waiting,pickupSignal(true),rate).aligned,0);
const ending={time:.12,midi:67,duration:.225,tailStart:.08};
const natural=phraseEnvelope(ending,{time:.47});
assert.equal(natural.decayStart,.08);
assert(natural.decayGain<.20);
const audible=renderOriginalTone({turn:1,audition:'phrase',events:[ending]},rate).getChannelData();
const held=renderOriginalTone({turn:1,audition:'phrase',events:[{...ending,tailStart:undefined}]},rate).getChannelData();
const sumSquare=(x,a,b)=>x.subarray(Math.round(rate*a),Math.round(rate*b)).reduce((s,z)=>s+z*z,0);
assert(sumSquare(audible,.14,.17)>sumSquare(held,.14,.17)*.72);
assert(sumSquare(audible,.31,.337)<sumSquare(held,.31,.337)*.15);
assert(audible.subarray(Math.round(.41*rate)).every(v=>v===0));
assert(Math.abs(previewAtRate({turn:1,events:[ending]},.8).events[0].tailStart-.10)<1e-9);

const {mergeUnarticulatedRepeats}=await import('../src/vocal-rearticulation.js');
const repeatPair=[{id:'first',midi:65,time:.24,duration:.122},{id:'second',midi:65,time:.368,duration:.133},{id:'next',midi:67,time:.58,duration:.12}];
function repeatVoice(type){
 const cap=x=>Math.max(0,Math.min(1,x));let phi=0;
 return Float32Array.from({length:rate},(_,i)=>{
  const t=i/rate;
  const turn=type==='constant'?0:2*cap((t-.285)/.031)*(1-cap((t-.329)/.042));
  phi+=2*Math.PI*440*2**((65+turn-69)/12)/rate;
  const gap=type==='fresh'&&t>.343&&t<.371?0:1;
  const renewed=type==='accent'&&t>=.367&&t<.401?1.85:1;
  return .10*gap*renewed*cap((t-.235)/.012)*cap((.524-t)/.028)*
    (Math.sin(phi)+.38*Math.sin(2*phi)+.23*Math.sin(3*phi));
 });
}
for(const mode of ['constant','turn']) {
 const mergedRepeat=mergeUnarticulatedRepeats(repeatPair,repeatVoice(mode),rate);
 assert.equal(mergedRepeat.removed.length,1);
 assert.deepEqual(mergedRepeat.notes.map(n=>[n.time,n.midi]),[[.24,65],[.58,67]]);
 assert.equal(mergedRepeat.notes[0].tailStart,.122);
}
for(const mode of ['fresh','accent']) assert.deepEqual(mergeUnarticulatedRepeats(repeatPair,repeatVoice(mode),rate).notes,repeatPair);
