"use strict";
// Both UIs retain their established local-player-zero perspective. Wire data
// always uses the host's seats, independent of the sender or recipient.
globalThis.HanamikojiOnline=(function(E,S,IO,Codec){
  const protocol=1,roomPattern=/^[0-9a-f]{32}$/,alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b),swap=a=>[a[1],a[0]];
  const prefix=(a,b)=>a.length<=b.length&&a.every((x,i)=>equal(x,b[i]));
  function generation(m){const g=m?.generation??0;check(Number.isInteger(g)&&g>=0&&g<=0xffffffff,"Invalid match generation.");return g;}
  function metadata(m){
    check(m&&roomPattern.test(m.room)&&typeof m.room==="string"&&(m.seat===0||m.seat===1)&&["live","links"].includes(m.mode),"Invalid multiplayer session.");
    const g=generation(m),series=S.seriesScore(m.series);
    check(series[0]+series[1]<=g,"Invalid room series score.");
    return {room:m.room,seat:m.seat,mode:m.mode,...(g?{generation:g}:{}),...(series.some(Boolean)?{series}:{})};
  }
  function newRoom(){return Array.from({length:4},()=>S.randomSeed().toString(16).padStart(8,"0")).join("");}
  function flip(r){
    return {...r,starter:1-r.starter,initialHands:swap(r.initialHands),draws:swap(r.draws),secret:swap(r.secret),discard:swap(r.discard),
      events:r.events.map(e=>e.kind==="score"?{...e}:{...e,player:1-e.player})};
  }
  function canonical(m,state,archive){
    const rounds=JSON.parse(S.encode("human",state,archive,null,[],0)).rounds;
    return m.seat===1?rounds.map(flip):rounds;
  }
  function fromCanonical(m,rounds){
    m=metadata(m);check(Array.isArray(rounds)&&rounds.length>0,"Missing multiplayer match.");
    const r=S.restore(JSON.stringify({schema:2,players:["local","remote"],decisionSeed:0,selectedAction:null,selected:[],rounds:m.seat===1?rounds.map(flip):rounds}));
    return {...r,online:m};
  }
  function encode(m,state,archive,selected,seed){
    return JSON.stringify({online:protocol,...metadata(m),match:JSON.parse(S.encode("human",state,archive,null,selected,seed))});
  }
  function restore(data){
    check(data&&data.online===protocol,"Unsupported multiplayer save version.");
    const m=metadata(data),r=S.restore(JSON.stringify(data.match));
    check(r.level==="human","Invalid multiplayer opponent.");
    return {...r,online:m};
  }
  function fullDeal(r){
    const sequence=Array.from({length:r.draws[0].length+r.draws[1].length},(_,i)=>r.draws[(r.starter+i)%2][Math.floor(i/2)]);
    return [r.round,r.starter,r.initialHands,r.removed,r.deck.concat(sequence.reverse())];
  }
  function extendsHistory(old,next){
    if(old.length>next.length)return false;
    for(let i=0;i<old.length;i++){
      const a=old[i],b=next[i];
      if(i<old.length-1){if(!equal(a,b))return false;continue;}
      if(!equal(fullDeal(a),fullDeal(b))||!prefix(a.events,b.events))return false;
      for(let p=0;p<2;p++)if(!prefix(a.secret[p],b.secret[p])||!prefix(a.discard[p],b.discard[p]))return false;
    }
    return true;
  }
  // Returns the order of incoming relative to local; never silently forks.
  function compare(local,incoming,localMeta=null,incomingMeta=null){
    const aGen=generation(localMeta),bGen=generation(incomingMeta);
    const aScore=S.seriesScore(localMeta?.series),bScore=S.seriesScore(incomingMeta?.series);
    if(aGen!==bGen){
      const [older,newer]=aGen<bGen?[aScore,bScore]:[bScore,aScore];
      check(newer.every((x,i)=>x>=older[i])&&newer[0]+newer[1]-older[0]-older[1]<=Math.abs(bGen-aGen),"Conflicting room series scores.");
      return bGen>aGen?1:-1;
    }
    check(equal(aScore,bScore),"Conflicting room series scores.");
    if(equal(local,incoming))return 0;
    const a=extendsHistory(local,incoming),b=extendsHistory(incoming,local);
    if(a&&!b)return 1;
    if(b&&!a)return -1;
    throw Error("Conflicting game histories. Keep one agreed copy; start a new room if needed.");
  }
  function nextActor(state){return state.phase==="act"?state.turn:state.phase==="choose"?1-state.pending.actor:state.phase==="roundEnd"?1-state.starter:null;}
  // Legacy v1 links: keep the original ASCII JSON decoder for compatibility.
  function unpack(s){
    check(s.length>0&&s.length<=1500000&&s.length%4!==1&&/^[A-Za-z0-9_-]+$/.test(s),"Invalid turn link.");
    let n=0,bits=0,out="";
    for(const c of s){n=(n<<6)|alphabet.indexOf(c);bits+=6;if(bits>=8){bits-=8;out+=String.fromCharCode((n>>>bits)&255);}n&=(1<<bits)-1;}
    check(n===0,"Invalid turn link padding.");return out;
  }
  function turn(m,state,archive){
    m=metadata(m);const g=generation(m),series=S.seriesScore(m.series);
    return "#turn="+(series.some(Boolean)?4:g?3:2)+"."+Codec.encode(m.room,1-m.seat,canonical(m,state,archive),g,series);
  }
  // Optional display metadata only; names never identify a seat or saved game.
  function cleanName(value){
    return typeof value==="string"?Array.from(value.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,"").trim().replace(/\s+/g," ")).slice(0,24).join(""):"";
  }
  function cleanNames(value){return Array.isArray(value)&&value.length===2?value.map(cleanName):["",""];}
  function shortCode(text){
    const s=String(text||"").trim(),m=s.match(/(?:^|#)room=(\d{3})$/);
    return m?m[1]:/^\d{3}$/.test(s)?s:null;
  }
  function invitation(text){
    const s=String(text||"").trim(),m=s.match(/(?:^|#)room=([0-9a-f]{32})$/);
    return m?m[1]:roomPattern.test(s)?s:null;
  }
  function read(text){
    const input=text.trim(),compact=input.match(/(?:^|#)turn=([234])\.([A-Za-z0-9_-]+)$/);
    if(compact){const data=Codec.decode(compact[2],Number(compact[1]));return fromCanonical(data,data.rounds);}
    const link=input.match(/(?:^|#)turn=([A-Za-z0-9_-]+)$/);
    if(link){const r=restore(JSON.parse(unpack(link[1])));check(r.online.mode==="links","Invalid turn link mode.");return r;}
    if(input.startsWith("{")){const data=JSON.parse(input);if(data&&Object.hasOwn(data,"online"))return restore(data);}
    return null;
  }
  return Object.freeze({protocol,generation,metadata,newRoom,canonical,fromCanonical,encode,restore,compare,nextActor,turn,cleanName,cleanNames,shortCode,invitation,read});
})(globalThis.Hanamikoji,globalThis.HanamikojiSave,globalThis.HanamikojiIO,globalThis.HanamikojiTurnCodec);
