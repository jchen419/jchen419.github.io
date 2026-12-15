"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO,R=globalThis.HanamikojiReplay;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(95328);
const names=["Heuristic v0.1","Action-aware v0.2","Search v0.3","Information-set v0.4","Adaptive search v0.5"];
let unfinished=0,complete=0,multi=0,choices=0,legacy=0;
function rejected(text){let failed=false;try{I.restore(text);}catch{failed=true;}check(failed,"Bad input accepted");}
for(let g=0;g<60;g++){
 const level="0."+(g%5+1),bot=names[g%5];let s=E.newGame(rng,g%2),archive=[],replay=R.create();
 while(true){
  replay.record(s);
  const selected=s.phase==="act"&&s.turn===0?s.hands[0].slice(0,1):[],seed=842+g;
  const text=I.copy("1.2.0",bot,level,s,archive,selected,seed),r=I.restore(text);
  check(r.level===level&&eq(r.replay.locations(),replay.locations()),"Bot and replay locations");
  check(I.historyText("1.2.0",bot,r.state,r.archive)===I.historyText("1.2.0",bot,s,archive),"Printed history round trip");
  if(s.round>1)multi++;
  if(s.phase==="act"||s.phase==="choose"){
   unfinished++;
   check(eq(r.state,s)&&eq(r.archive,archive)&&eq(r.selected,selected)&&r.decisionSeed===seed,"Exact ongoing state");
   for(const p of replay.locations())check(eq(r.replay.get(p.round,p.step,true),replay.get(p.round,p.step,true)),"Exact ongoing replay");
   check(eq(I.restore(S.encode(level,s,archive,null,selected,seed)).state,s),"Raw autosave");
   if(s.phase==="choose")choices++;
  }else{
   complete++;check(!text.includes("Resume data"),"Complete logs remain compact");
   check(eq(r.state.owners,s.owners)&&r.state.winner===s.winner&&r.state.phase===s.phase,"Reconstructed result");
   const old=text.replace(/Secrets: /g,"Secrets revealed: ").replace(/Discards: /g,"Discards revealed: ").replace(/Unused: /g,"Unused card: ").replace("v1.2.0","v1.0.6");
   check(I.historyText("1.2.0",bot,I.restore(old).state,I.restore(old).archive)===I.historyText("1.2.0",bot,s,archive),"Legacy labels");legacy++;
   if(g===0){rejected(text.replace(/You: \d+ favors? · \d+ pts/,"You: 9 favors · 99 pts"));rejected(text.replace(/Draw order \(one card per turn; first draw included\):/,"Draw order missing:"));rejected(text.replace(/Round 1 · Complete/,"Round 1 · In progress"));}
  }
  if(s.phase==="gameOver")break;
  if(s.phase==="roundEnd"){if(s.round===4)break;archive.push(E.view(s,0));s=E.nextRound(s,rng);continue;}
  if(s.phase==="choose"){E.choose(s,1-s.pending.actor,Math.floor(rng()*s.pending.groups.length));continue;}
  const m=E.legalMoves(E.view(s,s.turn)),x=m[Math.floor(rng()*m.length)];E.play(s,s.turn,x.action,x.cards);
 }
}
rejected("");rejected("not a game");rejected('{"schema":2}');
const first=E.newGame(rng,0),copy=I.copy("1.2.0",names[0],"0.1",first,[],[],314);
rejected(copy.replace(/Resume data \(includes hidden cards\): .*/,"Resume data (includes hidden cards): {broken}"));
rejected(copy.split("\n\nResume data")[0]);
check(unfinished>0&&complete>0&&multi>0&&choices>0&&legacy>0,"Coverage");
console.log("Passed portable match tests",{unfinished,complete,multi,choices,legacy});
