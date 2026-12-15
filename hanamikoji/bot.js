"use strict";
// Observation-consistent planning with uniform hidden-card beliefs.
// Small endgames: exact planning if the opponent has no choices; otherwise CFR.
// Other positions: multi-observer information-set Monte Carlo tree search.
globalThis.HanamikojiBotV04=(function(E,H,V3){
  const {suits,suitOf,counts,legalMoves}=E,values=suits.map(s=>s.value),ids=Array.from({length:21},(_,i)=>i);
  const sum=a=>a.reduce((s,x)=>s+x,0),slots=[null,[1,0,0],[0,0,2],[2,1,0],[2,2,0]];
  const actor=s=>s.phase==="act"?s.turn:1-s.pending.actor;
  const ended=s=>s.phase==="roundEnd"||s.phase==="gameOver";
  const groups=m=>m.action===3?m.cards.map(x=>[x]):[m.cards.slice(0,2),m.cards.slice(2)];
  const types=a=>a.map(suitOf).sort((a,b)=>a-b).join("");
  function remain(used){const s=[0,0,0];for(let k=1;k<=4;k++)if(!used.includes(k))for(let j=0;j<3;j++)s[j]+=slots[k][j];return s;}
  function moves(s){const p=actor(s);return s.phase==="act"?legalMoves({phase:"act",player:p,turn:p,hand:s.hands[p],used:s.used}):s.pending.groups.map((_,i)=>i);}
  function moveKey(m){return typeof m==="number"?"c"+m:m.action<4?m.action+":"+types(m.cards):"4:"+groups(m).map(types).sort().join("/");}
  function canonical(m){
    if(typeof m==="number")return m;
    const a=m.action<4?[m.cards.slice().sort((a,b)=>a-b)]:groups(m).map(g=>g.slice().sort((a,b)=>a-b)).sort((a,b)=>types(a).localeCompare(types(b)));
    return {action:m.action,cards:a.flat()};
  }
  function materialize(s,m){
    if(typeof m==="number")return m;
    const hand=s.hands[actor(s)].slice();
    return {action:m.action,cards:m.cards.map(id=>{
      const k=hand.findIndex(x=>suitOf(x)===suitOf(id));
      if(k<0)throw Error("Illegal information-set action");return hand.splice(k,1)[0];
    })};
  }
  function clone(s){return {...s,hands:s.hands.map(a=>a.slice()),deck:s.deck.slice(),used:s.used.map(a=>a.slice()),
    table:s.table.map(a=>a.slice()),secret:s.secret.map(a=>a.slice()),discard:s.discard.map(a=>a.slice()),
    events:s.events.slice(),draws:s.draws.map(a=>a.slice())};}
  function advance(s,m){
    const t=clone(s),p=actor(t);
    if(t.phase==="act"){const a=materialize(t,m);E.play(t,p,a.action,a.cards);}else E.choose(t,p,m);
    return t;
  }
  function eventKey(e){
    if(e.kind==="hidden")return "h"+e.player+e.action;
    if(e.kind==="offer")return "o"+e.player+e.action+":"+e.groups.map(types).join("/");
    if(e.kind==="choice")return "c"+e.player+e.action+":"+types(e.taken)+"/"+types(e.given);
    return "s";
  }
  // Public actions plus own private cards and observed draws. Never opposing
  // private cards, unobserved draws, or the sampled removed card.
  function observationKey(s,p){
    return [p,s.phase,s.turn,s.owners.map(o=>o===null?2:o).join(""),
      s.used.map(a=>a.join("")).join("/"),s.table.map(types).join("/"),s.hands.map(h=>h.length).join(""),
      s.deck.length,types(s.hands[p]),types(s.secret[p]),types(s.discard[p]),
      s.pending?s.pending.groups.map(types).join("/"):"",
      s.draws[p].map(suitOf).join(""),s.events.map(eventKey).join(";")].join("|");
  }
  function terminal(s,me){
    if(s.winner!==null)return s.winner===me?1:-1;
    const a=E.score(s.owners),m=a[me],o=a[1-me];
    // Unchanged v0.3 continuation utility; no additional loss penalty.
    return .035*(m.points-o.points)+.055*(m.favors-o.favors);
  }
  function stateFrom(v,perm){
    const me=v.player,opp=1-me;let i=0;
    const hand=perm.slice(i,i+=v.handSizes[opp]),sec=perm.slice(i,i+=v.secretSizes[opp]),
      dis=perm.slice(i,i+=v.discardSizes[opp]),deck=perm.slice(i,i+=v.deckSize),removed=perm[i++];
    if(i!==perm.length)throw Error("Hidden assignment does not conserve cards");
    const hands=[],secret=[],discard=[];
    hands[me]=v.hand.slice();hands[opp]=hand;
    secret[me]=v.secret.slice();secret[opp]=sec;
    discard[me]=v.discard.slice();discard[opp]=dis;
    return {round:v.round,starter:v.starter,turn:v.turn,owners:v.owners.slice(),hands,deck,removed,used:v.used.map(a=>a.slice()),
      table:v.table.map(a=>a.slice()),secret,discard,pending:v.pending?{...v.pending,groups:v.pending.groups.map(g=>g.slice())}:null,
      phase:v.phase,winner:null,events:[],draws:[[],[]]};
  }
  function unknownCards(v){
    const known=new Set([...v.table.flat(),...v.hand,...v.secret,...v.discard,...(v.pending?v.pending.groups.flat():[])]);
    return ids.filter(id=>!known.has(id));
  }
  const fact=[1];for(let i=1;i<=21;i++)fact[i]=fact[i-1]*i;
  function enumerate(v,cap){
    const u=unknownCards(v),opp=1-v.player,nh=v.handSizes[opp],ds=nh+v.secretSizes[opp],de=ds+v.discardSizes[opp];
    const mult=a=>fact[a.length]/counts(a).reduce((z,n)=>z*fact[n],1);
    let out=[],overflow=false;
    function walk(left,path){
      if(overflow)return;
      if(!left.length){
        out.push({s:stateFrom(v,path),w:mult(path.slice(0,nh))*mult(path.slice(ds,de))});
        if(out.length>cap)overflow=true;return;
      }
      const j=path.length,ordered=(j>0&&j<nh)||(j>ds&&j<de),seen=new Set();
      for(let k=0;k<left.length;k++){
        const c=left[k],type=suitOf(c);
        if(seen.has(type)||(ordered&&type<suitOf(path[j-1])))continue;
        seen.add(type);walk(left.slice(0,k).concat(left.slice(k+1)),path.concat(c));
        if(overflow)return;
      }
    }
    walk(u,[]);if(overflow)return null;
    const z=sum(out.map(w=>w.w));out.forEach(w=>w.w/=z);return out;
  }
  function sample(v,rng){
    const a=unknownCards(v);for(let i=a.length-1;i>0;i--){const k=Math.floor(rng()*(i+1));[a[i],a[k]]=[a[k],a[i]];}
    return stateFrom(v,a);
  }
  // Public-only rollout heuristic, using the v0.2 slot model but marginal
  // favor utilities for speed. The actual root ranking uses v0.2.
  const C=Array.from({length:22},(_,n)=>{const a=Array(n+1).fill(1);for(let k=1;k<n;k++)a[k]=a[k-1]*(n-k+1)/k;return a;});
  const comb=(n,k)=>k>=0&&k<=n?C[n][k]:0,distCache=new Map();
  function dist(s,n){
    const key=s.join(",")+":"+n;if(distCache.has(key))return distCache.get(key);
    const den=comb(sum(s),n),a=[];
    for(let x=0;x<=Math.min(n,s[0]);x++)for(let y=0;y<=Math.min(n-x,s[1]);y++){
      const z=n-x-y;if(z<=s[2])a.push([x-y,comb(s[0],x)*comb(s[1],y)*comb(s[2],z)/den]);
    }
    distCache.set(key,a);return a;
  }
  function quickEvaluator(v){
    const me=v.player,opp=1-me,own=counts(v.table[me].concat(v.secret)),enemy=counts(v.table[opp]);
    const unknown=counts(unknownCards(v)),U=sum(unknown),held=counts(v.hand);
    const tie=v.owners.map(o=>o===me?1:o===opp?-1:0),os=remain(v.used[opp]),
      other=[os[1],os[0]+Number(v.used[opp].includes(1)),os[2]+2*Number(v.used[opp].includes(2))+1],ctx=new Map();
    return function ev(a,b,spent,action=0){
      if(!ctx.has(action)){const slots=remain(action?v.used[me].concat(action):v.used[me]),draws=sum(slots)-v.hand.length+action;
        if(draws<0||draws+sum(other)!==U)throw Error("Rollout allocation");
        ctx.set(action,{slots,draws,cache:Array.from({length:7},()=>new Map())});}
      const c=ctx.get(action),mine=counts(a),theirs=counts(b),used=counts(spent);
      let result=0;
      for(let i=0;i<7;i++){
        const m=own[i]-enemy[i]+mine[i]-theirs[i],h=held[i]-used[i],key=h+":"+m;
        let x=c.cache[i].get(key);
        if(x===undefined){
          x=0;const u=unknown[i],den=comb(U,u);
          for(let k=0;k<=Math.min(u,c.draws);k++){
            const w=comb(c.draws,k)*comb(U-c.draws,u-k)/den;if(!w)continue;
            for(const [a,pa] of dist(c.slots,h+k))for(const [b,pb] of dist(other,u-k)){
              const d=m+a+b;x+=w*pa*pb*(d>0?1:d<0?-1:tie[i]);
            }
          }
          c.cache[i].set(key,x);
        }
        result+=x*(values[i]+2.2)/36.4;
      }
      return result;
    };
  }
  function rank(v,opts,full=false){
    const ev=full?H.evaluator(v):quickEvaluator(v);
    return opts.map(m=>{
      let x;
      if(typeof m==="number"){
        const gs=v.pending.groups;x=ev(gs[m],gs.filter((_,j)=>j!==m).flat(),[]);
      }else if(m.action===1)x=ev(m.cards,[],m.cards,1);
      else if(m.action===2)x=ev([],[],m.cards,2);
      else {
        const gs=groups(m),a=gs.map((g,i)=>ev(gs.filter((_,j)=>i!==j).flat(),g,m.cards,m.action));
        x=.80*Math.min(...a)+.20*sum(a)/a.length;
      }
      return {m:canonical(m),x};
    }).sort((a,b)=>b.x-a.x||moveKey(a.m).localeCompare(moveKey(b.m)));
  }
  function shortlist(r,n,threshold=.25){
    if(r.length<=n||typeof r[0].m==="number")return r;
    const a=r.slice(0,n);
    for(let k=1;k<=4;k++){const m=r.find(x=>x.m.action===k);if(m&&!a.includes(m)&&m.x>=r[0].x-threshold)a.push(m);}
    return a;
  }
  function publicRank(s,full=false){
    const p=actor(s),opts=moves(s),late=8-s.used[0].length-s.used[1].length<=3;
    return opts.length===1?[{m:canonical(opts[0]),x:0}]:rank(E.view(s,p),opts,full||s.phase==="choose"||late);
  }
  function tally(){return {value:0,wins:0,losses:0,continues:0};}
  function add(a,b,w=1){for(const k of Object.keys(b))a[k]+=b[k]*w;return a;}
  function result(x,w=1){return {value:x*w,wins:x===1?w:0,losses:x===-1?w:0,continues:x!==1&&x!==-1?w:0};}
  // Exact own-policy optimization against a fixed v0.2 opponent (its own
  // observation only). Never optimize independently for indistinguishable worlds.
  function exactPlan(set,root,me,budget){
    const policyCache=new Map();
    function opponent(s){
      const k=observationKey(s,actor(s));if(policyCache.has(k))return policyCache.get(k);
      const m=publicRank(s,true)[0].m;policyCache.set(k,m);return m;
    }
    function advanceWorld(w,m){if(++budget.nodes>budget.limit)throw budget;return {s:advance(w.s,m),w:w.w};}
    function solve(ws){
      const partitions=new Map(),total=tally(),next=[];
      for(const w of ws){
        if(ended(w.s)){add(total,result(terminal(w.s,me),w.w));continue;}
        if(actor(w.s)!==me){next.push(advanceWorld(w,opponent(w.s)));continue;}
        const k=observationKey(w.s,me);if(!partitions.has(k))partitions.set(k,[]);partitions.get(k).push(w);
      }
      for(const part of partitions.values()){
        let best=null;
        for(const m of moves(part[0].s).map(canonical)){
          const x=solve(part.map(w=>advanceWorld(w,m)));
          if(!best||x.value>best.value+1e-12)best=x;
        }
        add(total,best);
      }
      if(next.length)add(total,solve(next));
      return total;
    }
    return root.map(o=>{
      const a=solve(set.map(w=>advanceWorld(w,o.m)));
      return {...o,...a,score:a.value};
    });
  }
  // Compile small conditional games, coupling BOTH players' actions across
  // their respective observations. Counterfactual regret matching is used
  // to approximate an adversarial strategy, rather than a fixed response.
  // The conditional game assumes the root observation when training both
  // players; this is conservative about what an opponent may infer.
  function regretPlan(set,root,me,budget){
    const infos=new Map(),all=[];
    let opponentBranches=0;
    function options(s){return moves(s).map(canonical).sort((a,b)=>moveKey(a).localeCompare(moveKey(b)));}
    function compile(s){
      if(++budget.nodes>budget.limit)throw budget;
      if(ended(s))return {value:terminal(s,me)};
      const p=actor(s),k=observationKey(s,p);
      let info=infos.get(k);
      if(!info){
        const ms=options(s),n=ms.length;
        info={p,ms,regret:new Float64Array(n),delta:new Float64Array(n),strategy:new Float64Array(n).fill(1/n),avg:new Float64Array(n)};
        infos.set(k,info);all.push(info);
        if(p!==me&&n>1)opponentBranches++;
      }
      return {info,children:info.ms.map(m=>compile(advance(s,m)))};
    }
    // Avoid compiling identical root actions repeatedly in the exact
    // best-response solver when the opponent cannot make any decision.
    const forest=set.map(w=>({node:compile(w.s),w:w.w}));
    if(!opponentBranches)return null;
    function update(n,rMe,rOpp,w,iter){
      if(!n.info)return n.value;
      const a=n.info,max=a.p===me,st=a.strategy,reach=max?rMe:rOpp,counter=max?rOpp:rMe;
      const xs=new Float64Array(st.length);let value=0;
      for(let i=0;i<st.length;i++){
        const p=st[i];
        xs[i]=update(n.children[i],max?rMe*p:rMe,max?rOpp:rOpp*p,w,iter);
        value+=p*xs[i];
        a.avg[i]+=iter*w*reach*p;
      }
      for(let i=0;i<st.length;i++)a.delta[i]+=w*counter*(max?xs[i]-value:value-xs[i]);
      return value;
    }
    // Use CFR+ style nonnegative cumulative regret with linear averaging.
    const iterations=Math.max(12,Math.min(48,Math.floor(2400000/budget.nodes)));
    for(let iter=1;iter<=iterations;iter++){
      for(const w of forest)update(w.node,1,1,w.w,iter);
      for(const a of all){
        let total=0;
        for(let i=0;i<a.regret.length;i++){a.regret[i]=Math.max(0,a.regret[i]+a.delta[i]);a.delta[i]=0;total+=a.regret[i];}
        for(let i=0;i<a.regret.length;i++)a.strategy[i]=total?a.regret[i]/total:1/a.regret.length;
      }
    }
    for(const a of all){
      const z=sum(a.avg);
      for(let i=0;i<a.avg.length;i++)a.avg[i]=z?a.avg[i]/z:1/a.avg.length;
    }
    function evaluate(node,w){
      if(!node.info)return result(node.value,w);
      const a=tally();
      for(let i=0;i<node.children.length;i++)if(node.info.avg[i]>1e-15)add(a,evaluate(node.children[i],w*node.info.avg[i]));
      return a;
    }
    const scores=root.map(o=>{
      const a=tally();let probability=0;
      for(const w of forest){
        const j=w.node.info.ms.findIndex(m=>moveKey(m)===moveKey(o.m));
        if(j<0)throw Error("Missing root action");
        probability+=w.w*w.node.info.avg[j];
        add(a,evaluate(w.node.children[j],w.w));
      }
      return {...o,...a,score:a.value,probability};
    });
    return {scores,infoSets:infos.size,iterations};
  }
  // Multi-observer ISMCTS: action statistics shared by each acting player's
  // observation, with public-only rollout policy. Root candidates share
  // initial random deals; spend extra simulations on the best candidates.
  function treeSearch(v,root,rng,remaining){
    const me=v.player,tree=new Map(),rolloutCache=new Map(),stats=root.map(o=>({...o,n:0,...tally()}));
    let nodes=0,simulations=0;
    function rollout(s){
      while(!ended(s)){
        nodes++;const k=observationKey(s,actor(s));let m=rolloutCache.get(k);
        if(m===undefined){m=publicRank(s)[0].m;rolloutCache.set(k,m);}
        s=advance(s,m);
      }
      return terminal(s,me);
    }
    function simulate(s){
      const path=[];
      function back(x){for(const [n,e,p] of path){n.n++;e.n++;e.value+=p===me?x:-x;}return x;}
      while(!ended(s)){
        nodes++;
        const p=actor(s),key=observationKey(s,p);
        let n=tree.get(key);
        if(!n){
          const a=shortlist(publicRank(s),3,.18);
          n={n:0,options:a.map(x=>({...x,n:0,value:0}))};tree.set(key,n);
          const e=n.options[0];path.push([n,e,p]);return back(rollout(advance(s,e.m)));
        }
        let best=null,bestScore=-Infinity;
        for(const e of n.options){
          const score=(e.n?e.value/e.n:.45*e.x)+.68*Math.sqrt(Math.log(n.n+2)/(e.n+1))+.13*e.x/(e.n+1)+(e.n===0?.15:0);
          if(score>bestScore){best=e;bestScore=score;}
        }
        path.push([n,best,p]);s=advance(s,best.m);
      }
      return back(terminal(s,me));
    }
    function trial(o,s){const x=simulate(advance(s,o.m));o.n++;add(o,result(x));simulations++;}
    const first=remaining>=6?10:12;
    for(let i=0;i<first;i++){const s=sample(v,rng);for(const o of stats)trial(o,s);}
    const weight=remaining>=7?.32:remaining>=5?.50:.72;
    const score=o=>weight*o.value/o.n+(1-weight)*o.x;
    const finalists=stats.slice().sort((a,b)=>score(b)-score(a)).slice(0,Math.min(3,stats.length));
    const extra=remaining>=5?10:16;
    for(let i=0;i<extra;i++){const s=sample(v,rng);for(const o of finalists)trial(o,s);}
    return {rank:stats.map(o=>({...o,value:o.value/o.n,wins:o.wins/o.n,losses:o.losses/o.n,continues:o.continues/o.n,score:score(o)})),
      nodes,simulations,infoSets:tree.size};
  }
  function analyze(v,rng=Math.random){
    const opts=v.phase==="choose"?v.pending.groups.map((_,i)=>i):legalMoves(v),r=rank(v,opts,true);
    if(r.length===1)return {move:r[0].m,mode:"forced",worlds:0,nodes:0,rank:r};
    const remaining=8-v.used[0].length-v.used[1].length;
    let set=null;if(remaining<=4)set=enumerate(v,unknownCards(v).length<=6?480:160);
    if(set){
      const budget={nodes:0,limit:125000};
      try{
        const c=regretPlan(set,r,v.player,budget);
        if(c){
          const scored=c.scores.sort((a,b)=>b.probability-a.probability||b.score-a.score||b.x-a.x);
          return {move:scored[0].m,mode:"enumerated information-set CFR",exact:true,worlds:set.length,nodes:budget.nodes,infoSets:c.infoSets,iterations:c.iterations,rank:scored};
        }
        const scored=exactPlan(set,r,v.player,budget).sort((a,b)=>b.score-a.score||b.x-a.x||moveKey(a.m).localeCompare(moveKey(b.m)));
        return {move:scored[0].m,mode:"exact information-set best response",exact:true,worlds:set.length,nodes:budget.nodes,rank:scored};
      }catch(e){if(e!==budget)throw e;}
    }
    const prior=V3.analyze(v,rng);
    const byKey=new Map(r.map(o=>[moveKey(o.m),o]));
    const root=shortlist(r,remaining<=4?7:4).slice(),present=new Set(root.map(o=>moveKey(o.m)));
    for(const o of prior.rank.slice(0,3)){
      const k=moveKey(o.m);if(!present.has(k)&&byKey.has(k)){root.push(byKey.get(k));present.add(k);}
    }
    const baseKey=moveKey(prior.move),t=treeSearch(v,root,rng,remaining);
    const old=new Map(prior.rank.map(o=>[moveKey(o.m),o.score??o.x]));
    const base=old.get(baseKey)??0;
    for(const o of t.rank){
      const k=moveKey(o.m),tactical=old.get(k);
      // An unexamined move cannot inherit the baseline's full search value.
      o.tactical=tactical??Math.min(base-.15,o.x);
      o.informationScore=o.score;
      const blend=remaining>=5?.28:.38;
      o.score=(1-blend)*o.tactical+blend*o.informationScore;
    }
    t.rank.sort((a,b)=>b.score-a.score||b.x-a.x||moveKey(a.m).localeCompare(moveKey(b.m)));
    const baseline=t.rank.find(o=>moveKey(o.m)===baseKey);
    const best=t.rank[0];
    // Keep a strong tactical policy unless the independent information-set
    // estimate supplies a material improvement. No generic risk penalty.
    const chosen=baseline&&best.score-baseline.score<(remaining>=5?.065:.045)?baseline:best;
    return {move:chosen.m,mode:"hybrid information-set MCTS",exact:false,worlds:0,...t};
  }
  return Object.freeze({move:(v,rng)=>analyze(v,rng).move,choose:(v,rng)=>analyze(v,rng).move,analyze,observationKey,name:"Information-set v0.4"});
})(globalThis.Hanamikoji,globalThis.HanamikojiBotV02,globalThis.HanamikojiBotV03);
globalThis.HanamikojiBot=globalThis.HanamikojiBotV04;
