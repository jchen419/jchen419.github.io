"use strict";
// Only observations cross this boundary, never the live match state.
importScripts("engine.js?v=2.0.0","bot-v0.2.js?v=0.2","bot-v0.3.js?v=0.3","bot-v0.4.js?v=0.4","bot-v0.5.js?v=0.5","match-save.js?v=2.0.0-neural1");
self.onmessage=async e=>{
  const {id,view,seed,version,check}=e.data;
  try{
    if(version==="0.6"){
      if(!globalThis.HanamikojiNeural)importScripts("neural/adapter.js?v=3.3.0");
      const api=globalThis.HanamikojiNeural,bot=await api.loadBrowser();
      if(check){api.checkReady(bot);self.postMessage({id,ready:true});}
      else self.postMessage({id,move:bot.decide(view)});
      return;
    }
    const B=version==="0.5"?globalThis.HanamikojiBotV05:version==="0.4"?globalThis.HanamikojiBotV04:globalThis.HanamikojiBotV03;
    const rng=globalThis.HanamikojiSave.rng(seed);
    const move=view.phase==="choose"?B.choose(view,rng):B.move(view,rng);
    self.postMessage({id,move});
  }catch(error){self.postMessage({id,error:String(error)});}
};
