"use strict";
// An LLM-authored fixed policy, not a new released bot. Only receives E.view.
// Explicitly plan keep/give/discard slots for known cards. Future draws and
// opponent allocations remain unknown; v0.2's action-aware probabilities serve
// as a conservative prior, rather than pretending the ideal plan is assured.
globalThis.HanamikojiLLMPolicy=(function(E,H){
 const V=E.suits.map(s=>s.value),sum=a=>a.reduce((s,x)=>s+x,0),slots=[null,[1,0,0],[0,0,2],[2,1,0],[2,2,0]];
 const combinations=Array.from({length:22},(_,n)=>{const a=Array(n+1).fill(1);for(let k=1;k<n;k++)a[k]=a[k-1]*(n-k+1)/k;return a;});
 const C=(n,k)=>k>=0&&k<=n?combinations[n][k]:0;
 function capacity(used){const a=[0,0,0];for(let k=1;k<=4;k++)if(!used.includes(k))for(let j=0;j<3;j++)a[j]+=slots[k][j];return a;}
 const probCache=new Map();
 // Given the exact numbers of unseen plus/minus/dead slots, compute the
 // marginal distribution of each suit's net contribution.
 function distribution(a,b,d,n,margin,tie){
  const key=[a,b,d,n,margin,tie].join(",");
  if(probCache.has(key))return probCache.get(key);
  const out=[0,0,0],den=C(a+b+d,n);
  if(!den)throw Error("Impossible allocation");
  for(let x=0;x<=Math.min(a,n);x++)for(let y=0;y<=Math.min(b,n-x);y++){
   const z=n-x-y;if(z>d)continue;
   const m=margin+x-y;out[m>0?1:m<0?2:tie]+=C(a,x)*C(b,y)*C(d,z)/den;
  }
  probCache.set(key,out);return out;
 }
 const pow3=Array.from({length:7},(_,i)=>3**i),payoff=new Float64Array(2187);
 for(let k=0;k<payoff.length;k++){
  let q=k,mp=0,op=0,mf=0,of=0;
  for(let i=0;i<7;i++){const o=q%3;q=Math.floor(q/3);if(o===1){mp+=V[i];mf++;}if(o===2){op+=V[i];of++;}}
  payoff[k]=mp>=11?1:op>=11?-1:mf>=4?1:of>=4?-1:.035*(mp-op)+.055*(mf-of);
 }
 function utility(probs){
  function go(i,k,p){if(i===7)return p*payoff[k];let x=0;for(let o=0;o<3;o++)if(probs[i][o]>1e-13)x+=go(i+1,k+o*pow3[i],p*probs[i][o]);return x;}
  return go(0,0,1);
 }
 function planner(v){
  const p=v.player,o=1-p,tie=v.owners.map(x=>x===p?1:x===o?2:0);
  const own=E.counts(v.table[p].concat(v.secret)),enemy=E.counts(v.table[o]);
  const known=E.counts(v.table.flat().concat(v.hand,v.secret,v.discard,v.pending?v.pending.groups.flat():[]));
  const unknown=V.map((n,i)=>n-known[i]),held=E.counts(v.hand);
  const op=capacity(v.used[o]);
  const unseen=[op[1],op[0]+Number(v.used[o].includes(1)),op[2]+2*Number(v.used[o].includes(2))+1];
  // For each feasible distribution of our known hand across remaining slots,
  // dynamic programming chooses the suit allocation maximizing expected
  // majority swing; then the actual 11-point/four-favor utility evaluates it.
  // The plan is an optimistic relaxation: offers are not entirely controllable.
  const cache=new Map();
  return function evaluate(mine,theirs,spent,act=0){
   const m=E.counts(mine),t=E.counts(theirs),c=E.counts(spent);
   const margins=own.map((n,i)=>n-enemy[i]+m[i]-t[i]),h=held.map((n,i)=>n-c[i]);
   const key=act+":"+margins.join(",")+":"+h.join(",");
   if(cache.has(key))return cache.get(key);
   const cap=capacity(act?v.used[p].concat(act):v.used[p]),Hn=sum(h),D=sum(cap)-Hn;
   if(D<0||D+sum(unseen)!==sum(unknown))throw Error("Slot conservation");
   let best=-Infinity;
   // Choose which slots will be occupied by future unknown draws.
   for(let fa=0;fa<=Math.min(cap[0],D);fa++)for(let fb=0;fb<=Math.min(cap[1],D-fa);fb++){
    const fd=D-fa-fb;if(fd>cap[2])continue;
    const A=cap[0]-fa,B=cap[1]-fb,Z=cap[2]-fd,aa=unseen[0]+fa,bb=unseen[1]+fb,dd=unseen[2]+fd;
    let dp=new Map([[0,{value:0,ps:[]}]]),processed=0;
    for(let i=0;i<7;i++){
     const next=new Map(),n=h[i],options=[];
     for(let a=0;a<=Math.min(A,n);a++)for(let b=0;b<=Math.min(B,n-a);b++){
      const z=n-a-b;if(z>Z)continue;
      const probs=distribution(aa,bb,dd,unknown[i],margins[i]+a-b,tie[i]);
      const swing=(V[i]+2)*(probs[1]-probs[2]);
      options.push({a,b,z,probs,swing});
     }
     for(const [k,cur] of dp){
      const a0=Math.floor(k/8),b0=k%8,z0=processed-a0-b0;
      for(const x of options){
       const a=a0+x.a,b=b0+x.b,z=z0+x.z;if(a>A||b>B||z>Z)continue;
       const idx=8*a+b,val=cur.value+x.swing,old=next.get(idx);
       if(!old||val>old.value+1e-12)next.set(idx,{value:val,ps:cur.ps.concat([x.probs])});
      }
     }
     dp=next;processed+=n;
    }
    const plan=dp.get(8*A+B);if(plan)best=Math.max(best,utility(plan.ps));
   }
   if(!Number.isFinite(best))throw Error("No feasible plan");
   cache.set(key,best);return best;
  };
 }
 function outcomes(v,m){
  if(v.phase==="choose")return [[v.pending.groups[m],v.pending.groups.filter((_,i)=>i!==m).flat(),[],0]];
  const a=m.action,c=m.cards;
  if(a===1)return [[c,[],c,a]];
  if(a===2)return [[[],[],c,a]];
  const g=a===3?c.map(id=>[id]):[c.slice(0,2),c.slice(2)];
  return g.map((x,i)=>[g.filter((_,j)=>i!==j).flat(),x,c,a]);
 }
 const conservative=xs=>.85*Math.min(...xs)+.15*sum(xs)/xs.length;
 function chooseMove(v,rng){
  const choice=v.phase==="choose",moves=choice?v.pending.groups.map((_,i)=>i):E.legalMoves(v);
  if(moves.length===1)return moves[0];
  const base=H.evaluator(v),plan=planner(v);
  const ranked=moves.map(m=>{const out=outcomes(v,m),xs=out.map(x=>base(...x));return {m,out,xs,prior:conservative(xs)};}).sort((a,b)=>b.prior-a.prior);
  const roots=choice?ranked:ranked.slice(0,12);
  if(!choice)for(let a=1;a<=4;a++){const r=ranked.find(x=>x.m.action===a);if(r&&!roots.includes(r))roots.push(r);}
  const remaining=8-v.used[0].length-v.used[1].length,weight=remaining>=5?.45:.35;
  for(const r of roots){
   const ys=r.out.map((x,i)=>{
    const act=x[3],left=capacity(act?v.used[v.player].concat(act):v.used[v.player]);
    // Once no own originating slots remain, use the exact joint evaluation.
    if(sum(left)===0)return r.xs[i];
    return (1-weight)*r.xs[i]+weight*plan(...x);
   });
   r.score=conservative(ys)+rng()*1e-10;
  }
  roots.sort((a,b)=>b.score-a.score);return roots[0].m;
 }
 return Object.freeze({name:"LLM allocation planner",move:chooseMove,choose:chooseMove});
})(globalThis.Hanamikoji,globalThis.HanamikojiBotV02);
