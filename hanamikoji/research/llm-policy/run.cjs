"use strict";
// node run.cjs [first pair=0] [pair count=50]
// All parameters were fixed before the scored run. No in-run training.
if(typeof require==="function"&&typeof process!=="undefined"){
 for(const path of ["engine","bot-v0.2","bot-v0.5","replay","match-save","turn-codec","match-io","online-game"])require("../../"+path+".js");
 require("./policy.cjs");
}
function runPairs(first,count){
 const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,IO=globalThis.HanamikojiIO,O=globalThis.HanamikojiOnline;
 const P=globalThis.HanamikojiLLMPolicy,B=globalThis.HanamikojiBotV05;
 const rootSeed=1862026459;
 const mix=(seed,n)=>{let x=(seed^Math.imul(n+1,0x9e3779b9))>>>0;x=Math.imul(x^(x>>>16),0x21f0aaad);x=Math.imul(x^(x>>>15),0x735a2d97);return (x^(x>>>15))>>>0;};
 const games=[];
 for(let pair=first;pair<first+count;pair++){
  const seed=mix(rootSeed,pair),starter=mix(seed,0)%2;
  for(let seat=0;seat<2;seat++){
   const actors=seat===0?[P,B]:[B,P],rng=[S.rng(mix(seed,101)),S.rng(mix(seed,102))];
   let s=E.newGame(S.rng(mix(seed,1)),starter),archive=[],rounds=[],openings=[0,0,0,0],botOpenings=[0,0,0,0],decisions=[0,0],decisionSeed=mix(seed,777);
   while(true){
    if(s.phase==="roundEnd"||s.phase==="gameOver"){
     const score=E.score(s.owners);
     rounds.push({p:score[seat].points,b:score[1-seat].points,pf:score[seat].favors,bf:score[1-seat].favors});
     if(s.phase==="gameOver"||s.round>=30)break;
     archive.push(E.view(s,0));s=E.nextRound(s,S.rng(mix(seed,s.round+1)));continue;
    }
    const p=s.phase==="act"?s.turn:1-s.pending.actor,view=E.view(s,p),bot=actors[p];
    if(s.phase==="act"){
     const m=bot.move(view,rng[p]);if(!s.used[p].length)(p===seat?openings:botOpenings)[m.action-1]++;
     E.play(s,p,m.action,m.cards);
    }else E.choose(s,p,bot.choose(view,rng[p]));
    decisions[p===seat?0:1]++;
   }
   // Preserve the LLM side's perspective, regardless of physical seat.
   let r={state:s,archive};if(seat===1)r=O.fromCanonical({room:"00000000000000000000000000000000",seat:1,mode:"links"},JSON.parse(S.encode("human",s,archive,null,[],0)).rounds);
   const code=IO.exportGame("0.5",r.state,r.archive,[],decisionSeed);
   const imported=IO.restore(code);if(imported.state.winner!==r.state.winner||imported.state.round!==s.round||JSON.stringify(imported.state.events)!==JSON.stringify(r.state.events))throw Error("Code verification failed");
   const outcome=s.winner===null?"draw":s.winner===seat?"win":"loss";
   games.push({game:2*pair+seat+1,pair:pair+1,seat,starts:starter===seat,result:outcome,rounds,openings,botOpenings,decisions,code});
  }
 }
 return games;
}
if(typeof process!=="undefined"&&typeof require==="function"&&require.main===module){
 const first=Number(process.argv[2]||0),count=Number(process.argv[3]||50);
 console.log(JSON.stringify(runPairs(first,count),null,2));
}
