/* Hearts v0.2.0. Browser mirror of hearts.hpp; test.cjs checks native parity. */
(function(root){
'use strict';
const C=0,D=1,S=2,H=3,QS=36,TWO_C=0;
const suit=c=>Math.floor(c/13),rank=c=>c%13;
const penalty=c=>c===QS?13:suit(c)===H?1:0;
const sorted=a=>a.slice().sort((x,y)=>x-y);
const four=()=>[[],[],[],[]], zero=()=>[0,0,0,0];
const finished=s=>Math.max(...s)>=100;
const winners=s=>finished(s)?s.flatMap((v,p)=>v===Math.min(...s)?[p]:[]):[];
function require(ok,msg){if(!ok)throw Error(msg);}
function settle(before,raw){
  require(before.length===4&&raw.length===4&&before.every(x=>Number.isInteger(x)&&x>=0&&x<100)&&raw.every(x=>Number.isInteger(x)&&x>=0&&x<=26)&&raw.reduce((a,b)=>a+b,0)===26,'invalid round scores');
  const moon=raw.indexOf(26);
  if(moon<0)return before.map((v,p)=>v+raw[p]);
  const after=before.map((v,p)=>v+(p===moon?0:26));
  return finished(after)&&!winners(after).includes(moon)?before.map((v,p)=>v-(p===moon?26:0)):after;
}
function winningIndex(t){let w=0;for(let i=1;i<t.length;i++)if(suit(t[i])===suit(t[0])&&rank(t[i])>rank(t[w]))w=i;return w;}
function legal(o){
  if(o.actor!==0)return [];
  if(o.phase==='pass')return o.hand.filter(c=>!o.selected.includes(c));
  if(o.phase!=='play')return [];
  const h=o.hand;
  if(o.tricks===0&&o.n===0)return h.filter(c=>c===TWO_C);
  if(o.n){const follow=h.filter(c=>suit(c)===suit(o.trick[0]));if(follow.length)return follow;
    if(o.tricks===0&&h.some(c=>!penalty(c)))return h.filter(c=>!penalty(c));
  }else if(!o.broken&&h.some(c=>suit(c)!==H))return h.filter(c=>suit(c)!==H);
  return h.slice();
}
class Rng {
  constructor(seed){this.s=(seed>>>0)||0x9e3779b9;}
  next(){let x=this.s;x^=x<<13;x^=x>>>17;x^=x<<5;return this.s=x>>>0;}
  below(n){require(Number.isInteger(n)&&n>0,'empty random choice');const limit=4294967295-4294967295%n;let x;do{x=this.next()-1;}while(x>=limit);return x%n;}
}
function deal(r){const d=Array.from({length:52},(_,i)=>i);for(let i=51;i>0;i--){const j=r.below(i+1);[d[i],d[j]]=[d[j],d[i]];}return d;}
class Game {
  constructor(){this.phase='between';this.round=-1;this.actor=-1;this.scores=zero();this.raw=zero();}
  start(deck){
    require(this.phase==='between','cannot deal now');require(deck.length===52&&new Set(deck).size===52&&deck.every(c=>Number.isInteger(c)&&c>=0&&c<52),'invalid deck');
    this.round++;this.direction=[1,3,2,0][this.round%4];this.actor=0;this.leader=-1;this.tricks=0;this.broken=false;
    this.raw=zero();this.hands=four();this.selected=four();this.sent=four();this.received=four();this.played=four();this.voids=zero();this.trick=[];this.history=[];this.seats=[];
    deck.forEach((c,i)=>this.hands[i%4].push(c));this.hands=this.hands.map(sorted);
    if(this.direction)this.phase='pass';else this.beginPlay();
  }
  beginPlay(){this.phase='play';this.actor=this.leader=this.hands.findIndex(h=>h.includes(TWO_C));}
  observe(p){
    require(Number.isInteger(p)&&p>=0&&p<4&&this.round>=0,'invalid observation');
    const rel=s=>s<0?-1:(s-p+4)%4,rot=a=>Array.from({length:4},(_,i)=>a[(i+p)%4]);
    return {phase:this.phase,round:this.round,direction:this.direction,actor:rel(this.actor),leader:rel(this.leader),tricks:this.tricks,n:this.trick.length,broken:this.broken,
      hand:this.hands[p].slice(),selected:sorted(this.selected[p]),sent:sorted(this.sent[p]),received:sorted(this.received[p]),scores:rot(this.scores),captured:rot(this.raw),sizes:rot(this.hands.map(h=>h.length)),played:rot(this.played).map(sorted),voids:rot(this.voids),trick:this.trick.slice(),history:this.history.slice(),seats:this.seats.map(rel)};
  }
  act(c){
    const p=this.actor;require(p>=0&&legal(this.observe(p)).includes(c),'illegal card');
    if(this.phase==='pass'){
      this.selected[p].push(c);if(this.selected[p].length<3)return;
      if(p<3){this.actor++;return;}
      this.sent=this.selected.map(sorted);for(let q=0;q<4;q++)this.received[(q+this.direction)%4]=this.sent[q].slice();
      this.hands=this.hands.map((h,q)=>sorted(h.filter(x=>!this.sent[q].includes(x)).concat(this.received[q])));
      this.selected=four();this.beginPlay();return;
    }
    if(this.trick.length&&suit(c)!==suit(this.trick[0]))this.voids[p]|=1<<suit(this.trick[0]);
    this.hands[p]=this.hands[p].filter(x=>x!==c);this.played[p].push(c);this.history.push(c);this.seats.push(p);this.trick.push(c);
    if(suit(c)===H)this.broken=true;
    if(this.trick.length<4){this.actor=(p+1)%4;return;}
    const w=(this.leader+winningIndex(this.trick))%4;this.raw[w]+=this.trick.reduce((a,x)=>a+penalty(x),0);
    this.tricks++;this.trick=[];this.actor=this.leader=w;
    if(this.tricks===13){this.scores=settle(this.scores,this.raw);this.phase=finished(this.scores)?'end':'between';this.actor=this.leader=-1;}
  }
}
function randomCard(o,r){const a=legal(o);return a[r.below(a.length)];}
function heuristic(o){
  const a=legal(o);require(a.length,'no legal move');let best=-1,bv=-100000;
  const high=o.n?rank(o.trick[winningIndex(o.trick)]):-1,lead=o.n?suit(o.trick[0]):-1,pts=o.trick.reduce((x,c)=>x+penalty(c),0);
  for(const c of a){const s=suit(c),r=rank(c);let v;
    if(o.phase==='pass'){const len=o.hand.filter(x=>!o.selected.includes(x)&&suit(x)===s).length;v=4*r+4*(13-len)+(s===H?8:0);if(c===QS)v+=100;if(s===S&&r>=11)v+=80;}
    else if(!o.n){v=-5*r-(s===H?12:0);if(s===S&&!o.hand.includes(QS)&&r<10)v+=12;}
    else if(s!==lead){v=5*r+20*penalty(c);if(s===S&&r>=11)v+=25;}
    else if(r<high)v=100+5*r+20*penalty(c);
    else if(o.n===3&&pts+penalty(c)===0)v=60+3*r;
    else v=-5*r-20*penalty(c);
    if(v>bv){bv=v;best=c;}
  }return best;
}
const api={C,D,S,H,QS,TWO_C,suit,rank,penalty,finished,winners,settle,winningIndex,legal,Rng,deal,Game,randomCard,heuristic};
if(typeof module==='object'&&module.exports)module.exports=api;else root.Hearts=api;
})(globalThis);
