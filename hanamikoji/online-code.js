"use strict";
// Short codes are temporary PeerJS rendezvous aliases, never game identities.
// Both legacy invitation links and the full 128-bit room ID remain valid.
globalThis.HanamikojiRoomCode=(function(){
  const prefix="hanamikoji-jchen419-room-v1-",version=1,codePattern=/^\d{3}$/,roomPattern=/^[0-9a-f]{32}$/;
  const validCode=x=>typeof x==="string"&&codePattern.test(x),validRoom=x=>typeof x==="string"&&roomPattern.test(x);
  const format=n=>String(n).padStart(3,"0"),timeout=12000;
  function environment(options){
    return {load:options.load||(()=>globalThis.HanamikojiPeer.loadPeer()),delay:options.setTimeout||globalThis.setTimeout,clear:options.clearTimeout||globalThis.clearTimeout,
      random:options.random||Math.random,clientId:options.clientId||(()=>prefix+"lookup-"+globalThis.HanamikojiOnline.newRoom())};
  }
  function host(room,preferred,onCode,options={}){
    if(!validRoom(room))throw Error("Invalid room ID.");
    const {load,delay,clear,random}=environment(options);
    let active=false,epoch=0,peer=null,deadline=null,retry=null,code=null,hint=validCode(preferred)?preferred:null;
    const channels=new Map();
    function notify(next){if(code===next)return;code=next;onCode(next);}
    function dispose(){
      epoch++;
      for(const t of [deadline,retry])if(t!==null)clear(t);
      deadline=retry=null;
      const p=peer;peer=null;
      for(const [c,t] of channels){clear(t);try{c.close();}catch{}}
      channels.clear();try{p?.destroy();}catch{}
    }
    const current=tag=>active&&tag===epoch;
    function later(tag){
      if(!current(tag))return;
      dispose();notify(null);
      if(active)retry=delay(()=>{retry=null;batch();},4000+Math.floor(random()*1000));
    }
    function serve(c,tag,candidate){
      if(!current(tag)||code!==candidate||c.metadata?.roomCode!==version||c.metadata?.code!==candidate||channels.size>=16){c.close();return;}
      const remove=()=>{const t=channels.get(c);if(t!==undefined){clear(t);channels.delete(c);}};
      const close=()=>{remove();try{c.close();}catch{}};
      channels.set(c,delay(close,timeout));
      c.on("close",remove);c.on("error",close);
      c.on("open",()=>{
        if(!current(tag)||!channels.has(c))return;
        try{c.send({version,code:candidate,room});}catch{close();}
      });
    }
    async function claim(n,remaining){
      if(!active)return;
      dispose();const tag=epoch,candidate=format(n);
      deadline=delay(()=>later(tag),timeout);
      try{
        const Peer=await load();if(!current(tag))return;
        peer=new Peer(prefix+candidate,{secure:true,debug:0});
        peer.on("open",()=>{
          if(!current(tag))return;
          clear(deadline);deadline=null;hint=candidate;notify(candidate);
        });
        peer.on("connection",c=>serve(c,tag,candidate));
        peer.on("error",err=>{
          if(!current(tag))return;
          if(code===null&&err.type==="unavailable-id"&&remaining>1){claim((n+1)%1000,remaining-1);return;}
          if(code===null&&err.type==="unavailable-id")hint=null;
          later(tag);
        });
        peer.on("disconnected",()=>later(tag));peer.on("close",()=>later(tag));
      }catch{later(tag);}
    }
    function batch(){claim(hint===null?Math.floor(random()*1000):Number(hint),16);}
    function start(){if(!active){active=true;batch();}}
    function stop(){active=false;dispose();code=null;}
    return Object.freeze({start,stop});
  }
  function lookup(code,onResult,options={}){
    if(!validCode(code))throw Error("Invalid room code.");
    const {load,delay,clear,clientId}=environment(options);
    let active=false,done=false,peer=null,channel=null,deadline=null;
    function dispose(){
      if(deadline!==null)clear(deadline);deadline=null;
      const p=peer,c=channel;peer=channel=null;
      try{c?.close();}catch{}try{p?.destroy();}catch{}
    }
    function finish(room,error){
      if(!active||done)return;
      active=false;done=true;dispose();onResult(room,error);
    }
    async function start(){
      if(active||done)return;active=true;
      deadline=delay(()=>finish(null,"Room lookup timed out. Try again or use the full invitation link."),timeout);
      try{
        const Peer=await load();if(!active)return;
        peer=new Peer(clientId(),{secure:true,debug:0});
        peer.on("open",()=>{
          if(!active)return;
          try{
            const c=peer.connect(prefix+code,{reliable:true,serialization:"binary",metadata:{roomCode:version,code}});
            if(!c){finish(null,"Unable to look up room.");return;}
            channel=c;
            c.on("data",m=>{
              if(!active||channel!==c)return;
              if(!m||m.version!==version||m.code!==code||!validRoom(m.room)){finish(null,"Invalid room code response.");return;}
              finish(m.room,null);
            });
            c.on("close",()=>finish(null,"Room lookup disconnected. Try again."));
            c.on("error",()=>finish(null,"Room lookup failed. Try again."));
          }catch{finish(null,"Unable to look up room.");}
        });
        peer.on("error",err=>finish(null,err.type==="peer-unavailable"?"No host found for code "+code+".":"Room lookup failed. Try again or use the full invitation link."));
        peer.on("disconnected",()=>finish(null,"Room lookup disconnected. Try again."));
        peer.on("close",()=>finish(null,"Room lookup disconnected. Try again."));
      }catch{finish(null,"Unable to look up room. Check your connection.");}
    }
    function stop(){active=false;done=true;dispose();}
    return Object.freeze({start,stop});
  }
  return Object.freeze({host,lookup});
})();
