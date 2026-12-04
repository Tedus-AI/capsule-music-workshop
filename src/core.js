import * as midiPackage from '@tonejs/midi';
import {melodyLine} from './audio-segments.js';

const midiExports = { ...midiPackage };
const Midi = midiExports.Midi ?? midiExports.default?.Midi;

const pitches = [60,62,64,65,67,69,71,72,74,76,77,79,81,83,84,86,88,89];
export const profile = {
  name: '18 齒 C 大調', diameterMm: 30, lengthMm: 60, releaseDeg: 120.29,
  minPitchMm: 1.1, resetSeconds: 0.22,
  teeth: pitches.map((midi, index) => ({ midi, index, xMm: -27 + 54 * index / 17 })),
};
const pitchToTooth = new Map(profile.teeth.map(tooth => [tooth.midi, tooth]));
export const defaults = { turn: 24, speed: 1, transpose: 0, spread: 0, fold: false };
export const nameOf = midi =>
  ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
export function clockText(seconds) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, '0')).join(':');
}
const angle = degrees => ((degrees % 360) + 360) % 360;

export const samples = [
  ['窗邊微光', [[72,60],76,79,84,83,79,76,74,[72,65],77,81,84,81,77,76,0,[74,67],79,83,86,84,83,79,74,[76,60],79,84,86,88,84,79,76,[72,65],77,81,84,83,81,77,74,[72,60],76,79,84,79,76,[72,60],0], .48],
  ['紙月', [[76,60],79,81,79,76,74,72,0,[74,65],77,79,81,84,81,77,0,[79,67],83,86,84,83,79,74,0,[76,60],79,84,79,76,74,[72,60],0], .69],
].map(([name, sequence, beat], index) => ({
  name, id: 'demo-' + index,
  notes: sequence.flatMap((p, i) => [p].flat().filter(Boolean).map((midi, j) => ({
    id: 'note-' + i + '-' + j, midi, time: .32 + i * beat,
  }))),
}));

export function compile(notes, options = defaults) {
  const events = [], issues = [];
  const tracks = pitches.map(() => []);
  let chord = -Infinity;
  let voice = 0;
  for (const note of [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi)) {
    const onset = note.time / options.speed;
    if (onset - chord > .018) { chord = onset; voice = 0; }
    const time = onset + voice++ * options.spread;
    const midi = note.midi + options.transpose;
    const tooth = pitchToTooth.get(midi) ?? (options.fold ?
      profile.teeth.filter(t => (t.midi - midi) % 12 === 0)
        .sort((a,b) => Math.abs(a.midi-midi) - Math.abs(b.midi-midi))[0] : undefined);
    if (!tooth || time < 0 || time >= options.turn || !Number.isFinite(time)) {
      issues.push({ ids:[note.id], error:true, text:!tooth ? nameOf(midi) + ' 缺少對應音齒' : '起音超出一圈。請調整時間或節奏。' });
      continue;
    }
    const phase = time / options.turn * 360;
    const event = { id:note.id, midi:tooth.midi, tooth:tooth.index, xMm:tooth.xMm,
      time, phase, pinDeg:angle(profile.releaseDeg - phase) };
    events.push(event);
    tracks[tooth.index].push(event);
  }
  for (const track of tracks) {
    track.sort((a,b) => a.time-b.time);
    for (const [i, event] of track.entries()) {
      const seam = i === track.length - 1;
      const next = track[seam ? 0 : i + 1];
      const gap = next.time - event.time + (seam ? options.turn : 0);
      const pitch = Math.PI * profile.diameterMm * gap / options.turn;
      if (gap < profile.resetSeconds - 1e-8 || pitch < profile.minPitchMm - 1e-8) {
        issues.push({ ids:[event.id,next.id], error:true,
          text:nameOf(event.midi) + (seam ? ' 跨圈' : ' 連打') + '間距 ' + pitch.toFixed(2) + ' mm' });
      }
    }
  }
  events.sort((a,b) => a.time-b.time);
  let first = 0;
  for (let i = 1; i <= events.length; i++) {
    if (i < events.length && events[i].time - events[first].time < .018) continue;
    if (i - first > 3) issues.push({ ids:events.slice(first,i).map(e=>e.id), error:false, text:(i-first) + ' 齒同時撥動，負載待量測' });
    first = i;
  }
  return { events, issues, valid:events.length > 0 && !issues.some(issue => issue.error) };
}

export async function readScore(file, kind, progress) {
  let notes;
  if (kind === 'midi') {
    let midi;
    try { midi = new Midi(await file.arrayBuffer()); }
    catch { throw new Error('無法讀取 MIDI。請選擇標準 .mid 或 .midi 檔。'); }
    notes = midi.tracks.filter(track => !track.instrument.percussion)
      .flatMap(track => track.notes.map(note => ({ midi:note.midi, time:note.time })));
  } else {
    const decoded=await decodeScoreAudio(file);
    return readAudioSegment(decoded,file.name,0,decoded.duration,{ progress, melody:false });
  }
  if (!notes.length) throw new Error('檔案中沒有辨識到音符。');
  return {
    name:file.name.replace(/\.[^.]+$/, '').slice(0,48),
    notes:notes.sort((a,b)=>a.time-b.time).map((note,i)=>({...note,id:'import-'+i})),
  };
}

