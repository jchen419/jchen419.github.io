"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO,R=globalThis.HanamikojiReplay;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(95328);
let unfinished=0,complete=0,multi=0,choices=0;
function rejected(text){let failed=false;try{I.restore(text);}catch{failed=true;}check(failed,"Bad input accepted");}
for(let g=0;g<60;g++){
 const level="0."+(g%5+1);let s=E.newGame(rng,g%2),archive=[],replay=R.create();
 while(true){
  replay.record(s);
  const selected=s.phase==="act"&&s.turn===0?s.hands[0].slice(0,1):[],seed=842+g;
  const text=I.exportGame(level,s,archive,selected,seed),r=I.restore(text);
  check(r.level===level&&eq(r.state,s)&&eq(r.archive,archive)&&eq(r.selected,selected)&&r.decisionSeed===seed,"Exact import");
  check(eq(r.replay.locations(),replay.locations()),"Replay locations");
  for(const p of replay.locations()){
    const frame=r.replay.get(p.round,p.step);
    check(eq(frame,replay.get(p.round,p.step)),"Exact replay");
    check(!!frame.bot===(p.round<s.round||s.phase==="roundEnd"||s.phase==="gameOver"),"Automatic reveal only for completed rounds");
    const expectedUnused=p.round<s.round?archive[p.round-1].revealedUnused:frame.canReveal?s.removed:null;
    check(frame.unused===expectedUnused,"Imported replay unused card is revealed only for completed rounds");
  }
  check(eq(I.restore(S.encode(level,s,archive,null,selected,seed)).state,s),"Raw autosave");
  if(s.round>1)multi++;
  if(s.phase==="act"||s.phase==="choose"){unfinished++;if(s.phase==="choose")choices++;}else complete++;
  if(s.phase==="gameOver")break;
  if(s.phase==="roundEnd"){if(s.round===4)break;archive.push(E.view(s,0));s=E.nextRound(s,rng);continue;}
  if(s.phase==="choose"){E.choose(s,1-s.pending.actor,Math.floor(rng()*s.pending.groups.length));continue;}
  const m=E.legalMoves(E.view(s,s.turn)),x=m[Math.floor(rng()*m.length)];E.play(s,s.turn,x.action,x.cards);
 }
}
rejected("");rejected("not a game");rejected('{"schema":2}');
const first=E.newGame(rng,0),json=S.encode("0.1",first,[],null,[],314);
rejected("Hanamikoji · v1.2.0 · Bot: Heuristic v0.1\n\nRound 1 · In progress\nYou started\nNo actions yet.\n\nResume data (includes hidden cards): "+json);
rejected("Hanamikoji · v1.0.6 · Bot: Search v0.3\n\nRound 1 · Complete");
check(unfinished>0&&complete>0&&multi>0&&choices>0,"Coverage");
console.log("Passed compact import and autosave tests",{unfinished,complete,multi,choices});
