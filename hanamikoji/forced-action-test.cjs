"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./forced-action.js");
const E=globalThis.Hanamikoji,F=globalThis.HanamikojiForcedAction,S=globalThis.HanamikojiSave;
const assert=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(17481);
let n=[0,0,0,0,0],incoming=0;
for(let i=0;i<180;i++){
 const replay=globalThis.HanamikojiReplay.create();let s=E.newGame(rng,i%2);
 while(s.phase==="act"||s.phase==="choose"){
   replay.record(s);const v=E.view(s,0),m=F(v);
   if(s.phase==="choose"){
     assert(!m,"Never resolve incoming choices automatically");if(s.pending.actor===1)incoming++;
     E.choose(s,1-s.pending.actor,Math.floor(rng()*s.pending.groups.length));continue;
   }
   if(s.turn===0&&s.used[0].length===3){
     const a=[1,2,3,4].find(k=>!s.used[0].includes(k));n[a]++;
     assert(a===4?!m:m&&m.action===a&&m.cards.length===a,"Exactly non-Competition final actions");
     if(m){
       const restored=S.restore(S.encode("0.5",s,[],null,[],934));
       assert(JSON.stringify(F(E.view(restored.state,0)))===JSON.stringify(m),"Forced action persists through reload");
       E.play(s,0,m.action,m.cards);continue;
     }
   }else assert(!m,"No premature automatic action");
   const ms=E.legalMoves(E.view(s,s.turn)),x=ms[Math.floor(rng()*ms.length)];E.play(s,s.turn,x.action,x.cards);
 }
 replay.record(s);assert(replay.locations().length===14,"All transitions replayed");
 const restored=S.restore(S.encode("0.5",s,[],null,[],934));assert(JSON.stringify(restored.state)===JSON.stringify(s),"Completed forced-action round saves exactly");
}
assert(n.slice(1).every(Boolean)&&incoming>0,"All action types covered");
console.log("Passed forced-action tests",{finalActions:n.slice(1),incoming});
