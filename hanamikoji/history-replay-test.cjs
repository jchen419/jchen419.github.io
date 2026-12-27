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
      for(const p of r.locations().filter(x=>x.round===s.round)){
        const f=r.get(p.round,p.step);
        assert(f.unused===s.removed,"Unused card revealed at every completed-round position");
        const swapped=r.get(p.round,p.step,1);
        assert(swapped.canReveal&&swapped.unused===s.removed&&JSON.stringify(swapped.human)===JSON.stringify(f.bot)&&JSON.stringify(swapped.bot)===JSON.stringify(f.human),"Completed-round replay reveals both perspectives for either viewer");
        if(p.step<step)assert(f.human.revealedUnused===null&&f.bot.revealedUnused===null,"Original player observations unchanged");
      }
      assert(r.get(s.round,0).bot.hand.length===s.initialHands[1].length+Number(s.starter===1),"Opponent hand automatically visible throughout completed round");
      assert(r.locations().filter(x=>x.round===s.round).length===step+1,"One frame per event plus round start");
      scored++;
      if(s.phase==="roundEnd"&&s.round<3){s=E.nextRound(s,rng);continue;}
      break;
    }
    assert(!frame.bot&&!frame.canReveal&&frame.human.revealedDeal===null&&!r.get(s.round,0).bot,"Active-round opponent data never exposed, including start");
    assert(frame.unused===null&&r.get(s.round,0).unused===null,"Active-round unused card never exposed");
    for(const viewer of [0,1]){
      assert(JSON.stringify(r.get(s.round,step,viewer).human)===JSON.stringify(E.view(s,viewer)),"Exact observation for either seat");
      for(const loc of r.locations().filter(x=>x.round===s.round)){
        const f=r.get(loc.round,loc.step,viewer);
        assert(f.human.player===viewer&&!f.bot&&!f.canReveal&&f.unused===null,"Every active frame is restricted to the selected viewer");
        assert(f.human.revealedSecrets===null&&f.human.revealedDiscards===null&&f.human.revealedDeal===null&&f.human.revealedUnused===null,"No active-frame reveal fields");
      }
    }
    if(s.round>1){
      const prior=r.get(s.round-1,0),end=r.get(s.round-1,13);
      assert(prior.bot&&prior.canReveal&&prior.unused===end.human.revealedUnused,"Prior completed rounds remain visible, including their own unused card");
    }
    if(s.phase==="choose"){offers++;E.choose(s,1-s.pending.actor,0);}
    else{const m=E.legalMoves(E.view(s,s.turn));const x=m[Math.floor(rng()*m.length)];E.play(s,s.turn,x.action,x.cards);}
    tested++;
  }
  r.clear();assert(r.locations().length===0,"New game clears replay");
}
console.log("Passed", {tested,scored,offers});


const J=globalThis.HanamikojiReplay.jump;
const positions=[{round:1,step:0},{round:1,step:5},{round:1,step:13},{round:2,step:0},{round:2,step:3},{round:2,step:13},{round:3,step:0},{round:3,step:4}];
const j=(i,k)=>J(positions,positions[i],k);
assert(j(4,"Home")===positions[0]&&j(0,"End")===positions[7],"Home/End");
assert(j(4,"PageUp")===positions[3]&&j(3,"PageUp")===positions[0],"PageUp twice");
assert(j(0,"PageUp")===positions[0]&&j(1,"PageUp")===positions[0],"First-round boundary");
assert(j(1,"PageDown")===positions[2]&&j(2,"PageDown")===positions[5]&&j(5,"PageDown")===positions[7],"PageDown reaches the round end, then next round end");
assert(j(3,"PageDown")===positions[5]&&j(6,"PageDown")===positions[7]&&j(7,"PageDown")===null,"PageDown from round starts, including incomplete round and last boundary");
assert(j(1,"NextRound")===positions[3]&&j(3,"NextRound")===positions[6]&&j(7,"NextRound")===null,"Legacy next-round start shortcut");
assert(j(7,"PageUp")===positions[6]&&j(6,"PageUp")===positions[3],"Incomplete last round");
assert(J([],{round:1,step:0},"Home")===null&&J(positions,null,"End")===positions[7],"No positions / unopened replay");
console.log("Passed replay jump tests.");
