/* Neural v0.1, feature schema 1. Keep arithmetic aligned with net.hpp (-ffp-contract=off). */
(function(root){
'use strict';
const E=typeof module==='object'&&module.exports?require('../engine.js'):root.Hearts;
const INPUT=725,H1=128,H2=64,OUTPUT=52,SCHEMA=1;
const W1=0,B1=INPUT*H1,W2=B1+H1,B2=W2+H1*H2,W3=B2+H2,B3=W3+OUTPUT*H2,NP=B3+OUTPUT;
const HEADER=60, LENGTH=HEADER+4*NP, f=Math.fround;
function requireOK(ok,message){if(!ok)throw new Error(message);}
function load(base64){
  requireOK(typeof base64==='string'&&base64.length===4*Math.ceil(LENGTH/3),'Missing or incorrect neural weight length; run neural/export-weights.py.');
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),d=new DataView(bytes.buffer);
  requireOK(bytes.length===LENGTH&&String.fromCharCode(...bytes.subarray(0,8))==='HEARTSW1','Invalid neural weight header or length.');
  [1,SCHEMA,INPUT,H1,H2,OUTPUT,NP].forEach((x,i)=>requireOK(d.getUint32(8+4*i,true)===x,'Incompatible neural weight schema.'));
  const w=new Float32Array(NP);
  for(let i=0;i<NP;i++){w[i]=d.getFloat32(HEADER+4*i,true);requireOK(Number.isFinite(w[i]),'Nonfinite neural weight.');}
  const meta=Object.freeze({seed:d.getBigUint64(36,true).toString(),games:d.getBigUint64(44,true).toString(),step:d.getBigUint64(52,true).toString()});
  // The closure owns the weights. Consumers cannot change them during a match.
  return Object.freeze({meta,choose:o=>choose(w,o),scores:o=>scores(w,o)});
}
function encode(o){
  requireOK(o.actor===0&&(o.phase==='pass'||o.phase==='play'),'Neural policy needs the acting observation.');
  const indices=[],values=[];let k=0;
  const add=x=>{if(x!==0){indices.push(k);values.push(f(x));}k++;};
  const plane=cards=>{for(const c of cards.slice().sort((a,b)=>a-b)){indices.push(k+c);values.push(1);}k+=52;};
  plane(o.hand);plane(o.selected);plane(o.sent);plane(o.received);
  o.played.forEach(plane);
  const t=[[],[],[],[]];for(let i=0;i<o.n;i++)t[(o.leader+i)%4]=[o.trick[i]];t.forEach(plane);
  plane(E.legal(o));
  o.scores.forEach(x=>add(x/100));o.captured.forEach(x=>add(x/26));o.sizes.forEach(x=>add(x/13));
  for(const m of o.voids)for(let s=0;s<4;s++)add(Number(Boolean(m&(1<<s))));
  for(let i=0;i<4;i++)add(Number(o.direction===i));
  add(Number(o.phase==='pass'));add(Number(o.phase==='play'));
  for(let i=0;i<4;i++)add(Number(o.leader===i));
  for(let i=0;i<4;i++)add(Number(o.n===i));
  add(Number(o.broken));add(o.tricks/13);
  for(let s=0;s<4;s++)add(o.hand.filter(c=>E.suit(c)===s).length/13);
  add(o.trick.reduce((sum,c)=>sum+E.penalty(c),0)/26);
  requireOK(k===INPUT,'Neural feature schema mismatch.');return {indices,values};
}
const leak=f(.01);
function forward(w,x){
  const a=w.slice(B1,B1+H1),b=w.slice(B2,B2+H2);
  for(let k=0;k<x.indices.length;k++){
    const start=W1+x.indices[k]*H1,v=x.values[k];
    for(let j=0;j<H1;j++)a[j]=f(a[j]+f(v*w[start+j]));
  }
  for(let i=0;i<H1;i++)if(a[i]<=0)a[i]=f(leak*a[i]);
  for(let i=0;i<H1;i++){
    const start=W2+i*H2,v=a[i];for(let j=0;j<H2;j++)b[j]=f(b[j]+f(v*w[start+j]));
  }
  for(let j=0;j<H2;j++)if(b[j]<=0)b[j]=f(leak*b[j]);return b;
}
function scores(w,o){
  const legal=E.legal(o).sort((a,b)=>a-b);requireOK(legal.length,'No legal neural action.');
  const a=forward(w,encode(o));
  return legal.map(c=>{let z=w[B3+c],start=W3+c*H2;for(let j=0;j<H2;j++)z=f(z+f(a[j]*w[start+j]));requireOK(Number.isFinite(z),'Nonfinite neural action score.');return {card:c,logit:z};});
}
function choose(w,o){
  const legal=E.legal(o);requireOK(legal.length,'No legal neural action.');if(legal.length===1)return legal[0];
  const a=scores(w,o);let best=a[0];for(const x of a)if(x.logit>best.logit)best=x;return best.card;
}
const api=Object.freeze({load,encode});
if(typeof module==='object'&&module.exports)module.exports=api;else root.HeartsNeural=api;
})(globalThis);
