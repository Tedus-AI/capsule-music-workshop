export const VOCAL_RATE=44100;
export const MODEL_WINDOW=343980;
export const MAX_VOCAL_CLIP=60;
export const MODEL_BYTES=165612636;
export const VOCAL_MODEL='https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx/resolve/2ef0d757d3e226d0da85fb8c71514f464fcabdd0/htdemucs_ft_vocals_fp16weights.onnx';

export async function isolateStem(left,right,infer,progress=()=>{},window=MODEL_WINDOW){
  return (await isolateChannels(left,right,async data=>[await infer(data)],progress,window,1))[0];
}

export async function isolateChannels(left,right,infer,progress=()=>{},window=MODEL_WINDOW,channels=2){
  if(!left.length||left.length!==right.length)throw new Error('音軌資料不完整。');
  const overlap=Math.floor(window/4), stride=window-overlap, count=1+Math.max(0,Math.ceil((left.length-window)/stride));
  // Distribute windows so the last one ends with the selected audio instead
  // of padding an entire tail with silence whenever enough context exists.
  const span=Math.max(0,left.length-window);
  const starts=Array.from({length:count},(_,i)=>Math.round(i*span/Math.max(1,count-1)));
  const output=Array.from({length:channels},()=>new Float32Array(left.length)),weights=new Float32Array(left.length);
  for(let i=0;i<count;i++){
    const start=starts[i], end=Math.min(start+window,left.length), actual=end-start, data=new Float32Array(2*window);
    data.set(left.subarray(start,end));data.set(right.subarray(start,end),window);
    const stem=await infer(data);
    if(stem.length!==channels||stem.some(channel=>channel.length!==window))throw new Error('人聲模型輸出格式不符。');
    const fadeIn=i>0?starts[i-1]+window-start:0;
    const fadeOut=i<count-1?start+window-starts[i+1]:0;
    for(let j=0;j<actual;j++){
      const a=fadeIn>0?Math.min(1,(j+1)/fadeIn):1;
      const b=fadeOut>0?Math.min(1,(window-j)/fadeOut):1;
      const weight=Math.sin(Math.PI*.5*Math.min(a,b))**2;
      for(let c=0;c<channels;c++)output[c][start+j]+=stem[c][j]*weight;
      weights[start+j]+=weight;
    }
    progress((i+1)/count);
  }
  for(const channel of output)for(let i=0;i<channel.length;i++)channel[i]/=weights[i]||1;
  return output;
}

export function contextBounds(duration,start,end,rate=VOCAL_RATE){
  const a=Math.round(start*rate),b=Math.round(end*rate);
  return {from:Math.max(0,a-rate),to:Math.min(duration,b+rate),a,b};
}

export function auditionStem(buffer,begin,end){
  const {from,to,a,b}=contextBounds(buffer.length,begin,end,buffer.sampleRate);
  const channels=Array.from({length:2},(_,i)=>buffer.getChannelData(Math.min(i,buffer.numberOfChannels-1)).slice(from,to));
  return {channels,start:a-from,length:b-a,rate:buffer.sampleRate};
}

export function supportedSlice(pcm,offset,length,rate=VOCAL_RATE){
  const mono=pcm.subarray(offset,offset+length);
  let peak=0;
  for(const x of mono){if(!Number.isFinite(x))throw new Error('人聲模型未回傳可用音訊。');peak=Math.max(peak,Math.abs(x));}
  if(peak<.0005)throw new Error('這段沒有分離到可用人聲。可換一段，或關閉「先分離人聲」。');
  const gain=Math.min(4,.82/peak);
  return Float32Array.from(mono,x=>x*gain);
}

// Keep the residual time-aligned; remove the unnormalized vocal estimate,
// not a separately peak-normalized audition track. Stereo is preserved.
export function subtractVocal(channels,estimate,offset,length){
  const result=channels.map((channel,c)=>Float32Array.from({length},(_,i)=>channel[offset+i]-estimate[c][offset+i]));
  let peak=0;
  for(const channel of result)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));
  const gain=peak>1?.98/peak:1;
  if(gain<1)for(const channel of result)for(let i=0;i<length;i++)channel[i]*=gain;
  return result;
}
