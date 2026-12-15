"use strict";
// A final single-group action spends the entire remaining hand. No choice
// is made on the player's behalf for Competition or for incoming offers.
globalThis.HanamikojiForcedAction=function(v){
  if(v.player!==0||v.phase!=="act"||v.turn!==0||v.used[0].length!==3)return null;
  const action=[1,2,3,4].find(k=>!v.used[0].includes(k));
  return action&&action<4&&v.hand.length===action?{action,cards:v.hand.slice()}:null;
};
