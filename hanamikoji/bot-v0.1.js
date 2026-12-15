"use strict";
// Replace this module to experiment with stronger policies.
globalThis.HanamikojiBot = (function makeBot(E){
  "use strict";
  // Baseline only: approximate each suit's eventual majority from known cards.
  // All inputs are a player observation, never the complete hidden game state.
  const {suits,counts,suitOf,legalMoves}=E;
  function evaluator(v){
    const me=v.player,opp=1-me;
    const own=counts(v.table[me].concat(v.secret)), enemy=counts(v.table[opp]);
    const known=counts(v.table.flat().concat(v.hand,v.secret,v.discard,v.pending?v.pending.groups.flat():[]));
    const unknown=suits.map((s,i)=>s.value-known[i]);
    const held=counts(v.hand);
    return function evaluate(myCards,theirCards,spent){
      const mine=counts(myCards),theirs=counts(theirCards),used=counts(spent);
      let result=0;
      for(let i=0;i<7;i++){
        const margin=own[i]-enemy[i]+mine[i]-theirs[i];
        let dist=new Map([[margin,1]]);
        function add(plus,minus){
          const next=new Map();
          for(const [m,p] of dist){
            for(const [d,w] of [[1,plus],[-1,minus],[0,1-plus-minus]]){
              next.set(m+d,(next.get(m+d)||0)+p*w);
            }
          }
          dist=next;
        }
        for(let j=0;j<unknown[i];j++)add(.31,.31);
        for(let j=0;j<held[i]-used[i];j++)add(.49,.19);
        let expected=0;
        for(const [m,p] of dist){
          expected+=p*(m>0?1:m<0?-1:v.owners[i]===me?1:v.owners[i]===opp?-1:0);
        }
        result+=expected*(suits[i].value+2.2);
      }
      return result;
    };
  }
  function move(v,rng=Math.random){
    const evaluate=evaluator(v);
    let best=null,bestValue=-Infinity;
    for(const m of legalMoves(v)){
      const {action,cards}=m;
      let value;
      if(action===1)value=evaluate(cards,[],cards);
      else if(action===2)value=evaluate([],[],cards);
      else{
        const groups=action===3?cards.map(x=>[x]):[cards.slice(0,2),cards.slice(2)];
        const outcomes=groups.map((g,i)=>evaluate(groups.filter((_,j)=>j!==i).flat(),g,cards));
        value=.82*Math.min(...outcomes)+.18*outcomes.reduce((a,b)=>a+b,0)/outcomes.length;
      }
      // Slight preference for preserving information-sensitive offers until later.
      if(v.used[v.player].length<2&&action<3)value+=.10;
      value+=rng()*.00001;
      if(value>bestValue){bestValue=value;best=m;}
    }
    if(!best)throw Error("No legal bot move");
    return best;
  }
  function choose(v){
    if(v.phase!=="choose"||v.pending.actor===v.player)throw Error("No offer to choose");
    const evaluate=evaluator(v),groups=v.pending.groups;
    let best=0,value=-Infinity;
    groups.forEach((g,i)=>{
      const x=evaluate(g,groups.filter((_,j)=>j!==i).flat(),[]);
      if(x>value){best=i;value=x;}
    });
    return best;
  }
  return Object.freeze({move,choose,name:"Heuristic v0.1"});
})(globalThis.Hanamikoji);

globalThis.HanamikojiBotV01=globalThis.HanamikojiBot;
