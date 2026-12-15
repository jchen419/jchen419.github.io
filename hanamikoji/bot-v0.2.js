"use strict";
// Action-aware heuristic. Only receives E.view(state, player).
globalThis.HanamikojiBot = (function makeBot(E){
  "use strict";
  const {suits,counts,legalMoves}=E, values=suits.map(s=>s.value);
  // Slots are relative to the player originating an action: keep, give, remove.
  const slots=[null,[1,0,0],[0,0,2],[2,1,0],[2,2,0]];
  const C=Array.from({length:22},(_,n)=>{
    const row=Array(n+1).fill(1);
    for(let k=1;k<n;k++)row[k]=row[k-1]*(n-k+1)/k;
    return row;
  });
  const comb=(n,k)=>k>=0&&k<=n?C[n][k]:0;
  const total=a=>a[0]+a[1]+a[2];
  function remaining(used){
    const s=[0,0,0];
    for(let k=1;k<=4;k++)if(!used.includes(k))for(let j=0;j<3;j++)s[j]+=slots[k][j];
    return s;
  }
  const allocationCache=new Map();
  function allocation(s,n){
    const key=s.join(",")+":"+n;
    if(allocationCache.has(key))return allocationCache.get(key);
    const out=[],N=total(s),den=comb(N,n);
    if(!den)throw Error("Impossible allocation");
    const p=Array(2*n+1).fill(0);
    for(let a=0;a<=Math.min(s[0],n);a++)for(let b=0;b<=Math.min(s[1],n-a);b++){
      const d=n-a-b;
      if(d<=s[2])p[n+a-b]+=comb(s[0],a)*comb(s[1],b)*comb(s[2],d)/den;
    }
    for(let j=0;j<p.length;j++)if(p[j])out.push([j-n,p[j]]);
    allocationCache.set(key,out);return out;
  }
  function utility(mp,ep,mf,ef){
    if(mp>=11)return 1;
    if(ep>=11)return -1;
    if(mf>=4)return 1;
    if(ef>=4)return -1;
    return .035*(mp-ep)+.055*(mf-ef);
  }
  // Payoff for every final ownership vector: 0=neutral, 1=me, 2=opponent.
  // There is no reward for surplus majority cards.
  const payoff=new Float64Array(2187);
  for(let j=0;j<payoff.length;j++){
    let code=j,mp=0,ep=0,mf=0,ef=0;
    for(let i=0;i<7;i++){
      const o=code%3;code=Math.floor(code/3);
      if(o===1){mp+=values[i];mf++;}
      if(o===2){ep+=values[i];ef++;}
    }
    payoff[j]=utility(mp,ep,mf,ef);
  }
  const pow3=[1,3,9,27,81,243,729];
  function expectation(p){
    function visit(i,j,w){
      if(i===7)return w*payoff[j];
      let x=0;
      for(let o=0;o<3;o++)if(p[i][o]>1e-15)x+=visit(i+1,j+o*pow3[i],w*p[i][o]);
      return x;
    }
    return visit(0,0,1);
  }
  function evaluator(v){
    const me=v.player,opp=1-me,own=counts(v.table[me].concat(v.secret)),enemy=counts(v.table[opp]);
    const known=counts(v.table.flat().concat(v.hand,v.secret,v.discard,v.pending?v.pending.groups.flat():[]));
    const unknown=values.map((n,i)=>n-known[i]), U=unknown.reduce((a,b)=>a+b,0),held=counts(v.hand);
    const tie=v.owners.map(o=>o===me?1:o===opp?2:0);
    const oppRemain=remaining(v.used[opp]);
    const other=[oppRemain[1],oppRemain[0]+Number(v.used[opp].includes(1)),
      oppRemain[2]+2*Number(v.used[opp].includes(2))+1];
    const contexts=new Map();
    function context(action){
      if(contexts.has(action))return contexts.get(action);
      const ownSlots=remaining(action?v.used[me].concat(action):v.used[me]);
      const N=total(ownSlots),draws=N-(v.hand.length-action);
      if(draws<0||draws+total(other)!==U)throw Error("Card conservation in evaluator");
      const ctx={ownSlots,N,draws,cache:Array.from({length:7},()=>new Map())};
      contexts.set(action,ctx);return ctx;
    }
    function probabilities(ctx,i,h,margin){
      const key=h+":"+margin,cache=ctx.cache[i];
      if(cache.has(key))return cache.get(key);
      const p=[0,0,0],u=unknown[i],den=comb(U,u);
      for(let k=0;k<=Math.min(u,ctx.draws);k++){
        const w=comb(ctx.draws,k)*comb(U-ctx.draws,u-k)/den;
        if(!w)continue;
        for(const [a,pa] of allocation(ctx.ownSlots,h+k))for(const [b,pb] of allocation(other,u-k)){
          const m=margin+a+b;p[m>0?1:m<0?2:tie[i]]+=w*pa*pb;
        }
      }
      cache.set(key,p);return p;
    }
    // Once our actions are exhausted, integrate jointly over unknown slots.
    function exactUnknown(margins){
      function visit(i,a,b,d,code,w){
        if(i===7)return w*payoff[code];
        const u=unknown[i],den=comb(a+b+d,u);let val=0;
        for(let x=0;x<=Math.min(a,u);x++)for(let y=0;y<=Math.min(b,u-x);y++){
          const z=u-x-y;if(z>d)continue;
          const m=margins[i]+x-y,o=m>0?1:m<0?2:tie[i];
          val+=visit(i+1,a-x,b-y,d-z,code+o*pow3[i],w*comb(a,x)*comb(b,y)*comb(d,z)/den);
        }
        return val;
      }
      return visit(0,...other,0,1);
    }
    return function evaluate(myCards,theirCards,spent,action=0){
      const ctx=context(action),mine=counts(myCards),theirs=counts(theirCards),used=counts(spent);
      const margins=own.map((x,i)=>x-enemy[i]+mine[i]-theirs[i]);
      if(ctx.N===0)return exactUnknown(margins);
      return expectation(margins.map((m,i)=>probabilities(ctx,i,held[i]-used[i],m)));
    };
  }
  function move(v,rng=Math.random){
    const evaluate=evaluator(v);
    let best=null,bestValue=-Infinity;
    for(const m of legalMoves(v)){
      const {action,cards}=m;let value;
      if(action===1)value=evaluate(cards,[],cards,action);
      else if(action===2)value=evaluate([],[],cards,action);
      else{
        const groups=action===3?cards.map(x=>[x]):[cards.slice(0,2),cards.slice(2)];
        const outcomes=groups.map((g,i)=>evaluate(groups.filter((_,j)=>j!==i).flat(),g,cards,action));
        value=.80*Math.min(...outcomes)+.20*outcomes.reduce((a,b)=>a+b,0)/outcomes.length;
      }
      value+=rng()*1e-9;
      if(value>bestValue){bestValue=value;best=m;}
    }
    if(!best)throw Error("No legal bot move");return best;
  }
  function choose(v,rng=Math.random){
    if(v.phase!=="choose"||v.pending.actor===v.player)throw Error("No offer to choose");
    const evaluate=evaluator(v),groups=v.pending.groups;let best=0,value=-Infinity;
    groups.forEach((g,i)=>{
      const x=evaluate(g,groups.filter((_,j)=>j!==i).flat(),[])+rng()*1e-9;
      if(x>value){best=i;value=x;}
    });
    return best;
  }
  return Object.freeze({move,choose,evaluator,name:"Action-aware v0.2"});
})(globalThis.Hanamikoji);

globalThis.HanamikojiBotV02=globalThis.HanamikojiBot;
