"use strict";
// Only the bot's observation crosses this boundary, never the live state.
importScripts("engine.js?v=2.0.0","bot-v0.2.js?v=0.2","bot-v0.3.js?v=0.3","bot.js?v=0.4","bot-v0.5.js?v=0.5","match-save.js?v=2.0.0-neural1");
let neuralFailed=false;
self.onmessage=async e=>{
  const {id,view,seed,version}=e.data;
  try{
    if(version==="0.6"&&!neuralFailed){
      try{
        if(!globalThis.HanamikojiNeural)importScripts("neural/adapter.js?v=3.2.0");
        const bot=await globalThis.HanamikojiNeural.loadBrowser();
        self.postMessage({id,move:bot.decide(view)});
        return;
      }catch(error){
        neuralFailed=true;
        console.warn("Neural v0.6 unavailable; using v0.5:",error);
      }
    }
    const B=version==="0.6"||version==="0.5"?globalThis.HanamikojiBotV05:version==="0.4"?globalThis.HanamikojiBotV04:globalThis.HanamikojiBotV03;
    const rng=globalThis.HanamikojiSave.rng(seed);
    const move=view.phase==="choose"?B.choose(view,rng):B.move(view,rng);
    self.postMessage({id,move,...(version==="0.6"?{fallback:true}:{})});
  }catch(error){self.postMessage({id,error:String(error)});}
};
