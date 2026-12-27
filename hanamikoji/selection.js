"use strict";
// Card-first selection, separate from rendering and engine transitions.
globalThis.HanamikojiSelection=(function(forcedFinal){
  function limit(v){
    if(v.player!==0||v.phase!=="act"||v.turn!==0||forcedFinal(v)!==null)return 0;
    return Math.max(0,...[1,2,3,4].filter(k=>!v.used[0].includes(k)&&v.hand.length>=k));
  }
  function valid(v,cards,max){
    return Array.isArray(cards)&&cards.length<=max&&new Set(cards).size===cards.length&&cards.every(id=>v.hand.includes(id));
  }
  function action(v,cards){
    const max=limit(v);
    return max&&valid(v,cards,max)&&cards.length&&!v.used[0].includes(cards.length)?cards.length:null;
  }
  function toggle(v,cards,id){
    const max=limit(v);
    if(!max||!valid(v,cards,max)||!v.hand.includes(id))return cards;
    if(cards.includes(id))return cards.filter(c=>c!==id);
    return cards.length<max?[...cards,id]:cards;
  }
  return Object.freeze({limit,action,toggle});
})(globalThis.HanamikojiForcedAction);
