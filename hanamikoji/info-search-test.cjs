"use strict";
require("./engine.js");
require("./bot-v0.2.js");
require("./bot-v0.3.js");
require("./bot-v0.4.js");
const E=globalThis.Hanamikoji,B=globalThis.HanamikojiBotV04;
const {run}=require("./replay-test.cjs"),{rng,play}=require("./benchmark.cjs");
const assert=(x,m)=>{if(!x)throw Error(m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),close=(a,b)=>Math.abs(a-b)<1e-8;
const types=m=>m.cards.map(E.suitOf).sort((a,b)=>a-b).join(",");
let checked=0;
run(E,(r,i,v)=>{
  if(v.player!==1)return;
  if(r.game===6&&i===8){
    const a=B.analyze(v,rng(123)),flowers=a.rank.find(x=>x.m===0);
    assert(a.exact&&a.worlds===360&&a.mode==="exact information-set best response","All weighted hidden deals, exact observation-consistent continuation");
    assert(close(flowers.wins,336/720)&&close(flowers.losses,.10)&&close(flowers.continues,312/720),"Strategy fusion correction, not oracle 3.3% loss");
    assert(close(flowers.value,261.72/720),"Exact continuation utility");
    assert(a.move===0,"Taking the Flowers is still justified");checked++;
  }
  if(r.game===6&&i===9){
    const a=B.analyze(v,rng(123)),safe=a.rank.find(x=>x.m.action===1&&types(x.m)==="2");
    assert(a.exact&&a.worlds===60&&safe&&close(safe.continues,1)&&close(safe.losses,0),"Defensive Secret exact");
    assert(a.move.action===2&&types(a.move)==="2,6","No blanket risk aversion: expected utility favors the risky discard");
    const risk=a.rank.find(x=>x.m.action===2);
    assert(close(risk.wins,.30)&&close(risk.losses,.20),"Exact risk evaluation");checked++;
  }
  if(r.game===2&&r.round===2&&i===6){
    const a=B.analyze(v,rng(123));
    assert(a.exact&&a.worlds===20&&a.mode==="enumerated information-set CFR","Shared-information adversarial endgame");
    assert(a.move.action===3,"Finds a Gift rather than losing Competition");
    assert(a.iterations>0&&a.infoSets>0,"Regret search actually ran");checked++;
  }
});
assert(checked===3,"All development positions checked");
const s=E.newGame(rng(761),1),t=JSON.parse(JSON.stringify(s));
[t.hands[0][0],t.deck[0]]=[t.deck[0],t.hands[0][0]];
assert(B.observationKey(s,1)===B.observationKey(t,1),"Opposing hand and deck order absent from acting player's key");
assert(B.observationKey(s,0)!==B.observationKey(t,0)||E.suitOf(s.hands[0][0])===E.suitOf(t.hands[0][0]),"Own distinct cards distinguish info sets");
const v=E.view(s,1),w=E.view(t,1),before=JSON.stringify(v);
assert(eq(v,w)&&eq(B.analyze(v,rng(183)),B.analyze(w,rng(183))),"No actual hidden-state access, deterministic same-observation search");
assert(JSON.stringify(v)===before,"Observation unchanged");
const game=play(E,[B,globalThis.HanamikojiBotV03],8321);
assert(game.winner===0||game.winner===1,"Legal complete game");
console.log("Passed v0.4 exact belief tests, CFR regression, hidden-state isolation, seeded reproducibility, and complete game.");
