"use strict";
// Exercise the actual generated WASM, with real exported weights when present.
// Run automatically from build.sh or manually: node neural/smoke-test.cjs
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
require("../engine.js");require("../match-save.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,A=require("./adapter.js"),G=require("../game-analysis.js");
async function main(){
  const factory=require("./solver.js"),file=path.join(__dirname,"net3-weights.js");
  // A valid zero network works for a clean checkout that has no trained model.
  const weights=fs.existsSync(file)?A.readWeightsScript(fs.readFileSync(file,"utf8")):(()=>{
    const b=Buffer.alloc(32+20193*4);b.write("HANA3WGT");
    [1,1,144,96,64,20193].forEach((v,i)=>b.writeUInt32LE(v,8+4*i));return b;
  })();
  const bot=await A.create(factory,weights);
  assert.equal(typeof bot.analyze,"function","Rebuild solver.js with neural/build.sh for detailed analysis");
  assert.equal(A.checkReady(bot),true,"Actual WASM passes gameplay preflight");
  // Check real C++ parsing, inference and concrete card IDs, including final decisions.
  const rng=S.rng(923871);let s=E.newGame(rng,0),rounds=0,decisions=0,finals=0,candidates=0;
  while(rounds<25){
    if(s.phase==="roundEnd"||s.phase==="gameOver"){
      if(++rounds===25)break;
      s=s.phase==="roundEnd"?E.nextRound(s,rng):E.newGame(rng,rounds%2);continue;
    }
    const pending=s.phase==="choose",p=pending?1-s.pending.actor:s.turn,v=E.view(s,p),m=bot.decide(v);
    const a=bot.analyze(v),keys=a.rank.map(r=>G.key(v,r.m)),legal=G.legal(v).map(x=>G.key(v,x));
    assert.equal(G.key(v,a.move),G.key(v,m),"Ranking preserves gameplay choice");
    assert.deepEqual(keys.slice().sort(),legal.slice().sort(),"Every suit-distinct legal candidate ranked");
    const final=v.used[0].length+v.used[1].length===(pending?8:7);
    assert.equal(a.mode,final?"exact-final":"greedy");
    for(const r of a.rank){
      assert(Number.isFinite(r.score)&&r.score>=0&&r.score<=1);
      if(final){const o=r.outcome;assert(o&&Math.abs(o.win+o.continuation+o.loss-1)<1e-9);assert(o.worlds>=1&&o.worlds<=24);assert(r.score>=o.win-1e-7&&r.score<=1-o.loss+1e-7);}
      else assert(!r.outcome);
    }
    if(final)finals++;candidates+=keys.length;
    if(pending){assert(Number.isInteger(m));E.choose(s,p,m);}
    else{assert(Number.isInteger(m.action));E.play(s,p,m.action,m.cards);}
    decisions++;
  }
  console.log("WASM smoke test passed:",decisions,"legal decisions,",finals,"exact final rankings,",candidates,"ranked candidates,",fs.existsSync(file)?"trained weights":"synthetic zero weights");
}
main().catch(e=>{console.error("WASM smoke test failed:",e);process.exitCode=1;});
