"use strict";
// Shared observation-only bridge for browser workers and Node benchmarks.
(function(root){
  const verbs=["","bank","discard","gift","comp"];
  const engine=()=>root.Hanamikoji;
  const labels=ids=>ids.map(id=>engine().suits[engine().suitOf(id)].label).join(" ");
  const key=ids=>labels(ids).split(" ").sort().join(" ");
  function position(v){
    const p=v.player,q=1-p,off=v.pending;
    if((v.phase!=="act"&&v.phase!=="choose")||(off?off.actor!==q:v.turn!==p))throw Error("Not the bot's decision");
    const owners=p=>v.owners.flatMap((x,i)=>x===p?[engine().suits[i].label]:[]).join(" ");
    // JS marks the action used when offered; the v3 parser wants resolved actions only.
    const used=p=>v.used[p].filter(a=>!off||off.actor!==p||off.action!==a).map(a=>verbs[a]).join(" ");
    const offer=off?verbs[off.action]+" "+off.groups.map(labels).join(off.action===3?" ":" | "):"";
    return Object.entries({hand:labels(v.hand),my_table:labels(v.table[p]),opp_table:labels(v.table[q]),
      my_bank:labels(v.secret),my_discard:labels(v.discard),my_used:used(p),opp_used:used(q),
      my_markers:owners(p),opp_markers:owners(q),offer,seconds:0}).map(([k,x])=>k+"="+x).join("\n")+"\n";
  }
  function decode(v,answer){
    const [verb,...rest]=answer.trim().split(/\s+/),cards=rest.join(" ");
    if(v.pending){
      const i=v.pending.groups.findIndex(g=>key(g)===rest.slice().sort().join(" "));
      if(verb!=="take"||i<0)throw Error("Invalid neural response: "+answer);
      return i;
    }
    const action=verbs.indexOf(verb),hand=v.hand.slice(),groups=cards.split("|").map(g=>g.trim().split(/\s+/));
    if(action<1||v.used[v.player].includes(action)||groups.length!==(action===4?2:1)||
      (action===4&&groups.some(g=>g.length!==2)))throw Error("Invalid neural move: "+answer);
    const ids=groups.flat().map(label=>{
      const i=hand.findIndex(id=>labels([id])===label);if(i<0)throw Error("Neural card not in hand: "+label);
      return hand.splice(i,1)[0];
    });
    if(ids.length!==action)throw Error("Invalid neural card count: "+answer);
    return {action,cards:ids};
  }
  async function create(factory,weights,wasmBinary){
    const mod=await factory(wasmBinary?{wasmBinary}:{});
    const bytes=weights instanceof Uint8Array?weights:new Uint8Array(weights);
    const ptr=mod._malloc(bytes.byteLength);if(!ptr)throw Error("Cannot allocate weight buffer");
    try{
      mod.HEAPU8.set(bytes,ptr);
      if(!mod._hana_load_weights(ptr,bytes.byteLength))throw Error(mod.ccall("hana_error","string",[],[]));
    }finally{mod._free(ptr);}
    function answer(v){
      const text=mod.ccall("hana_decide","string",["string"],[position(v)]);
      if(!text)throw Error(mod.ccall("hana_error","string",[],[])||"Neural decision failed");
      return text;
    }
    return Object.freeze({answer,decide:v=>decode(v,answer(v))});
  }
  let loading;
  function loadBrowser(){
    // Cache a single initialization (including failures) for the life of this worker.
    if(!loading)loading=(async()=>{
      if(typeof WebAssembly!=="object")throw Error("WebAssembly unavailable");
      const base=new URL("neural/",root.location.href);
      async function bytes(name){
        const res=await fetch(new URL(name,base),{cache:"no-cache"});
        if(!res.ok)throw Error(name+": HTTP "+res.status);
        return new Uint8Array(await res.arrayBuffer());
      }
      // A missing weights file must not load the module or retry on every turn.
      const weights=await bytes("net3-weights.bin");
      root.importScripts(new URL("solver.js?v=1",base).href);
      return create(root.createHanamikojiNeural,weights,await bytes("solver.wasm?v=1"));
    })();
    return loading;
  }
  const api=Object.freeze({position,decode,create,loadBrowser});
  root.HanamikojiNeural=api;
  if(typeof module==="object"&&module.exports)module.exports=api;
})(globalThis);
