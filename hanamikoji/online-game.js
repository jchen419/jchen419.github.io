"use strict";
// Both UIs retain their established local-player-zero perspective. Wire data
// always uses the host's seats, independent of the sender or recipient.
globalThis.HanamikojiOnline=(function(E,S,IO){
  const protocol=1,roomPattern=/^[0-9a-f]{32}$/,alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b),swap=a=>[a[1],a[0]];
  const prefix=(a,b)=>a.length<=b.length&&a.every((x,i)=>equal(x,b[i]));
  const footer="Resume data (includes hidden cards): ";
  function metadata(m){
    check(m&&roomPattern.test(m.room)&&typeof m.room==="string"&&(m.seat===0||m.seat===1)&&["live","links"].includes(m.mode),"Invalid multiplayer session.");
    return {room:m.room,seat:m.seat,mode:m.mode};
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
    const r=S.restore(JSON.stringify({schema:1,level:"human",decisionSeed:0,selectedAction:null,selected:[],rounds:m.seat===1?rounds.map(flip):rounds}));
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
  function compare(local,incoming){
    if(equal(local,incoming))return 0;
    const a=extendsHistory(local,incoming),b=extendsHistory(incoming,local);
    if(a&&!b)return 1;
    if(b&&!a)return -1;
    throw Error("Conflicting game histories. Keep one agreed copy; start a new room if needed.");
  }
  function nextActor(state){return state.phase==="act"?state.turn:state.phase==="choose"?1-state.pending.actor:state.phase==="roundEnd"?1-state.starter:null;}
  function copy(version,m,state,archive,selected,seed){
    return IO.historyText(version,"Human",state,archive,true)+"\n\n"+footer+encode(m,state,archive,selected,seed);
  }
  // ASCII JSON encoded as URL-safe Base64 without padding, for offline turn
  // exchange. This is obfuscation, not a cryptographic protection mechanism.
  function pack(s){
    let n=0,bits=0,out="";
    for(let i=0;i<s.length;i++){
      const c=s.charCodeAt(i);check(c<128,"Unexpected link data.");
      n=(n<<8)|c;bits+=8;
      while(bits>=6){bits-=6;out+=alphabet[(n>>>bits)&63];}
      n&=(1<<bits)-1;
    }
    if(bits)out+=alphabet[(n<<(6-bits))&63];
    return out;
  }
  function unpack(s){
    check(s.length>0&&s.length<=1500000&&s.length%4!==1&&/^[A-Za-z0-9_-]+$/.test(s),"Invalid turn link.");
    let n=0,bits=0,out="";
    for(const c of s){n=(n<<6)|alphabet.indexOf(c);bits+=6;if(bits>=8){bits-=8;out+=String.fromCharCode((n>>>bits)&255);}n&=(1<<bits)-1;}
    check(n===0,"Invalid turn link padding.");return out;
  }
  function turn(m,state,archive){
    const recipient=fromCanonical({...m,seat:1-m.seat,mode:"links"},canonical(m,state,archive));
    return "#turn="+pack(encode(recipient.online,recipient.state,recipient.archive,[],0));
  }
  function invitation(text){
    const s=String(text||"").trim(),m=s.match(/(?:^|#)room=([0-9a-f]{32})$/);
    return m?m[1]:roomPattern.test(s)?s:null;
  }
  function read(text){
    const input=text.trim(),link=input.match(/(?:^|#)turn=([A-Za-z0-9_-]+)$/);
    if(link){const r=restore(JSON.parse(unpack(link[1])));check(r.online.mode==="links","Invalid turn link mode.");return r;}
    let raw=null;
    if(input.startsWith("{"))raw=input;
    else {const last=input.split(/\r?\n/).at(-1);if(last.startsWith(footer))raw=last.slice(footer.length);}
    if(raw!==null){const data=JSON.parse(raw);if(data&&Object.hasOwn(data,"online"))return restore(data);}
    return null;
  }
  return Object.freeze({protocol,metadata,newRoom,canonical,fromCanonical,encode,restore,compare,nextActor,copy,turn,invitation,read});
})(globalThis.Hanamikoji,globalThis.HanamikojiSave,globalThis.HanamikojiIO);
