"use strict";
// Ephemeral public room discovery. The first interested browser claims a
// fixed PeerJS ID; other browsers register over independent data channels.
// The registry contains room IDs and optional display codes, and is rebuilt after coordinator loss.
globalThis.HanamikojiLobby=(function(){
  const ID="hanamikoji-jchen419-lobby-v3",version=3,roomPattern=/^[0-9a-f]{32}$/;
  const interval=10000,expiry=35000,timeout=18000;
  const validRoom=r=>r===null||typeof r==="string"&&roomPattern.test(r);
  const cleanCode=x=>typeof x==="string"&&/^\d{3}$/.test(x)?x:null;
  const cleanWatchers=x=>Number.isInteger(x)&&x>=0&&x<=16?x:0;
  function create(onChange,options={}){
    const load=options.load||(()=>globalThis.HanamikojiPeer.loadPeer()),
      delay=options.setTimeout||globalThis.setTimeout,clear=options.clearTimeout||globalThis.clearTimeout,
      now=options.now||Date.now,random=options.random||Math.random,
      clientId=options.clientId||(()=>ID+"-"+globalThis.HanamikojiOnline.newRoom());
    let active=false,epoch=0,peer=null,channel=null,role=null,room=null,code=null,occupied=false,watchers=0,allowSpectating=true,playerNames=["",""],deadline=null,pulse=null,retry=null,lastSeen=0;
    let previous=null;
    const clients=new Map();
    function emit(status,ready=false,rooms=[],participants=0,codes={},playing={},spectators={},spectating={},names={}){
      const next={status,ready,rooms,participants,codes,playing,spectators,spectating,names},stamp=JSON.stringify(next);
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
      const rooms=new Set(),codes={},playing={},spectators={},spectating={},names={};let participants=1;
      function add(r,c,o,w,allowed,n){if(r!==null){rooms.add(r);if(c!==null)codes[r]=c;spectating[r]=allowed;names[r]=o?n:[n[0],""];if(o){playing[r]=true;spectators[r]=allowed?w:0;}}}
      add(room,code,occupied,watchers,allowSpectating,playerNames);
      for(const entry of clients.values())if(entry.registered){
        participants++;add(entry.room,entry.code,entry.occupied,entry.watchers,entry.allowSpectating,entry.playerNames);
      }
      return {version,kind:"rooms",rooms:[...rooms].sort(),participants,codes,playing,spectators,spectating,names};
    }
    function broadcast(){
      if(role!=="coordinator")return;
      let m=snapshot(),removed=false;
      for(const [c,entry] of clients)if(entry.registered){
        try{c.send(m);}catch{clients.delete(c);removed=true;try{c.close();}catch{}}
      }
      if(removed){broadcast();return;}
      emit("Lobby connected",true,m.rooms,m.participants,m.codes,m.playing,m.spectators,m.spectating,m.names);
    }
    function addClient(c,tag){
      if(!current(tag)||role!=="coordinator"||c.metadata?.lobby!==version||clients.size>=128){c.close();return;}
      const entry={registered:false,room:null,code:null,occupied:false,watchers:0,allowSpectating:true,playerNames:["",""],last:now()};clients.set(c,entry);
      const remove=()=>{if(current(tag)&&clients.delete(c))broadcast();};
      c.on("data",m=>{
        if(!current(tag)||clients.get(c)!==entry)return;
        if(!m||m.version!==version||m.kind!=="register"||!validRoom(m.room)){remove();c.close();return;}
        const nextCode=m.room===null?null:cleanCode(m.code),nextOccupied=m.room!==null&&m.occupied===true,nextAllow=m.room===null||m.allowSpectating!==false,nextWatchers=nextOccupied&&nextAllow?cleanWatchers(m.watchers):0;
        const nextNames=globalThis.HanamikojiOnline.cleanNames(m.playerNames);if(!nextOccupied)nextNames[1]="";
        const changed=!entry.registered||entry.room!==m.room||entry.code!==nextCode||entry.occupied!==nextOccupied||entry.watchers!==nextWatchers||entry.allowSpectating!==nextAllow||nextNames.some((n,i)=>n!==entry.playerNames[i]);
        entry.registered=true;entry.room=m.room;entry.code=nextCode;entry.occupied=nextOccupied;entry.watchers=nextWatchers;entry.allowSpectating=nextAllow;entry.playerNames=nextNames;entry.last=now();
        if(changed)broadcast();
        else try{c.send(snapshot());}catch{remove();c.close();}
      });
      c.on("close",remove);c.on("error",()=>{remove();c.close();});
    }
    function announce(tag){
      if(!current(tag)||!channel?.open)return;
      try{channel.send({version,kind:"register",room,code,occupied,watchers,allowSpectating,playerNames});}catch{again(tag);}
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
        const codes={},playing={},spectators={},spectating={},names={};
        for(const r of m.rooms){const c=cleanCode(m.codes?.[r]);if(c!==null)codes[r]=c;spectating[r]=m.spectating?.[r]!==false;names[r]=globalThis.HanamikojiOnline.cleanNames(m.names?.[r]);if(m.playing?.[r]!==true)names[r][1]="";if(m.playing?.[r]===true){playing[r]=true;spectators[r]=spectating[r]?cleanWatchers(m.spectators?.[r]):0;}}
        lastSeen=now();clearDeadline();emit("Lobby connected",true,[...new Set(m.rooms)].sort(),m.participants,codes,playing,spectators,spectating,names);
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
    function advertise(next,nextCode=null,nextOccupied=false,nextWatchers=0,nextAllow=true,names=null){
      if(!validRoom(next))throw Error("Invalid lobby room.");
      nextCode=next===null?null:cleanCode(nextCode);nextOccupied=next!==null&&nextOccupied===true;nextAllow=next===null||nextAllow!==false;nextWatchers=nextOccupied&&nextAllow?cleanWatchers(nextWatchers):0;
      const nextNames=next===null?["",""]:globalThis.HanamikojiOnline.cleanNames(names);if(!nextOccupied)nextNames[1]="";
      if(room===next&&code===nextCode&&occupied===nextOccupied&&watchers===nextWatchers&&allowSpectating===nextAllow&&nextNames.every((n,i)=>n===playerNames[i]))return;
      room=next;code=nextCode;occupied=nextOccupied;watchers=nextWatchers;allowSpectating=nextAllow;playerNames=nextNames;
      if(role==="coordinator")broadcast();else if(role==="client")announce(epoch);
    }
    return Object.freeze({start,stop,advertise});
  }
  return Object.freeze({create});
})();