export async function decodeScoreAudio(file) {
  const Offline=globalThis.OfflineAudioContext??globalThis.webkitOfflineAudioContext;
  if(!Offline)throw new Error('此瀏覽器未提供音檔解碼。');
  const context=new Offline(1,1,44100);
  try {return await context.decodeAudioData(await file.arrayBuffer());}
  catch {throw new Error('無法讀取音軌。請試用 MP3、WAV，或含 AAC 音軌的 MP4。');}
}

export function mixAudio(decoded) {
  const mono=new Float32Array(decoded.length);
  for(let c=0;c<decoded.numberOfChannels;c++){
    const samples=decoded.getChannelData(c);
    for(let i=0;i<mono.length;i++)mono[i]+=samples[i]/decoded.numberOfChannels;
  }
  return mono;
}

export async function readAudioSegment(decoded, filename, start, end, { progress=()=>{}, melody=true, signal }={}) {
  const a=Math.max(0,Math.round(start*decoded.sampleRate)),b=Math.min(decoded.length,Math.round(end*decoded.sampleRate));
  if(b-a<.24*decoded.sampleRate)throw new Error('片段太短，請至少選 0.25 秒。');
  const Offline=globalThis.OfflineAudioContext??globalThis.webkitOfflineAudioContext;
  const rate=22050;
  const context=new Offline(1,Math.round((b-a)*rate/decoded.sampleRate),rate);
  const cut=context.createBuffer(1,b-a,decoded.sampleRate);
  const buffer=cut.getChannelData(0);
  for(let c=0;c<decoded.numberOfChannels;c++){
    const samples=decoded.getChannelData(c);
    for(let i=0;i<buffer.length;i++)buffer[i]+=samples[a+i]/decoded.numberOfChannels;
  }
  const source=context.createBufferSource();
  source.buffer=cut;source.connect(context.destination);source.start(0);
  const mono=await context.startRendering();
  signal?.throwIfAborted();
  progress('正在載入辨音模型');
  const { BasicPitch, outputToNotesPoly, noteFramesToTime } = await import('@spotify/basic-pitch');
  signal?.throwIfAborted();
  const model = new BasicPitch(new URL('basic-pitch/model.json', document.baseURI).href);
  const frames = [], onsets = [];
  await model.evaluateModel(mono, (f,o) => {signal?.throwIfAborted();frames.push(...f);onsets.push(...o);},
    p => progress('正在辨音 ' + Math.round(Math.min(1,p) * 100) + '%'));
  const raw=noteFramesToTime(outputToNotesPoly(frames,onsets,.5,.3,7)).filter(n=>n.startTimeSeconds<(b-a)/decoded.sampleRate);
  const notes=(melody?melodyLine(raw):raw).sort((x,y)=>x.startTimeSeconds-y.startTimeSeconds)
    .map((n,i)=>({midi:n.pitchMidi,time:Math.max(0,n.startTimeSeconds),duration:n.durationSeconds,amplitude:n.amplitude,id:'import-'+i}));
  if(!notes.length)throw new Error('這個片段沒有辨識到音符，請換一段再試。');
  const root=filename.replace(/\.[^.]+$/,'');
  const suffix=start>0||end<decoded.duration-.02?' '+clockText(start)+'–'+clockText(end):'';
  return {name:root.slice(0,48-suffix.length)+suffix,notes};
}

export function phraseEnvelope(event,next) {
  const hold=Math.max(.025,Math.min(2.2,event.duration));
  const grace=next?next.time-event.time-hold:Infinity;
  const hasTail=Number.isFinite(event.tailStart)&&event.tailStart>=.025&&event.tailStart<hold-.026;
  return {hold,decayStart:hasTail?event.tailStart:hold,decayGain:hasTail?.10:.64,
    release:Math.max(.016,Math.min(hasTail?.036:.058,grace+.016))};
}

