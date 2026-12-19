"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO,O=globalThis.HanamikojiOnline,C=globalThis.HanamikojiTurnCodec;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(78619);
const room="a3ed31ef0d498c34f8e05b91f230d102";let bot=0,human=0,pending=0,multi=0,min=Infinity,max=0,total=0;
const reject=(fn,m)=>{let failed=false;try{fn();}catch{failed=true;}check(failed,m);};
function verify(level,state,archive,selected,seed,online){
  const fragment=I.exportGame(level,state,archive,selected,seed,online),r=I.restore(fragment);
  check(/^2\.[A-Za-z0-9_-]+$/.test(fragment),"Only the compact game code");
  check(r.level===level&&r.decisionSeed===seed&&eq(r.selected,selected)&&eq(r.state,state)&&eq(r.archive,archive)&&eq(r.online,online||undefined),"Exact exported match");
  const json=online?O.encode(online,state,archive,selected,seed):S.encode(level,state,archive,null,selected,seed),old=I.restore(json);
  check(eq(old.state,r.state)&&eq(old.archive,r.archive),"Old autosaves");
  for(const wrapped of ["#"+fragment,"#game="+fragment,"game="+fragment,"https://example.test/#"+fragment,"https://example.test/#game="+fragment])
    check(eq(I.restore(wrapped).state,state),"Bare code and legacy URL wrappers");
  check(eq(old.replay.locations(),r.replay.locations()),"Replay locations");
  for(const p of old.replay.locations())check(eq(old.replay.get(p.round,p.step),r.replay.get(p.round,p.step)),"Replay frames");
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
    break;
  }
  if(s.phase==="roundEnd"){if(s.round===4)break;archive.push(E.view(s,0));s=E.nextRound(s,rng);continue;}
  if(s.phase==="choose")E.choose(s,1-s.pending.actor,Math.floor(rng()*s.pending.groups.length));
  else{const moves=E.legalMoves(E.view(s,s.turn)),m=moves[Math.floor(rng()*moves.length)];E.play(s,s.turn,m.action,m.cards);}
 }
}
check(bot>0&&human>0&&pending>0&&multi>0,"Coverage");
console.log("Passed compact export tests",{bot,human,pending,multi,min,max,average:Math.round(total/bot)});

  // Format 2 is stable; format 3 binds provenance to actual neural decisions.
  const fixture=require("./recorded-games.json");
  for(const game of fixture){
    const r=I.restore(game.fragment);
    check(I.exportGame(r.players,r.state,r.archive,r.selected,r.decisionSeed,r.online,r.neuralMoves)===game.fragment,"Old recorded game codes unchanged");
  }
  const oldNeural=I.restore("2.9rdOXawUKttBMfJ3e1wQsAoBAgiGhgmEaOUymr5VMzgARxRR4AQgwgCpQg");
  const {players,state,archive,selected,decisionSeed}=oldNeural;
  const rounds=[...archive,state];
  const neuralMoves=rounds.flatMap(r=>r.events.flatMap((e,i)=>e.kind!=="score"&&players[e.player]==="0.6"?[[r.round,i+1,(r.round+i)%2?"0.5":"0.6"]]:[]));
  // Include one unknown historical move in a mixed-provenance game.
  neuralMoves.shift();
  const code3=I.exportGame(players,state,archive,selected,decisionSeed,null,neuralMoves);
  check(code3.startsWith("3."),"New provenance uses format 3");
  const roundtrip=I.restore(code3);
  check(eq(roundtrip.neuralMoves,neuralMoves)&&eq(roundtrip.state,state)&&eq(roundtrip.archive,archive),"Format 3 roundtrip");
  check(I.exportGame(roundtrip.players,roundtrip.state,roundtrip.archive,roundtrip.selected,roundtrip.decisionSeed,null,roundtrip.neuralMoves)===code3,"Format 3 deterministic notation");
  for(const wrapped of ["#"+code3,"#game="+code3,"game="+code3,"https://example.test/#"+code3])check(eq(I.restore(wrapped).neuralMoves,neuralMoves),"Format 3 URL wrappers");
  check(eq(S.restore(S.encode(players,state,archive,null,selected,decisionSeed,neuralMoves)).neuralMoves,neuralMoves),"Autosave provenance");
  check(oldNeural.neuralMoves.length===0&&I.exportGame(players,state,archive,selected,decisionSeed)==="2.9rdOXawUKttBMfJ3e1wQsAoBAgiGhgmEaOUymr5VMzgARxRR4AQgwgCpQg","Legacy neural code unchanged");
  reject(()=>I.exportGame(players,state,archive,selected,decisionSeed,null,[neuralMoves[0],neuralMoves[0]]),"Duplicate provenance rejected");
  reject(()=>I.exportGame(players,state,archive,selected,decisionSeed,null,[[1,13,"0.6"]]),"Scoring event provenance rejected");
  const invalid=rounds[0].events.findIndex(e=>e.kind!=="score"&&players[e.player]!=="0.6")+1;
  reject(()=>I.exportGame(players,state,archive,selected,decisionSeed,null,[[1,invalid,"0.6"]]),"Non-neural actor provenance rejected");
  reject(()=>I.exportGame(players,state,archive,selected,decisionSeed,null,[[1,1,"0.4"]]),"Invalid provenance controller rejected");
  const corrupt=code3.slice(0,-4)+(code3.at(-4)==="A"?"B":"A")+code3.slice(-3);
  reject(()=>I.restore(corrupt),"Format 3 checksum detects provenance corruption");
  reject(()=>I.restore("2."+code3.slice(2)),"Format 3 cannot be silently decoded as format 2");
  console.log("Passed format 2 compatibility, format 3 provenance and malformed metadata checks.");

  // Score metadata is optional; old game codes and neural provenance remain intact.
  const series=[3,7],code5=I.exportGame(players,state,archive,selected,decisionSeed,null,neuralMoves,series),seriesRoundtrip=I.restore(code5);
  check(code5.startsWith("5.")&&eq(seriesRoundtrip.series,series)&&eq(seriesRoundtrip.neuralMoves,neuralMoves)&&eq(seriesRoundtrip.state,state),"Format 5 preserves local series and neural provenance");
  check(I.exportGame(seriesRoundtrip.players,seriesRoundtrip.state,seriesRoundtrip.archive,seriesRoundtrip.selected,seriesRoundtrip.decisionSeed,null,seriesRoundtrip.neuralMoves,seriesRoundtrip.series)===code5,"Format 5 deterministic notation");
  const unverified=I.restore(I.exportGame(players,state,archive,selected,decisionSeed,null,[],series));
  check(eq(unverified.series,series)&&unverified.neuralMoves.length===0,"Format 5 preserves unverified neural moves");
  check(eq(S.restore(S.encode(players,state,archive,null,selected,decisionSeed,neuralMoves,series)).series,series),"Local series autosave roundtrip");
  check(eq(S.matchScore(series,{phase:"gameOver",winner:0}),[4,7])&&eq(series,[3,7])&&eq(S.matchScore(series,{phase:"roundEnd",winner:null}),series),"Current win derived without mutating prior score");
  reject(()=>S.seriesScore([2,-1]),"Negative score rejected");
  reject(()=>S.seriesScore([1,2,3]),"Extra score rejected");
  console.log("Passed series score and format 5 compatibility tests.");
