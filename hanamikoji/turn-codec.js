"use strict";
// Shared compact game notation: exact deals and ranked legal decisions.
// Turn v2 transfers the seat; Game v2 preserves the exporting player and save metadata.
globalThis.HanamikojiTurnCodec=(function(E,S){
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",check=(ok,m)=>{if(!ok)throw Error("Invalid compact turn link: "+m);};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),width=n=>Math.ceil(Math.log2(n));
  const factorial=Array.from({length:22},(_,i)=>BigInt(i)).reduce((a,b)=>b===0n?a:a*b,1n);
  function writer(){
    const bytes=[];let count=0;
    function put(value,n){
      const v=BigInt(value);check(n>=0&&v>=0n&&v<(1n<<BigInt(n)),"out-of-range field");
      for(let i=n-1;i>=0;i--){if(count%8===0)bytes.push(0);bytes[bytes.length-1]|=Number((v>>BigInt(i))&1n)<<(7-count%8);count++;}
    }
    return {put,bytes};
  }
  function reader(bytes){
    let count=0;
    function get(n){
      check(count+n<=bytes.length*8,"truncated data");let v=0n;
      for(let i=0;i<n;i++){v=(v<<1n)|BigInt((bytes[count>>3]>>(7-count%8))&1);count++;}
      return v;
    }
    function end(){const left=bytes.length*8-count;check(left<8&&get(left)===0n,"trailing data");}
    return {get,num:n=>Number(get(n)),end};
  }
  function base64(bytes){
    let value=0,bits=0,out="";
    for(const c of bytes){value=(value<<8)|c;bits+=8;while(bits>=6){bits-=6;out+=alphabet[(value>>>bits)&63];}value&=(1<<bits)-1;}
    if(bits)out+=alphabet[(value<<(6-bits))&63];return out;
  }
  function unbase64(s){
    check(typeof s==="string"&&s.length>0&&s.length<=1500000&&s.length%4!==1&&/^[A-Za-z0-9_-]+$/.test(s),"invalid encoding");
    let value=0,bits=0,out=[];
    for(const c of s){value=(value<<6)|alphabet.indexOf(c);bits+=6;if(bits>=8){bits-=8;out.push((value>>>bits)&255);}value&=(1<<bits)-1;}
    check(value===0&&base64(out)===s,"noncanonical encoding");return out;
  }
  // CRC-16/CCITT detects accidental corruption; it is not authentication.
  function crc(bytes){let c=65535;for(const b of bytes){c^=b<<8;for(let k=0;k<8;k++)c=((c<<1)^((c&32768)?4129:0))&65535;}return c;}
  const identity=()=>Array.from({length:21},(_,i)=>i);
  function rankDeal(deal){
    check(deal.length===21,"deal size");const pool=identity();let rank=0n;
    for(const id of deal){const i=pool.indexOf(id);check(i>=0,"duplicate or invalid card");rank=rank*BigInt(pool.length)+BigInt(i);pool.splice(i,1);}
    return rank;
  }
  function unrankDeal(rank){
    check(rank<factorial,"invalid shuffle rank");const digits=[];
    for(let n=1;n<=21;n++){digits.push(Number(rank%BigInt(n)));rank/=BigInt(n);}
    const pool=identity();return digits.reverse().map(i=>pool.splice(i,1)[0]);
  }
  function fullDeal(r){
    const drawn=Array.from({length:r.draws[0].length+r.draws[1].length},(_,i)=>r.draws[(r.starter+i)%2][Math.floor(i/2)]);
    return [...r.initialHands.flat(),...r.deck,...drawn.reverse(),r.removed];
  }
  // The exact permutation fixes the original physical IDs and draw order.
  function initial(deal,round,starter,owners){
    const initialHands=[deal.slice(0,6),deal.slice(6,12)],deck=deal.slice(12,20);
    const s={round,starter,turn:starter,owners:owners.slice(),hands:initialHands.map(h=>h.slice()),deck,removed:deal[20],
      used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],pending:null,phase:"act",winner:null,events:[],initialHands,draws:[[],[]]};
    const first=deck.pop();s.hands[starter].push(first);s.draws[starter].push(first);return s;
  }
  const record=s=>JSON.parse(S.encode("human",s,[],null,[],0)).rounds[0];
  function permutations(n,k){let r=1;for(let i=0;i<k;i++)r*=n-i;return r;}
  // Enumerate all ordered physical-card choices, not only suit-distinct
  // moves: this preserves original save IDs, pairing order and reveal order.
  function options(s){
    const p=s.turn,h=s.hands[p],blocks=[];let total=0;
    for(let k=1;k<=4;k++)if(!s.used[p].includes(k)&&h.length>=k){
      const size=permutations(h.length,k);blocks.push({k,size,start:total});total+=size;
    }
    check(total>0,"no legal action");return {p,h,blocks,total};
  }
  function rankMove(h,cards){
    const pool=h.slice();let rank=0;
    for(const id of cards){const i=pool.indexOf(id);check(i>=0,"card not in hand");rank=rank*pool.length+i;pool.splice(i,1);}
    return rank;
  }
  function unrankMove(h,k,rank){
    const digits=[];for(let i=k-1;i>=0;i--){const n=h.length-i;digits.push(rank%n);rank=Math.floor(rank/n);}
    check(rank===0,"invalid card order");const pool=h.slice();return digits.reverse().map(i=>pool.splice(i,1)[0]);
  }
  function writeDecision(w,s,r,e){
    if(s.phase==="choose"){
      check(e.kind==="choice"&&e.player===1-s.pending.actor,"wrong choice");
      const i=s.pending.groups.findIndex(g=>eq(g,e.taken));check(i>=0,"offer choice");
      w.put(i,width(s.pending.groups.length));E.choose(s,e.player,i);return;
    }
    check(s.phase==="act"&&(e.kind==="hidden"||e.kind==="offer")&&e.player===s.turn,"wrong action");
    const {p,h,blocks,total}=options(s),block=blocks.find(b=>b.k===e.action);
    check(block,"unavailable action");const cards=e.kind==="offer"?e.groups.flat():(e.action===1?r.secret:r.discard)[p];
    check(cards.length===block.k,"wrong card count");
    w.put(block.start+rankMove(h,cards),width(total));E.play(s,p,block.k,cards);
  }
  function readDecision(r,s){
    if(s.phase==="choose"){
      const n=s.pending.groups.length,i=r.num(width(n));check(i<n,"invalid choice");E.choose(s,1-s.pending.actor,i);return;
    }
    check(s.phase==="act","action after scoring");
    const {p,h,blocks,total}=options(s),index=r.num(width(total));check(index<total,"invalid action index");
    const b=blocks.find(b=>index>=b.start&&index<b.start+b.size);
    E.play(s,p,b.k,unrankMove(h,b.k,index-b.start));
  }
  function writeRoom(w,room,seat){
    check(typeof room==="string"&&/^[0-9a-f]{32}$/.test(room)&&(seat===0||seat===1),"session");
    for(let i=0;i<32;i+=2)w.put(parseInt(room.slice(i,i+2),16),8);
    w.put(seat,1);
  }
  function readRoom(r){
    let room="";for(let i=0;i<16;i++)room+=r.num(8).toString(16).padStart(2,"0");
    return {room,seat:r.num(1)};
  }
  function writeRounds(w,rounds){
    check(Array.isArray(rounds)&&rounds.length>0,"missing rounds");
    let starter=rounds[0].starter,owners=Array(7).fill(null),previous=null;w.put(starter,1);
    for(let i=0;i<rounds.length;i++){
      const r=rounds[i];check(r.round===i+1&&r.starter===starter&&(!previous||previous.phase==="roundEnd"),"round transition");
      const deal=fullDeal(r),s=initial(deal,i+1,starter,owners),events=r.events.filter(e=>e.kind!=="score");
      check(events.length<=12,"too many decisions");w.put(rankDeal(deal),66);w.put(events.length,4);
      for(const e of events)writeDecision(w,s,r,e);
      check(eq(record(s),r),"history does not match deal and decisions");
      w.put(i+1<rounds.length?1:0,1);owners=s.owners;starter=1-starter;previous=s;
    }
  }
  function seal(w){
    const c=crc(w.bytes);return base64([...w.bytes,c>>8,c&255]);
  }
  function open(token){
    const bytes=unbase64(token);check(bytes.length>=3,"truncated data");
    const data=bytes.slice(0,-2),checksum=(bytes[bytes.length-2]<<8)|bytes[bytes.length-1];check(crc(data)===checksum,"checksum mismatch");
    return reader(data);
  }
  function readRounds(r){
    const rounds=[];let starter=r.num(1),owners=Array(7).fill(null),previous=null,more=true;
    while(more){
      check(!previous||previous.phase==="roundEnd","round after game end");
      const s=initial(unrankDeal(r.get(66)),rounds.length+1,starter,owners),n=r.num(4);check(n<=12,"invalid event count");
      for(let i=0;i<n;i++)readDecision(r,s);
      rounds.push(record(s));more=!!r.num(1);owners=s.owners;starter=1-starter;previous=s;
    }
    return rounds;
  }
  // The existing turn-v2 binary layout is unchanged.
  function writeGeneration(w,g){check(Number.isInteger(g)&&g>0&&g<=0xffffffff,"invalid match generation");w.put(g,32);}
  function readGeneration(r){const generation=r.num(32);check(generation>0,"invalid match generation");return {generation};}
  function writeSeries(w,series){const s=S.seriesScore(series);check(s.some(Boolean),"missing series score");w.put(s[0],32);w.put(s[1],32);}
  function readSeries(r){const series=[r.num(32),r.num(32)];check(series.some(Boolean),"missing series score");return series;}
  function encode(room,seat,rounds,generation=0,series=[0,0]){
    const w=writer(),prior=S.seriesScore(series);writeRoom(w,room,seat);
    if(generation!==0)writeGeneration(w,generation);
    if(prior.some(Boolean)){check(prior[0]+prior[1]<=generation,"invalid room series score");writeSeries(w,prior);}
    writeRounds(w,rounds);return seal(w);
  }
  function decode(token,version=2){
    const r=open(token),m=readRoom(r),generation=version>=3?readGeneration(r):{},series=version===4?{series:readSeries(r)}:{},rounds=readRounds(r);
    r.end();return {...m,mode:"links",...generation,...series,rounds};
  }
  const types=S.controllerTypes;
  function encodeGame(players,state,archive,selected,seed,online=null,neuralMoves=[],series=[0,0]){
    const w=writer(),prior=S.seriesScore(online?online.series:series),hasSeries=prior.some(Boolean);players=S.controllers(players);
    check(S.validPlayers(players)&&Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff,"save metadata");
    check(players.includes("remote")===!!online,"missing or unexpected room");
    for(const p of players)w.put(types.indexOf(p),3);
    if(online){check(["live","links"].includes(online.mode),"transport mode");writeRoom(w,online.room,online.seat);w.put(online.mode==="links"?1:0,1);if((online.generation??0)!==0)writeGeneration(w,online.generation);}
    if(hasSeries){if(online)check(prior[0]+prior[1]<=(online.generation??0),"invalid room series score");writeSeries(w,prior);}
    w.put(seed,32);
    check(Array.isArray(selected)&&selected.length<=4&&new Set(selected).size===selected.length&&selected.every(id=>Number.isInteger(id)&&id>=0&&id<21),"invalid selection");
    w.put(selected.length,3);for(const id of selected)w.put(id,5);
    const saved=JSON.parse(S.encode(players,state,archive,null,selected,seed,neuralMoves));
    writeRounds(w,saved.rounds);
    if(saved.neuralMoves||hasSeries){
      const recorded=new Map((saved.neuralMoves??[]).map(([r,s,c])=>[r+":"+s,c]));
      for(const round of saved.rounds)round.events.forEach((e,i)=>{
        if(e.kind==="score"||players[e.player]!=="0.6")return;
        const actual=recorded.get(round.round+":"+(i+1));
        w.put(actual==="0.6"?1:actual==="0.5"?2:0,2);
      });
    }
    return seal(w);
  }
  function decodeGame(token,version=2){
    const r=open(token),players=[types[r.num(3)],types[r.num(3)]];check(S.validPlayers(players),"invalid players");
    const online=players.includes("remote")?{...readRoom(r),mode:r.num(1)?"links":"live"}:null;
    if(version===4||version===5&&online){check(online,"rematch requires an online room");Object.assign(online,readGeneration(r));}
    const series=version===5?readSeries(r):[0,0];
    if(online&&version===5){check(series[0]+series[1]<=online.generation,"invalid room series score");online.series=series;}
    const decisionSeed=r.num(32),n=r.num(3);check(n<=4,"invalid selection count");
    const selected=Array.from({length:n},()=>r.num(5)),rounds=readRounds(r),neuralMoves=[];
    if(version===3||version===5){
      for(const round of rounds)round.events.forEach((e,i)=>{
        if(e.kind==="score"||players[e.player]!=="0.6")return;
        const actual=r.num(2);check(actual<3,"invalid neural provenance");
        if(actual)neuralMoves.push([round.round,i+1,actual===1?"0.6":"0.5"]);
      });
      if(version===3)check(neuralMoves.length>0,"missing neural provenance");
    }
    r.end();
    const saved=S.restore(JSON.stringify({schema:2,players,decisionSeed,selectedAction:null,selected,rounds,neuralMoves,...(!online&&version===5?{series}:{})}));
    check(eq(saved.selected,selected),"selection inconsistent with match");
    return online?{...saved,online}:saved;
  }
  function readGame(text){
    const m=text.trim().match(/(?:^|#)(?:game=)?([2345])\.([A-Za-z0-9_-]+)$/);
    return m?decodeGame(m[2],Number(m[1])):null;
  }
  return Object.freeze({encode,decode,encodeGame,decodeGame,readGame,base64});
})(globalThis.Hanamikoji,globalThis.HanamikojiSave);
