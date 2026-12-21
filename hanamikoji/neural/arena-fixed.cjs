"use strict";
// One game per seed, fixed initial player order, real v0.5 and deployed v0.6.
// node neural/arena-fixed.cjs [games=200] [seed=20261221] [first=0.5] [workers=4]
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{Worker,isMainThread,workerData,parentPort}=require("node:worker_threads");
require("../engine.js");require("../bot-v0.5.js");
const E=globalThis.Hanamikoji,V05=globalThis.HanamikojiBotV05,A=require("./adapter.js");
const {rng,mix}=require("../benchmark.cjs");
const {performance}=require("node:perf_hooks");
function signature(s){
 const suits=ids=>ids.map(E.suitOf);
 return JSON.stringify([s.initialHands.map(h=>suits(h).sort((a,b)=>a-b)),E.suitOf(s.removed),suits(s.draws[s.starter].concat(s.deck.slice().reverse()))]);
}
async function shard({indices,seed,first}){
 const weights=A.readWeightsScript(fs.readFileSync(path.join(__dirname,"net3-weights.js"),"utf8"));
 const neural=await A.create(require("./solver.js"),weights);
 const policies=first==="0.5"?[V05,{move:neural.decide,choose:neural.decide}]:[{move:neural.decide,choose:neural.decide},V05],out=[];
 for(const i of indices){
  const deal=mix(seed,i),random=[rng(mix(deal,101)),rng(mix(deal,102))],t=performance.now();
  let s=E.newGame(rng(mix(deal,1)),0),opening=signature(s),decisions=[0,0];
  while(s.phase!=="gameOver"&&s.round<=30){
   if(s.phase==="roundEnd"){if(s.round===30)break;s=E.nextRound(s,rng(mix(deal,s.round+1)));continue;}
   const choosing=s.phase==="choose",p=choosing?1-s.pending.actor:s.turn,v=E.view(s,p),m=choosing?policies[p].choose(v,random[p]):policies[p].move(v,random[p]);
   decisions[p]++;
   if(choosing)E.choose(s,p,m);else E.play(s,p,m.action,m.cards);
  }
  out.push({i,deal,opening,winner:s.winner===null?null:s.winner===0?first:first==="0.5"?"0.6":"0.5",rounds:s.round,decisions,ms:performance.now()-t});
 }
 return out;
}
async function main(){
 const games=Number(process.argv[2]||200),seed=Number(process.argv[3]||20261221),first=process.argv[4]||"0.5",workers=Math.min(games,Number(process.argv[5]||4));
 assert(Number.isSafeInteger(games)&&games>0&&Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff&&["0.5","0.6"].includes(first)&&Number.isInteger(workers)&&workers>0);
 const start=performance.now(),parts=Array.from({length:workers},(_,j)=>Array.from({length:games},(_,i)=>i).filter(i=>i%workers===j));
 const result=(await Promise.all(parts.map((indices,j)=>new Promise((resolve,reject)=>{
  const w=new Worker(__filename,{workerData:{indices,seed,first}});w.on("message",rows=>{console.log("Shard "+(j+1)+": "+rows.length+" games");resolve(rows);});w.on("error",reject);w.on("exit",code=>{if(code!==0)reject(Error("Worker exited "+code));});
 })))).flat().sort((a,b)=>a.i-b.i);
 assert.equal(result.length,games);assert.equal(new Set(result.map(r=>r.deal)).size,games);assert.equal(new Set(result.map(r=>r.opening)).size,games,"Duplicate suit-level opening deal");
 const wins={"0.5":0,"0.6":0,draws:0},chunks=[],rounds=result.reduce((a,b)=>a+b.rounds,0);
 for(const r of result){if(r.winner===null)wins.draws++;else wins[r.winner]++;}
 for(let i=0;i<games;i+=25){const a=result.slice(i,i+25),b=result.slice(0,i+25);chunks.push({through:i+a.length,v05:a.filter(r=>r.winner==="0.5").length,v06:a.filter(r=>r.winner==="0.6").length,cumulative05:b.filter(r=>r.winner==="0.5").length,cumulative06:b.filter(r=>r.winner==="0.6").length});}
 const summary={games,seed,first,second:first==="0.5"?"0.6":"0.5",distinctOpeningDeals:games,weightsSha256:require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(__dirname,"net3-weights.js"))).digest("hex"),wins,rounds,wallSeconds:(performance.now()-start)/1000,chunks};
 console.log("ARENA_RESULT "+JSON.stringify(summary));fs.writeFileSync(path.join(__dirname,"arena-fixed-results.json"),JSON.stringify({summary,games:result},null,2)+"\n");
}
if(isMainThread)main().catch(e=>{console.error(e);process.exitCode=1;});else shard(workerData).then(r=>parentPort.postMessage(r)).catch(e=>{throw e;});
