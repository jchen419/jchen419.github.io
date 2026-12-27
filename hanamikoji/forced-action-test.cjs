"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./forced-action.js");
const E=globalThis.Hanamikoji,F=globalThis.HanamikojiForcedAction,S=globalThis.HanamikojiSave;
const assert=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(17481),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const types=cards=>cards.map(E.suitOf).sort((a,b)=>a-b).join(",");
const key=(v,m)=>typeof m==="number"?"take:"+types(v.pending.groups[m]):m.action+":"+(m.action===4?[types(m.cards.slice(0,2)),types(m.cards.slice(2))].sort().join("|"):types(m.cards));
// Independent brute force enumerator, including all physical-card permutations.
function reference(v){
 if(v.phase==="choose")return v.player===1-v.pending.actor?new Set(v.pending.groups.map(g=>"take:"+types(g))):new Set();
 if(v.phase!=="act"||v.player!==v.turn)return new Set();
 const keys=new Set();
 for(const k of [1,2,3,4].filter(a=>!v.used[v.player].includes(a))){
  function walk(cards,left){
   if(cards.length===k){keys.add(key(v,{action:k,cards}));return;}
   for(const id of left)walk(cards.concat(id),left.filter(c=>c!==id));
  }
  walk([],v.hand);
 }
 return keys;
}
let actions=[0,0,0,0,0],responses=[0,0,0,0,0],positions=0;
for(let i=0;i<180;i++){
 let s=E.newGame(rng,i%2);
 while(s.phase==="act"||s.phase==="choose"){
   const p=s.phase==="act"?s.turn:1-s.pending.actor,v=E.view(s,p),ms=E.decisionMoves(v),keys=reference(v),m=F(v);
   assert(ms.length===keys.size&&ms.every(x=>keys.has(key(v,x))),"Canonical legal set matches independent brute force");
   assert((m!==null)===(keys.size===1),"Automatic iff one distinct legal move");
   assert(F(E.view(s,1-p))===null,"Nonacting seat never auto-plays");
   if(m!==null){
     const restored=S.restore(S.encode("0.5",s,[],null,[],934));
     assert(eq(F(E.view(restored.state,p)),m),"Forced move persists through reload");
     if(typeof m==="number")responses[s.pending.action]++;else actions[m.action]++;
   }
   const x=m??ms[Math.floor(rng()*ms.length)];
   if(typeof x==="number")E.choose(s,p,x);else E.play(s,p,x.action,x.cards);
   positions++;
 }
 const restored=S.restore(S.encode("0.5",s,[],null,[],934));assert(eq(restored.state,s)&&restored.replay.locations().length===14,"Every forced decision remains a separate replay position");
}
assert(actions.slice(1).every(Boolean)&&responses.slice(3).every(Boolean),"All forced action and response types covered");
console.log("Passed forced-action tests",{positions,actions:actions.slice(1),responses:responses.slice(3)});
