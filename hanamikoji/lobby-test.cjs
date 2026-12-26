"use strict";
require("./online-game.js");require("./online-lobby.js");
const L=globalThis.HanamikojiLobby,check=(ok,msg)=>{if(!ok)throw Error(msg);};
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
const options={load:async()=>Peer,setTimeout:setTimer,clearTimeout:clearTimer,now:()=>clock,random:()=>0.5,clientId:()=>"client-"+(++ids)};
async function flush(){for(let i=0;i<30;i++){await Promise.resolve();while(messages.length)messages.shift()();}}
async function advance(ms){
  const end=clock+ms;
  while(true){
    const next=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];if(!next||next[1].due>end)break;
    const [id,t]=next;clock=t.due;if(timers.delete(id))t.f();await flush();
  }
  clock=end;await flush();
}
function client(){
  const c={view:null,history:[]};c.lobby=L.create(v=>{c.view=v;c.history.push(v);},options);return c;
}
const a="a".repeat(32),b="b".repeat(32),fixed="hanamikoji-jchen419-lobby-v3";
async function run(){
  const A=client(),B=client(),C=client();
  A.lobby.start();B.lobby.advertise(a,"042",false,0,true,["  Hana  ","Ignored"]);B.lobby.start();await flush();
  check(A.view.ready&&B.view.ready&&A.view.participants===2&&B.view.participants===2,"Simultaneous visitors elect one coordinator");
  check(A.view.rooms.join()===a&&B.view.rooms.join()===a&&A.view.names[a][0]==="Hana"&&A.view.names[a][1]==="","Waiting room includes only normalized host name");
  C.lobby.start();await flush();check(C.view.rooms.join()===a&&C.view.participants===3&&C.view.codes[a]==="042","New visitor discovers room and short code");
  B.lobby.advertise(a,"007");await flush();check(A.view.codes[a]==="007"&&C.view.codes[a]==="007","Alias changes propagate without changing room ID");
  B.lobby.advertise(a,"007",true,2,true,["Hana","Ren"]);await flush();check(A.view.rooms.join()===a&&C.view.playing[a]===true&&C.view.spectators[a]===2&&C.view.names[a].join() ==="Hana,Ren","Paired room remains listed with names and spectator count");
  B.lobby.advertise(a,"007",true,2,true,["Mika","Ren"]);await flush();check(C.view.names[a].join()==="Mika,Ren","Name-only changes broadcast to other lobby clients");
  B.lobby.advertise(a,"007",true,2,false);await flush();check(A.view.playing[a]===true&&C.view.spectating[a]===false&&C.view.spectators[a]===0,"Occupied room remains listed but disallows spectators");
  B.lobby.advertise(a,"007",false,0,false);await flush();check(A.view.playing[a]!==true&&A.view.spectating[a]===false,"Waiting room propagates its spectator preference");
  B.lobby.advertise(null);await flush();check(!A.view.rooms.length&&!C.view.rooms.length,"Departing room withdrawn");
  B.lobby.advertise(b,"001",true,0,false);await flush();
  A.lobby.stop();await flush();check(!B.view.ready&&!C.view.ready,"Coordinator departure detected");
  await advance(3000);
  check(B.view.ready&&C.view.ready&&B.view.participants===2&&C.view.rooms.join()===b&&C.view.codes[b]==="001"&&C.view.spectating[b]===false&&peers.has(fixed),"Failover rebuilds registry from surviving hosts");
  B.lobby.stop();await flush();await advance(3000);
  check(C.view.ready&&C.view.participants===1&&!C.view.rooms.length,"Departed host removed after failover or disconnect");
  const D=client();D.lobby.advertise(a);D.lobby.start();await flush();
  check(C.view.rooms.join()===a,"Recreated lobby accepts new rooms");
  const remote=[...peers.values()].find(p=>p.id!==fixed),before=C.history.length;remote.channels[0].silent=true;
  await advance(45000);
  check(C.history.slice(before).some(v=>v.ready&&!v.rooms.length),"Silent host lease expires");
  check(C.view.ready&&C.view.rooms.join()===a,"Expired client reconnects and republishes");
  D.lobby.stop();C.lobby.stop();await flush();check(!peers.size&&!timers.size,"Stop clears all signaling peers and timers");
  console.log("Passed simulated lobby election, discovery, withdrawal, failover, expiry and cleanup tests.");
}
module.exports=run().catch(e=>{throw e;});
