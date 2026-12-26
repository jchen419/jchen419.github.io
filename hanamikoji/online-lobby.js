"use strict";
// Ephemeral public room discovery. The first interested browser claims a
// fixed PeerJS ID; other browsers register over independent data channels.
// The registry contains only room IDs and is rebuilt after coordinator loss.
globalThis.HanamikojiLobby=(function(){
  const ID="hanamikoji-jchen419-lobby-v1",version=1,roomPattern=/^[0-9a-f]{32}$/;
  const interval=10000,expiry=35000,timeout=18000;
  const validRoom=r=>r===null||typeof r==="string"&&roomPattern.test(r);
  function create(onChange,options={}){
    const load=options.load||(()=>globalThis.HanamikojiPeer.loadPeer()),
      delay=options.setTimeout||globalThis.setTimeout,clear=options.clearTimeout||globalThis.clearTimeout,
      now=options.now||Date.now,random=options.random||Math.random,
      clientId=options.clientId||(()=>ID+"-"+globalThis.HanamikojiOnline.newRoom());
    let active=false,epoch=0,peer=null,channel=null,role=null,room=null,deadline=null,pulse=null,retry=null,lastSeen=0;
    let previous=null;
    const clients=new Map();
    function emit(status,ready=false,rooms=[],participants=0){
      const next={status,ready,rooms,participants},stamp=JSON.stringify(next);
      if(stamp===previous)return;previous=stamp;onChange(next);
    }
    function dispose(){
      epoch++;role=null;
      for(const t of [deadline,pulse,retry])if(t!==null)clear(t);
      deadline=pulse=retry=null;
      const p=peer,c=channel,others=[...clients.keys()];peer=channel=null;clients.clear();
      for(const x of [c,...others])try{x?.close();}catch{}
      try{p?.destroy();}catch{}
    }
    function current(tag){return active&&tag===epoch;}
    function again(tag){
      if(!current(tag))return;
      dispose();emit("Lobby disconnected. Retrying…");
      if(active)retry=delay(()=>{retry=null;attempt(true);},1000+Math.floor(random()*2000));
    }
    function arm(tag){
      if(deadline!==null)clear(deadline);
      deadline=delay(()=>again(tag),timeout);
    }
    function clearDeadline(){if(deadline!==null)clear(deadline);deadline=null;}
    function snapshot(){
      const rooms=new Set(room===null?[]:[room]);let participants=1;
      for(const entry of clients.values())if(entry.registered){
        participants++;if(entry.room!==null)rooms.add(entry.room);
      }
      return {version,kind:"rooms",rooms:[...rooms].sort(),participants};
    }
    function broadcast(){
      if(role!=="coordinator")return;
      let m=snapshot(),removed=false;
      for(const [c,entry] of clients)if(entry.registered){
        try{c.send(m);}catch{clients.delete(c);removed=true;try{c.close();}catch{}}
      }
      if(removed){broadcast();return;}
      emit("Lobby connected",true,m.rooms,m.participants);
    }
    function addClient(c,tag){
      if(!current(tag)||role!=="coordinator"||c.metadata?.lobby!==version||clients.size>=128){c.close();return;}
      const entry={registered:false,room:null,last:now()};clients.set(c,entry);
      const remove=()=>{if(current(tag)&&clients.delete(c))broadcast();};
      c.on("data",m=>{
        if(!current(tag)||clients.get(c)!==entry)return;
        if(!m||m.version!==version||m.kind!=="register"||!validRoom(m.room)){remove();c.close();return;}
        const changed=!entry.registered||entry.room!==m.room;
        entry.registered=true;entry.room=m.room;entry.last=now();
        if(changed)broadcast();
        else try{c.send(snapshot());}catch{remove();c.close();}
      });
      c.on("close",remove);c.on("error",()=>{remove();c.close();});
    }
    function announce(tag){
      if(!current(tag)||!channel?.open)return;
      try{channel.send({version,kind:"register",room});}catch{again(tag);}
    }
    function tick(tag){
      if(!current(tag))return;
      if(role==="coordinator"){
        for(const [c,entry] of clients)if(now()-entry.last>expiry){clients.delete(c);try{c.close();}catch{}}
        broadcast();
      }else if(role==="client"){
        if(now()-lastSeen>expiry){again(tag);return;}
        announce(tag);
      }
      if(current(tag))pulse=delay(()=>tick(tag),interval);
    }
    function connectClient(tag){
      role="client";lastSeen=now();arm(tag);
      const c=peer.connect(ID,{reliable:true,serialization:"binary",metadata:{lobby:version}});
      if(!c){again(tag);return;}
      channel=c;
      c.on("open",()=>announce(tag));
      c.on("data",m=>{
        if(!current(tag)||channel!==c)return;
        if(!m||m.version!==version||m.kind!=="rooms"||!Array.isArray(m.rooms)||m.rooms.length>129||
          !m.rooms.every(r=>r!==null&&validRoom(r))||!Number.isInteger(m.participants)||m.participants<1||m.participants>129){again(tag);return;}
        lastSeen=now();clearDeadline();emit("Lobby connected",true,[...new Set(m.rooms)].sort(),m.participants);
      });
      c.on("close",()=>again(tag));c.on("error",()=>again(tag));
      pulse=delay(()=>tick(tag),interval);
    }
    async function attempt(claim){
      if(!active)return;
      dispose();const tag=epoch;emit("Connecting to lobby…");arm(tag);
      try{
        const Peer=await load();
        if(!current(tag))return;
        peer=new Peer(claim?ID:clientId(),{secure:true,debug:0});
        peer.on("connection",c=>addClient(c,tag));
        peer.on("open",()=>{
          if(!current(tag))return;
          if(claim){role="coordinator";clearDeadline();broadcast();pulse=delay(()=>tick(tag),interval);}
          else connectClient(tag);
        });
        peer.on("error",err=>{
          if(!current(tag))return;
          if(claim&&!role&&err.type==="unavailable-id"){attempt(false);return;}
          if(role==="coordinator"&&err.type==="peer-unavailable")return;
          again(tag);
        });
        peer.on("disconnected",()=>again(tag));peer.on("close",()=>again(tag));
      }catch{again(tag);}
    }
    function start(){if(!active){active=true;previous=null;attempt(true);}}
    function stop(){active=false;dispose();previous=null;}
    function advertise(next){
      if(!validRoom(next))throw Error("Invalid lobby room.");
      if(room===next)return;
      room=next;
      if(role==="coordinator")broadcast();else if(role==="client")announce(epoch);
    }
    return Object.freeze({start,stop,advertise});
  }
  return Object.freeze({create});
})();
