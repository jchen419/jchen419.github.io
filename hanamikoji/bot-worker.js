"use strict";
// Only the bot's observation crosses this boundary, never the live state.
importScripts("engine.js?v=1.0.2","bot-v0.2.js?v=0.2","bot.js?v=0.3");
self.onmessage=e=>{
  const {id,view}=e.data;
  try{
    const B=globalThis.HanamikojiBotV03;
    const move=view.phase==="choose"?B.choose(view):B.move(view);
    self.postMessage({id,move});
  }catch(error){self.postMessage({id,error:String(error)});}
};
