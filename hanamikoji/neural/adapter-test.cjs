"use strict";
// Tests which require neither Emscripten nor weights. Run node neural/adapter-test.cjs.
const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
require("../engine.js");require("../match-save.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,A=require("./adapter.js");
const labels=ids=>ids.map(i=>E.suits[E.suitOf(i)].label).join(" "),verbs=["","bank","discard","gift","comp"];
let rng=S.rng(39254),state=E.newGame(rng,0),rounds=0,decisions=0;
while(rounds<100){
  if(state.phase==="gameOver"||state.phase==="roundEnd"){
    if(++rounds===100)break;state=state.phase==="gameOver"?E.newGame(rng,rounds%2):E.nextRound(state,rng);continue;
  }
  const choose=state.phase==="choose",p=choose?1-state.pending.actor:state.turn,v=E.view(state,p);
  const msg=A.position(v);
  assert(!msg.includes("revealed")&&!msg.includes("events")&&!msg.includes("opp_hand"));
  if(choose){
    const n=Math.floor(rng()*v.pending.groups.length),g=v.pending.groups[n],i=A.decode(v,"take "+labels(g));
    assert.equal(labels(v.pending.groups[i]).split(" ").sort().join(" "),labels(g).split(" ").sort().join(" "));
    assert(msg.includes("offer="+verbs[v.pending.action]+" "));
    E.choose(state,p,i);
  }else{
    const moves=E.legalMoves(v),m=moves[Math.floor(rng()*moves.length)],answer=verbs[m.action]+" "+(m.action===4?labels(m.cards.slice(0,2))+" | "+labels(m.cards.slice(2)):labels(m.cards));
    const d=A.decode(v,answer);E.play(state,p,d.action,d.cards);
  }
  decisions++;
}
async function main(){
  const adapter=fs.readFileSync(path.join(__dirname,"adapter.js"),"utf8");
  // A minimal module double; it expects a decoded, single-byte test payload.
  let creates=0;
  const factory=async()=>{creates++;return {HEAPU8:new Uint8Array(8),_malloc:()=>1,_free(){},
    _hana_load_weights(p,n){assert.equal(n,1);assert.equal(this.HEAPU8[p],42);return 1;}};};
  for(const protocol of ["file:","https:"]){
    const scripts=[],fetches=[];
    const box={URL,WebAssembly:{},atob,location:{href:protocol==="file:"?"file:///app/index.html":"https://example.test/app/bot-worker.js"},
      fetch:async(url,options)=>{fetches.push([String(url),options.cache]);return {ok:true,text:async()=>'globalThis.HanamikojiNeuralWeights = "Kg==";\n'};}};
    function script(url){
      scripts.push(url);
      if(url.endsWith("net3-weights.js"))box.HanamikojiNeuralWeights="Kg==";
      else if(/solver\.js(?:\?v=4)?$/.test(url))box.createHanamikojiNeural=factory;
      else throw Error("Unexpected script "+url);
    }
    if(protocol==="file:"){
      box.fetch=()=>{throw Error("file: must not fetch");};
      box.document={createElement:()=>({remove(){}}),head:{appendChild(s){script(s.src);s.onload();}}};
    }else box.importScripts=script;
    vm.createContext(box);vm.runInContext(adapter,box);
    const a=box.HanamikojiNeural,before=creates;
    const promise=a.loadBrowser();assert.equal(a.loadBrowser(),promise);await promise;
    assert.equal(creates,before+1);
    if(protocol==="file:"){
      assert.deepEqual(scripts,["file:///app/neural/net3-weights.js","file:///app/neural/solver.js"]);
      assert.equal(fetches.length,0);
    }else{
      assert.deepEqual(scripts,["https://example.test/app/neural/solver.js?v=4"]);
      assert.deepEqual(fetches,[["https://example.test/app/neural/net3-weights.js","no-cache"]]);
    }
    assert.throws(()=>a.readWeightsScript('globalThis.HanamikojiNeuralWeights = "Kg=="; alert(1);'),/Invalid weights script/);
  }
  await assert.rejects(A.create(async()=>({}),new Uint8Array(1)),/lacks HEAPU8/);
  const v=E.view(E.newGame(S.rng(2),0),0);
  const bank=labels(v.hand.slice(0,1)),discard=labels(v.hand.slice(0,2));
  const data={mode:"greedy",rank:[{answer:"bank "+bank,score:.8},{answer:"discard "+discard,score:.7}]};
  const oldFactory=async()=>({...await factory(),ccall:()=>data.rank[0].answer});
  const old=await A.create(oldFactory,Uint8Array.of(42));
  assert.equal(old.analyze,undefined);assert.equal(old.decide(v).action,1);
  const newFactory=async()=>({...await factory(),_hana_analyze(){},ccall(name){return name==="hana_analyze"?JSON.stringify(data):data.rank[0].answer;}});
  const ranked=await A.create(newFactory,Uint8Array.of(42));
  const result=ranked.analyze(v);assert.deepEqual(result.move,ranked.decide(v));
  assert.equal(result.scoreKind,"neural-value");assert.equal(result.rank.length,2);assert(!result.rank[0].outcome);
  const exact=JSON.stringify({mode:"exact-final",rank:[{answer:"bank "+bank,score:.6,win:.5,loss:.25,worlds:4}]});
  assert.deepEqual(A.decodeAnalysis(v,exact).rank[0].outcome,{win:.5,continuation:.25,loss:.25,worlds:4});
  for(const invalid of ["{",JSON.stringify({...data,rank:[]}),JSON.stringify({...data,rank:data.rank.slice().reverse()}),JSON.stringify({...data,rank:[{...data.rank[0],score:1.1}]}),JSON.stringify({mode:"exact-final",rank:[{...data.rank[0],win:.8,loss:.8,worlds:4}]})]){
    assert.throws(()=>A.decodeAnalysis(v,invalid),/Invalid neural/);
  }
  let checkedActs=0,checkedChoices=0,checkedFinals=0;
  assert.equal(A.checkReady({decide(v){
    if(v.used[0].length+v.used[1].length===(v.phase==="choose"?8:7))checkedFinals++;
    if(v.phase==="choose"){checkedChoices++;return 0;}
    checkedActs++;return E.legalMoves(v)[0];
  }}),true);
  assert(checkedActs>=2&&checkedChoices>=2&&checkedFinals>=1,"Preflight checks actions, responses and final solver path");
  assert.throws(()=>A.checkReady({decide:()=>({action:0,cards:[]})}),/Action unavailable/);
  const code=fs.readFileSync(path.join(__dirname,"../bot-worker.js"),"utf8"),view={phase:"act"};
  const messages=[];let loads=0;
  const box={console:{warn(){}},HanamikojiSave:{rng:()=>()=>0},HanamikojiBotV05:{move:()=>({action:1,cards:[1]}),choose:()=>0},
    importScripts(name){if(name.includes("neural/"))loads++;},postMessage:m=>messages.push(m)};
  box.self=box;vm.createContext(box);vm.runInContext(code,box);
  let checks=0;
  box.HanamikojiNeural={loadBrowser:async()=>({decide:()=>({action:2,cards:[2,3]})}),checkReady(){checks++;}};
  await box.onmessage({data:{id:0,check:true,version:"0.6"}});
  assert.equal(messages.at(-1).ready,true);assert.equal(checks,1);
  await box.onmessage({data:{id:1,view,seed:0,version:"0.6"}});
  assert.equal(messages.at(-1).move.action,2);assert(!messages.at(-1).fallback);
  box.HanamikojiNeural={loadBrowser:async()=>{loads++;throw Error("missing weights");}};
  await box.onmessage({data:{id:2,check:true,version:"0.6"}});
  assert.match(messages.at(-1).error,/missing weights/);assert(!messages.at(-1).ready);
  await box.onmessage({data:{id:3,view,seed:0,version:"0.6"}});
  assert.match(messages.at(-1).error,/missing weights/);assert(!messages.at(-1).move&&!messages.at(-1).fallback);
  assert.equal(loads,2,"Neural failure returns errors, not fallback decisions");
  await box.onmessage({data:{id:4,view,seed:0,version:"0.5"}});
  assert.equal(messages.at(-1).move.action,1);assert(!messages.at(-1).fallback);
  console.log("PASS:",decisions,"observation/ID conversions; file/HTTPS loading, neural preflight, worker success and explicit failure");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
