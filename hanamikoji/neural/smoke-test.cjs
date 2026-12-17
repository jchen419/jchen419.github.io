"use strict";
// Exercise the actual generated WASM, with real exported weights when present.
// Run automatically from build.sh or manually: node neural/smoke-test.cjs
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
require("../engine.js");require("../match-save.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,A=require("./adapter.js");
async function main(){
  const factory=require("./solver.js"),file=path.join(__dirname,"net3-weights.js");
  // A valid zero network works for a clean checkout that has no trained model.
  const weights=fs.existsSync(file)?A.readWeightsScript(fs.readFileSync(file,"utf8")):(()=>{
    const b=Buffer.alloc(32+20193*4);b.write("HANA3WGT");
    [1,1,144,96,64,20193].forEach((v,i)=>b.writeUInt32LE(v,8+4*i));return b;
  })();
  const bot=await A.create(factory,weights);
  // Check real C++ parsing, inference and concrete card IDs, including final decisions.
  const rng=S.rng(923871);let s=E.newGame(rng,0),rounds=0,decisions=0;
  while(rounds<25){
    if(s.phase==="roundEnd"||s.phase==="gameOver"){
      if(++rounds===25)break;
      s=s.phase==="roundEnd"?E.nextRound(s,rng):E.newGame(rng,rounds%2);continue;
    }
    const pending=s.phase==="choose",p=pending?1-s.pending.actor:s.turn,v=E.view(s,p),m=bot.decide(v);
    if(pending){assert(Number.isInteger(m));E.choose(s,p,m);}
    else{assert(Number.isInteger(m.action));E.play(s,p,m.action,m.cards);}
    decisions++;
  }
  console.log("WASM smoke test passed:",decisions,"legal decisions,",fs.existsSync(file)?"trained weights":"synthetic zero weights");
}
main().catch(e=>{console.error("WASM smoke test failed:",e);process.exitCode=1;});
