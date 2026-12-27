"use strict";
require("./engine.js");
require("./bot-v0.1.js");
require("./bot-v0.2.js");
require("./bot-v0.3.js");
require("./bot-v0.4.js");
const runTests = function runTests(E,B){
  const assert=(x,m)=>{if(!x)throw Error(m);};
  let seed=9812;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  function invariant(s){
    const cards=[s.removed,...s.deck,...s.hands.flat(),...s.table.flat(),...s.secret.flat(),...s.discard.flat(),...(s.pending?s.pending.groups.flat():[])];
    assert(cards.length===21&&new Set(cards).size===21,"Card conservation");
    for(const p of [0,1]){
      assert(new Set(s.used[p]).size===s.used[p].length,"Action repeated");
      const v=E.view(s,p);
      assert(!("hands" in v)&&!("deck" in v)&&!("removed" in v),"Observation leaks hidden state");
      assert(v.secret.length===s.secret[p].length,"Own secret mismatch");
      const revealed=s.phase==="roundEnd"||s.phase==="gameOver";
      if(revealed){
        assert(JSON.stringify(v.revealedDiscards)===JSON.stringify(s.discard),"Discards not revealed at round end");
        assert(JSON.stringify(v.revealedSecrets)===JSON.stringify(s.secret),"Secrets not revealed at round end");
        assert(v.revealedUnused===s.removed,"Unused card not revealed at round end");
        assert(v.revealedDeal.initialHands.every(h=>h.length===6)&&v.revealedDeal.draws.every(h=>h.length===4),"Deal record size");
        const deal=[...v.revealedDeal.initialHands.flat(),...v.revealedDeal.draws.flat(),v.revealedUnused];
        assert(deal.length===21&&new Set(deal).size===21,"Deal record card conservation");
        assert(v.revealedDeal.initialHands[0]!==s.initialHands[0]&&v.revealedDeal.draws[0]!==s.draws[0],"Deal snapshot aliases state");
        assert(v.table.every(cards=>!cards.includes(v.revealedUnused)),"Unused card counted as a gift");
        assert(v.revealedDiscards.every((cards,i)=>cards!==s.discard[i]),"Discard reveal aliases hidden state");
      }else{
        assert(v.revealedDiscards===null&&v.revealedSecrets===null&&v.revealedUnused===null&&v.revealedDeal===null,"Premature hidden-card reveal");
      }
    }
  }
  assert(E.winnerOf([{favors:4,points:10},{favors:3,points:11}])===1,"Points take priority");
  assert(E.winnerOf([{favors:3,points:9},{favors:3,points:10}])===null,"No winner");
  let s=E.newGame(rng,0);
  const original=s.hands[0][0];
  try{E.play(s,0,2,[original,original]);throw Error("bad move accepted");}catch(e){assert(e.message==="Wrong number of distinct cards","Duplicate rejection");}
  invariant(s);
  let rounds=0,finished=0;
  for(let game=0;game<40;game++){
    s=E.newGame(rng,game%2);
    for(let step=0;step<160;step++){
      invariant(s);
      if(s.phase==="gameOver"){finished++;break;}
      if(s.phase==="roundEnd"){
        const old=s;
        s=E.nextRound(s,rng);
        assert(s.starter===1-old.starter&&s.round===old.round+1&&JSON.stringify(s.owners)===JSON.stringify(old.owners),"Next round");
        continue;
      }
      if(s.phase==="act"){
        const v=E.view(s,s.turn),moves=E.legalMoves(v);
        const m=game<8?B.move(v,rng):moves[Math.floor(rng()*moves.length)];
        E.play(s,s.turn,m.action,m.cards);
      }else{
        const p=1-s.pending.actor,v=E.view(s,p);
        E.choose(s,p,game<8?B.choose(v):Math.floor(rng()*s.pending.groups.length));
      }
      if(s.phase==="roundEnd"||s.phase==="gameOver"){
        rounds++;
        assert(s.deck.length===0&&s.hands.every(h=>h.length===0),"Round did not consume all cards");
        assert(s.table.flat().length===14&&s.secret.flat().length===2&&s.discard.flat().length===4,"Round allocations");
        assert(s.winner===E.winnerOf(E.score(s.owners)),"Winner mismatch");
      }
    }
  }
  assert(finished===40,"Game did not finish");
  return {games:finished,rounds,heuristicGames:8};
};
console.log("Passed",runTests(globalThis.Hanamikoji,globalThis.HanamikojiBot));
