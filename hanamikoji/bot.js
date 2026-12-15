"use strict";
// Hybrid determinization search. Never receives the actual hidden state.
// Hypothetical full-information minimax is an approximation, not an
// information-set equilibrium: future policies may depend on the sampled deal.
globalThis.HanamikojiBot=(function(E,H){
  const {suits,suitOf,counts,legalMoves}=E;
  const values=suits.map(s=>s.value),ids=Array.from({length:21},(_,i)=>i);
  const slots=[null,[1,0,0],[0,0,2],[2,1,0],[2,2,0]];
  const sum=a=>a.reduce((s,x)=>s+x,0);
  function remain(used){
    const s=[0,0,0];for(let k=1;k<=4;k++)if(!used.includes(k))for(let j=0;j<3;j++)s[j]+=slots[k][j];return s;
  }
  function groups(m){return m.action===3?m.cards.map(x=>[x]):[m.cards.slice(0,2),m.cards.slice(2)];}
  function choices(s){return s.pending.groups.map((_,i)=>i);}
  const actor=s=>s.phase==="act"?s.turn:1-s.pending.actor;
  function moves(s){const p=actor(s);return s.phase==="act"?legalMoves({phase:"act",player:p,turn:p,hand:s.hands[p],used:s.used}):choices(s);}
  function clone(s){
    return {...s,hands:s.hands.map(h=>h.slice()),deck:s.deck.slice(),used:s.used.map(a=>a.slice()),
      table:s.table.map(a=>a.slice()),secret:s.secret.map(a=>a.slice()),discard:s.discard.map(a=>a.slice()),
      events:[],draws:[[],[]]};
  }
  function advance(s,m){
    const t=clone(s),p=actor(s);
    if(t.phase==="act")E.play(t,p,m.action,m.cards);else E.choose(t,p,m);
    return t;
  }
  const ended=s=>s.phase==="roundEnd"||s.phase==="gameOver";
  function terminal(s,me){
    if(s.winner!==null)return s.winner===me?1:-1;
    const a=E.score(s.owners),b=a[me],c=a[1-me];
    return .035*(b.points-c.points)+.055*(b.favors-c.favors);
  }
  function knownUnknown(v){
    const known=new Set([...v.table.flat(),...v.hand,...v.secret,...v.discard,...(v.pending?v.pending.groups.flat():[])]);
    return ids.filter(id=>!known.has(id));
  }
  function stateFrom(v,perm){
    const me=v.player,opp=1-me;let i=0;
    const h=perm.slice(i,i+=v.handSizes[opp]),sec=perm.slice(i,i+=v.secretSizes[opp]),
      dis=perm.slice(i,i+=v.discardSizes[opp]),deck=perm.slice(i,i+=v.deckSize),removed=perm[i++];
    if(i!==perm.length)throw Error("Search deal does not conserve cards");
    const hands=[],secret=[],discard=[];
    hands[me]=v.hand.slice();hands[opp]=h;
    secret[me]=v.secret.slice();secret[opp]=sec;
    discard[me]=v.discard.slice();discard[opp]=dis;
    return {round:v.round,starter:v.starter,turn:v.turn,owners:v.owners.slice(),hands,deck,removed,used:v.used.map(a=>a.slice()),
      table:v.table.map(a=>a.slice()),secret,discard,pending:v.pending?{...v.pending,groups:v.pending.groups.map(a=>a.slice())}:null,
      phase:v.phase,winner:null,events:[],draws:[[],[]]};
  }
  // Distinct suit-level permutations; hand and discard slots are unordered.
  // Their multiplicities are included so deals remain uniformly weighted
  // over physical-card assignments. Deck order and the unused card matter.
  const fact=[1];for(let k=1;k<=21;k++)fact[k]=fact[k-1]*k;
  function worlds(v,rng,cap,sampleCount,enumerate){
    const unknown=knownUnknown(v),opp=1-v.player,nh=v.handSizes[opp],ns=v.secretSizes[opp],nd=v.discardSizes[opp];
    const disStart=nh+ns,disEnd=disStart+nd;
    const mult=a=>fact[a.length]/counts(a).reduce((z,n)=>z*fact[n],1);
    let exact=[],overflow=false;
    function walk(left,path){
      if(overflow)return;
      if(!left.length){
        exact.push({s:stateFrom(v,path),w:mult(path.slice(0,nh))*mult(path.slice(disStart,disEnd))});
        if(exact.length>cap)overflow=true;
        return;
      }
      const j=path.length,ordered=(j>0&&j<nh)||(j>disStart&&j<disEnd);
      const seen=new Set();
      for(let k=0;k<left.length;k++){
        const c=left[k],type=suitOf(c);
        if(seen.has(type)||ordered&&type<suitOf(path[j-1]))continue;
        seen.add(type);walk(left.slice(0,k).concat(left.slice(k+1)),path.concat(c));
        if(overflow)return;
      }
    }
    if(enumerate)walk(unknown,[]);
    if(enumerate&&!overflow){const z=sum(exact.map(w=>w.w));exact.forEach(w=>w.w/=z);return {worlds:exact,exact:true,unknown:unknown.length};}
    exact=[];
    for(let j=0;j<sampleCount;j++){
      const a=unknown.slice();for(let i=a.length-1;i>0;i--){const k=Math.floor(rng()*(i+1));[a[i],a[k]]=[a[k],a[i]];}
      exact.push({s:stateFrom(v,a),w:1/sampleCount});
    }
    return {worlds:exact,exact:false,unknown:unknown.length};
  }
  // Fast rollout policy: in each hypothetical world compute future
  // origin-card distributions constrained by the two players' remaining slots.
  // It is deliberately cheaper than the public v0.2 evaluator.
  const C=Array.from({length:22},(_,n)=>{const a=Array(n+1).fill(1);for(let k=1;k<n;k++)a[k]=a[k-1]*(n-k+1)/k;return a;});
  const choose=(n,k)=>k>=0&&k<=n?C[n][k]:0,cache=new Map();
  function dist(s,n){
    const key=s.join(",")+":"+n;
    if(cache.has(key))return cache.get(key);
    const d=choose(sum(s),n),a=[];
    for(let x=0;x<=Math.min(n,s[0]);x++)for(let y=0;y<=Math.min(n-x,s[1]);y++){
      const z=n-x-y;if(z>s[2])continue;
      a.push([x-y,choose(s[0],x)*choose(s[1],y)*choose(s[2],z)/d]);
    }
    cache.set(key,a);return a;
  }
  function quickRank(s,opts){
    const p=actor(s),opp=1-p;
    const future=s.hands.map(h=>h.slice());
    let draw=1-s.turn;
    for(let j=s.deck.length-1;j>=0;j--){future[draw].push(s.deck[j]);draw=1-draw;}
    const own=counts(future[p]),enemy=counts(future[opp]),base=counts(s.table[p].concat(s.secret[p])),other=counts(s.table[opp].concat(s.secret[opp]));
    const es=remain(s.used[opp]),tie=s.owners.map(o=>o===p?1:o===opp?-1:0),ctx=new Map();
    function value(given,taken,spent,action){
      const a=counts(given),b=counts(taken),used=counts(spent);
      if(!ctx.has(action))ctx.set(action,{slots:remain(action?s.used[p].concat(action):s.used[p]),suit:Array.from({length:7},()=>new Map())});
      const c=ctx.get(action);let val=0;
      for(let i=0;i<7;i++){
        const m=base[i]-other[i]+a[i]-b[i],n=own[i]-used[i],key=n+":"+m;
        let x=c.suit[i].get(key);
        if(x===undefined){
          x=0;
          for(const [u,pu] of dist(c.slots,n))for(const [v,pv] of dist(es,enemy[i])){
            const delta=m+u-v;x+=pu*pv*(delta>0?1:delta<0?-1:tie[i]);
          }
          c.suit[i].set(key,x);
        }
        val+=x*(values[i]+2);
      }
      return val;
    }
    return opts.map(m=>{
      let x;
      if(s.phase==="choose"){
        const gs=s.pending.groups;x=value(gs[m],gs.filter((_,i)=>i!==m).flat(),[],0);
      }else if(m.action===1)x=value(m.cards,[],m.cards,1);
      else if(m.action===2)x=value([],[],m.cards,2);
      else {
        const gs=groups(m),a=gs.map((g,i)=>value(gs.filter((_,j)=>i!==j).flat(),g,m.cards,m.action));
        x=.8*Math.min(...a)+.2*sum(a)/a.length;
      }
      return {m,x};
    }).sort((a,b)=>b.x-a.x);
  }
  function rollout(s,me,budget){
    while(!ended(s)){
      budget.nodes++;
      const opts=moves(s),m=opts.length===1?opts[0]:quickRank(s,opts)[0].m;
      s=advance(s,m);
    }
    return terminal(s,me);
  }
  // All branches are legal engine actions, not independent allocations.
  function solve(s,me,alpha,beta,budget){
    if(++budget.nodes>budget.limit)throw budget;
    if(ended(s))return terminal(s,me);
    const p=actor(s),max=p===me,opts=moves(s);
    // Move ordering by the cheap policy is only a speed optimization.
    const order=opts.length>=9?quickRank(s,opts).map(x=>x.m):opts;
    let best=max?-Infinity:Infinity;
    for(const m of order){
      const x=solve(advance(s,m),me,alpha,beta,budget);
      if(max){best=Math.max(best,x);alpha=Math.max(alpha,best);}
      else {best=Math.min(best,x);beta=Math.min(beta,best);}
      if(alpha>=beta||best===(max?1:-1))break;
    }
    return best;
  }
  function ranked(v){
    const ev=H.evaluator(v);
    if(v.phase==="choose"){
      const gs=v.pending.groups;
      return gs.map((g,i)=>({m:i,x:ev(g,gs.filter((_,j)=>i!==j).flat(),[])})).sort((a,b)=>b.x-a.x);
    }
    return legalMoves(v).map(m=>{
      let x;
      if(m.action===1)x=ev(m.cards,[],m.cards,1);
      else if(m.action===2)x=ev([],[],m.cards,2);
      else {
        const gs=groups(m),a=gs.map((g,i)=>ev(gs.filter((_,j)=>i!==j).flat(),g,m.cards,m.action));
        x=.80*Math.min(...a)+.20*sum(a)/a.length;
      }
      return {m,x};
    }).sort((a,b)=>b.x-a.x);
  }
  function shortlist(r,choice){
    if(choice)return r;
    const a=r.slice(0,4);
    for(let k=1;k<=4;k++){const m=r.find(x=>x.m.action===k);if(m&&!a.includes(m)&&m.x>=r[0].x-.22)a.push(m);}
    return a;
  }
  function analyze(v,rng=Math.random){
    const r=ranked(v),me=v.player,choice=v.phase==="choose";
    const remaining=8-v.used[0].length-v.used[1].length;
    if(r.length===1)return {move:r[0].m,mode:"forced",worlds:0,nodes:0,rank:r};
    let deep=remaining<=4,selected=deep?r:shortlist(r,choice);
    const set=worlds(v,rng,48,deep?12:6,deep);
    let budget={nodes:0,limit:180000},scores;
    function assess(useDeep){
      return selected.map(o=>{
        let value=0,wins=0,losses=0,continues=0;
        for(const w of set.worlds){
          const t=advance(w.s,o.m);
          let x;
          if(useDeep)x=solve(t,me,-Infinity,Infinity,budget);
          else if(t.phase==="choose"&&actor(t)!==me){
            // Root offers are evaluated against the worst response, not
            // an accidentally cooperative rollout chooser.
            x=Math.min(...choices(t).map(i=>rollout(advance(t,i),me,budget)));
          }else x=rollout(t,me,budget);
          value+=w.w*x;
          if(x===1)wins+=w.w;else if(x===-1)losses+=w.w;else continues+=w.w;
        }
        // Early rollouts are noisy. Preserve part of the action-aware prior.
        const weight=useDeep?1:remaining>=7?.32:.50;
        return {...o,value,wins,losses,continues,score:weight*value+(1-weight)*o.x};
      });
    }
    let mode=deep?(set.exact?"exact-world minimax":"sampled minimax"):"sampled rollout";
    try{scores=assess(deep);}catch(e){
      if(e!==budget)throw e;
      // Re-evaluate every candidate on the same smaller budget, not just
      // those visited before the cap.
      deep=false;mode="budget fallback rollout";selected=shortlist(r,choice);
      const smaller=worlds(v,rng,0,6,false);set.worlds=smaller.worlds;set.exact=false;
      budget={nodes:0,limit:180000};scores=assess(false);
    }
    scores.sort((a,b)=>b.score-a.score||b.x-a.x);
    const best=scores[0].score,near=scores.filter(x=>Math.abs(x.score-best)<1e-10&&Math.abs(x.x-scores[0].x)<1e-10);
    return {move:near[Math.floor(rng()*near.length)].m,mode,worlds:set.worlds.length,nodes:budget.nodes,exact:set.exact,rank:scores};
  }
  return Object.freeze({move:(v,rng)=>analyze(v,rng).move,choose:(v,rng)=>analyze(v,rng).move,analyze,name:"Search v0.3"});
})(globalThis.Hanamikoji,globalThis.HanamikojiBotV02);
globalThis.HanamikojiBotV03=globalThis.HanamikojiBot;
