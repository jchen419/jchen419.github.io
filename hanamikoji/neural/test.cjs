"use strict";
// Native/WASM parity + optional paired benchmark. Run after build.sh and export-weights.py.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process"),{performance}=require("node:perf_hooks");
require("../engine.js");require("../replay.js");require("../match-save.js");require("../turn-codec.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,C=globalThis.HanamikojiTurnCodec,A=require("./adapter.js"),G=require("../game-analysis.js");
const file=path.resolve(process.argv[2]||path.join(__dirname,"net3-weights.js"));
const pairs=Number(process.argv[3]||0),seed=Number(process.argv[4]||20261214);
async function main(){
  assert(Number.isSafeInteger(pairs)&&pairs>=0&&Number.isSafeInteger(seed)&&seed>=0&&seed<=0xffffffff);
  const factory=require("./solver.js");
  const weights=file.endsWith(".js")?A.readWeightsScript(fs.readFileSync(file,"utf8")):fs.readFileSync(file);
  // No external .wasm file, including in this Node benchmark.
  const bot=await A.create(factory,weights);
  assert.equal(typeof bot.analyze,"function","Rebuild solver.js with neural/build.sh for detailed analysis");
  const rng=S.rng(654321),views=[];let state=E.newGame(rng,0),rounds=0,finals=0;
  // Append controller ID 7; preserve every existing compact controller index.
  assert.deepEqual(S.controllerTypes,["local","0.1","0.2","0.3","0.4","0.5","remote","0.6"]);
  for(const players of [["local","0.6"],["0.6","0.5"],["0.6","0.6"]]){
    const code=C.encodeGame(players,state,[],[],123);
    assert.deepEqual(C.decodeGame(code).players,players);
  }
  while(rounds<200){
    if(state.phase==="gameOver"||state.phase==="roundEnd"){
      rounds++;if(rounds===200)break;
      state=state.phase==="gameOver"?E.newGame(rng,rounds%2):E.nextRound(state,rng);continue;
    }
    const choosing=state.phase==="choose",p=choosing?1-state.pending.actor:state.turn,v=E.view(state,p);
    views.push(v);
    if(v.used[0].length+v.used[1].length===(choosing?8:7))finals++;
    // Verify returned concrete IDs are legal, including duplicate-suit offers.
    const m=bot.decide(v);
    if(choosing){
      assert(Number.isInteger(m)&&m>=0&&m<v.pending.groups.length);
      E.choose(state,p,Math.floor(rng()*v.pending.groups.length));
    }else{
      const legal=E.legalMoves(v),copy=structuredClone(state);
      E.play(copy,p,m.action,m.cards);
      const a=legal[Math.floor(rng()*legal.length)];E.play(state,p,a.action,a.cards);
    }
  }
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"hana3-parity-"));let native,nativeAnalysis;
  try{
    const binary=path.join(dir,"weights.bin");fs.writeFileSync(binary,weights);
    native=spawnSync(path.join(__dirname,"native-reference"),[binary],{
      input:views.map(A.position).join("\n")+"\n",encoding:"utf8",maxBuffer:16*1024*1024});
    nativeAnalysis=spawnSync(path.join(__dirname,"native-reference"),[binary,"--analyze"],{
      input:views.map(A.position).join("\n")+"\n",encoding:"utf8",maxBuffer:64*1024*1024});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
  if(native.error)throw native.error;
  assert.equal(native.status,0,native.stderr);
  const expected=native.stdout.trim().split(/\r?\n/);assert.equal(expected.length,views.length);
  if(nativeAnalysis.error)throw nativeAnalysis.error;
  assert.equal(nativeAnalysis.status,0,nativeAnalysis.stderr);
  const expectedRank=nativeAnalysis.stdout.trim().split(/\r?\n/);assert.equal(expectedRank.length,views.length);
  let mismatches=0,rankedCandidates=0,maxScoreError=0;
  for(let i=0;i<views.length;i++){
    const v=views[i],actual=bot.answer(v);
    const w=bot.analyze(v),n=A.decodeAnalysis(v,expectedRank[i]),key=m=>G.key(v,m);
    assert.equal(w.mode,n.mode);
    assert.equal(key(w.move),key(A.decode(v,actual)),"Detailed WASM top move equals gameplay decision");
    const legalKeys=G.legal(v).map(key).sort(),nativeByKey=new Map(n.rank.map(r=>[key(r.m),r]));
    assert.deepEqual(w.rank.map(r=>key(r.m)).sort(),legalKeys);
    assert.deepEqual([...nativeByKey.keys()].sort(),legalKeys);
    for(const r of w.rank){
      const t=nativeByKey.get(key(r.m)),diff=Math.abs(r.score-t.score);maxScoreError=Math.max(maxScoreError,diff);
      assert(diff<1e-5,"Native/WASM candidate value mismatch");
      if(w.mode==="exact-final"){
        assert.equal(r.outcome.worlds,t.outcome.worlds);
        // Floating-point near ties can change the modeled responder's choice;
        // require exact outcome parity for this reference checkpoint.
        for(const k of ["win","continuation","loss"])assert(Math.abs(r.outcome[k]-t.outcome[k])<1e-9,"Native/WASM final outcome mismatch");
      }
      rankedCandidates++;
    }
    if(actual!==expected[i]){
      if(mismatches<5)console.error({i,expected:expected[i],actual,position:A.position(views[i])});mismatches++;
    }
  }
  console.log("Parity:",{positions:views.length,finals,mismatches,rankedCandidates,maxScoreError});
  assert.equal(mismatches,0,"Investigate any cross-platform floating-point tie differences before release");
  const bad=Buffer.from(weights);bad.writeUInt32LE(99,12);
  await assert.rejects(A.create(factory,bad),/incompatible weight/);
  await assert.rejects(A.create(factory,weights.subarray(0,-4)),/incorrect weight file length/);
  console.log("PASS: legal moves, controller save/restore, parity and malformed weights");
  if(pairs){
    const {benchmark}=require("../benchmark.cjs"),v05=globalThis.HanamikojiBotV05,times=[[],[]];
    function timed(policy,i){return {name:policy.name,move(v,r){return run("move",v,r);},choose(v,r){return run("choose",v,r);}};
      function run(k,v,r){const start=performance.now(),m=policy[k](v,r);times[i].push(performance.now()-start);return m;}}
    const t=performance.now(),stats=benchmark(E,timed(v05,0),timed({name:"Neural v0.6 WASM",move:bot.decide,choose:bot.decide},1),pairs,seed);
    function timing(a){a.sort((x,y)=>x-y);const sum=a.reduce((x,y)=>x+y,0);return {decisions:a.length,msPerMatch:sum/stats.games,meanMs:sum/a.length,p95Ms:a[Math.max(0,Math.ceil(a.length*.95)-1)]};}
    console.log(JSON.stringify({...stats,v05:timing(times[0]),wasm:timing(times[1]),wallMsPerMatch:(performance.now()-t)/stats.games},null,2));
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
