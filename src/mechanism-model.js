export function validateActuators(controls,{externalPlaybackControl=false}={}){
 // The integrated cover deliberately omits the external stop slider.
 // Playback still starts through the page's button and internal linkage.
 const required=externalPlaybackControl?['wind','run']:['wind'];
 for(const control of required){
  if(!controls.some(o=>o.userData.control===control)){
   throw new Error('Missing '+control+' actuator');
  }
 }
}
