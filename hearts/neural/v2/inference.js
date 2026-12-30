/* Neural v0.2 (schema 2). Float32 arithmetic mirrors v2/net.hpp. */
(function(root){
'use strict';
const E=typeof module==='object'&&module.exports?require('../../engine.js'):root.Hearts;
const V1=typeof module==='object'&&module.exports?require('../inference.js'):root.HeartsNeural;
const INPUT=725,H1=64,H2=32,OUTPUT=52,SCHEMA=2,AF=40,AH=24;
const W1=0,B1=INPUT*H1,W2=B1+H1,B2=W2+H1*H2,WC=B2+H2,WA=WC+H2*AH,BH=WA+AF*AH,WO=BH+AH,BO=WO+AH,NP=BO+1;
const HEADER=60,LENGTH=HEADER+4*NP,f=Math.fround,leak=f(.01);
function check(ok,msg){if(!ok)throw new Error(msg);}
function load(base64){
  check(typeof base64==='string'&&base64.length===4*Math.ceil(LENGTH/3),'Missing or incorrect v0.2 weight length; run neural/export-weights.py.');
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),d=new DataView(bytes.buffer);
  check(bytes.length===LENGTH&&String.fromCharCode(...bytes.subarray(0,8))==='HEARTSW2','Invalid v0.2 weight header or length.');
  [1,SCHEMA,INPUT,H1,H2,OUTPUT,NP].forEach((x,i)=>check(d.getUint32(8+4*i,true)===x,'Incompatible v0.2 weight schema.'));
  const w=new Float32Array(NP);for(let i=0;i<NP;i++){w[i]=d.getFloat32(HEADER+4*i,true);check(Number.isFinite(w[i]),'Nonfinite v0.2 weight.');}
  const meta=Object.freeze({seed:d.getBigUint64(36,true).toString(),games:d.getBigUint64(44,true).toString(),step:d.getBigUint64(52,true).toString()});
  return Object.freeze({meta,choose:o=>choose(w,o),scores:o=>scores(w,o)});
}
function encode(o){
  const state=V1.encode(o),legal=E.legal(o).sort((a,b)=>a-b),played=new Set(o.played.flat()),own=new Set(o.hand.filter(c=>!o.selected.includes(c))),handSet=new Set(o.hand);
  const outside=new Set(Array.from({length:52},(_,c)=>c).filter(c=>!handSet.has(c)&&!played.has(c))),sent=new Set(o.sent.filter(c=>outside.has(c)));
  const play=o.phase==='play',lead=o.n?E.suit(o.trick[0]):-1,high=o.n?E.rank(o.trick[E.winningIndex(o.trick)]):0,pts=o.trick.reduce((a,c)=>a+E.penalty(c),0);
  const card=legal.map(c=>{
    const s=E.suit(c),r=E.rank(c),follow=play&&o.n>0&&s===lead;
    const count=(set,rel=0)=>{let n=0;for(let k=13*s;k<13*s+13;k++)if(set.has(k)&&(rel===0||(rel<0?k<c:k>c)))n++;return n;};
    const points=set=>{let n=0;for(let k=13*s;k<13*s+13;k++)if(set.has(k))n+=E.penalty(k);return n;};
    const hand=count(own),lo=count(own,-1),hi=count(own,1),outLo=count(outside,-1),outHi=count(outside,1);
    let canFollow=0,voidFollow=0;if(play)for(let p=1;p<=3-o.n;p++){if(o.voids[p]&(1<<s))voidFollow++;else canFollow++;}
    const x=[...Array.from({length:4},(_,i)=>Number(s===i)),r/12,Number(c===E.QS),Number(c===E.TWO_C),E.penalty(c)/13,
      hand/13,lo/12,hi/12,outLo/12,outHi/12,count(outside)/13,count(played,-1)/12,count(played,1)/12,count(sent,-1)/12,count(sent,1)/12,
      Number(o.received.includes(c)),Number(hand===1),Number(!hi),Number(!lo),Number(!outHi),Number(!outLo),...o.voids.slice(1).map(m=>Number(Boolean(m&(1<<s)))),
      canFollow/3,voidFollow/3,Number(follow),Number(play&&(!o.n||(follow&&r>high))),follow?(r-high)/12:0,follow?high/12:0,Number(play&&o.n>0&&!follow),pts/26,
      Number(outside.has(E.QS)),Number(handSet.has(E.QS)),points(own)/26,points(outside)/26,o.selected.filter(k=>E.suit(k)===s).length/3];
    check(x.length===AF,'Card feature schema mismatch.');return [c,x.map(f)];
  });
  return {...state,card};
}
function scores(w,o){
  const x=encode(o);check(x.card.length,'No legal neural action.');
  const a=w.slice(B1,B1+H1),b=w.slice(B2,B2+H2),base=w.slice(BH,BH+AH);
  const accum=(dst,start,v)=>{for(let j=0;j<dst.length;j++)dst[j]=f(dst[j]+f(v*w[start+j]));};
  const act=x=>x>0?x:f(leak*x);
  for(let k=0;k<x.indices.length;k++)accum(a,W1+x.indices[k]*H1,x.values[k]);
  for(let i=0;i<H1;i++)a[i]=act(a[i]);
  for(let i=0;i<H1;i++)accum(b,W2+i*H2,a[i]);
  for(let i=0;i<H2;i++)b[i]=act(b[i]);
  for(let i=0;i<H2;i++)accum(base,WC+i*AH,b[i]);
  return x.card.map(([c,features])=>{const h=base.slice();for(let i=0;i<AF;i++)if(features[i]!==0)accum(h,WA+i*AH,features[i]);let z=w[BO];for(let j=0;j<AH;j++)z=f(z+f(act(h[j])*w[WO+j]));check(Number.isFinite(z),'Nonfinite v0.2 action score.');return {card:c,logit:z};});
}
function choose(w,o){const legal=E.legal(o);check(legal.length,'No legal neural action.');if(legal.length===1)return legal[0];const a=scores(w,o);let best=a[0];for(const x of a)if(x.logit>best.logit)best=x;return best.card;}
const api=Object.freeze({load,encode});
if(typeof module==='object'&&module.exports)module.exports=api;else root.HeartsNeural2=api;
})(globalThis);
