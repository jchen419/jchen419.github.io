"use strict";
// Load the pinned, locally hosted PeerJS bundle asynchronously; share initialization.
globalThis.HanamikojiPeer=(function(){
  const URL="vendor/peerjs-1.5.5/peerjs.min.js";
  let loading=null;
  function loadPeer(){
    if(typeof globalThis.Peer==="function")return Promise.resolve(globalThis.Peer);
    if(loading)return loading;
    loading=new Promise((resolve,reject)=>{
      const script=document.createElement("script");script.src=URL;script.async=true;
      let done=false;
      const timeout=setTimeout(()=>finish(Error("PeerJS download timed out.")),12000);
      function finish(err){
        if(done)return;done=true;clearTimeout(timeout);
        if(err){script.remove();reject(err);}else resolve(globalThis.Peer);
      }
      script.onload=()=>typeof globalThis.Peer==="function"?finish():finish(Error("PeerJS could not initialize."));
      script.onerror=()=>finish(Error("PeerJS could not be downloaded."));
      document.head.append(script);
    }).catch(err=>{loading=null;throw err;});
    return loading;
  }
  // Live wire protocol is independent of the portable game format.
  const protocol=5,watchProtocol=2,probeProtocol=1,heartbeat=10000,lease=35000,timeout=18000,retryLimit=120000;
  const phases=Object.freeze({connecting:"Connecting…",waiting:"Waiting for opponent…",synchronizing:"Synchronizing…",connected:"Connected",reconnecting:"Reconnecting…",paused:"Reconnection paused",left:"Opponent left",error:"Connection failed",watching:"Spectating"});
  const validRoom=r=>typeof r==="string"&&/^[0-9a-f]{32}$/.test(r);
  const cleanCode=x=>typeof x==="string"&&/^\d{3}$/.test(x)?x:null;
  const validVersion=m=>Number.isInteger(m.generation)&&m.generation>=0&&m.generation<=0xffffffff&&Array.isArray(m.series)&&m.series.length===2&&m.series.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff)&&m.series[0]+m.series[1]<=m.generation;
  const key=m=>JSON.stringify([m.generation,m.series,m.rounds]);
  const env=o=>({load:o.load||loadPeer,delay:o.setTimeout||globalThis.setTimeout,clear:o.clearTimeout||globalThis.clearTimeout});
  // One independent timer spans all individual attempts in an outage.
  // Disposing a failed connection must not reset the two-minute budget.
  function retryWindow(delay,clear,expire){
    let timer=null;
    return {arm(){if(timer===null)timer=delay(()=>{timer=null;expire();},retryLimit);},
      reset(){if(timer!==null)clear(timer);timer=null;}};
  }
  function create(meta,callbacks,options={}){
    const {load,delay,clear}=env(options),own="hanamikoji-"+meta.room+"-"+meta.seat,other="hanamikoji-"+meta.room+"-"+(1-meta.seat);
    let peer=null,channel=null,retry=null,deadline=null,pulse=null,expiry=null,departure=null,closed=false,leaving=false,ready=false,epoch=0,phase="connecting",remoteLeft=false;
    let sequence=0,sent=null,remoteKey=null,acked=null,consent=null,leaveAcked=false;
    const watchers=new Map(),probes=new Map();
    const window=retryWindow(delay,clear,()=>{
      // A healthy host is only listening, not retrying. Keep it available
      // to its original guest even if that guest returns days later.
      if(closed||leaving||remoteLeft||ready||phase==="waiting")return;
      dispose();report("paused");
    });
    const current=tag=>!closed&&tag===epoch;
    const allowsSpectating=()=>callbacks.allowSpectating?.()!==false;
    function report(next,detail=""){phase=next;callbacks.status(detail||phases[next],ready,next);}
    function packet(kind,extra={}){return {protocol,room:meta.room,seat:meta.seat,kind,...extra};}
    function watchPacket(kind,extra={}){return {watchProtocol,room:meta.room,kind,...extra};}
    function snapshot(){
      const rounds=callbacks.snapshot();
      return {generation:callbacks.generation?.()??0,series:callbacks.series?.()??[0,0],rounds,playerName:globalThis.HanamikojiOnline.cleanName(callbacks.playerName?.()),rematch:rounds!==null&&callbacks.rematchRequested?.()===true,...(meta.seat===0?{roomCode:callbacks.roomCode?.()??null}:{})};
    }
    function countWatchers(){return [...watchers.values()].filter(w=>w.confirmed&&!w.ending).length;}
    function watchersChanged(){callbacks.watchers?.(countWatchers());}
    function removeWatcher(c){
      const w=watchers.get(c);if(!w)return;
      watchers.delete(c);clear(w.deadline);clear(w.pulse);try{c.close();}catch{}if(w.confirmed&&!w.ending)watchersChanged();
      maybeFinishLeave();maybeFinishRemoteLeave();
    }
    function armWatcher(c,w){
      clear(w.deadline);w.deadline=delay(()=>removeWatcher(c),lease);
    }
    function publishSpectators(){
      if(meta.seat!==0||!ready||!allowsSpectating()||!watchers.size)return;
      let message;try{const data=snapshot();if(!data.rounds)return;message=watchPacket("snapshot",{...data,playerNames:globalThis.HanamikojiOnline.cleanNames(callbacks.playerNames?.())});}catch{return;}
      for(const [c,w] of [...watchers])if(c.open&&!w.ending)try{c.send(message);}catch{removeWatcher(c);}
    }
    function attachWatcher(c,tag){
      if(!allowsSpectating()){
        // Send a terminal refusal without registering a viewer or sending a snapshot.
        if(probes.size>=16){c.close();return;}
        probes.set(c,delay(()=>removeProbe(c),timeout));
        c.on("open",()=>{
          if(current(tag)&&probes.has(c))try{c.send(watchPacket("denied"));}catch{removeProbe(c);}
        });
        c.on("close",()=>removeProbe(c));c.on("error",()=>removeProbe(c));
        return;
      }
      if(!ready||watchers.size>=16){c.close();return;}
      const w={deadline:delay(()=>removeWatcher(c),timeout),pulse:null,confirmed:false};watchers.set(c,w);
      function tick(){
        if(!current(tag)||watchers.get(c)!==w)return;
        try{c.send(watchPacket("heartbeat"));w.pulse=delay(tick,heartbeat);}catch{removeWatcher(c);}
      }
      c.on("open",()=>{
        if(!current(tag)||watchers.get(c)!==w)return;
        publishSpectators();w.pulse=delay(tick,heartbeat);
      });
      c.on("data",m=>{
        if(!current(tag)||watchers.get(c)!==w)return;
        if(w.ending){if(m?.watchProtocol===watchProtocol&&m.room===meta.room&&m.kind==="left-ack")removeWatcher(c);return;}
        // Only presence messages are accepted on read-only channels.
        if(!m||m.watchProtocol!==watchProtocol||m.room!==meta.room||!["ack","heartbeat"].includes(m.kind)){removeWatcher(c);return;}
        if(m.kind==="ack"&&!w.confirmed){w.confirmed=true;watchersChanged();}
        if(w.confirmed)armWatcher(c,w);
      });
      c.on("close",()=>removeWatcher(c));c.on("error",()=>removeWatcher(c));
    }
    function removeProbe(c){const t=probes.get(c);if(t===undefined)return;probes.delete(c);clear(t);try{c.close();}catch{}}
    function attachProbe(c,tag){
      if(probes.size>=16){c.close();return;}
      probes.set(c,delay(()=>removeProbe(c),timeout));
      c.on("open",()=>{
        if(!current(tag)||!probes.has(c))return;
        // A paired room reserves the original player seat even when reconnecting.
        const availability=ready?(allowsSpectating()?"watch":"occupied"):channel||remoteLeft||callbacks.paired?.()?"reserved":phase==="waiting"?"join":"reserved";
        try{c.send({probeProtocol,room:meta.room,availability,code:callbacks.roomCode?.()??null});}catch{removeProbe(c);}
      });
      c.on("close",()=>removeProbe(c));c.on("error",()=>removeProbe(c));
    }
    function clearGameTimers(){
      for(const t of [deadline,pulse,expiry,departure])if(t!==null)clear(t);
      deadline=pulse=expiry=departure=null;
    }
    function closeWatchers(){
      const old=[...watchers];watchers.clear();
      for(const [w,t] of old){
        clear(t.deadline);clear(t.pulse);try{w.close();}catch{}
      }
    }
    function endWatchers(reason){
      // Keep each terminal notice's channel open until acknowledged or until
      // its short grace period expires, independently of the player channel.
      for(const [c,w] of [...watchers]){
        if(w.ending)continue;
        w.ending=true;clear(w.deadline);clear(w.pulse);
        w.deadline=delay(()=>removeWatcher(c),1500);
        try{if(c.open)c.send(watchPacket(reason==="spectating-disabled"?"denied":"left",{reason}));else removeWatcher(c);}catch{removeWatcher(c);}
      }
      watchersChanged();
    }
    function updateSpectating(){
      if(meta.seat===0&&!allowsSpectating())endWatchers("spectating-disabled");
    }
    function dispose(){
      epoch++;ready=false;clearGameTimers();if(retry!==null)clear(retry);retry=null;
      const c=channel,p=peer;channel=peer=null;sent=null;remoteKey=null;acked=null;consent=null;
      closeWatchers();
      for(const c of [...probes.keys()])removeProbe(c);
      try{c?.close();}catch{}try{p?.destroy();}catch{}
    }
    function stop(){
      // An explicit leave already owns its short acknowledgement window.
      if(leaving)return;
      closed=true;window.reset();dispose();
    }
    function finishLeave(){leaving=false;closed=true;window.reset();dispose();}
    function maybeFinishLeave(){if(leaving&&leaveAcked&&!watchers.size)finishLeave();}
    function leave(){
      if(closed||leaving)return;
      // Keep channels alive briefly for the departure acknowledgements.
      leaving=true;ready=false;leaveAcked=false;window.reset();clearGameTimers();
      if(retry!==null)clear(retry);retry=null;
      departure=delay(finishLeave,1500);
      endWatchers("host");
      if(channel?.open)try{channel.send(packet("leave"));}catch{leaveAcked=true;}
      else leaveAcked=true;
      maybeFinishLeave();
    }
    function retryLater(message,tag){
      if(!current(tag))return;
      if(leaving){leaveAcked=true;maybeFinishLeave();return;}
      if(remoteLeft)return;
      // A new invitation is a bounded attempt, not a permanent reservation.
      // The app retains the prior match and can offer a fresh room check.
      const pending=callbacks.pending?.()===true;
      dispose();
      if(pending){window.reset();report("error",message||"Unable to join room.");return;}
      window.arm();
      report("reconnecting",message?phases.reconnecting+" "+message:phases.reconnecting);
      if(!closed)retry=delay(()=>{retry=null;start();},4000);
    }
    function conflict(err,tag){
      if(!current(tag)||leaving)return;
      window.reset();dispose();report("error",err.message||"Invalid multiplayer message. Reconnect to try again.");
    }
    function sendSnapshot(force=true){
      if(!channel?.open||leaving||remoteLeft)return;
      const data=snapshot(),stamp=key(data);
      if(!force&&sent?.key===stamp)return;
      const id=++sequence;sent={id,key:stamp};acked=null;
      channel.send(packet("snapshot",{...data,id}));
    }
    function publish(){
      if(leaving||remoteLeft)return;
      try{sendSnapshot();if(ready)publishSpectators();}catch{retryLater("Connection interrupted.",epoch);}
    }
    function requestRematch(){if(ready)publish();}
    function armExpiry(tag){
      if(expiry!==null)clear(expiry);
      expiry=delay(()=>retryLater("Connection timed out.",tag),lease);
    }
    function heartbeatTick(tag){
      if(!current(tag)||!ready||leaving)return;
      try{channel.send(packet("heartbeat"));pulse=delay(()=>heartbeatTick(tag),heartbeat);}catch{retryLater("Connection interrupted.",tag);}
    }
    function synchronized(tag){
      if(ready||!current(tag)||leaving||!sent||acked!==sent.id||remoteKey!==sent.key||key(snapshot())!==sent.key||snapshot().rounds===null)return;
      ready=true;remoteLeft=false;window.reset();clear(deadline);deadline=null;armExpiry(tag);pulse=delay(()=>heartbeatTick(tag),heartbeat);
      // Deliver consent before the ready callback so the app can complete a
      // mutually requested rematch as soon as the synchronized channel opens.
      if(consent)callbacks.rematch?.(consent.g,consent.requested);
      report("connected");
    }
    function opponentLeft(c,tag){
      if(!current(tag)||remoteLeft)return;
      remoteLeft=true;ready=false;window.reset();clearGameTimers();
      endWatchers("opponent");
      // ACK first; let the sender close the connection. Keep only the
      // short departure window for the player and spectator acknowledgements.
      try{c.send(packet("leave-ack"));}catch{}
      departure=delay(()=>finishRemoteLeave(c,tag),2000);
      report("left");
    }
    function finishRemoteLeave(c,tag){
      if(!current(tag)||channel!==c||!remoteLeft)return;
      clearGameTimers();channel=null;
      try{c.close();}catch{}
      maybeFinishRemoteLeave();
    }
    function maybeFinishRemoteLeave(){
      if(remoteLeft&&!channel&&!watchers.size&&!closed){closed=true;dispose();}
    }
    function attach(c,tag){
      if(!current(tag)||leaving||remoteLeft||channel){c?.close();return;}
      channel=c;remoteLeft=false;sent=null;remoteKey=null;acked=null;consent=null;
      window.arm();clear(deadline);deadline=delay(()=>retryLater("Synchronization timed out.",tag),timeout);
      report("synchronizing");
      c.on("open",()=>{if(!current(tag)||channel!==c)return;try{sendSnapshot();}catch{retryLater("Connection interrupted.",tag);}});
      c.on("data",m=>{
        if(!current(tag)||channel!==c)return;
        try{
          if(!m||m.protocol!==protocol||m.room!==meta.room||m.seat!==1-meta.seat)throw Error("Incompatible game connection. Refresh both browsers.");
          if(leaving){if(m.kind==="leave-ack"){leaveAcked=true;maybeFinishLeave();}else if(m.kind==="leave"){try{c.send(packet("leave-ack"));}catch{}leaveAcked=true;maybeFinishLeave();}return;}
          if(m.kind==="leave"){opponentLeft(c,tag);return;}
          if(remoteLeft)return;
          if(m.kind==="heartbeat"){if(ready)armExpiry(tag);return;}
          if(m.kind==="ack"){
            if(!Number.isSafeInteger(m.id)||m.id<1)throw Error("Invalid synchronization acknowledgement.");
            if(ready){armExpiry(tag);return;}
            if(sent?.id===m.id){acked=m.id;synchronized(tag);}
            return;
          }
          if(m.kind!=="snapshot"||!validVersion(m)||!Number.isSafeInteger(m.id)||m.id<1||typeof m.rematch!=="boolean"||m.rematch&&m.rounds===null)throw Error("Invalid multiplayer state.");
          if(m.rounds===null){
            if(ready||meta.seat!==0||callbacks.snapshot()===null||callbacks.paired?.())throw Error("This room is reserved for its original players.");
            sendSnapshot(false);return;
          }
          if(!Array.isArray(m.rounds)||!m.rounds.length)throw Error("Invalid multiplayer state.");
          callbacks.receive(m.rounds,m.generation,m.series,meta.seat===1?cleanCode(m.roomCode):undefined,Object.hasOwn(m,"playerName")?globalThis.HanamikojiOnline.cleanName(m.playerName):undefined);
          if(!current(tag)||channel!==c||leaving)return;
          if(ready){
            // The other seat may still be waiting on a newer synchronization
            // snapshot, e.g. after an invitation-code update during handshake.
            if(key(snapshot())===key(m))c.send(packet("ack",{id:m.id}));
            armExpiry(tag);callbacks.rematch?.(m.generation,m.rematch);return;
          }
          remoteKey=key(m);consent={g:m.generation,requested:m.rematch};
          // A new guest first installs a provisional copy; a returning seat
          // may carry a newer history. Both must confirm the same snapshot.
          sendSnapshot(false);
          if(key(snapshot())===remoteKey)c.send(packet("ack",{id:m.id}));
          synchronized(tag);
        }catch(err){conflict(err,tag);}
      });
      const disconnected=message=>{
        if(!current(tag)||channel!==c)return;
        if(leaving){leaveAcked=true;maybeFinishLeave();return;}
        if(remoteLeft){finishRemoteLeave(c,tag);return;}
        retryLater(message,tag);
      };
      c.on("close",()=>disconnected("Opponent disconnected."));
      c.on("error",()=>disconnected("Data connection failed."));
    }
    async function start(){
      if(closed||leaving||remoteLeft)return;
      const reconnecting=phase==="reconnecting"||phase==="paused";
      window.arm();dispose();remoteLeft=false;const tag=epoch;report(reconnecting?"reconnecting":"connecting");
      deadline=delay(()=>retryLater("Signaling timed out.",tag),timeout);
      try{
        const Peer=await load();if(!current(tag))return;
        peer=new Peer(own,{secure:true,debug:0});
        peer.on("open",()=>{
          if(!current(tag))return;
          clear(deadline);deadline=null;
          if(meta.seat===0){window.reset();report("waiting");return;}
          report(reconnecting?"reconnecting":"connecting",reconnecting?"Reconnecting to host…":"Connecting to host…");
          const c=peer.connect(other,{reliable:true,serialization:"binary",metadata:{protocol,room:meta.room,seat:meta.seat}});
          if(c)attach(c,tag);else retryLater("Unable to connect to host.",tag);
        });
        peer.on("connection",c=>{
          if(!current(tag)||leaving||remoteLeft||meta.seat!==0||c.metadata?.room!==meta.room){c.close();return;}
          if(c.metadata?.probeProtocol===probeProtocol&&typeof c.peer==="string"&&c.peer.startsWith("hanamikoji-probe-")){attachProbe(c,tag);return;}
          if(c.metadata?.watchProtocol===watchProtocol&&typeof c.peer==="string"&&c.peer.startsWith("hanamikoji-watch-")){attachWatcher(c,tag);return;}
          if(c.peer!==other||c.metadata?.protocol!==protocol||c.metadata?.seat!==1){c.close();return;}
          attach(c,tag);
        });
        peer.on("error",err=>{
          if(!current(tag))return;
          if(ready&&channel?.open)return; // A signaling failure does not invalidate a working data channel.
          if(err.type==="unavailable-id"){retryLater("This seat is already connected. Close its other tab.",tag);return;}
          if(meta.seat===0&&err.type==="peer-unavailable")return;
          retryLater(err.type==="peer-unavailable"?"Host is not online.":"Signaling or connection failed.",tag);
        });
        peer.on("disconnected",()=>{if(!ready||!channel?.open)retryLater("Signaling disconnected.",tag);});
        peer.on("close",()=>retryLater("Connection closed.",tag));
      }catch(err){retryLater(err.message||"Unable to start WebRTC.",tag);}
    }
    function resume(wake=false){
      if(closed||leaving||remoteLeft||ready||callbacks.pending?.())return;
      if(phase==="paused"||wake&&["connecting","reconnecting","synchronizing"].includes(phase)){
        window.reset();return start();
      }
    }
    return Object.freeze({start,stop,resume,leave,publish,publishSpectators,updateSpectating,requestRematch,ready:()=>ready,watcherCount:countWatchers});
  }
  // A separate short-lived, read-only probe asks the host rather than the
  // lobby registry whether a new visitor should join or spectate.
  function probe(room,onResult,options={}){
    if(!validRoom(room))throw Error("Invalid room.");
    const {load,delay,clear}=env(options),clientId=options.clientId||(()=> "hanamikoji-probe-"+globalThis.HanamikojiOnline.newRoom());
    let peer=null,channel=null,deadline=null,active=false,done=false;
    function stop(){active=false;done=true;clear(deadline);deadline=null;try{channel?.close();}catch{}try{peer?.destroy();}catch{}channel=peer=null;}
    function finish(result,error){if(!active)return;stop();onResult(result,error);}
    async function start(){
      if(active||done)return;active=true;
      deadline=delay(()=>finish(null,"Room check timed out. Try again."),timeout);
      try{
        const Peer=await load();if(!active)return;
        peer=new Peer(clientId(),{secure:true,debug:0});
        peer.on("open",()=>{
          if(!active)return;
          try{
            channel=peer.connect("hanamikoji-"+room+"-0",{reliable:true,serialization:"binary",metadata:{probeProtocol,room}});
            if(!channel){finish(null,"Unable to check room.");return;}
            channel.on("data",m=>{
              if(!m||m.probeProtocol!==probeProtocol||m.room!==room||!["join","watch","reserved","occupied"].includes(m.availability)){finish(null,"Invalid room response.");return;}
              finish({availability:m.availability,code:cleanCode(m.code)},null);
            });
            channel.on("close",()=>finish(null,"Room is unavailable. Refresh both browsers and try again."));
            channel.on("error",()=>finish(null,"Unable to check room."));
          }catch{finish(null,"Unable to check room.");}
        });
        peer.on("error",e=>finish(null,e.type==="peer-unavailable"?"Host is not online.":"Unable to check room."));
        peer.on("close",()=>finish(null,"Room check disconnected."));
        peer.on("disconnected",()=>finish(null,"Room check disconnected."));
      }catch{finish(null,"Unable to check room.");}
    }
    return Object.freeze({start,stop});
  }
  function watch(room,callbacks,options={}){
    if(!validRoom(room))throw Error("Invalid room.");
    const {load,delay,clear}=env(options),clientId=options.clientId||(()=> "hanamikoji-watch-"+globalThis.HanamikojiOnline.newRoom());
    let peer=null,channel=null,deadline=null,retry=null,pulse=null,expiry=null,epoch=0,closed=false,ready=false,phase="connecting";
    const window=retryWindow(delay,clear,()=>{if(!closed&&!ready){dispose();report("paused");}});
    function dispose(){
      epoch++;ready=false;for(const t of [deadline,retry,pulse,expiry])clear(t);deadline=retry=pulse=expiry=null;
      const p=peer,c=channel;peer=channel=null;try{c?.close();}catch{}try{p?.destroy();}catch{}
    }
    function report(next,message=phases[next]){phase=next;callbacks.status(message,ready,next);}
    function again(tag,message){
      if(closed||tag!==epoch)return;
      window.arm();dispose();report("reconnecting",phases.reconnecting+" "+message);
      if(!closed)retry=delay(()=>{retry=null;start();},4000);
    }
    function arm(tag){clear(expiry);expiry=delay(()=>again(tag,"Spectator connection timed out."),lease);}
    function tick(tag){
      if(closed||tag!==epoch||!ready)return;
      try{channel.send({watchProtocol,room,kind:"heartbeat"});pulse=delay(()=>tick(tag),heartbeat);}catch{again(tag,"Spectator connection failed.");}
    }
    async function start(){
      if(closed)return;window.arm();dispose();const tag=epoch;report("connecting","Connecting to room…");
      deadline=delay(()=>again(tag,"Spectator connection timed out."),timeout);
      try{
        const Peer=await load();if(closed||tag!==epoch)return;
        peer=new Peer(clientId(),{secure:true,debug:0});
        peer.on("open",()=>{
          if(closed||tag!==epoch)return;
          try{
            const c=peer.connect("hanamikoji-"+room+"-0",{reliable:true,serialization:"binary",metadata:{watchProtocol,room}});
            if(!c){again(tag,"Unable to spectate this room.");return;}channel=c;
            c.on("data",m=>{
              if(closed||tag!==epoch||channel!==c)return;
              try{
                if(!m||m.watchProtocol!==watchProtocol||m.room!==room)throw Error("Invalid spectator message.");
                if(m.kind==="denied"){closed=true;window.reset();dispose();report("error","This room does not allow spectating.");return;}
                if(m.kind==="left"){try{c.send({watchProtocol,room,kind:"left-ack"});}catch{}closed=true;window.reset();dispose();report("left","Room ended");return;}
                if(m.kind==="heartbeat"){if(ready)arm(tag);return;}
                if(m.kind!=="snapshot"||!validVersion(m)||!Array.isArray(m.rounds)||!m.rounds.length)throw Error("Invalid spectator snapshot.");
                callbacks.receive(m.rounds,m.generation,m.series,cleanCode(m.roomCode),Object.hasOwn(m,"playerNames")?globalThis.HanamikojiOnline.cleanNames(m.playerNames):undefined);
                if(closed||tag!==epoch)return;
                c.send({watchProtocol,room,kind:"ack"});
                if(!ready){ready=true;window.reset();clear(deadline);deadline=null;pulse=delay(()=>tick(tag),heartbeat);report("watching");}
                arm(tag);
              }catch(err){again(tag,err.message||"Invalid spectator snapshot.");}
            });
            c.on("close",()=>again(tag,ready?"Room disconnected.":"Room is not available for spectating."));
            c.on("error",()=>again(tag,"Spectator connection failed."));
          }catch{again(tag,"Unable to spectate this room.");}
        });
        peer.on("error",()=>{if(!ready)again(tag,"Room is not available for spectating.");});
        peer.on("disconnected",()=>{if(!channel?.open)again(tag,"Signaling disconnected.");});
        peer.on("close",()=>again(tag,"Spectator connection closed."));
      }catch{again(tag,"Unable to connect to room.");}
    }
    function stop(){closed=true;window.reset();dispose();}
    function resume(wake=false){if(!closed&&!ready&&(phase==="paused"||wake&&["connecting","reconnecting"].includes(phase))){window.reset();return start();}}
    return Object.freeze({start,stop,resume});
  }
  return Object.freeze({create,watch,probe,loadPeer,phases});
})();
