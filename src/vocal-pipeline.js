import {combineVocalTracks,recoverShortVocalNotes} from './vocal-consensus.js';
import {reconcileVocalPerformance} from './vocal-timing.js';
import {alignVocalAttacks,anchorSungLeadIns,hasFreshVocalAttack,alignVoicedPickups} from './vocal-onset.js';
import {groupSungArticulations,suppressGlidePlucks,suppressFallingReleases} from './vocal-articulation.js';

import {retainConnectedVocalTails} from './vocal-sustain.js';

import {mergeUnarticulatedRepeats} from './vocal-rearticulation.js';

export function makeVocalScore({spectral,tracked,pcm,voiceGain,residual,rate,period}){
  const merged=combineVocalTracks(spectral,tracked,period);
  const center=Float32Array.from(residual[0],(v,i)=>(v+residual.at(-1)[i])*.5);
  // Stem gain is only for its audition; compare vocal vs backing at original level.
  const voice=pcm.map(x=>x/(voiceGain||1));
  const tails=[];
  const phrase=recoverShortVocalNotes(merged,tracked,voice,center,rate,tail=>tails.push(tail));
  const verified=reconcileVocalPerformance(phrase,tracked,pcm,rate);
  const anchored=alignVocalAttacks(verified.notes,tracked,pcm,rate);
  const simple=suppressGlidePlucks(anchored.notes,pcm,rate);
  const grouped=groupSungArticulations(simple.notes,pcm,rate);
  const fall=suppressFallingReleases(grouped.notes,pcm,rate,hasFreshVocalAttack);
  const lead=anchorSungLeadIns(fall.notes,pcm,rate);
  const pickup=alignVoicedPickups(lead.notes,pcm,rate);
  const sustain=retainConnectedVocalTails(pickup.notes,tails,pcm,rate,period);
  const repeated=mergeUnarticulatedRepeats(sustain.notes,pcm,rate);
  return {notes:repeated.notes,repeated,sustain,pickup,lead,fall,glides:simple.removed.length+grouped.removed.length+fall.removed.length,verified,grouped};
}