export class Player {
  constructor(refresh, strike) {
    this.refresh = refresh;
    this.strike = strike;
    this.position = 0;
    this.wind = 0;
    this.playing = false;
    this.buffers = new Map();
    this.scheduled = new Set();
  }
  setDrum(drum) {
    this.stop();
    this.drum = drum;
    this.position = 0;
    this.refresh();
  }
  charge() {
    this.wind = Math.min(1, this.wind + .25);
    this.refresh();
  }
  async start(stillClosed) {
    if (this.playing || !this.drum || this.wind <= 0) return;
    if (!this.context) {
      const Audio = window.AudioContext ?? window.webkitAudioContext;
      this.context = new Audio();
      this.master = this.context.createGain();
      this.master.gain.value = .48;
      this.master.connect(this.context.destination);
    }
    await this.context.resume();
    if (!stillClosed() || this.playing) return;
    if (this.position >= this.drum.turn - .001) this.position = 0;
    this.initialWind = this.wind;
    this.offset = this.position;
    this.limit = Math.min(this.drum.turn, this.offset + this.wind * this.drum.turn);
    this.begin = this.context.currentTime + .06;
    this.next = this.drum.events.findIndex(event => event.time >= this.offset - 1e-7);
    if (this.next === -1) this.next = this.drum.events.length;
    this.display = this.next;
    this.playing = true;
    this.timer = setInterval(() => this.schedule(), 28);
    this.schedule();
    this.refresh();
  }
  schedule() {
    if (!this.playing) return;
    const queue = this.drum.events;
    const now = this.offset + Math.max(0,this.context.currentTime-this.begin);
    while (this.next < queue.length && queue[this.next].time <= now + .13 && queue[this.next].time < this.limit) {
      const event = queue[this.next++];
      const sample = this.context.createBufferSource();
      sample.buffer = this.tone(event.midi);
      const at = Math.max(this.context.currentTime, this.begin + event.time - this.offset);
      let envelope,pluckEnd;
      if(this.drum.audition==='phrase'&&Number.isFinite(event.duration)){
        // Damped preview makes the original rhythm audible rather than
        // letting multiple long plucks smear fast syllables together.
        envelope=this.context.createGain();
        const {hold,release,decayStart,decayGain}=phraseEnvelope(event,queue[this.next]);
        envelope.gain.setValueAtTime(1,at);
        envelope.gain.linearRampToValueAtTime(.64,at+decayStart);
        if(decayStart<hold)envelope.gain.exponentialRampToValueAtTime(decayGain,at+hold);
        envelope.gain.exponentialRampToValueAtTime(.002,at+hold+release);
        sample.connect(envelope);envelope.connect(this.master);
        pluckEnd=at+hold+release+.004;
      }else sample.connect(this.master);
      const scheduled = { sample, at };
      this.scheduled.add(scheduled);
      sample.onended = () => { this.scheduled.delete(scheduled); sample.disconnect(); envelope?.disconnect(); };
      sample.start(at);
      if(pluckEnd)sample.stop(pluckEnd);
    }
  }
  frame() {
    if (!this.playing || this.context.currentTime < this.begin) return;
    this.position = Math.min(this.limit, this.offset + this.context.currentTime - this.begin);
    this.wind = Math.max(0,this.initialWind-(this.position-this.offset)/this.drum.turn);
    const queue = this.drum.events;
    while (this.display < queue.length && queue[this.display].time <= this.position && queue[this.display].time < this.limit) {
      this.strike(queue[this.display++]);
    }
    if (this.position >= this.limit - 1e-7) this.stop();
  }
  stop() {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this.timer);
    for (const {sample, at} of this.scheduled) {
      if (this.drum.audition==='phrase' || at > this.context.currentTime + .001) sample.stop();
    }
    this.refresh();
  }
  tone(pitch) {
    if (this.buffers.has(pitch)) return this.buffers.get(pitch);
    const rate = this.context.sampleRate;
    const signal = this.context.createBuffer(1,Math.round(2.5*rate),rate);
    const values = signal.getChannelData(0);
    fillPluck(values,pitch,rate);
    this.buffers.set(pitch,signal);
    return signal;
  }
}

function fillPluck(values,pitch,rate) {
    const hertz = 440 * 2 ** ((pitch-69)/12);
    const partials = [[1,.37,1.45],[2.005,.058,.42],[3.98,.04,.14],[6.27,.042,.06],[10.16,.016,.03]]
      .filter(([ratio])=>ratio*hertz<rate*.47);
    for (let i=0; i<values.length; i++) {
      const t = i/rate;
      let sum=0;
      for (const [ratio,level,decay] of partials) sum += level*Math.exp(-t/decay)*Math.sin(2*Math.PI*hertz*ratio*t);
      values[i] = sum*Math.min(1,t/.0025,(2.5-t)/.16);
    }
}

export function renderOriginalTone(score,rate=44100){
  const samples=new Float32Array(Math.round(score.turn*rate)),tones=new Map();
  let events=[...score.events].sort((a,b)=>a.time-b.time);
  events.forEach((event,i)=>{
    let tone=tones.get(event.midi);
    if(!tone){
      tone=new Float32Array(Math.round(2.5*rate));
      fillPluck(tone,event.midi,rate);
      tones.set(event.midi,tone);
    }
    const at=Math.round(event.time*rate);
    if(at<0||at>=samples.length)return;
    const damp=score.audition==='phrase'&&Number.isFinite(event.duration);
    const {hold,release,decayStart,decayGain}=damp?phraseEnvelope(event,events[i+1]):{hold:Infinity,release:Infinity};
    const count=Math.min(tone.length,samples.length-at,Math.ceil((hold+release)*rate));
    for(let j=0;j<count;j++){
      const t=j/rate;
      const level=!damp?1:t<=decayStart?1-.36*t/decayStart
        :t<=hold?.64*(decayGain/.64)**((t-decayStart)/(hold-decayStart))
        :decayGain*(.002/decayGain)**((t-hold)/release);
      samples[at+j]+=tone[j]*level*.48;
    }
  });
  return {length:samples.length,sampleRate:rate,numberOfChannels:1,getChannelData:()=>samples};
}
