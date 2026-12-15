"use strict";
require("./engine.js");
require("./bot-v0.1.js");
require("./bot-v0.2.js");
require("./bot-v0.3.js");
const E=globalThis.Hanamikoji, B=globalThis.HanamikojiBotV03, prior=globalThis.HanamikojiBotV02;
const {rng}=require("./benchmark.cjs");
const assert=(x,m)=>{if(!x)throw Error(m);};
const close=(a,b)=>Math.abs(a-b)<1e-9;
function position(){
  // User game 2, round 2 (v0.2), after the first two bot actions and choice.
  const H=[3,4,5,3,5,5],O=[2,1,6,4,1,0],hd=[6,2,3,6],od=[4,0,5,6];
  const pool=Array.from({length:21},(_,i)=>i),take=i=>pool.splice(pool.findIndex(id=>E.suitOf(id)===i),1)[0];
  const hands=[H.map(take),O.map(take)],drawPlan=[hd.map(take),od.map(take)],deck=[];
  for(let i=0;i<4;i++)deck.push(drawPlan[1][i],drawPlan[0][i]);deck.reverse();
  const s={round:2,starter:1,turn:1,owners:[0,0,null,null,null,null,1],hands:hands.map(h=>h.slice()),deck,
    removed:pool[0],used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],pending:null,
    phase:"act",winner:null,events:[],initialHands:hands,draws:[[],[]]};
  const first=s.deck.pop();s.hands[1].push(first);s.draws[1].push(first);
  function play(p,a,types){
    const h=s.hands[p].slice();
    E.play(s,p,a,types.map(i=>h.splice(h.findIndex(id=>E.suitOf(id)===i),1)[0]));
  }
  play(1,2,[1,0]);play(0,3,[5,5,5]);E.choose(s,1,0);play(1,1,[0]);play(0,4,[3,4,3,6]);E.choose(s,1,1);
  return s;
}
const s=position(),v=E.view(s,1),key=JSON.stringify(v);
const types=m=>m.cards.map(E.suitOf).sort((a,b)=>a-b).join(",");
const previous=prior.move(v,()=>0);
assert(previous.action===4&&types(previous)==="2,4,4,5","v0.2 played the losing Competition");
const a=B.analyze(v,rng(123));
assert(a.exact&&a.worlds===20&&a.mode==="exact-world minimax","Enumerates all twenty worlds");
assert(a.move.action===3&&types(a.move)==="1,2,4","Finds safer Gift 2B,2C,3B");
const bad=a.rank.find(x=>x.m.action===4&&types(x.m)===types(previous)&&
  (x.m.cards.slice(0,2).map(E.suitOf).every(i=>i===4)||x.m.cards.slice(2).map(E.suitOf).every(i=>i===4)));
assert(bad&&close(bad.losses,.65)&&close(bad.value,-.6425),"Reproduces 13/20 forced losses");
assert(close(a.rank[0].losses,0)&&close(a.rank[0].continues,1),"No losing perfect-information worlds for chosen action");
assert(JSON.stringify(v)===key,"Search does not mutate observations");
// Swap two unknown physical cards between human hand and deck. Same observation,
// same search result, despite a different actual hidden deal.
const altered=position();[altered.hands[0][0],altered.deck[0]]=[altered.deck[0],altered.hands[0][0]];
const w=E.view(altered,1);
assert(JSON.stringify(w)===key,"Hidden swap is unobservable");
const b=B.analyze(w,rng(123));
assert(JSON.stringify(a)===JSON.stringify(b),"Search cannot use the true hidden deal");
console.log("Passed exact-world search, 20-world regression, and hidden-state isolation.");
