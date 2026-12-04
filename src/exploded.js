// Group offsets in model coordinates (metres), common to desktop and mobile.
// Only local transforms are offset; assembly uses the authored mount positions.
export function explosionOffset(name){
 const n=name.replace(/_/g,' ');
 if(/Post-installed winder surround|Flush trim keeper|Trim keeper shank/.test(n))return [.068,.153,-.024];
 if(/Deck slope/.test(n))return [-.025,.105,-.023];
 if(/Flush laser|Engraved line/.test(n))return [0,.002,.065];
 if(/Soft shell foot|Lower shell joint/.test(n))return [0,-.032,0];
 if(/Recessed hinge seat|Hinge pivot pin/.test(n))return [-.06,.037,0];
 if(/Movement mounting/.test(n))return [-.042,.056,0];
 if(/WinderPivot|Rocker full-width|Rocker pivot cap|Rocker pivot bearing stanchion|Winder full-travel|Recessed winder/.test(n))return [.054,.099,-.026];
 if(/Rack|rack|Oscillating/.test(n))return [.074,.061,.026];
 if(/spring barrel|winding arbor|Winding arbor|Check pawl|Fixed reaction|Keyed sleeve|keyed sleeve|Output sleeve/.test(n))return [.108,.029,0];
 if(/Governor|governor|Fixed journal|Fixed friction ring|Playback slide|Stop slider/.test(n))return [.063,.052,-.079];
 if(/mounting tray|Cartridge fixing|Movement floor/.test(n))return [.025,.017,0];
 return [0,0,0];
}
export const cylinderOffset=[-.032,.065,-.015];
