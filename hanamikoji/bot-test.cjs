"use strict";
require("./engine.js");
require("./bot-v0.1.js");
const baseline=globalThis.HanamikojiBot;
require("./bot-v0.2.js");
const E=globalThis.Hanamikoji,B=globalThis.HanamikojiBotV02;
const {benchmark}=require("./benchmark.cjs");
const assert=(x,m)=>{if(!x)throw Error(m);};
function position(){
  // A legal deal and play sequence, with carried markers from a non-winning round.
  // The chooser has one 3A, and must choose [3A,3A] or [5,2A].
  const initialHands=[[8,18,11,20,5,9],[1,17,3,16,4,14]];
  const drawPlan=[[10,7,19,0],[6,12,2,15]],deck=[];
  for(let i=0;i<4;i++)deck.push(drawPlan[1][i],drawPlan[0][i]);
  deck.reverse();
  const s={round:2,starter:1,turn:1,owners:[0,1,1,1,0,0,null],hands:initialHands.map(h=>[...h]),deck,removed:13,
    used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],pending:null,phase:"act",winner:null,
    events:[],initialHands:initialHands.map(h=>[...h]),draws:[[],[]]};
  const first=s.deck.pop();s.hands[1].push(first);s.draws[1].push(first);
  E.play(s,1,4,[1,4,3,6]);E.choose(s,0,0);
  E.play(s,0,3,[11,9,10]);E.choose(s,1,2);
  E.play(s,1,2,[17,16]);E.play(s,0,2,[18,20]);
  E.play(s,1,1,[2]);E.play(s,0,1,[5]);
  E.play(s,1,3,[14,12,15]);E.choose(s,0,2);
  E.play(s,0,4,[8,7,19,0]);
  assert(JSON.stringify(s.draws)===JSON.stringify(drawPlan),"Recorded draws reproduce the deal");
  return s;
}
const s=position(),v=E.view(s,1);
assert(v.revealedDeal===null,"No deal information leaked during play");
assert(E.counts(v.table[1])[3]===1,"One public 3A before choice");
assert(baseline.choose(v)===0,"Baseline takes redundant pair");
assert(B.choose(v,()=>0)===1,"Action-aware bot takes alternative");
const old=position(),next=position();
E.choose(old,1,0);E.choose(next,1,1);
assert(old.winner===0&&next.winner===1,"Alternative changes loss into win");
assert(E.score(next.owners)[1].points===11,"Point victory has priority over four favors");
assert(JSON.stringify(E.view(next,0).revealedDeal.draws)===JSON.stringify(next.draws),"Reveal completed draw record");
const parity=benchmark(E,baseline,baseline,5,12345);
assert(parity.wins===parity.losses&&parity.winRate===.5,"Paired self-play must be exactly balanced");
console.log("Passed surplus-majority regression, completed deal replay, and paired benchmark symmetry.");
