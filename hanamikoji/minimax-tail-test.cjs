"use strict";
// Independently enumerate small exact-deal trees; mimic the old solver's
// outcome-only first-optimal line, then verify the decoder's refined suffix.
require("./engine.js");
require("./replay.js");
require("./match-save.js");
const A=require("./game-analysis.js"),M=require("./minimax.js"),E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave;
const check=(ok,m)=>{if(!ok)throw Error(m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=s=>JSON.parse(JSON.stringify(s));
const ended=s=>s.phase==="roundEnd"||s.phase==="gameOver",actor=s=>s.phase==="choose"?1-s.pending.actor:s.turn;
const pack=ids=>ids.reduce((z,id)=>z+(1<<(3*E.suitOf(id))),0);
const margin=s=>0x5555555+s.table[0].concat(s.secret[0]).reduce((a,id)=>a+(1<<(4*E.suitOf(id))),0)-s.table[1].concat(s.secret[1]).reduce((a,id)=>a+(1<<(4*E.suitOf(id))),0);
const value=s=>s.winner===null?0:s.winner===0?1:-1;
// This scalar is an independent representation of the lexicographic tuple:
// one outcome step dominates even the largest possible point/favor swing.
function leaves(s){return ended(s)?1:legal(s).reduce((n,m)=>n+leaves(step(s,m)),0);}
function utility(s){const [a,b]=E.score(s.owners);return 1024*value(s)+16*(a.points-b.points)+a.favors-b.favors;}
function legal(s){return A.legal(E.view(s,actor(s)));}
function step(s,m){const t=copy(s),p=actor(s);if(typeof m==="number")E.choose(t,p,m);else E.play(t,p,m.action,m.cards);return t;}
function best(s,score){
  if(ended(s))return {value:score(s),line:[],state:s};
  const sign=actor(s)===0?1:-1;let b=null;
  for(const m of legal(s)){
    const z=best(step(s,m),score);
    if(!b||sign*z.value>sign*b.value)b={value:z.value,line:[m,...z.line],state:z.state};
  }
  return b;
}
function encode(s,m){
  if(typeof m==="number")return [actor(s),0,pack(s.pending.groups[m]),0,0,0];
  return [actor(s),m.action,pack(m.cards),m.action===4?pack(m.cards.slice(0,2)):0,m.action===4?pack(m.cards.slice(2)):0,0];
}
function follow(s,line){for(const l of line){const v=E.view(s,actor(s)),m=legal(s).find(m=>eq(A.moveDisplay(v,m),l.display));check(m!==undefined,"Illegal decoded move");s=step(s,m);}return s;}
let checked=0,changed=0,lossImproved=0,two=0,one=0,seats=[0,0],priorityCases=0,favorCases=0,maxTailLeaves=0,positions=0,sample=null;
const rng=S.rng(827192);
for(let game=0;game<180;game++){
  let s=E.newGame(rng,game%2);
  // Include carried favors without needing to play a complete previous round.
  if(game%3===0){do{s.owners=Array.from({length:7},()=>[null,0,1][Math.floor(rng()*3)]);}while(E.winnerOf(E.score(s.owners))!==null);}
  while(!ended(s)){
    const left=12-s.events.length;
    if(left<=4){
      const v=E.view(s,actor(s)),moves=legal(s),raw=[],originals=[];
      for(const m of moves){
        const z=best(step(s,m),value),movesInLine=[m,...z.line];
        let t=copy(s),record=[],states=[t],displays=[];
        for(const a of movesInLine){
          const d=A.moveDisplay(E.view(t,actor(t)),a);displays.push(d);record.push(...encode(t,a));t=step(t,a);states.push(t);
        }
        raw.push([value(t),movesInLine.length,margin(t),...record]);
        originals.push({key:A.key(v,m),states,displays});
      }
      const originalState=JSON.stringify(s);
      const position=M.fromState(s),encoded={status:"checked",rows:raw,nodes:123};
      // The hypothetical solver reconstructs the exact remaining draw
      // order, without consulting the recorded match or a fake played move.
      const future=position.draws.flatMap((d,p)=>d.slice(s.draws[p].length).map((suit,i)=>({suit,turn:2*(s.draws[p].length+i)+(p===s.starter?0:1)}))).sort((a,b)=>a.turn-b.turn).map(x=>x.suit);
      check(eq(future,s.deck.slice().reverse().map(E.suitOf))&&eq(position.draws.map(d=>d.length),[4,4]),"Position input preserves exact hypothetical draws");
      const result=M.decode(position,encoded,originals[0].key),unplayed=M.decode(position,encoded,null);
      check(eq(unplayed.candidates,result.candidates)&&unplayed.best===result.best&&!Object.hasOwn(unplayed,"played")&&!Object.hasOwn(unplayed,"playedKey"),"Unplayed position has exact candidates without fabricated played-move evaluation");
      positions++;
      if(!sample&&moves.length>1)sample={state:copy(s),raw:encoded};
      check(result.nodes===123&&result.candidates.length===moves.length,"Candidate count and node budget unchanged");
      for(const c of result.candidates){
        const i=originals.findIndex(o=>o.key===c.key),o=originals[i],row=raw[i],n=row[1],start=Math.max(1,n-2),tail=o.states[start];
        check(c.value===row[0]*(actor(s)===0?1:-1)&&c.line.length===n,"Root outcome and length unchanged");
        check(eq(c.line.slice(0,start).map(l=>l.display),o.displays.slice(0,start)),"Fixed candidate and earlier prefix retained");
        const final=follow(copy(s),c.line);
        check(ended(final)&&eq(E.score(final.owners),c.scores)&&eq(final.owners,c.owners)&&final.winner===c.winner,"Refined line reaches displayed result");
        if(start<n){
          const opt=best(tail,utility);maxTailLeaves=Math.max(maxTailLeaves,leaves(tail));
          check(utility(final)===opt.value,"Last two decisions attain exact differential minimax");
          let q=copy(tail);
          for(const l of c.line.slice(start)){
            const p=actor(q),opts=legal(q),bestMove=opts.find(m=>eq(A.moveDisplay(E.view(q,p),m),l.display));
            const after=step(q,bestMove),rank=best(after,utility).value;
            check(rank===best(q,utility).value,"Each individual suffix choice is optimal for its actor");
            for(const alt of opts){
              const z=best(step(q,alt),utility),a=z.state,b=best(q,utility).state;
              const pa=E.score(a.owners),pb=E.score(b.owners);
              if(value(a)!==value(b)&&(pa[p].points-pa[1-p].points)>(pb[p].points-pb[1-p].points))priorityCases++;
              if(value(a)===value(b)&&(pa[0].points-pa[1].points)===(pb[0].points-pb[1].points)&&((pa[0].favors-pa[1].favors)!==(pb[0].favors-pb[1].favors)))favorCases++;
            }
            q=after;
          }
          seats[actor(tail)]++;if(n-start===2)two++;else one++;
          if(!eq(c.line.map(l=>l.display),o.displays)){
            changed++;
            const old=o.states.at(-1),p=actor(tail);
            if(value(final)===(p===0?-1:1)&&(utility(final)-utility(old))*(p===0?1:-1)>0)lossImproved++;
          }
        }
        checked++;
      }
      check(JSON.stringify(s)===originalState,"Original match not modified");
    }
    const opts=legal(s);s=step(s,opts[Math.floor(rng()*opts.length)]);
  }
}
check(checked>0&&changed>0&&lossImproved>0&&one>0&&two>0&&seats.every(Boolean)&&priorityCases>0&&favorCases>0,"Coverage of improved losses, both actors, both suffix depths and outcome/favor tie breaks");
check(maxTailLeaves<=6,"At most six terminal outcomes for any two-decision suffix");
console.log("Passed minimax variation tail regression",{checked,changed,lossImproved,two,one,seats,priorityCases,favorCases,maxTailLeaves});
module.exports=(async()=>{
  check(sample&&positions>0,"Unplayed positions covered");
  let observed=0,solved=0;
  const result=await A.analyzePosition(sample.state,{judges:[{name:"Position test judge",analyze(v){
    observed++;
    check(v.player===actor(sample.state)&&v.revealedSecrets===null&&v.revealedDiscards===null&&v.revealedDeal===null&&v.revealedUnused===null,"Position judge receives only its acting-seat observation");
    const ms=A.legal(v),rank=ms.map((m,i)=>({m,score:1-i/ms.length}));
    return {move:ms[0],mode:"greedy",scoreKind:"neural-value",rank};
  }}],minimax:async(pos,key)=>{solved++;check(key===null&&eq(M.input(pos),M.input(M.fromState(sample.state))),"Analyze position supplies the exact deal with no played key");return M.decode(pos,sample.raw,key);}});
  check(observed===1&&solved===1&&result.minimax.status==="checked"&&result.judges[0].rank.length===result.legalChoices&&!Object.hasOwn(result.judges[0],"agrees")&&!Object.hasOwn(result.judges[0],"playedRank"),"Position analysis evaluates all candidates without recording a played move");
  console.log("Passed "+positions+" unplayed-position minimax checks and observation-only position analysis.");
})().catch(e=>{console.error(e);throw e;});
