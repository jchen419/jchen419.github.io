"use strict";
require("./online-code.js");
const L=globalThis.HanamikojiRoomCode,check=(ok,msg)=>{if(!ok)throw Error(msg);};
const messages=[],timers=new Map(),peers=new Map();let clock=0,seq=0,ids=0;
const later=f=>messages.push(f);
const setTimer=(f,ms)=>{const id=++seq;timers.set(id,{f,due:clock+ms});return id;};
const clearTimer=id=>timers.delete(id);
class Emitter{
  constructor(){this.handlers={};}
  on(k,f){(this.handlers[k]??=[]).push(f);}
  emit(k,x){for(const f of this.handlers[k]||[])f(x);}
}
class Channel extends Emitter{
  constructor(peer,metadata){super();this.peer=peer;this.metadata=metadata;this.open=false;this.closed=false;}
  send(m){if(!this.open)throw Error("Closed");const r=this.remote;later(()=>{if(r.open&&!this.silent)r.emit("data",JSON.parse(JSON.stringify(m)));});}
  close(){
    if(this.closed)return;this.closed=true;this.open=false;later(()=>this.emit("close"));
    const r=this.remote;if(r&&!r.closed){r.closed=true;r.open=false;later(()=>r.emit("close"));}
  }
}
class Peer extends Emitter{
  constructor(id){
    super();this.id=id;this.channels=[];this.destroyed=false;
    if(peers.has(id)){later(()=>this.emit("error",{type:"unavailable-id"}));return;}
    peers.set(id,this);later(()=>{if(!this.destroyed)this.emit("open",id);});
  }
  connect(id,opts){
    const c=new Channel(id,opts.metadata),p=peers.get(id);this.channels.push(c);
    if(!p){later(()=>this.emit("error",{type:"peer-unavailable"}));return c;}
    const d=new Channel(this.id,opts.metadata);c.remote=d;d.remote=c;p.channels.push(d);
    later(()=>{if(!c.closed&&!d.closed)p.emit("connection",d);});
    later(()=>{if(!c.closed&&!d.closed){c.open=d.open=true;c.emit("open");d.emit("open");}});
    return c;
  }
  destroy(){
    if(this.destroyed)return;this.destroyed=true;if(peers.get(this.id)===this)peers.delete(this.id);
    for(const c of this.channels)c.close();later(()=>this.emit("close"));
  }
}
const options={load:async()=>Peer,setTimeout:setTimer,clearTimeout:clearTimer,random:()=>0.042,clientId:()=>"lookup-"+(++ids)};
async function flush(){for(let i=0;i<30;i++){await Promise.resolve();while(messages.length)messages.shift()();}}
async function advance(ms){
  const end=clock+ms;
  while(true){
    const next=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];if(!next||next[1].due>end)break;
    const [id,t]=next;clock=t.due;if(timers.delete(id))t.f();await flush();
  }
  clock=end;await flush();
}
const a="a".repeat(32),b="b".repeat(32),prefix="hanamikoji-jchen419-room-v1-";
async function run(){
  let ac=null,bc=null;
  const A=L.host(a,null,c=>ac=c,options),B=L.host(b,"042",c=>bc=c,options);
  A.start();await flush();B.start();await flush();
  check(ac==="042"&&bc==="043","Exclusive aliases retry collisions and preserve leading zero");
  let result=null,error=null,calls=0;
  const found=(r,e)=>{result=r;error=e;calls++;};
  let lookup=L.lookup("042",found,options);lookup.start();await flush();
  check(result===a&&!error&&calls===1,"Code resolves to exact full room ID");
  lookup=L.lookup("043",found,options);lookup.start();await flush();
  check(result===b&&!error&&calls===2,"Colliding host has independent room identity");
  check(peers.size===2&&!timers.size,"Successful lookup cleans up both channels and timers");
  lookup=L.lookup("000",found,options);lookup.start();await flush();
  check(result===null&&error.includes("No host")&&calls===3,"Missing room returns actionable error");
  lookup=L.lookup("042",found,options);lookup.start();lookup.stop();await flush();
  check(calls===3&&peers.size===2&&!timers.size,"Cancellation suppresses late results");
  // A signaling interruption releases the reservation, then reclaims its hint.
  const old=peers.get(prefix+"042");old.emit("disconnected");await flush();
  check(ac===null&&!peers.has(prefix+"042"),"Lost reservation is no longer displayed");
  await advance(5000);check(ac==="042"&&peers.has(prefix+"042"),"Reconnect tries the same code");
  A.stop();await flush();
  const C=L.host(a,"042",c=>ac=c,options);C.start();await flush();check(ac==="042","Released code can be reclaimed");
  C.stop();B.stop();await flush();check(!peers.size&&!timers.size,"Host stop clears peers and timers");
  const idle={...options,load:()=>new Promise(()=>{})};
  lookup=L.lookup("042",found,idle);lookup.start();await advance(12001);
  check(calls===4&&error.includes("timed out")&&!timers.size,"Lookup deadline works even if library never loads");
  // A malformed alias response cannot change the real room identity.
  const bad=new Peer(prefix+"042");bad.on("connection",c=>c.on("open",()=>c.send({version:1,code:"042",room:"not-a-room"})));
  await flush();lookup=L.lookup("042",found,options);lookup.start();await flush();
  check(calls===5&&result===null&&error.includes("Invalid"),"Malformed responses are rejected");
  bad.destroy();await flush();check(!peers.size&&!timers.size,"No remaining peers or timers");
  console.log("Passed simulated room code reservation, collision, lookup, reconnect, cancellation, timeout and cleanup tests.");
}
module.exports=run().catch(e=>{throw e;});
