"use strict";
// The canonical legal move set is shared with Analysis. Return null only
// when input is needed (or no decision exists); a forced response is index 0.
globalThis.HanamikojiForcedAction=function(v){
  const moves=globalThis.Hanamikoji.decisionMoves(v);
  return moves.length===1?moves[0]:null;
};
