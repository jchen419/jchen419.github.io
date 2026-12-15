"use strict";
// Exact small endgame from the user's sixth recorded match, v0.3.
// No policy assumptions about hidden cards beyond uniform allocation
// conditional on the current observation. Physical permutations give
// the correct multiplicity of same-suit cards.
require("./engine.js");
const E=globalThis.Hanamikoji;
const {run}=require("./replay-test.cjs");
const check=(x,m)=>{if(!x)throw Error(m);},clone=x=>JSON.parse(JSON.stringify(x));
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const label=id=>E.suits[E.suitOf(id)].label;
const moveKey=m=>m.action+":"+m.cards.map(label).sort().join(",");
let beforeChoice,beforeSecret;
run(E,(r,i,v)=>{
  if(r.game!==6||r.round!==1||v.player!==1)return;
  if(i===8)beforeChoice=v;
  if(i===9)beforeSecret=v;
});
function worlds(v){
  const known=new Set([...v.table.flat(),...v.hand,...v.secret,...v.discard,...(v.pending?v.pending.groups.flat():[])]);
  const unknown=Array.from({length:21},(_,i)=>i).filter(id=>!known.has(id)),out=[];
  check(unknown.length<=6,"Small endgame only");
  function visit(left,seq){
    if(!left.length){
      let i=0;
      const h=seq.slice(i,i+=v.handSizes[0]),sec=seq.slice(i,i+=v.secretSizes[0]),
        dis=seq.slice(i,i+=v.discardSizes[0]),deck=seq.slice(i,i+=v.deckSize),removed=seq[i++];
      check(i===seq.length,"All hidden cards assigned");
      out.push({round:v.round,starter:v.starter,turn:v.turn,owners:v.owners.slice(),
        hands:[h,v.hand.slice()],deck,removed,used:v.used.map(a=>a.slice()),
        table:v.table.map(a=>a.slice()),secret:[sec,v.secret.slice()],discard:[dis,v.discard.slice()],
        pending:clone(v.pending),phase:v.phase,winner:null,events:[],draws:[[],[]]});
      return;
    }
    for(let k=0;k<left.length;k++)visit(left.slice(0,k).concat(left.slice(k+1)),seq.concat(left[k]));
  }
  visit(unknown,[]);return out;
}
function finish(t,m){
  const s=clone(t);
  E.play(s,1,m.action,m.cards);
  // The human has only discard remaining; the bot has its other hidden action.
  check(E.legalMoves(E.view(s,0)).length===1,"Forced human discard");
  E.play(s,0,2,s.hands[0].slice());
  const a=s.used[1].includes(1)?2:1;
  check(E.legalMoves(E.view(s,1)).length===1,"Forced final bot action");
  E.play(s,1,a,s.hands[1].slice());return s;
}
function utility(s){
  if(s.winner!==null)return s.winner===1?1:-1;
  const [a,b]=E.score(s.owners);
  return .035*(b.points-a.points)+.055*(b.favors-a.favors);
}
const zero=()=>({win:0,continue:0,lose:0,value:0});
function tally(a,x){a[x===1?"win":x===-1?"lose":"continue"]++;a.value+=x;return a;}
const outcomes=a=>[a.win,a.continue,a.lose];
const secretWorlds=worlds(beforeSecret),table={};
for(const m of E.legalMoves(beforeSecret)){
  const a=zero();for(const w of secretWorlds)tally(a,utility(finish(w,m)));
  table[moveKey(m)]=a;
}
check(secretWorlds.length===120,"120 hidden physical deals");
check(eq(outcomes(table["1:2C"]),[0,120,0]),"Banking the 2C guarantees continuation");
check(eq(outcomes(table["1:5"]),[0,72,48]),"Banking the 5");
check(eq(outcomes(table["2:2C,5"]),[36,60,24]),"Risky discard");
const choiceWorlds=worlds(beforeChoice);
check(choiceWorlds.length===720,"720 hidden physical deals at Competition");
const root=[];
for(let i=0;i<2;i++){
  const oracle=zero(),policy=zero(),byDraw=new Map();
  for(const w of choiceWorlds){
    const t=clone(w);E.choose(t,1,i);
    // The future observation differs only by the drawn card's suit.
    const k=label(t.hands[1].at(-1));
    if(!byDraw.has(k))byDraw.set(k,new Map());
    const info=byDraw.get(k);
    let best=-Infinity;
    for(const m of E.legalMoves(E.view(t,1))){
      const v=utility(finish(t,m)),key=moveKey(m);
      if(!info.has(key))info.set(key,zero());
      tally(info.get(key),v);best=Math.max(best,v);
    }
    tally(oracle,best);
  }
  for(const info of byDraw.values()){
    const best=[...info.values()].sort((a,b)=>b.value-a.value)[0];
    for(const k of Object.keys(policy))policy[k]+=best[k];
  }
  root.push({oracle,policy});
}
check(eq(outcomes(root[0].oracle),[336,360,24]),"Independent perfect-information continuations");
check(eq(outcomes(root[0].policy),[336,312,72]),"Observation-consistent policy for taking Flowers");
check(eq(outcomes(root[1].oracle),[0,684,36]),"Perfect-information alternative");
check(eq(outcomes(root[1].policy),[0,648,72]),"Observation-consistent alternative");
console.log("Passed defensive Secret and strategy-fusion regression.",{table,root});
