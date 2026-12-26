"use strict";
// PeerJS is fetched only when a live human game is requested.
globalThis.HanamikojiPeer=(function(){
  const URL="https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js";
  let loading=null;
  function loadPeer(){
    if(typeof globalThis.Peer==="function")return Promise.resolve(globalThis.Peer);
    if(loading)return loading;
    loading=new Promise((resolve,reject)=>{
      const script=document.createElement("script");script.src=URL;script.async=true;script.crossOrigin="anonymous";script.referrerPolicy="no-referrer";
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
  function create(meta,callbacks,options={}){
    const getPeer=options.load||loadPeer,delay=options.setTimeout||globalThis.setTimeout,clear=options.clearTimeout||globalThis.clearTimeout;
    const protocol=4,own="hanamikoji-"+meta.room+"-"+meta.seat,other="hanamikoji-"+meta.room+"-"+(1-meta.seat);
    let peer=null,channel=null,retry=null,deadline=null,closed=false,ready=false,epoch=0;
    const watchers=new Map(),watchProtocol=1;
    const countWatchers=()=>[...watchers.keys()].filter(c=>c.open).length;
    function watchersChanged(){callbacks.watchers?.(countWatchers());}
    function removeWatcher(c){
      if(!watchers.has(c))return;
      clear(watchers.get(c));watchers.delete(c);try{c.close();}catch{}watchersChanged();
    }
    function publishSpectators(){
      if(meta.seat!==0||!watchers.size)return;
      let message;
      try{
        const rounds=callbacks.snapshot();if(!rounds)return;
        message={watchProtocol,room:meta.room,rounds,generation:callbacks.generation?.()??0,series:callbacks.series?.()??[0,0],roomCode:callbacks.roomCode?.()??null};
      }catch{return;}
      for(const c of [...watchers.keys()])if(c.open)try{c.send(message);}catch{removeWatcher(c);}
    }
    function attachWatcher(c,tag){
      if(!ready||watchers.size>=16){c.close();return;}
      watchers.set(c,delay(()=>removeWatcher(c),18000));
      c.on("open",()=>{
        if(closed||tag!==epoch||!watchers.has(c))return;
        clear(watchers.get(c));watchers.set(c,null);publishSpectators();watchersChanged();
      });
      // A watch channel accepts no game input, including rematch requests.
      c.on("data",()=>removeWatcher(c));c.on("close",()=>removeWatcher(c));c.on("error",()=>removeWatcher(c));
    }
    function cancelTimers(){if(retry!==null)clear(retry);if(deadline!==null)clear(deadline);retry=deadline=null;}
    function dispose(){
      epoch++;ready=false;cancelTimers();const c=channel,p=peer;channel=peer=null;
      const oldWatchers=[...watchers];watchers.clear();for(const [w,t] of oldWatchers){clear(t);try{w.close();}catch{}}
      try{c?.close();}catch{}try{p?.destroy();}catch{}
    }
    function report(text){callbacks.status(text,ready);}
    function stop(){closed=true;dispose();}
    function retryLater(message,tag){
      if(closed||tag!==epoch)return;
      dispose();report(message+" Retrying…");
      retry=delay(()=>{retry=null;start();},4000);
    }
    function conflict(err,tag){
      if(closed||tag!==epoch)return;
      dispose();report(err.message||"Invalid multiplayer message. Reconnect or use turn links.");
    }
    function publish(){
      publishSpectators();if(!channel?.open)return;
      try{
        const rounds=callbacks.snapshot();
        // Send current generation consent with every snapshot, including
        // reconnects. Both seats can invite; a false value clears old consent.
        channel.send({protocol,room:meta.room,seat:meta.seat,...(meta.seat===0?{roomCode:callbacks.roomCode?.()??null}:{}),generation:callbacks.generation?.()??0,series:callbacks.series?.()??[0,0],rounds,rematch:rounds!==null&&callbacks.rematchRequested?.()===true});
      }catch(e){retryLater("Connection interrupted.",epoch);}
    }
    function requestRematch(){if(ready)publish();}
    function attach(c,tag){
      if(closed||tag!==epoch||channel){c?.close();return;}
      channel=c;
      if(deadline!==null)clear(deadline);
      deadline=delay(()=>retryLater("Connection timed out.",tag),18000);
      c.on("open",()=>{if(closed||tag!==epoch||channel!==c)return;report("Synchronizing…");publish();});
      c.on("data",message=>{
        if(closed||tag!==epoch||channel!==c)return;
        try{
          if(!message||message.protocol!==protocol||message.room!==meta.room||message.seat!==1-meta.seat)throw Error("Incompatible game connection.");
          const g=message.generation; if(!Number.isInteger(g)||g<0||g>0xffffffff||typeof message.rematch!=="boolean"||message.rematch&&message.rounds===null)throw Error("Invalid match generation or rematch request.");
          const series=message.series;
          if(!Array.isArray(series)||series.length!==2||!series.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff)||series[0]+series[1]>g)throw Error("Invalid room series score.");
          if(message.rounds===null){
            if(ready||meta.seat!==0||callbacks.snapshot()===null)throw Error("Opponent has no match to synchronize.");
          }else{
            if(!Array.isArray(message.rounds))throw Error("Invalid multiplayer state.");
            // Optional host-only presentation metadata; older protocol-4 peers
            // ignore the field and remain compatible. It never identifies a match.
            const code=meta.seat===1&&Object.hasOwn(message,"roomCode")?
              (typeof message.roomCode==="string"&&/^\d{3}$/.test(message.roomCode)?message.roomCode:null):undefined;
            callbacks.receive(message.rounds,g,series,code);
            callbacks.rematch?.(g,message.rematch);
          }
          if(deadline!==null)clear(deadline);deadline=null;
          if(!ready){ready=true;report("Connected");}
        }catch(err){conflict(err,tag);}
      });
      c.on("close",()=>retryLater("Opponent disconnected.",tag));
      c.on("error",()=>retryLater("Data connection failed.",tag));
    }
    async function start(){
      if(closed)return;
      dispose();const tag=epoch;report("Connecting…");
      deadline=delay(()=>retryLater("Signaling timed out.",tag),18000);
      try{
        const Peer=await getPeer();
        if(closed||tag!==epoch)return;
        peer=new Peer(own,{secure:true,debug:0});
        peer.on("open",()=>{
          if(closed||tag!==epoch)return;
          if(deadline!==null)clear(deadline);deadline=null;
          if(meta.seat===0){report("Waiting for opponent…");return;}
          report("Connecting to host…");
          const c=peer.connect(other,{reliable:true,serialization:"binary",metadata:{protocol,room:meta.room,seat:meta.seat}});
          if(c)attach(c,tag);else retryLater("Unable to connect to host.",tag);
        });
        peer.on("connection",c=>{
          if(closed||tag!==epoch||meta.seat!==0||c.metadata?.room!==meta.room){c.close();return;}
          if(c.metadata?.watchProtocol===watchProtocol&&typeof c.peer==="string"&&c.peer.startsWith("hanamikoji-watch-")){attachWatcher(c,tag);return;}
          if(c.peer!==other||c.metadata?.protocol!==protocol||c.metadata?.seat!==1){c.close();return;}
          attach(c,tag);
        });
        peer.on("error",err=>{
          if(closed||tag!==epoch)return;
          if(ready&&channel?.open&&["network","disconnected","socket-error","socket-closed","unavailable-id"].includes(err.type))return;
          retryLater(err.type==="unavailable-id"?"This seat is already connected. Close its other tab.":err.type==="peer-unavailable"?"Host is not online.":"Signaling or connection failed.",tag);
        });
        peer.on("disconnected",()=>{if(!ready||!channel?.open)retryLater("Signaling disconnected.",tag);});
        peer.on("close",()=>retryLater("Connection closed.",tag));
      }catch(err){retryLater(err.message||"Unable to start WebRTC.",tag);}
    }
    return Object.freeze({start,stop,publish,publishSpectators,requestRematch,ready:()=>ready,watcherCount:countWatchers});
  }
  // A viewer has its own random PeerJS ID and receives snapshots only.
  function watch(room,callbacks,options={}){
    if(typeof room!=="string"||!/^[0-9a-f]{32}$/.test(room))throw Error("Invalid room.");
    const load=options.load||loadPeer,delay=options.setTimeout||globalThis.setTimeout,clear=options.clearTimeout||globalThis.clearTimeout,
      clientId=options.clientId||(()=> "hanamikoji-watch-"+globalThis.HanamikojiOnline.newRoom()),watchProtocol=1;
    let peer=null,channel=null,deadline=null,retry=null,epoch=0,closed=false,received=false;
    function dispose(){
      epoch++;if(deadline!==null)clear(deadline);if(retry!==null)clear(retry);deadline=retry=null;
      const p=peer,c=channel;peer=channel=null;try{c?.close();}catch{}try{p?.destroy();}catch{}
    }
    function again(tag,message){
      if(closed||tag!==epoch)return;
      dispose();callbacks.status(message+" Retrying…",false);
      if(!closed)retry=delay(()=>{retry=null;start();},4000);
    }
    async function start(){
      if(closed)return;dispose();const tag=epoch;callbacks.status("Connecting to room…",false);
      deadline=delay(()=>again(tag,"Watch connection timed out."),18000);
      try{
        const Peer=await load();if(closed||tag!==epoch)return;
        peer=new Peer(clientId(),{secure:true,debug:0});
        peer.on("open",()=>{
          if(closed||tag!==epoch)return;
          try{
            const c=peer.connect("hanamikoji-"+room+"-0",{reliable:true,serialization:"binary",metadata:{watchProtocol,room}});
            if(!c){again(tag,"Unable to watch room.");return;}channel=c;
            c.on("data",m=>{
              if(closed||tag!==epoch||channel!==c)return;
              try{
                if(!m||m.watchProtocol!==watchProtocol||m.room!==room||!Array.isArray(m.rounds)||!m.rounds.length||
                  !Number.isInteger(m.generation)||m.generation<0||m.generation>0xffffffff||!Array.isArray(m.series)||m.series.length!==2||
                  !m.series.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff)||m.series[0]+m.series[1]>m.generation)throw Error("Invalid spectator snapshot.");
                const code=typeof m.roomCode==="string"&&/^\d{3}$/.test(m.roomCode)?m.roomCode:null;
                callbacks.receive(m.rounds,m.generation,m.series,code);
                if(closed||tag!==epoch)return;
                if(deadline!==null){clear(deadline);deadline=null;callbacks.status("Watching",true);}
                received=true;
              }catch(err){again(tag,err.message||"Invalid spectator snapshot.");}
            });
            c.on("close",()=>again(tag,received?"Room disconnected.":"Room is not available to watch."));
            c.on("error",()=>again(tag,"Watch connection failed."));
          }catch{again(tag,"Unable to watch room.");}
        });
        peer.on("error",()=>again(tag,"Room is not available to watch."));
        peer.on("disconnected",()=>{if(!channel?.open)again(tag,"Signaling disconnected.");});
        peer.on("close",()=>again(tag,"Watch connection closed."));
      }catch{again(tag,"Unable to connect to room.");}
    }
    function stop(){closed=true;dispose();}
    return Object.freeze({start,stop});
  }
  return Object.freeze({create,watch,loadPeer});
})();
