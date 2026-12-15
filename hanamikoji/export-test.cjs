"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO,O=globalThis.HanamikojiOnline,C=globalThis.HanamikojiTurnCodec;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(78619);
const names=["Heuristic v0.1","Action-aware v0.2","Search v0.3","Information-set v0.4","Adaptive search v0.5"];
const room="a3ed31ef0d498c34f8e05b91f230d102";let bot=0,human=0,pending=0,multi=0,min=Infinity,max=0,total=0;
const reject=(fn,m)=>{let failed=false;try{fn();}catch{failed=true;}check(failed,m);};
function verify(level,state,archive,selected,seed,online){
  const fragment=I.exportGame(level,state,archive,selected,seed,online),r=I.restore(fragment);
  check(/^#game=1\.[A-Za-z0-9_-]+$/.test(fragment),"Only the compact fragment");
  check(r.level===level&&r.decisionSeed===seed&&eq(r.selected,selected)&&eq(r.state,state)&&eq(r.archive,archive)&&eq(r.online,online||undefined),"Exact exported match");
  const json=online?O.encode(online,state,archive,selected,seed):S.encode(level,state,archive,null,selected,seed),old=I.restore(json);
  check(eq(old.state,r.state)&&eq(old.archive,r.archive),"Old autosaves");
  check(eq(I.restore("https://example.test/"+fragment).state,state),"Full URL import");
  check(eq(old.replay.locations(),r.replay.locations()),"Replay locations");
  for(const p of old.replay.locations())check(eq(old.replay.get(p.round,p.step,true),r.replay.get(p.round,p.step,true)),"Replay frames");
  check(I.exportGame(r.level,r.state,r.archive,r.selected,r.decisionSeed,r.online)===fragment,"Deterministic notation");
  if(online)human++;else{bot++;min=Math.min(min,fragment.length);max=Math.max(max,fragment.length);total+=fragment.length;}
  return fragment;
}
for(let g=0;g<35;g++){
 const level="0."+(g%5+1);let s=E.newGame(rng,g%2),archive=[];
 while(true){
  const available=s.phase==="act"&&s.turn===0?[1,2,3,4].filter(k=>!s.used[0].includes(k)&&k<=s.hands[0].length):[];
  const selection=s.hands[0].slice(0,available.length?Math.floor(rng()*(Math.max(...available)+1)):0).reverse(),seed=Math.floor(rng()*0x100000000);
  const fragment=verify(level,s,archive,selection,seed,null);
  const m={room,seat:g%2,mode:g%3===0?"live":"links"};
  verify("human",s,archive,selection,seed,m);
  if(s.phase==="choose")pending++;
  if(s.round>1)multi++;
  if(s.phase==="gameOver"){
    const i=fragment.length-4,bad=fragment.slice(0,i)+(fragment[i]==="A"?"B":"A")+fragment.slice(i+1);
    reject(()=>I.restore(bad),"Corrupted export rejected");
    reject(()=>I.restore(fragment.slice(0,-4)),"Truncated export rejected");
    const older=I.restore(I.copy("1.2.0",names[g%5],level,s,archive,selection,seed));check(eq(older.state.owners,s.owners),"Older completed history");
    break;
  }
  if(s.phase==="roundEnd"){if(s.round===4)break;archive.push(E.view(s,0));s=E.nextRound(s,rng);continue;}
  if(s.phase==="choose")E.choose(s,1-s.pending.actor,Math.floor(rng()*s.pending.groups.length));
  else{const moves=E.legalMoves(E.view(s,s.turn)),m=moves[Math.floor(rng()*moves.length)];E.play(s,s.turn,m.action,m.cards);}
 }
}
check(bot>0&&human>0&&pending>0&&multi>0,"Coverage");
console.log("Passed compact export tests",{bot,human,pending,multi,min,max,average:Math.round(total/bot)});
