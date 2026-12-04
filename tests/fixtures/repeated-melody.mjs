export function demoAudio(rate=22050){
  const channel=new Float32Array(rate*56);let seed=45678;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  const hook=[67,72,69,76,74,72,71,67,64,65,67,69,72,74,72,67,69,65,74,71,76,67,72,67,64,71,76,74,72,74,69,72];
  const verse=[60,62,64,65,67,69,71];
  for(let p=0;p<112;p++){
    const second=p/2, inHook=(second>=8&&second<24)||(second>=36&&second<52);
    const note=inHook?hook[Math.round((second-(second<30?8:36))*2)]:verse[Math.floor(rand()*verse.length)];
    const hz=440*2**((note-69)/12);
    const bass=440*2**(((p%8<4?48:55)-69)/12);
    for(let i=0;i<rate/2;i++){
      const t=i/rate,envelope=Math.min(1,t/.028,(.5-t)/.05)*Math.exp(-3*t);
      channel[p*rate/2+i]=envelope*((inHook?.42:.21)*(Math.sin(2*Math.PI*hz*t)+.25*Math.sin(4*Math.PI*hz*t))+.06*Math.sin(2*Math.PI*bass*t));
    }
  }
  return {sampleRate:rate,length:channel.length,numberOfChannels:1,getChannelData:()=>channel};
}
