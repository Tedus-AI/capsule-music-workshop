import {Mp3Encoder} from '@breezystack/lamejs';

export async function clipFile(audio,start,end){
  const rate=audio.sampleRate;
  const begin=Math.max(0,Math.round(start*rate)),finish=Math.min(audio.length,Math.round(end*rate));
  if(finish<=begin)throw new Error('Empty audio');
  const stereo=audio.numberOfChannels===2;
  const input=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
  const encoder=new Mp3Encoder(stereo?2:1,rate,stereo?160:112);
  const left=new Int16Array(1152),right=stereo?new Int16Array(1152):undefined;
  const chunks=[];
  const pcm=v=>Math.round(Math.max(-1,Math.min(1,v))*32767);
  for(let i=begin,block=0;i<finish;i+=1152,block++){
    const count=Math.min(1152,finish-i);
    for(let j=0;j<count;j++){
      const at=i+j;
      left[j]=pcm(stereo?input[0][at]:input.reduce((v,src)=>v+src[at],0)/input.length);
      if(stereo)right[j]=pcm(input[1][at]);
    }
    const l=left.subarray(0,count);
    const data=stereo?encoder.encodeBuffer(l,right.subarray(0,count)):encoder.encodeBuffer(l);
    if(data.length)chunks.push(data);
    if(block%100===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  chunks.push(encoder.flush());
  return {blob:new Blob(chunks,{type:'audio/mpeg'}),ext:'mp3'};
}
