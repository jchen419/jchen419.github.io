"use strict";
require("./engine.js");
require("./replay.js");
const E=globalThis.Hanamikoji,R=globalThis.HanamikojiReplay;
const assert=(x,m)=>{if(!x)throw Error(m);};
let seed=918;
const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
let tested=0,scored=0,offers=0;
for(let i=0;i<20;i++){
  const r=R.create();let s=E.newGame(rng,i%2);
  while(true){
    const snapshot=JSON.stringify(s);
    assert(r.record(s),"First capture");
    assert(!r.record(s),"Duplicate render does not add frames");
    const step=s.events.length,frame=r.get(s.round,step);
    assert(JSON.stringify(frame.human)===JSON.stringify(E.view(s,0)),"Exact human observation");
    assert(JSON.stringify(s)===snapshot,"Replay does not mutate game");
    if(s.phase==="roundEnd"||s.phase==="gameOver"){
      const before=r.get(s.round,step-1);
      assert(before.human.phase==="scoring"&&before.human.revealedSecrets===null&&before.human.revealedDeal===null,"Separate pre-score snapshot");
      assert(before.human.table.flat().length===14&&frame.human.table.flat().length===16,"Secrets only added at scoring");
      assert(frame.bot&&frame.canReveal&&before.bot,"Retrospective opponent view available");
      assert(r.get(s.round,0).bot.hand.length===s.initialHands[1].length+Number(s.starter===1),"Opponent hand automatically visible throughout completed round");
      assert(r.locations().filter(x=>x.round===s.round).length===step+1,"One frame per event plus round start");
      scored++;
      if(s.phase==="roundEnd"&&s.round<3){s=E.nextRound(s,rng);continue;}
      break;
    }
    assert(!frame.bot&&!frame.canReveal&&frame.human.revealedDeal===null&&!r.get(s.round,0).bot,"Active-round opponent data never exposed, including start");
    if(s.round>1)assert(r.get(s.round-1,0).bot&&r.get(s.round-1,0).canReveal,"Prior completed rounds remain visible");
    if(s.phase==="choose"){offers++;E.choose(s,1-s.pending.actor,0);}
    else{const m=E.legalMoves(E.view(s,s.turn));const x=m[Math.floor(rng()*m.length)];E.play(s,s.turn,x.action,x.cards);}
    tested++;
  }
  r.clear();assert(r.locations().length===0,"New game clears replay");
}
console.log("Passed", {tested,scored,offers});
