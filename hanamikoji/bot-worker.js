"use strict";
// Only the bot's observation crosses this boundary, never the live state.
importScripts("engine.js?v=1.9.0","bot-v0.2.js?v=0.2","bot-v0.3.js?v=0.3","bot.js?v=0.4","bot-v0.5.js?v=0.5","match-save.js?v=1.10.0");
self.onmessage=e=>{
  const {id,view,seed,version}=e.data;
  try{
    const B=version==="0.5"?globalThis.HanamikojiBotV05:version==="0.4"?globalThis.HanamikojiBotV04:globalThis.HanamikojiBotV03;
    const rng=globalThis.HanamikojiSave.rng(seed);
    const move=view.phase==="choose"?B.choose(view,rng):B.move(view,rng);
    self.postMessage({id,move});
  }catch(error){self.postMessage({id,error:String(error)});}
};
