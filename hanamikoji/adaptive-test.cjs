"use strict";
require("./engine.js");require("./bot-v0.2.js");require("./bot-v0.5.js");
const E=globalThis.Hanamikoji,B=globalThis.HanamikojiBotV05,{run}=require("./replay-test.cjs");
const assert=(x,m)=>{if(!x)throw Error(m);},close=(a,b)=>Math.abs(a-b)<1e-9,types=m=>m.cards.map(E.suitOf).sort((a,b)=>a-b).join(",");
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
let n=0;run(E,(r,i,v)=>{
 if(v.player!==1)return;
 if(r.game===2&&r.round===2&&i===6){
  const a=B.analyze(v,rng(123));assert(a.exact&&a.worlds===20,"20-world enumeration");assert(a.move.action===3&&types(a.move)==="1,2,4","Safer Gift");
  const bad=a.rank.find(o=>o.m.action===4&&types(o.m)==="2,4,4,5"&&[o.m.cards.slice(0,2),o.m.cards.slice(2)].some(g=>g.every(id=>E.suitOf(id)===4)));
  assert(close(bad.losses,.65)&&close(a.rank[0].losses,0),"Correct loss estimates");n++;
 }
 if(r.game===6&&i===9){
  const a=B.analyze(v,rng(123)),safe=a.rank.find(o=>o.m.action===1&&types(o.m)==="2"),risk=a.rank.find(o=>o.m.action===2);
  assert(a.exact&&close(safe.continues,1)&&close(risk.wins,.3)&&close(risk.losses,.2),"Exact safe and risky alternatives");assert(a.move.action===2,"No generic risk aversion");n++;
 }
});assert(n===2,"Both regression fixtures checked");
const s=E.newGame(rng(761),1),t=JSON.parse(JSON.stringify(s));[t.hands[0][0],t.deck[0]]=[t.deck[0],t.hands[0][0]];
const a=E.view(s,1),b=E.view(t,1);assert(JSON.stringify(a)===JSON.stringify(b)&&JSON.stringify(B.analyze(a,rng(131)))===JSON.stringify(B.analyze(b,rng(131))),"Hidden-state isolation");
console.log("Passed compact adaptive search regression and hidden-state isolation.");
