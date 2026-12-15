"use strict";
require("./engine.js");
require("./replay.js");
require("./match-save.js");
require("./bot-v0.2.js");
require("./bot-v0.3.js");
require("./bot.js");
require("./bot-v0.5.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,R=globalThis.HanamikojiReplay,B=globalThis.HanamikojiBotV03;
const check=(x,m)=>{if(!x)throw Error(m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),rng=S.rng(10732);
let tested=0,choices=0,botTurns=0,roundEnds=0,gameEnds=0,multi=0,seed=123;
for(let g=0;g<35;g++){
  let s=E.newGame(rng,g%2),archive=[],r=R.create();
  while(true){
    r.record(s);
    const v=E.view(s,0),available=E.legalMoves(v),sel=available.length?available[0].action:null,cards=available.length?available[0].cards.slice(0,1):[];
    const text=S.encode(["0.1","0.2","0.3","0.4","0.5"][g%5],s,archive,sel,cards,seed);
    const t=S.restore(text);
    check(t.level===["0.1","0.2","0.3","0.4","0.5"][g%5]&&t.decisionSeed===seed,"Opponent and decision seed");
    check(eq(t.state,s)&&eq(t.archive,archive),"Exact state and archive");
    check(t.selectedAction===sel&&eq(t.selected,cards),"Human selection");
    check(eq(t.replay.locations(),r.locations()),"All replay locations");
    for(const p of r.locations()){
      check(eq(t.replay.get(p.round,p.step,true),r.get(p.round,p.step,true)),"Exact historical frame and reveal gating");
    }
    check(!t.replay.record(t.state),"Restored position already captured");
    tested++;if(s.round>1)multi++;
    if(s.phase==="gameOver"){gameEnds++;break;}
    if(s.phase==="roundEnd"){
      roundEnds++;if(s.round===4)break;archive.push(E.view(s,0));s=E.nextRound(s,rng);continue;
    }
    if(s.phase==="choose"){choices++;const p=1-s.pending.actor;E.choose(s,p,Math.floor(rng()*s.pending.groups.length));}
    else{if(s.turn===1)botTurns++;const m=E.legalMoves(E.view(s,s.turn));const x=m[Math.floor(rng()*m.length)];E.play(s,s.turn,x.action,x.cards);}
    seed=(seed+1)>>>0;
  }
}
const initial=E.newGame(rng,1),text=S.encode("0.3",initial,[],null,[],934);
const restored=S.restore(text);
check(eq(B.move(E.view(initial,1),S.rng(934)),B.move(E.view(restored.state,1),S.rng(restored.decisionSeed))),"Pending bot decision reproducible");
for(const broken of ["not JSON",JSON.stringify({schema:2}),JSON.stringify({...JSON.parse(text),decisionSeed:-1}),
  JSON.stringify({...JSON.parse(text),rounds:[{...JSON.parse(text).rounds[0],removed:initial.initialHands[0][0]}]}),
  JSON.stringify({...JSON.parse(text),rounds:[{...JSON.parse(text).rounds[0],events:[{kind:"score"}]}]})]){
  let rejected=false;try{S.restore(broken);}catch{rejected=true;}check(rejected,"Corrupt save rejected");
}
const fresh=S.restore(S.encode("0.4",initial,[],null,[],934)),next=globalThis.HanamikojiBotV04;
check(eq(next.move(E.view(initial,1),S.rng(934)),next.move(E.view(fresh.state,1),S.rng(fresh.decisionSeed))),"v0.4 pending decision reproducible");
const saved5=S.restore(S.encode("0.5",initial,[],null,[],934)),B5=globalThis.HanamikojiBotV05;
check(eq(B5.move(E.view(initial,1),S.rng(934)),B5.move(E.view(saved5.state,1),S.rng(saved5.decisionSeed))),"v0.5 pending decision reproducible");
console.log("Passed",{tested,choices,botTurns,roundEnds,gameEnds,multi});
