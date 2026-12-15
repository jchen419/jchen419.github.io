"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./forced-action.js");require("./selection.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,P=globalThis.HanamikojiSelection,F=globalThis.HanamikojiForcedAction;
const check=(ok,msg)=>{if(!ok)throw Error(msg);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),rng=S.rng(29811);
let tested=0,completed=0,forced=0,counts=[0,0,0,0,0],choices=0;
for(let g=0;g<100;g++){
 const s=E.newGame(rng,g%2);
 while(s.phase==="act"||s.phase==="choose"){
  const v=E.view(s,0);
  if(s.phase==="choose"){check(P.action(v,v.hand.slice(0,4))===null&&P.limit(v)===0,"No action during offers");E.choose(s,1-s.pending.actor,0);choices++;continue;}
  if(s.turn===1){check(P.limit(v)===0,"No selection on bot turn");const m=E.legalMoves(E.view(s,1));const x=m[Math.floor(rng()*m.length)];E.play(s,1,x.action,x.cards);continue;}
  const f=F(v);if(f){check(P.limit(v)===0&&P.action(v,f.cards)===null,"Forced action untouched");E.play(s,0,f.action,f.cards);forced++;continue;}
  const available=[1,2,3,4].filter(k=>!v.used[0].includes(k)&&k<=v.hand.length),max=Math.max(...available);
  check(P.limit(v)===max,"Selection limit");
  let cards=[];check(P.action(v,cards)===null,"No empty move");
  for(let i=0;i<max;i++){
   const id=v.hand[max-i-1];cards=P.toggle(v,cards,id);
   check(P.action(v,cards)===(available.includes(i+1)?i+1:null),"Exactly matching unused action");
   const r=S.restore(S.encode("0.5",s,[],null,cards,934));
   check(eq(r.selected,cards)&&r.selectedAction===null,"Card-first save preserves order");
   tested++;
  }
  if(v.hand.length>max)check(P.toggle(v,cards,v.hand[max])===cards,"Cannot exceed largest unused action");
  check(P.action(v,[cards[0],cards[0]])===null,"Reject duplicate cards");
  check(P.action(v,[999])===null,"Reject non-hand card");
  const removed=P.toggle(v,cards,cards[0]);check(eq(removed,cards.slice(1)),"Deselect any card");
  check(eq(P.toggle(v,removed,cards[0]),cards.slice(1).concat(cards[0])),"Reselection goes last");
  const k=available[Math.floor(rng()*available.length)];cards=cards.slice(0,k);
  check(P.action(v,cards)===k,"Action ready");
  const old=S.restore(S.encode("0.5",s,[],k,cards,934));check(eq(old.selected,cards)&&old.selectedAction===k,"Legacy selections preserved");
  E.play(s,0,k,cards);counts[k]++;
  if(k===4)check(eq(s.pending.groups,[cards.slice(0,2),cards.slice(2)]),"Competition uses selection order");
 }
 completed++;
}
check(counts.slice(1).every(Boolean)&&forced>0&&choices>0,"All action types covered");
console.log("Passed card-first selection tests",{tested,completed,forced,choices,counts:counts.slice(1)});
