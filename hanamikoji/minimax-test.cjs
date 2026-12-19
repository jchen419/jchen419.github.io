"use strict";
// Real WASM, canonical decoder/engine, all candidate lines replayed.
const fs=require("node:fs"),assert=require("node:assert/strict");
require("./engine.js");require("./replay.js");require("./match-save.js");require("./turn-codec.js");require("./online-game.js");require("./match-io.js");
const A=require("./game-analysis.js"),M=require("./minimax.js"),E=globalThis.Hanamikoji,I=globalThis.HanamikojiIO;
(async()=>{
  const W=(await WebAssembly.instantiate(fs.readFileSync(require("node:path").join(__dirname,"minimax/solver.wasm")))).instance.exports;
  const code="3.HTkzMcRg5BiMola-A1wIEDoChYJM5VVa_w",match=I.restore(code),original=JSON.stringify(match.state);
  let n=0,plies=0;
  const report=await A.analyzeMatch(match,{minimax:async(pos,key)=>M.decode(pos,M.run(W,M.input(pos)),key)});
  assert.equal(report.summary.minimaxChecked,12);
  const d=report.decisions[7],m=d.minimax;
  assert.equal(m.classification,"unique-win");assert.deepEqual(m.counts,{win:1,continue:4,loss:0});
  assert.equal(m.candidates.find(c=>c.value===1).key,m.playedKey);
  for(const d of report.decisions){
    assert.equal(d.minimax.candidates.length,d.legalChoices);
    for(const c of d.minimax.candidates){
      const states=M.frames(match,d,c),last=states.at(-1);
      assert.deepEqual(E.score(last.owners),c.scores);assert.equal(last.winner,c.winner);n++;plies+=states.length-1;
    }
  }
  assert.equal(JSON.stringify(match.state),original);
  const r=A.completed(match).records[0],pos=M.capture(match,r,0);
  assert.equal(M.run(W,M.input(pos),1).status,"unresolved");
  const ongoing=E.newGame(()=>0.4,0),replay=globalThis.HanamikojiReplay.create();replay.record(ongoing);
  let called=false;const skipped=await A.analyzeMatch({players:["local","0.5"],state:ongoing,archive:[],replay,decisionSeed:1},{minimax:async()=>{called=true;}});
  assert(!called);assert.equal(skipped.decisions.length,0);
  const multi=I.restore(require("./recorded-games.json")[0].fragment);
  const more=await A.analyzeMatch(multi,{minimax:async(pos,key)=>M.decode(pos,M.run(W,M.input(pos)),key)});
  assert.equal(more.summary.minimaxChecked,24);
  console.log("Passed actual-deal minimax: "+n+" candidates, "+plies+" continuation decisions, multi-round retained owners, budget and privacy.");
})().catch(e=>{console.error(e);process.exitCode=1;});
