"use strict";
require("./engine.js");
require("./replay.js");
require("./match-save.js");
require("./turn-codec.js");
require("./game-analysis.js");
require("./outcome-certificates.js");
const G=globalThis.HanamikojiGuarantees,A=globalThis.HanamikojiAnalysis,E=globalThis.Hanamikoji,C=globalThis.HanamikojiTurnCodec;
const assert=(x,m)=>{if(!x)throw Error(m);};
// Two hidden opponent actions induce the same observation. Later own
// choices must be shared, although each world is individually winnable.
// Revealing the hidden choice restores the guarantee.
function fusion(reveal){
  const M={actor:s=>s.stage===1?1:0,moves:s=>s.stage===0?["start"]:["a","b"],
    advance:(s,m)=>s.stage===0?{stage:1}:s.stage===1?{stage:2,hidden:m}:{stage:3,win:s.hidden===m},
    key:s=>JSON.stringify(s),publicMove:m=>reveal?m:m==="start"?"start":"hidden",
    observation:s=>String(s.stage)+(reveal&&s.stage===2?s.hidden:""),terminal:s=>s.stage===3?s.win:null};
  return {M,s:{stage:0}};
}
for(const reveal of [false,true]){
  const {M,s}=fusion(reveal),r=G.beliefSearch(M,[s],0,"win","start",100);
  assert(r.value===reveal,"Hidden choices must be merged until observed");
  assert(G.perfectSearch(M,s,0,"win","start",100,new Map()).value===true,"Perfect information permits strategy fusion");
  assert(G.beliefSearch(M,[s],0,"win","start",1).value===null,"Budget must produce unknown");
}
const codes=["3.HTkzMcRg5BiMola-A1wIEDoChYJM5VVa_w","2.CAAAAABaSSPpo1S4z8whsiAVcFAs5YSCEoMNeT4IwR9BCXIAAEIj"];
let checked=0;
for(const code of codes){
  const match=C.readGame(code),snapshot=A.completed(match);
  for(const r of snapshot.records){
    const i=r.events.length-2,e=r.events[i],v=match.replay.get(r.round,i,e.player,false).human,ms=A.legal(v);
    const played=e.kind==="choice"?v.pending.groups.findIndex(g=>JSON.stringify(g)===JSON.stringify(e.taken)):{action:e.action,cards:e.kind==="hidden"?(e.action===1?r.secret:r.discard)[e.player]:e.groups.flat()};
    const secret=r.secret[1-e.player].length?E.suitOf(r.secret[1-e.player][0]):null;
    const baseline=A.finalProof(v,ms,played,secret);
    const next=G.analyzeObservation(v,{maxWorlds:4096,maxNodes:50000,oracleNodes:0});
    assert(next.enumerationComplete,"Final worlds exhaustively enumerated");
    for(const c of next.candidates){
      const old=baseline.candidates.find(b=>b.move===c.move);
      assert(old,"Missing final candidate");
      assert(!old.guaranteedWin||c.win.status==="proven","Final win regression");
      assert(!old.guaranteedSurvival||c.survival.status==="proven","Final survival regression");
      assert(c.win.status!=="unresolved"&&c.survival.status!=="unresolved","Final results must resolve");
      checked++;
    }
    const clipped=G.analyzeObservation(v,{maxWorlds:1,maxNodes:1,oracleNodes:0});
    if(!clipped.enumerationComplete)assert(clipped.candidates.every(c=>c.win.status!=="proven"&&c.survival.status!=="proven"),"Truncated enumeration must not certify");
  }
}
const match=C.readGame(codes[0]),report=G.analyzeMatch(match,{round:1,step:10,maxWorlds:1024,maxNodes:50000,oracleNodes:10000});
assert(report.decisions.length===1,"Selected decision");
assert(report.decisions[0].candidates.every(c=>c.survival.status==="disproven"),"Actual-world loss refutes survival for all three final Competition partitions");
console.log("Passed strategy-fusion, visible-information, budget, "+checked+" final-candidate regressions, and recorded final Competition.");
