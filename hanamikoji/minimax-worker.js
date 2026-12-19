"use strict";
importScripts("minimax.js?v=1");
let loaded=null;
async function moduleInstance(){
  if(!loaded)loaded=(async()=>{
    const r=await fetch("minimax/solver.wasm?v=1");
    if(!r.ok)throw Error("Minimax WASM download failed");
    return (await WebAssembly.instantiate(await r.arrayBuffer())).instance.exports;
  })();
  return loaded;
}
self.onmessage=async e=>{
  const {id,input}=e.data;
  try{const exports=await moduleInstance();self.postMessage({id,result:HanamikojiMinimax.run(exports,input)});}
  catch(err){self.postMessage({id,error:err.message||String(err)});}
};
