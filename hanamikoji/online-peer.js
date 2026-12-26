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
    function cancelTimers(){if(retry!==null)clear(retry);if(deadline!==null)clear(deadline);retry=deadline=null;}
    function dispose(){
      epoch++;ready=false;cancelTimers();const c=channel,p=peer;channel=peer=null;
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
      if(!channel?.open)return;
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
          if(closed||tag!==epoch||meta.seat!==0||c.peer!==other||c.metadata?.protocol!==protocol||c.metadata?.room!==meta.room||c.metadata?.seat!==1){c.close();return;}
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
    return Object.freeze({start,stop,publish,requestRematch,ready:()=>ready});
  }
  return Object.freeze({create,loadPeer});
})();
