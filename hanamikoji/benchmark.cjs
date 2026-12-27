"use strict";
// node benchmark.cjs [paired deals=200] [seed=20261214] [baseline=0.3] [candidate=0.5]
require("./engine.js");
require("./bot-v0.1.js");
require("./bot-v0.2.js");
require("./bot-v0.3.js");
require("./bot-v0.4.js");
require("./bot-v0.5.js");
const E=globalThis.Hanamikoji;
const odd={name:"Lowest-number chooser / random actions",
  move(v,rng){const ms=E.legalMoves(v);return ms[Math.floor(rng()*ms.length)];},
  choose(v,rng){const vals=v.pending.groups.map(g=>g.reduce((a,id)=>a+E.suits[E.suitOf(id)].value,0));
    const min=Math.min(...vals),idx=vals.map((x,i)=>x===min?i:-1).filter(i=>i>=0);return idx[Math.floor(rng()*idx.length)];}};
const versions={"0.1":globalThis.HanamikojiBotV01,"0.2":globalThis.HanamikojiBotV02,"0.3":globalThis.HanamikojiBotV03,"0.4":globalThis.HanamikojiBotV04,"0.5":globalThis.HanamikojiBotV05,odd};
const baseline=versions[process.argv[4]||"0.3"],candidate=versions[process.argv[5]||"0.5"];
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function mix(seed,n){
  let x=(seed^Math.imul(n+1,0x9e3779b9))>>>0;
  x=Math.imul(x^(x>>>16),0x21f0aaad);x=Math.imul(x^(x>>>15),0x735a2d97);
  return (x^(x>>>15))>>>0;
}
function play(E,bots,seed,stats){
  const starter=mix(seed,0)%2,random=[rng(mix(seed,101)),rng(mix(seed,102))];
  let s=E.newGame(rng(mix(seed,1)),starter);
  while(s.round<=30){
    if(s.phase==="gameOver")return {winner:s.winner,rounds:s.round};
    if(s.phase==="roundEnd"){s=E.nextRound(s,rng(mix(seed,s.round+1)));continue;}
    if(s.phase==="act"){
      const p=s.turn,v=E.view(s,p),m=bots[p].move(v,random[p]);
      if(stats&&s.used[p].length===0)stats[p][m.action-1]++;
      E.play(s,p,m.action,m.cards);
    }else{
      const p=1-s.pending.actor;E.choose(s,p,bots[p].choose(E.view(s,p),random[p]));
    }
  }
  return {winner:null,rounds:30};
}
function benchmark(E,baseline,candidate,pairs,seed){
  const stats={pairs,games:2*pairs,seed,wins:0,losses:0,draws:0,rounds:0,
    candidateStarts:0,candidateStartWins:0,baselineStarts:0,baselineStartWins:0,
    pairWins:[0,0,0],baselineOpenings:[0,0,0,0],candidateOpenings:[0,0,0,0]};
  for(let i=0;i<pairs;i++){
    const deal=mix(seed,i),starter=mix(deal,0)%2;let won=0;
    for(let p=0;p<2;p++){
      const bots=p===0?[candidate,baseline]:[baseline,candidate],
        openings=p===0?[stats.candidateOpenings,stats.baselineOpenings]:[stats.baselineOpenings,stats.candidateOpenings];
      const r=play(E,bots,deal,openings);
      stats.rounds+=r.rounds;
      if(starter===p){stats.candidateStarts++;if(r.winner===p)stats.candidateStartWins++;}
      else{stats.baselineStarts++;if(r.winner===p)stats.baselineStartWins++;}
      if(r.winner===null)stats.draws++;
      else if(r.winner===p){stats.wins++;won++;}
      else stats.losses++;
    }
    stats.pairWins[won]++;
  }
  stats.winRate=(stats.wins+.5*stats.draws)/stats.games;return stats;
}
if(require.main===module){
  const pairs=Number(process.argv[2]||200),seed=Number(process.argv[3]||20261214);
  if(!Number.isInteger(pairs)||pairs<1||!Number.isInteger(seed))throw Error("Use positive integer pairs and integer seed");
  if(!baseline||!candidate)throw Error("Bot versions: 0.1, 0.2, 0.3, 0.4, 0.5, odd");
  console.log(JSON.stringify({baseline:baseline.name,candidate:candidate.name,...benchmark(E,baseline,candidate,pairs,seed)},null,2));
}
module.exports={rng,mix,play,benchmark};
