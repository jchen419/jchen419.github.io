"use strict";
// Versioned, compact local save. Rebuild each round through legal engine
// transitions, including all historical observations, rather than saving DOM
// or redundant replay snapshots. No storage access in this module.
globalThis.HanamikojiSave=(function(E){
  const key="hanamikoji.match.v2",legacyKey="hanamikoji.match.v1",equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const check=(ok,m)=>{if(!ok)throw Error("Invalid saved match: "+m);};
  const isSeed=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
  const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  function randomSeed(){
    if(globalThis.crypto&&typeof globalThis.crypto.getRandomValues==="function"){
      try{return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];}catch{}
    }
    return Math.floor(Math.random()*4294967296);
  }
  function completeRecord(v){
    check(v.phase==="roundEnd"&&v.revealedDeal,"archived round");
    return {round:v.round,starter:v.starter,initialHands:v.revealedDeal.initialHands,draws:v.revealedDeal.draws,
      deck:[],removed:v.revealedUnused,secret:v.revealedSecrets,discard:v.revealedDiscards,events:v.events};
  }
  function currentRecord(s){
    return {round:s.round,starter:s.starter,initialHands:s.initialHands,draws:s.draws,deck:s.deck,
      removed:s.removed,secret:s.secret,discard:s.discard,events:s.events};
  }
  const controllerTypes=Object.freeze(["local","0.1","0.2","0.3","0.4","0.5","remote","0.6"]);
  const controllers=value=>Array.isArray(value)?value.slice():["local",value==="human"?"remote":value];
  const validPlayers=p=>Array.isArray(p)&&p.length===2&&p.every(x=>controllerTypes.includes(x))&&(!p.includes("remote")||(p[0]==="local"&&p[1]==="remote"));
  // Optional, chronological [round, 1-based move, actual controller] entries.
  // Missing entries on older neural games are deliberately unverified.
  function validateNeuralMoves(players,rounds,moves=[]){
    check(Array.isArray(moves),"neural provenance");
    const seen=new Set();
    for(const m of moves){
      check(Array.isArray(m)&&m.length===3&&Number.isInteger(m[0])&&m[0]>=1&&Number.isInteger(m[1])&&m[1]>=1&&["0.5","0.6"].includes(m[2]),"neural provenance entry");
      const e=rounds[m[0]-1]?.events[m[1]-1],k=m[0]+":"+m[1];
      check(e&&e.kind!=="score"&&players[e.player]==="0.6"&&!seen.has(k),"neural provenance decision");
      seen.add(k);
    }
    return moves.map(m=>m.slice()).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  }
  function actualController(configured,moves,round,step,replay=null,seat=null){
    if(configured!=="0.6")return configured;
    const actual=(moves??[]).find(m=>m[0]===round&&m[1]===step)?.[2];
    if(actual)return actual;
    // A unique legal move needs no inference. Infer this fact from the
    // preceding observation rather than inventing a neural provenance entry.
    // Older explicitly recorded inference/fallback entries remain intact.
    const v=seat===null?null:replay?.get(round,step-1,seat)?.human;
    return v&&E.decisionMoves(v).length===1?"forced":null;
  }
  function neuralSummary(players,rounds,moves=[],replay=null){
    const out=players.flatMap((p,seat)=>p==="0.6"?[{seat,neural:0,fallback:0,unverified:0}]:[]);
    const recorded=new Map(moves.map(([r,s,c])=>[r+":"+s,c]));
    for(const r of rounds)r.events.forEach((e,i)=>{
      const counts=out.find(x=>x.seat===e.player);
      if(e.kind==="score"||!counts)return;
      const actual=recorded.get(r.round+":"+(i+1))??actualController("0.6",[],r.round,i+1,replay,e.player);
      if(actual==="forced"){counts.forced=(counts.forced??0)+1;return;}
      counts[actual==="0.6"?"neural":actual==="0.5"?"fallback":"unverified"]++;
    });
    return out;
  }
  // Prior completed games only; derive the current game's win from state.
  // This makes repeated renders, replays and restored results idempotent.
  function seriesScore(value=[0,0]){
    check(Array.isArray(value)&&value.length===2&&value.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff),"series score");
    return value.slice();
  }
  function matchScore(prior,state){
    const score=seriesScore(prior);
    if(state?.phase==="gameOver"&&(state.winner===0||state.winner===1))score[state.winner]++;
    return seriesScore(score);
  }
  function encode(players,state,archive,selectedAction,selected,decisionSeed,neuralMoves=[],series=[0,0]){
    players=controllers(players);check(validPlayers(players),"player controllers");
    const rounds=[...archive.map(completeRecord),currentRecord(state)],moves=validateNeuralMoves(players,rounds,neuralMoves);
    const prior=seriesScore(series);
    return JSON.stringify({schema:2,players,decisionSeed,selectedAction,selected,rounds,...(moves.length?{neuralMoves:moves}:{}),...(prior.some(Boolean)?{series:prior}:{})});
  }
  // One-time migration of browser autosaves, not a second live save format.
  function migrate(text){
    const data=JSON.parse(text);
    if(data.online===1){data.match=JSON.parse(migrate(JSON.stringify(data.match)));return JSON.stringify(data);}
    if(data.schema!==1)return text;
    return JSON.stringify({...data,schema:2,players:controllers(data.level),level:undefined});
  }
  const pair=a=>Array.isArray(a)&&a.length===2&&a.every(Array.isArray);
  const id=n=>Number.isInteger(n)&&n>=0&&n<21;
  function rebuild(r,round,owners,replay){
    check(r&&r.round===round&&(r.starter===0||r.starter===1),"round or starter");
    check(pair(r.initialHands)&&r.initialHands.every(h=>h.length===6),"initial hands");
    check(pair(r.draws)&&r.draws.every(d=>d.length<=4)&&Array.isArray(r.deck),"draws");
    check(pair(r.secret)&&r.secret.every(a=>a.length<=1)&&pair(r.discard)&&r.discard.every(a=>a.length<=2),"hidden cards");
    check(Array.isArray(r.events)&&r.events.length<=13,"events");
    const n=r.draws[0].length+r.draws[1].length,draws=[];
    check(n>=1&&n+r.deck.length===8,"deck size");
    for(let i=0;i<n;i++){const p=(r.starter+i)%2;draws.push(r.draws[p][Math.floor(i/2)]);}
    const deck=r.deck.concat(draws.slice().reverse());
    const all=[r.removed,...r.initialHands.flat(),...deck];
    check(all.length===21&&all.every(id)&&new Set(all).size===21,"card conservation");
    const s={round,starter:r.starter,turn:r.starter,owners:owners.slice(),hands:r.initialHands.map(h=>h.slice()),
      deck,removed:r.removed,used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],pending:null,
      phase:"act",winner:null,events:[],initialHands:r.initialHands.map(h=>h.slice()),draws:[[],[]]};
    const first=s.deck.pop();s.hands[s.starter].push(first);s.draws[s.starter].push(first);
    replay.record(s);
    for(const e of r.events){
      check(e&&typeof e.kind==="string","event kind");
      if(e.kind==="score")continue; // generated automatically by the engine
      if(e.kind==="hidden"){
        check((e.player===0||e.player===1)&&(e.action===1||e.action===2),"hidden action");
        E.play(s,e.player,e.action,(e.action===1?r.secret:r.discard)[e.player]);
      }else if(e.kind==="offer"){
        check((e.player===0||e.player===1)&&(e.action===3||e.action===4)&&Array.isArray(e.groups),"offer");
        E.play(s,e.player,e.action,e.groups.flat());
      }else if(e.kind==="choice"){
        check(s.pending&&Array.isArray(e.taken),"choice");
        const i=s.pending.groups.findIndex(g=>equal(g,e.taken));
        E.choose(s,e.player,i);
      }else throw Error("Invalid saved match: unknown event");
      replay.record(s);
    }
    check(equal(s.events,r.events)&&equal(s.draws,r.draws)&&equal(s.deck,r.deck)&&
      equal(s.secret,r.secret)&&equal(s.discard,r.discard),"inconsistent round history");
    return s;
  }
  function restore(text){
    const data=JSON.parse(text);
    check(data&&data.schema===2&&validPlayers(data.players)&&isSeed(data.decisionSeed),"schema or players");
    check(Array.isArray(data.rounds)&&data.rounds.length>0,"rounds");
    const replay=globalThis.HanamikojiReplay.create(),archive=[];
    let owners=Array(7).fill(null),state=null;
    data.rounds.forEach((r,i)=>{
      if(state)check(state.phase==="roundEnd"&&r.starter===1-state.starter,"round transition");
      state=rebuild(r,i+1,owners,replay);
      owners=state.owners.slice();
      if(i<data.rounds.length-1){check(state.phase==="roundEnd","past round");archive.push(E.view(state,0));}
    });
    let selectedAction=null,selected=[];
    const a=data.selectedAction,c=data.selected,p=state.turn,canSelect=data.players[p]==="local";
    if(state.phase==="act"&&canSelect&&Number.isInteger(a)&&a>=1&&a<=4&&!state.used[p].includes(a)&&
      state.hands[p].length>=a&&Array.isArray(c)&&c.length<=a&&new Set(c).size===c.length&&c.every(x=>state.hands[p].includes(x))){
      selectedAction=a;selected=c.slice();
    }else if(a===null&&state.phase==="act"&&canSelect&&Array.isArray(c)){
      // Card-first saves retain selection order, without a preselected action.
      const max=Math.max(0,...[1,2,3,4].filter(k=>!state.used[p].includes(k)&&state.hands[p].length>=k));
      if(c.length<=max&&new Set(c).size===c.length&&c.every(x=>state.hands[p].includes(x)))selected=c.slice();
    }
    const neuralMoves=validateNeuralMoves(data.players,data.rounds,data.neuralMoves===undefined?[]:data.neuralMoves);
    const series=seriesScore(data.series);
    return {...(series.some(Boolean)?{series}:{}),neuralMoves,players:data.players.slice(),level:data.players[1]==="remote"?"human":data.players[1],decisionSeed:data.decisionSeed,state,archive,replay,selectedAction,selected};
  }
  return Object.freeze({key,legacyKey,rng,randomSeed,encode,restore,migrate,controllers,validPlayers,controllerTypes,validateNeuralMoves,actualController,neuralSummary,seriesScore,matchScore});
})(globalThis.Hanamikoji);
