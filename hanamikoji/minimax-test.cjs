"use strict";
// Real WASM, canonical decoder/engine, all candidate lines replayed.
const fs=require("node:fs"),assert=require("node:assert/strict");
require("./engine.js");require("./replay.js");require("./match-save.js");require("./turn-codec.js");require("./online-game.js");require("./match-io.js");
const A=require("./game-analysis.js"),M=require("./minimax.js"),C=require("./review-cache.js"),E=globalThis.Hanamikoji,I=globalThis.HanamikojiIO;
(async()=>{
  const path=require("node:path"),bytes=fs.readFileSync(path.join(__dirname,"minimax/solver.wasm"));
  const W=(await WebAssembly.instantiate(bytes)).instance.exports;
  require("./minimax/solver-bytes.js");
  assert.deepEqual(Buffer.from(globalThis.HanamikojiMinimaxWasmBase64,"base64"),bytes,"Local wrapper must contain the identical binary");
  delete globalThis.HanamikojiMinimaxWasmBase64;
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
      const exported=I.restore(M.exportContinuation(match,d,c));
      assert.deepEqual(exported.players,["local","local"]);assert.deepEqual(exported.neuralMoves,[]);
      assert.deepEqual(exported.state,last);assert.equal(exported.archive.length,0);
    }
  }
  assert.equal(JSON.stringify(match.state),original);
  const r=A.completed(match).records[0],pos=M.capture(match,r,0);
  assert.equal(M.run(W,M.input(pos),1).status,"unresolved");
  const ongoing=E.newGame(()=>0.4,0),replay=globalThis.HanamikojiReplay.create();replay.record(ongoing);
  let called=false;const skipped=await A.analyzeMatch({players:["local","0.5"],state:ongoing,archive:[],replay,decisionSeed:1},{minimax:async()=>{called=true;}});
  assert(!called);assert.equal(skipped.decisions.length,0);
  // v0.6 vs v0.5: move 4 is a unique survival, not a missed win.
  // P1 already controls 3A and 5; splitting the 4s is safe but splitting
  // the 3Bs allows P1 to bank the unseen third 3B and reach 11 points.
  const tactical=I.restore("5.9AAAADgAAAAVa7gEPA4S1BOQvGHyfAdIPQyEQIqqHps");
  assert.deepEqual(tactical.players,["0.6","0.5"]);
  assert.equal(tactical.state.winner,0);
  const tr=A.completed(tactical).records[0],step=6,event=tr.events[step];
  assert.equal(globalThis.HanamikojiReplay.turnInfo(tr.events,step+1).label,"Move 4");
  assert.equal(event.kind,"offer");assert.equal(event.player,1);assert.equal(event.action,4);
  const position=M.capture(tactical,tr,step),view=E.view(position.state,1);
  const playedKey=A.key(view,{action:event.action,cards:event.groups.flat()});
  assert.equal(playedKey,"4:4,5|4,5");
  const survival=M.decode(position,M.run(W,M.input(position)),playedKey);
  assert.equal(survival.classification,"avoidable-loss");
  assert.equal(survival.played,-1);assert.equal(survival.best,0);
  assert.deepEqual(survival.counts,{win:0,continue:1,loss:13});
  assert.deepEqual(survival.candidates.filter(c=>c.value>=0).map(c=>c.display),
    [{label:"Secret",groups:[[4]]}]);
  const multi=I.restore(require("./recorded-games.json")[0].fragment);
  const more=await A.analyzeMatch(multi,{minimax:async(pos,key)=>M.decode(pos,M.run(W,M.input(pos)),key)});
  assert.equal(more.summary.minimaxChecked,24);
  // All real candidate lines survive the compact storage representation.
  {
    const cacheData={version:1,signature:A.snapshotKey(multi),primary:"none",secondary:"none",filter:"all",entries:[["",more,1]]};
    const cachePosition={version:1,judge:"none",selected:null,entries:[]};
    const packed=C.pack("test",cacheData,cachePosition),raw=JSON.parse(packed);
    assert.equal(raw.version,3);assert.equal(raw.data.entries.length,1);
    assert(raw.exact.every(x=>typeof x.candidates==="string"));
    assert.deepEqual(C.unpack(raw).data.entries[0][1],more);
    const uncompressed=C.bytes(JSON.stringify({version:1,match:"test",data:cacheData,position:cachePosition}));
    assert(C.bytes(packed)<uncompressed/4,"Compact storage is substantially smaller");
    console.log("Compact two-round report:",C.bytes(packed),"bytes vs",uncompressed,"bytes uncompressed");
  }
  const originalMulti=JSON.stringify(multi.state),originalArchive=JSON.stringify(multi.archive);
  for(const d of more.decisions)for(const c of d.minimax.candidates){
    const exported=I.restore(M.exportContinuation(multi,d,c));
    assert.deepEqual(exported.state,M.frames(multi,d,c).at(-1));
    assert.deepEqual(exported.archive,multi.archive.filter(r=>r.round<d.round));
    assert.equal(exported.state.round,d.round);
  }
  assert.equal(JSON.stringify(multi.state),originalMulti);assert.equal(JSON.stringify(multi.archive),originalArchive);
  // Simulate an actual file: page: reject Worker/fetch, allow only the
  // lazy classic script. Cancellation during loading must suppress search.
  const previous={location:globalThis.location,document:globalThis.document,Worker:globalThis.Worker,fetch:globalThis.fetch};
  let script=null,loads=0,removed=0;
  globalThis.location={protocol:"file:"};
  globalThis.Worker=class{constructor(){throw Error("Local analysis must not create a Worker");}};
  globalThis.fetch=()=>{throw Error("Local analysis must not fetch");};
  globalThis.document={createElement(tag){assert.equal(tag,"script");return {remove(){removed++;}};},
    head:{appendChild(s){assert.equal(s.src,"minimax/solver-bytes.js");script=s;loads++;}}};
  const key=report.decisions[0].minimax.playedKey,client=M.createClient(),canceled=client.solve(pos,key);
  assert.equal(loads,1);client.close();assert.equal((await canceled).reason,"Canceled");
  const fresh=M.createClient(),pending=fresh.solve(pos,key);
  assert.equal(loads,1,"Concurrent initialization is shared");
  // The script callback installs bytes, without requiring fetch.
  delete require.cache[require.resolve("./minimax/solver-bytes.js")];require("./minimax/solver-bytes.js");script.onload();
  assert.deepEqual(await pending,report.decisions[0].minimax,"Local solver matches worker ABI and full opening PV");
  assert.equal(removed,1);assert.deepEqual(await fresh.solve(pos,key),report.decisions[0].minimax);
  fresh.close();assert.equal(loads,1,"Module is reused, not reloaded per decision");
  Object.assign(globalThis,previous);
  console.log("Passed actual-deal minimax: "+n+" candidates, "+plies+" continuation decisions, multi-round retained owners, budget, privacy and file: compatibility.");
})().catch(e=>{console.error(e);process.exitCode=1;});
