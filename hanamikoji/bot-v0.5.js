"use strict";
// Frozen race24 candidate. Browser wrapper changes only export and name.
(function(){
'use strict';
// Experimental compact suit-count search. No access to the live state.
// This is a determinized tactical model, not a full information-set solver.
const E=globalThis.Hanamikoji,H=globalThis.HanamikojiBotV02;
const V=E.suits.map(s=>s.value), N=7, one=V.map((_,i)=>1<<(3*i)), idSuit=Array.from({length:21},(_,i)=>E.suitOf(i));
const pack=ids=>ids.reduce((s,id)=>s+one[idSuit[id]],0), cnt=(x,i)=>(x>>>(3*i))&7;
const ptypes=x=>one.flatMap((_,i)=>Array(cnt(x,i)).fill(i));
const bit=a=>1<<(a-1), all=15, sum=a=>a.reduce((s,x)=>s+x,0);
const masks=Array.from({length:16},(_,m)=>{
 const s=[0,0,0],a=[[1,0,0],[0,0,2],[2,1,0],[2,2,0]];
 for(let i=0;i<4;i++)if(m&(1<<i))for(let j=0;j<3;j++)s[j]+=a[i][j];return s;
});
const rem=used=>used.reduce((m,a)=>m^bit(a),all), gs=m=>m.action===3?m.cards.map(id=>[id]):[m.cards.slice(0,2),m.cards.slice(2)];
const C=Array.from({length:22},(_,n)=>{const a=Array(n+1).fill(1);for(let k=1;k<n;k++)a[k]=a[k-1]*(n-k+1)/k;return a;});
const comb=(n,k)=>k>=0&&k<=n?C[n][k]:0;
// Distribution of net majority change from all remaining actions.
const dists=Array.from({length:16},(_,m)=>Array.from({length:6},(_,n)=>{
 const s=masks[m],d=comb(sum(s),n),a=[];if(!d)return a;
 for(let x=0;x<=Math.min(n,s[0]);x++)for(let y=0;y<=Math.min(n-x,s[1]);y++){
  const z=n-x-y;if(z<=s[2])a.push([x-y,comb(s[0],x)*comb(s[1],y)*comb(s[2],z)/d]);
 }return a;
}));
const D=16*16*6*6*11*3,probs=new Float64Array(D);probs.fill(NaN);
function expected(a,b,n,k,d,tie){
 const j=(((((a*16+b)*6+n)*6+k)*11+d+5)*3+tie+1);
 let x=probs[j];if(x===x)return x;
 x=0;for(const [u,pu] of dists[a][n])for(const [v,pv] of dists[b][k]){const z=d+u-v;x+=pu*pv*(z>0?1:z<0?-1:tie);}
 probs[j]=x;return x;
}
// Legal suit multisets cached by packed hand and remaining action mask.
const movesCache=new Map();
function moves(h,mask){
 const key=h*16+mask;let a=movesCache.get(key);if(a)return a;
 a=[];const hand=ptypes(h),seen=new Set();
 function add(act,spent,groups){const k=act+':'+groups.join('/');if(seen.has(k))return;seen.add(k);a.push({act,spent,groups});}
 function walk(act,start,items){
  if(items.length===act){const c=items.map(i=>one[i]),s=sum(c);
   if(act<=2)add(act,s,[s]);else if(act===3)add(act,s,c);else for(const g of [[c[0]+c[1],c[2]+c[3]],[c[0]+c[2],c[1]+c[3]],[c[0]+c[3],c[1]+c[2]]])add(act,s,g.sort((a,b)=>a-b));
   return;
  }
  for(let j=start;j<=hand.length-(act-items.length);j++){if(j>start&&hand[j]===hand[j-1])continue;walk(act,j+1,items.concat(hand[j]));}
 }
 for(let act=1;act<=4;act++)if(mask&bit(act))walk(act,0,[]);
 movesCache.set(key,a);return a;
}
// State: h0,h1,f0,f1,t0,t1,mask0,mask1,turn,drawIndex,pending.
// f[p] includes the future draws that originate with p. t includes secret
// cards (available only within the sampled omniscient tactical model).
function finish(s,ctx){s[10]=null;if(!(s[6]|s[7]))return s;
 const p=s[8]^=1;s[p]+=ctx.deck[s[9]++];return s;}
function apply(s,m,ctx){const t=s.slice(),p=s[8];
 if(s[10]){const a=s[10],g=a.groups[m];t[4+1-p]+=g;t[4+p]+=a.spent-g;return finish(t,ctx);}
 t[p]-=m.spent;t[2+p]-=m.spent;t[6+p]^=bit(m.act);
 if(m.act===1)t[4+p]+=m.spent;
 if(m.act>=3){t[10]=m;return t;}return finish(t,ctx);
}
const done=s=>!(s[6]|s[7])&&!s[10],actor=s=>s[10]?1-s[8]:s[8];
function actions(s){return s[10]?s[10].groups.map((_,i)=>i):moves(s[s[8]],s[6+s[8]]);}
function terminal(s,ctx){
 let pts=[0,0],f=[0,0],owners=[];
 for(let i=0;i<7;i++){const d=cnt(s[4],i)-cnt(s[5],i),o=d>0?0:d<0?1:ctx.owners[i];owners.push(o);if(o!==null){pts[o]+=V[i];f[o]++;}}
 const p=ctx.me,o=1-p;
 if(pts[p]>=11)return 1;if(pts[o]>=11)return -1;if(f[p]>=4)return 1;if(f[o]>=4)return -1;
 return ctx.value?ctx.value(owners,p,1-ctx.starter):.035*(pts[p]-pts[o])+.055*(f[p]-f[o]);
}
function rank(s,opts,ctx){
 const p=actor(s),o=1-p,h=s[2+p],k=s[2+o],a=s[6+p],b=s[6+o],t=s[4+p],u=s[4+o],tie=ctx.tie[p],cache=[];
 // Each position/action has few distinct suit contributions. Compute them
 // once and reuse for the hundreds of candidate allocations.
 function ev(mine,theirs,spent,act){
  const mask=act?a^bit(act):a;let z=cache[mask];if(!z){z=Array.from({length:7},()=>new Float64Array(6*11).fill(NaN));cache[mask]=z;}
  let val=0;
  for(let i=0;i<7;i++){
   const n=cnt(h,i)-cnt(spent,i),e=cnt(k,i),d=cnt(t,i)-cnt(u,i)+cnt(mine,i)-cnt(theirs,i),idx=n*11+d+5;
   let x=z[i][idx];if(x!==x){x=expected(mask,b,n,e,d,tie[i])*(V[i]+2);z[i][idx]=x;}val+=x;
  }return val;
 }
 return opts.map(m=>{
  let x;
  if(s[10]){const g=s[10].groups[m];x=ev(g,s[10].spent-g,0,0);}
  else if(m.act===1)x=ev(m.spent,0,m.spent,1);
  else if(m.act===2)x=ev(0,0,m.spent,2);
  else{const a=m.groups.map(g=>ev(m.spent-g,g,m.spent,m.act));x=.8*Math.min(...a)+.2*sum(a)/a.length;}
  return {m,x};
 }).sort((a,b)=>b.x-a.x);
}
function rollout(s,ctx,budget){while(!done(s)){budget.nodes++;const opts=actions(s);const m=opts.length===1?opts[0]:rank(s,opts,ctx)[0].m;s=apply(s,m,ctx);}return terminal(s,ctx);}
function key(s){const q=s[10];return s.slice(0,10).join(',')+(q?':'+q.act+':'+q.groups.join('/'):':');}
function solve(s,ctx,alpha,beta,budget,memo){
 if(++budget.nodes>budget.limit)throw budget;if(done(s))return terminal(s,ctx);
 const k=key(s),cached=memo.get(k),oldA=alpha,oldB=beta;
 if(cached){if(cached[1]===0)return cached[0];if(cached[1]===1)alpha=Math.max(alpha,cached[0]);else beta=Math.min(beta,cached[0]);if(alpha>=beta)return cached[0];}
 const max=actor(s)===ctx.me,opts=actions(s),order=opts.length>=9?rank(s,opts,ctx).map(x=>x.m):opts;
 let best=max?-Infinity:Infinity;
 for(const m of order){const x=solve(apply(s,m,ctx),ctx,alpha,beta,budget,memo);if(max){best=Math.max(best,x);alpha=Math.max(alpha,best);}else{best=Math.min(best,x);beta=Math.min(beta,best);}if(alpha>=beta||best===(max?1:-1))break;}
 memo.set(k,[best,best<=oldA?-1:best>=oldB?1:0]);return best;
}
function rootMoves(v){
 const ev=H.evaluator(v),choice=v.phase==='choose';
 const opts=choice?v.pending.groups.map((_,i)=>i):E.legalMoves(v);
 return opts.map(m=>{let x;
 if(choice){const g=v.pending.groups[m];x=ev(g,v.pending.groups.filter((_,i)=>i!==m).flat(),[]);}
 else if(m.action===1)x=ev(m.cards,[],m.cards,1);else if(m.action===2)x=ev([],[],m.cards,2);
 else {const g=gs(m),a=g.map((t,i)=>ev(g.filter((_,j)=>i!==j).flat(),t,m.cards,m.action));x=.8*Math.min(...a)+.2*sum(a)/a.length;}
 const action=choice?m:{act:m.action,spent:pack(m.cards),groups:m.action>=3?gs(m).map(pack):[pack(m.cards)]};return {m,action,x};
 }).sort((a,b)=>b.x-a.x);
}
const ids=Array.from({length:21},(_,i)=>i),fact=[1];for(let i=1;i<=21;i++)fact[i]=fact[i-1]*i;
function unknown(v){const k=new Set([...v.table.flat(),...v.hand,...v.secret,...v.discard,...(v.pending?v.pending.groups.flat():[])]);return ids.filter(id=>!k.has(id));}
function world(v,perm,value){const me=v.player,o=1-me,nh=v.handSizes[o],ns=v.secretSizes[o],nd=v.discardSizes[o];
 // Known discarded cards and the removed card have no effect after allocation.
 const s=Array(11).fill(0);s[me]=pack(v.hand);s[o]=pack(perm.slice(0,nh));
 s[4+me]=pack(v.table[me])+pack(v.secret);s[4+o]=pack(v.table[o])+pack(perm.slice(nh,nh+ns));
 s[6]=rem(v.used[0]);s[7]=rem(v.used[1]);s[8]=v.turn;s[9]=0;
 s[10]=v.pending?{act:v.pending.action,spent:pack(v.pending.groups.flat()),groups:v.pending.groups.map(pack)}:null;
 const d=perm.slice(nh+ns+nd,nh+ns+nd+v.deckSize).reverse().map(id=>one[idSuit[id]]);
 s[2]=s[0];s[3]=s[1];for(let i=0;i<d.length;i++)s[2+((s[8]+1+i)%2)]+=d[i];
 const ctx={deck:d,me,starter:v.starter,owners:v.owners,tie:[0,1].map(p=>v.owners.map(o=>o===null?0:o===p?1:-1)),value};return {s,ctx,w:1};
}
function sample(v,rng,value){const a=unknown(v);for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return world(v,a,value);}
function enumerate(v,cap,value){
 const a=unknown(v),opp=1-v.player,nh=v.handSizes[opp],ns=v.secretSizes[opp],nd=v.discardSizes[opp],start=nh+ns;
 const result=[];let overflow=false;
 function mult(a){return fact[a.length]/sumDen(a);}function sumDen(a){const c=E.counts(a);return c.reduce((z,n)=>z*fact[n],1);}
 // Same-suit identities interchangeable. Pool dead cards into one unordered
 // block: all allocations of these between discards and removed are equivalent.
 function rec(left,path){if(overflow)return;
  const dstart=start+v.deckSize;
  if(!left.length){const dead=path.slice(dstart),deck=path.slice(start,dstart),p=path.slice(0,start).concat(dead.slice(0,nd),deck,dead.slice(nd));const w=world(v,p,value);w.w=mult(path.slice(0,nh))*mult(dead);result.push(w);if(result.length>cap)overflow=true;return;}
  const j=path.length,ordered=(j>0&&j<nh)||j>dstart,seen=new Set();for(let k=0;k<left.length;k++){const id=left[k],i=idSuit[id];if(seen.has(i)||(ordered&&i<idSuit[path[j-1]]))continue;seen.add(i);rec(left.slice(0,k).concat(left.slice(k+1)),path.concat(id));if(overflow)return;}
 }
 rec(a,[]);if(overflow)return null;const z=sum(result.map(w=>w.w));result.forEach(w=>w.w/=z);return result;
}
function shortlist(r,n,choice,threshold=.25){if(choice)return r;const a=r.slice(0,n);for(let k=1;k<=4;k++){const m=r.find(x=>x.m.action===k);if(m&&!a.includes(m)&&m.x>=r[0].x-threshold)a.push(m);}return a;}
function valueIn(w,o,deep,budget,memo){const t=apply(w.s,o.action,w.ctx);
 if(deep)return solve(t,w.ctx,-Infinity,Infinity,budget,memo);
 if(t[10]&&actor(t)!==w.ctx.me)return Math.min(...actions(t).map(i=>rollout(apply(t,i,w.ctx),w.ctx,budget)));
 return rollout(t,w.ctx,budget);
}
function factory(config={}){
 const {samples=24,lateSamples=40,cap=240,rootN=8,deepAt=4,lateBudget=180000,race=true,value=null,weightEarly=.42,weightMid=.60}=config;
 function analyze(v,rng=Math.random){
  const r=rootMoves(v),choice=v.phase==='choose',remaining=8-v.used[0].length-v.used[1].length;
  if(r.length===1)return {move:r[0].m,mode:'forced',rank:r,nodes:0,worlds:0};
  let deep=remaining<=deepAt,root=deep?r:shortlist(r,rootN,choice),exact=deep?enumerate(v,cap,value):null;
  let budget={nodes:0,limit:lateBudget},evaluated=0;
  function assess(deep,root,exact){
   const weight=deep?1:remaining>=7?weightEarly:weightMid;
   let active=root.map(o=>({...o,n:0,z:0,z2:0,wins:0,losses:0,continues:0,history:[]})),all=active.slice(),worldCount=exact?exact.length:deep?lateSamples:samples;
   function score(o){return weight*o.z/o.n+(1-weight)*o.x;}
   for(let i=0;i<worldCount;i++){
    const w=exact?exact[i]:sample(v,rng,value),memo=new Map();let temp=[];
    for(const o of active){const x=valueIn(w,o,deep,budget,memo);temp.push([o,x]);}
    for(const [o,x] of temp){const p=exact?w.w:1;o.n+=p;o.z+=x*p;o.z2+=x*x*p;o.wins+=p*(x===1);o.losses+=p*(x===-1);o.continues+=p*(x!==1&&x!==-1);o.history.push(x);evaluated++;}
    // Paired racing on the same prefix of deals. Conservative elimination
    // with a margin and a floor on number of survivors; never prune exact.
    if(!exact&&race&&[8,16,24,32].includes(i+1)&&active.length>2){
     active.sort((a,b)=>score(b)-score(a));const best=active[0];active=active.filter((o,j)=>{
      if(j<2)return true;const ds=o.history.map((x,i)=>weight*(best.history[i]-x)+(1-weight)*(best.x-o.x));const mu=sum(ds)/ds.length,sd=Math.sqrt(sum(ds.map(x=>(x-mu)**2))/Math.max(1,ds.length-1));
      return mu<Math.max(.055,1.35*sd/Math.sqrt(ds.length));
     });
    }
   }
   const chosen=active.map(o=>({...o,value:o.z/o.n,score:score(o)})).sort((a,b)=>b.score-a.score);
   return {scores:chosen,all,worldCount};
  }
  let result,mode=exact?'exact packed minimax':deep?'sampled packed minimax':'packed rollout racing';
  try{result=assess(deep,root,exact);}catch(e){if(e!==budget)throw e;deep=false;exact=null;root=shortlist(r,rootN,choice);budget={nodes:0,limit:lateBudget};mode='packed budget fallback';result=assess(false,root,null);}
  const top=result.scores[0],near=result.scores.filter(x=>Math.abs(x.score-top.score)<1e-10&&Math.abs(x.x-top.x)<1e-10);
  return {move:near[Math.floor(rng()*near.length)].m,mode,exact:!!exact,nodes:budget.nodes,worlds:result.worldCount,evaluated,rank:result.scores};
 }
 return {name:'Compact adaptive search (experimental)',analyze,move:(v,rng)=>analyze(v,rng).move,choose:(v,rng)=>analyze(v,rng).move};
}
globalThis.HanamikojiBotV05=Object.freeze({...factory({samples:24,lateSamples:40,cap:240,rootN:8,race:true,weightEarly:.32,weightMid:.50}),name:"Adaptive search v0.5"});

})();
