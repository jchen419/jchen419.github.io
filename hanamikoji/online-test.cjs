"use strict";
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");require("./online-peer.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO,O=globalThis.HanamikojiOnline,P=globalThis.HanamikojiPeer;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m);},rng=S.rng(168193);
const room="0123456789abcdef0123456789abcdef",host={room,seat:0,mode:"live"},guest={room,seat:1,mode:"live"};
let states=0,rounds=0,offers=0,links=0,roundTrips=0,oldChars=0,newChars=0,minChars=Infinity,maxChars=0;
const reject=(fn,m)=>{let failed=false;try{fn();}catch{failed=true;}check(failed,m);};
for(let g=0;g<35;g++){
 let s=E.newGame(rng,g%2),archive=[],prior=null;
 while(true){
  const canonical=O.canonical(host,s,archive),r=O.fromCanonical(guest,canonical),v=E.view(s,1),w=E.view(r.state,0);
  check(eq(v.hand,w.hand)&&eq(v.table.slice().reverse(),w.table)&&eq(v.used.slice().reverse(),w.used)&&eq(v.scores.slice().reverse(),w.scores),"Guest perspective");
  check(eq(v.owners.map(x=>x===null?null:1-x),w.owners)&&w.turn===1-v.turn,"Favor and turn perspective");
  check(eq(O.canonical(guest,r.state,r.archive),canonical),"Seat swap is involutive");
  check(O.compare(canonical,canonical)===0,"Identical snapshot");
  if(prior){check(O.compare(prior,canonical)===1&&O.compare(canonical,prior)===-1,"Monotone synchronization");}
  if(s.phase==="choose"){offers++;check(w.pending.actor===1-v.pending.actor,"Offer actor");}
  const localSave=O.encode(guest,r.state,r.archive,[],44),restored=I.restore(localSave);
  check(eq(restored.state,r.state)&&eq(restored.online,guest)&&restored.decisionSeed===44,"Online autosave");
  const copied=I.restore(I.exportGame("human",r.state,r.archive,[],71,guest));
  check(eq(copied.state,r.state)&&eq(copied.online,guest),"Compact game export imports");
  const turnLink="https://example.test/#"+O.turn(host,s,archive).slice(1);
  const link=I.restore(turnLink);
  check(eq(link.state,r.state)&&eq(link.archive,r.archive)&&link.online.seat===1&&link.online.mode==="links","Turn link perspective");links++;
  check(eq(O.canonical(link.online,link.state,link.archive),canonical),"Compact exact history");
  const legacy="#turn="+globalThis.HanamikojiTurnCodec.base64(Array.from(O.encode({...guest,mode:"links"},r.state,r.archive,[],0),c=>c.charCodeAt(0)));
  const older=I.restore(legacy);
  check(eq(older.state,link.state)&&eq(older.archive,link.archive),"Legacy link compatibility");
  check(turnLink.length<legacy.length+21,"Compact notation reduces length");
  const size=turnLink.split("#")[1].length+1;
  oldChars+=legacy.length;newChars+=size;minChars=Math.min(minChars,size);maxChars=Math.max(maxChars,size);
  if(s.phase==="gameOver"){
    const token=O.turn(guest,r.state,r.archive),back=I.restore(token);
    check(eq(back.state,s)&&back.online.seat===0,"Host recipient");
    const i=token.length-4,broken=token.slice(0,i)+(token[i]==="A"?"B":"A")+token.slice(i+1);
    reject(()=>I.restore(broken),"Checksum corruption rejected");
    reject(()=>I.restore(token.slice(0,-4)),"Truncated link rejected");
  }
  for(const p of r.replay.locations()){
   const h=O.fromCanonical(host,canonical).replay.get(p.round,p.step),j=r.replay.get(p.round,p.step);
   check(eq(h.human.table.slice().reverse(),j.human.table)&&h.canReveal===j.canReveal,"Replay perspective");
   if(!j.canReveal)check(!j.bot,"Active-round hidden data not exposed in replay");
  }
  states++;prior=canonical;
  if(s.phase==="gameOver")break;
  if(s.phase==="roundEnd"){rounds++;if(s.round>=3)break;archive.push(E.view(s,0));s=E.nextRound(s,rng);continue;}
  // Alternate between applying a move in host orientation and guest orientation.
  const actor=O.nextActor(s),local=actor===0?s:r.state;
  if(local.phase==="choose")E.choose(local,0,Math.floor(rng()*local.pending.groups.length));
  else{const m=E.legalMoves(E.view(local,0));const move=m[Math.floor(rng()*m.length)];E.play(local,0,move.action,move.cards);}
  if(actor===1){const back=O.fromCanonical(host,O.canonical(guest,local,r.archive));s=back.state;archive=back.archive;roundTrips++;}
 }
}
const a=E.newGame(rng,0),base=O.canonical(host,a,[]),b=O.fromCanonical(host,base).state,c=O.fromCanonical(host,base).state;
const ms=E.legalMoves(E.view(a,0));E.play(b,0,ms[0].action,ms[0].cards);const other=ms.find(m=>m.action!==ms[0].action);E.play(c,0,other.action,other.cards);
reject(()=>O.compare(O.canonical(host,b,[]),O.canonical(host,c,[])),"Conflicting legal forks rejected");
reject(()=>O.compare(base,O.canonical(host,E.newGame(rng,0),[])),"Changed deal rejected");
reject(()=>O.fromCanonical({...host,seat:2},base),"Invalid seat");
reject(()=>I.restore("#turn=bad!"),"Malformed link rejected");
check(O.invitation("https://example.test/#room="+room)===room,"Invitation parsing");
check(states>0&&offers>0&&links>0&&roundTrips>0&&rounds>0,"Coverage");
// Rematch generations survive both portable formats and the autosave.
const rematchMeta={...host,generation:1},fresh=E.newGame(rng,0),freshRounds=O.canonical(rematchMeta,fresh,[]);
check(O.compare(base,freshRounds,host,rematchMeta)===1&&O.compare(freshRounds,base,rematchMeta,host)===-1,"Generation precedes history comparison");
reject(()=>O.compare(base,freshRounds,rematchMeta,rematchMeta),"Different shuffles still conflict in one generation");
const rematchCode=I.exportGame("human",fresh,[],[],0,rematchMeta),rematchLink=O.turn(rematchMeta,fresh,[]);
check(rematchCode.startsWith("4.")&&eq(I.restore(rematchCode).online,rematchMeta),"Rematch game code preserves generation");
check(rematchLink.startsWith("#turn=3.")&&eq(I.restore(rematchLink).online,{...guest,mode:"links",generation:1}),"Rematch turn link preserves recipient and generation");
check(eq(I.restore(O.encode(rematchMeta,fresh,[],[],0)).online,rematchMeta),"Rematch autosave preserves generation");
reject(()=>O.metadata({...host,generation:-1}),"Invalid generation rejected");
const seriesMeta={...host,generation:5,series:[3,2]},seriesCode=I.exportGame("human",fresh,[],[],0,seriesMeta);
check(seriesCode.startsWith("5.")&&eq(I.restore(seriesCode).online,seriesMeta)&&eq(I.restore(seriesCode).state,fresh),"Series game code preserves canonical room score");
check(eq(I.restore(O.encode(seriesMeta,fresh,[],[],0)).online,seriesMeta),"Series autosave roundtrip");
const seriesLink=O.turn(seriesMeta,fresh,[]),seriesGuest=I.restore(seriesLink);
check(seriesLink.startsWith("#turn=4.")&&eq(seriesGuest.online,{...guest,mode:"links",generation:5,series:[3,2]}),"Series turn link keeps host-seat score for guest");
check(eq(O.canonical(seriesGuest.online,seriesGuest.state,seriesGuest.archive),freshRounds),"Series link preserves exact deal");
check(O.compare(base,freshRounds,host,seriesMeta)===1&&O.compare(freshRounds,base,seriesMeta,host)===-1,"Series generations reject rollback");
reject(()=>O.metadata({...host,generation:1,series:[1,1]}),"Impossible series score rejected");
reject(()=>O.compare(freshRounds,freshRounds,seriesMeta,{...seriesMeta,series:[2,3]}),"Conflicting scores in same generation rejected");
reject(()=>O.compare(freshRounds,freshRounds,seriesMeta,{...seriesMeta,generation:6,series:[2,3]}),"A newer generation cannot reduce either player's score");
console.log("Passed online state tests",{states,rounds,offers,links,roundTrips,oldAverage:Math.round(oldChars/links),newAverage:Math.round(newChars/links),minChars,maxChars});


async function connectionTests(){
  // In-memory PeerJS-style event emitters with separate message and timeout
  // queues: no network, CDN, browser globals, or real timers are needed.
  const messages=[],timers=new Map(),peers=new Map();let timerId=0,connects=0,clock=0,drop=()=>false;
  const later=fn=>messages.push(fn);
  const setTimer=(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms,due:clock+ms});return id;};
  const clearTimer=id=>timers.delete(id);
  class Emitter{
    constructor(){this.handlers={};}
    on(k,fn){(this.handlers[k]??=[]).push(fn);}
    emit(k,v){for(const fn of this.handlers[k]||[])fn(v);}
  }
  class Channel extends Emitter{
    constructor(peer,metadata){super();this.peer=peer;this.metadata=metadata;this.open=false;this.closed=false;}
    send(data){if(!this.open)throw Error("Channel closed");const remote=this.remote;later(()=>{if(remote.open&&!drop(data))remote.emit("data",JSON.parse(JSON.stringify(data)));});}
    close(){if(this.closed)return;this.closed=true;this.open=false;const remote=this.remote;later(()=>this.emit("close"));if(remote&&!remote.closed){remote.closed=true;remote.open=false;later(()=>remote.emit("close"));}}
  }
  class FakePeer extends Emitter{
    constructor(id){super();this.id=id;this.channels=[];this.destroyed=false;
      if(peers.has(id)){later(()=>this.emit("error",{type:"unavailable-id"}));return;}
      peers.set(id,this);later(()=>{if(!this.destroyed)this.emit("open",id);});
    }
    connect(id,opts){
      const c=new Channel(id,opts.metadata),p=peers.get(id);this.channels.push(c);connects++;
      if(!p){later(()=>this.emit("error",{type:"peer-unavailable"}));return c;}
      const d=new Channel(this.id,opts.metadata);c.remote=d;d.remote=c;p.channels.push(d);
      later(()=>{if(!c.closed&&!d.closed)p.emit("connection",d);});
      later(()=>{if(!c.closed&&!d.closed){c.open=d.open=true;c.emit("open");d.emit("open");}});
      return c;
    }
    destroy(){if(this.destroyed)return;this.destroyed=true;if(peers.get(this.id)===this)peers.delete(this.id);for(const c of this.channels)c.close();later(()=>this.emit("close"));}
  }
  async function flush(){for(let i=0;i<20;i++){await Promise.resolve();while(messages.length)messages.shift()();}}
  function retry(){const due=[...timers].filter(([,t])=>t.ms===4000);for(const [id,t] of due){if(timers.delete(id))t.fn();}return due.length;}
  async function advance(ms){
    const end=clock+ms;
    for(;;){
      const due=[...timers].filter(([,t])=>t.due<=end).sort((a,b)=>a[1].due-b[1].due)[0];
      if(!due)break;
      const [id,t]=due;clock=t.due;timers.delete(id);t.fn();await flush();
    }
    clock=end;await flush();
  }
  const opts={load:async()=>FakePeer,setTimeout:setTimer,clearTimeout:clearTimer};
  async function probeRoom(){
    let result,error;
    const p=P.probe(room,(r,e)=>{result=r;error=e;},{...opts,clientId:()=>"hanamikoji-probe-test"});
    await p.start();await flush();check(!error&&result,"Direct host query succeeded");return result;
  }
  let hostState=base,guestState=null,hs="",gs="",hostReceived=0,guestReceived=0,hostGeneration=0,guestGeneration=0,hostSeries=[0,0],guestSeries=[0,0],rematches=0;
  let hostConsent=false,guestConsent=false,hostSawConsent=false,guestSawConsent=false,hostCode="042",guestCode,watchCount=0;
  let hostName="Hana",guestName="  Ren  ",knownHost="",knownGuest="";
  const acceptHost=(r,g,series,code,name)=>{const renamed=name!==undefined&&name!==knownGuest;if(name!==undefined)knownGuest=name;if(renamed)A.publishSpectators();hostReceived++;if(O.compare(hostState,r,{generation:hostGeneration,series:hostSeries},{generation:g,series})>0){hostState=r;hostGeneration=g;hostSeries=series;A.publishSpectators();}};
  const acceptGuest=(r,g,series,code,name)=>{if(name!==undefined)knownHost=name;if(code!==undefined)guestCode=code;guestReceived++;if(!guestState||O.compare(guestState,r,{generation:guestGeneration,series:guestSeries},{generation:g,series})>0){guestState=r;if(g!==guestGeneration){guestConsent=false;guestSawConsent=false;}guestGeneration=g;guestSeries=series;}};
  let allowWatching=true;
  const A=P.create(host,{playerName:()=>hostName,playerNames:()=>[hostName,knownGuest],allowSpectating:()=>allowWatching,watchers:n=>watchCount=n,roomCode:()=>hostCode,snapshot:()=>hostState,generation:()=>hostGeneration,series:()=>hostSeries,rematchRequested:()=>hostConsent,receive:acceptHost,rematch:(g,yes)=>{
    if(g!==hostGeneration)return;hostSawConsent=yes;
    if(hostConsent&&yes){hostGeneration++;hostSeries=[0,hostSeries[1]+1];hostState=O.canonical(host,E.newGame(rng,0),[]);hostConsent=hostSawConsent=false;rematches++;A.publish();}
  },status:(s,ready)=>{hs=s;if(!ready)hostSawConsent=false;}},opts);
  const guestCallbacks={playerName:()=>guestName,snapshot:()=>guestState,generation:()=>guestGeneration,series:()=>guestSeries,rematchRequested:()=>guestConsent,receive:acceptGuest,rematch:(g,yes)=>{if(g===guestGeneration)guestSawConsent=yes;},status:(s,ready)=>{gs=s;if(!ready)guestSawConsent=false;}};
  const B=P.create(guest,guestCallbacks,opts);
  await A.start();await flush();check(!A.ready()&&hs.includes("Waiting"),"Host waits");
  check((await probeRoom()).availability==="join","Waiting host confirms availability directly");
  drop=m=>m.protocol===5&&m.seat===0&&m.kind==="snapshot";
  await B.start();await flush();
  check(!A.ready()&&!B.ready()&&guestState===null,"No premature Connected before host snapshot arrives");
  check((await probeRoom()).availability==="reserved","A synchronizing seat cannot be claimed by another newcomer");
  drop=m=>m.protocol===5&&m.seat===1&&m.kind==="ack";
  A.publish();await flush();
  check(!A.ready()&&B.ready()&&eq(hostState,guestState),"Host waits for actual guest acknowledgment even after guest validates snapshot");
  // A new snapshot while the guest is already ready must still receive an ACK.
  drop=()=>false;A.publish();await flush();
  check(A.ready()&&B.ready()&&eq(hostState,guestState)&&hs==="Connected"&&gs==="Connected"&&guestCode==="042","Acknowledged join handshake includes room code");
  check((await probeRoom()).availability==="watch","Occupied room confirms spectator route without lobby discovery");
  check(knownHost==="Hana"&&knownGuest==="Ren","Both player names travel with the acknowledged snapshot");
  check(O.cleanName(" \u202eA\n  B ")==="A B"&&Array.from(O.cleanName("x".repeat(50))).length===24&&O.cleanName({})==="","Name normalization removes controls and bounds metadata");
  allowWatching=false;
  check((await probeRoom()).availability==="occupied","Host probe refuses spectating when disabled");
  let refused="",refusedReady=false,refusedSnapshots=0;
  const refusedViewer=P.watch(room,{receive:()=>refusedSnapshots++,status:(s,ready,phase)=>{refused=s;refusedReady=ready;check(phase!=="watching","Prohibited viewer never enters watching state");}},{...opts,clientId:()=>"hanamikoji-watch-refused"});
  await refusedViewer.start();await flush();
  check(refused.includes("does not allow spectating")&&!refusedReady&&refusedSnapshots===0&&A.watcherCount()===0&&A.ready()&&B.ready(),"Direct spectator bypass denied before any game snapshot; players stay connected");
  check(!peers.has("hanamikoji-watch-refused"),"Rejected viewer releases its peer without retry");
  refusedViewer.stop();allowWatching=true;
  hostCode="007";A.publish();await flush();check(guestCode==="007"&&eq(hostState,guestState),"Room code changes without a game move");
  let watched=null,wg=-1,ws=null,wcode=null,watchReady=false,watchedNames=null;
  const watchOpts={...opts,clientId:()=>"hanamikoji-watch-test"};
  let watchStatus="";
  let W=P.watch(room,{receive:(r,g,s,code,names)=>{watched=r;wg=g;ws=s;wcode=code;watchedNames=names;},status:(s,ready)=>{watchStatus=s;watchReady=ready;}},watchOpts);
  await W.start();await flush();
  check(watchReady&&watchCount===1&&A.watcherCount()===1&&eq(watched,hostState)&&wcode==="007","Read-only spectator connects to host without using player seat");
  check(eq(watchedNames,["Hana","Ren"]),"Spectator receives both names in host order");
  const unchangedGame=hostState;hostName="Mika";A.publish();await flush();
  check(knownHost==="Mika"&&eq(watchedNames,["Mika","Ren"])&&eq(hostState,unchangedGame),"Host rename reaches guest and spectator without a move");
  guestName="";B.publish();await flush();
  check(knownGuest===""&&eq(watchedNames,["Mika",""])&&A.ready()&&B.ready(),"Guest can clear name without disconnecting");
  const previouslyWatched=watched;
  allowWatching=false;A.updateSpectating();
  hostState=O.canonical(host,b,[]);A.publish();await flush();
  check(A.ready()&&B.ready()&&eq(hostState,guestState)&&eq(watched,previouslyWatched)&&!watchReady&&watchStatus.includes("does not allow spectating")&&A.watcherCount()===0,"Disabling spectating terminates active viewers before the next snapshot, keeping players connected");
  check((await probeRoom()).availability==="occupied","Live toggle changes authoritative occupancy");
  await advance(2000);
  check(!peers.has("hanamikoji-watch-test"),"Revoked watcher stops retrying");
  allowWatching=true;A.updateSpectating();
  W=P.watch(room,{receive:(r,g,s,code)=>{watched=r;wg=g;ws=s;wcode=code;},status:(s,ready)=>{watchStatus=s;watchReady=ready;}},watchOpts);
  await W.start();await flush();
  check(watchReady&&A.watcherCount()===1&&eq(watched,hostState),"Re-enabled room accepts a new spectator with current snapshot");
  const next=O.fromCanonical(host,hostState).state;const actor=O.nextActor(next);
  if(next.phase==="choose")E.choose(next,actor,0);else{const m=E.legalMoves(E.view(next,actor))[0];E.play(next,actor,m.action,m.cards);}
  guestState=O.canonical(host,next,[]);B.publish();await flush();check(eq(hostState,guestState)&&eq(watched,hostState),"Guest move relayed to spectator");
  peers.get("hanamikoji-watch-test").channels[0].send({rematch:true});await flush();check(A.ready()&&B.ready()&&!watchReady&&watchCount===0,"Spectator input is rejected without affecting players");
  W.stop();await flush();
  const beforeReconnect=connects,guestPeer=peers.get("hanamikoji-"+room+"-1");guestPeer.channels[0].close();await flush();
  check(!A.ready()&&!B.ready()&&retry()===2,"Disconnect pauses both and schedules retry");
  await flush();check(A.ready()&&B.ready()&&eq(hostState,guestState)&&connects>beforeReconnect&&guestCode==="007","Reconnect synchronizes");
  // A reconnecting peer may have an older saved position; the newer valid
  // history wins, with no rollback of the current peer.
  B.stop();await flush();check(!A.ready(),"Host detects guest closure");
  guestState=base;const C=P.create(guest,guestCallbacks,opts);
  check(retry()===1,"Host schedules reconnect");await flush();await C.start();await flush();
  check(A.ready()&&C.ready()&&eq(hostState,guestState),"Stale saved guest catches up");
  const W2=P.watch(room,{receive:(r,g,s,code)=>{watched=r;wg=g;ws=s;wcode=code;},status:(_,ready)=>watchReady=ready},watchOpts);
  await W2.start();await flush();check(watchReady&&watchCount===1,"Spectator joins again after reconnect");
  hostConsent=true;A.requestRematch();await flush();
  check(guestSawConsent&&rematches===0&&!hostSawConsent,"Host invitation reaches guest without starting a game");
  const beforeRematch=connects;
  guestConsent=true;C.requestRematch();C.requestRematch();await flush();
  check(rematches===1&&hostGeneration===1&&guestGeneration===1&&eq(hostSeries,[0,1])&&eq(guestSeries,hostSeries)&&eq(hostState,guestState)&&connects===beforeRematch&&A.ready()&&C.ready(),"Mutual consent creates one same-channel rematch");
  check(!hostConsent&&!guestConsent&&!hostSawConsent&&!guestSawConsent,"Next generation clears both consents");
  check(wg===1&&eq(ws,[0,1])&&eq(watched,hostState)&&watchReady&&watchCount===1,"Spectator follows same-channel rematch and score");
  peers.get("hanamikoji-"+room+"-1").channels[0].close();await flush();
  check(!A.ready()&&!C.ready()&&!watchReady&&A.watcherCount()===0,"Player connection loss closes spectator channel independently");
  check(retry()===3,"Both players and spectator schedule reconnect");
  await flush();
  // If the spectator reaches the host before the player handshake, it retries.
  if(!watchReady){check(retry()===1,"Viewer retries after room becomes occupied");await flush();}
  check(A.ready()&&C.ready()&&watchReady&&watchCount===1&&wg===1&&eq(watched,hostState),"Viewer automatically reconnects to the same rematch");
  // A silent spectator channel must expire without interrupting gameplay.
  drop=m=>m.watchProtocol===2;await advance(36000);
  check(A.ready()&&C.ready()&&!watchReady&&A.watcherCount()===0,"Silent spectator heartbeat lease expires independently");
  drop=()=>false;await advance(4000);
  check(A.ready()&&C.ready()&&watchReady&&A.watcherCount()===1,"Spectator resumes after the silent outage");
  // A channel can remain nominally open while both directions lose data.
  drop=m=>m.protocol===5;await advance(36000);
  check(!A.ready()&&!C.ready()&&!watchReady&&hs.includes("Reconnecting")&&gs.includes("Reconnecting"),"Silent player outage detected by receive leases");
  drop=()=>false;await advance(12000);
  check(A.ready()&&C.ready()&&watchReady&&eq(hostState,guestState)&&eq(watched,hostState),"Players and watcher resynchronize after heartbeat loss");
  // Explicit guest departure closes both seats and all spectator sessions.
  C.leave();await flush();
  check(!A.ready()&&!C.ready()&&hs==="Opponent left"&&!watchReady&&A.watcherCount()===0,"Guest departure reaches host and terminates spectator session");
  await advance(40000);
  check(hs==="Opponent left"&&!peers.size&&!timers.size,"Explicit guest departure releases both signaling identities and stops retries");
  await A.start();await flush();check(!peers.size,"Closed host transport cannot restart");
  // Use a fresh transport fixture for the remaining synchronization tests.
  const A2=P.create(host,{playerName:()=>hostName,playerNames:()=>[hostName,knownGuest],allowSpectating:()=>allowWatching,watchers:n=>watchCount=n,roomCode:()=>hostCode,snapshot:()=>hostState,generation:()=>hostGeneration,series:()=>hostSeries,rematchRequested:()=>hostConsent,receive:acceptHost,rematch:(g,yes)=>{
    if(g!==hostGeneration)return;hostSawConsent=yes;
    if(hostConsent&&yes){hostGeneration++;hostSeries=[0,hostSeries[1]+1];hostState=O.canonical(host,E.newGame(rng,0),[]);hostConsent=hostSawConsent=false;rematches++;A.publish();}
  },status:(s,ready)=>{hs=s;if(!ready)hostSawConsent=false;}},opts);
  const D=P.create(guest,guestCallbacks,opts);await A2.start();await flush();await D.start();await flush();
  check(A2.ready()&&D.ready()&&eq(hostState,guestState),"Fresh test transports synchronize");
  const newest=hostState;guestState=base;guestGeneration=0;guestSeries=[0,0];D.publish();await flush();
  check(eq(hostState,newest)&&hostGeneration===1&&eq(hostSeries,[0,1])&&A2.ready(),"Stale generation cannot roll back a rematch");
  // Restore the guest to the synchronized match, then test a true fork.
  guestState=hostState;guestGeneration=1;guestSeries=hostSeries;guestState=O.canonical(host,c,[]);D.publish();await flush();check(!A2.ready()&&hs.includes("Conflicting"),"Conflicting incoming state rejected");
  A2.stop();D.stop();await flush();check(!peers.size&&!timers.size,"Connections and timers cleaned up");
  // The other direction is terminal as well: host leave releases the
  // signaling identity and the guest retains its saved game without retries.
  guestState=hostState;guestGeneration=hostGeneration;guestSeries=hostSeries;
  const EHost=P.create(host,{snapshot:()=>hostState,generation:()=>hostGeneration,series:()=>hostSeries,receive:()=>{},status:(s)=>{hs=s;}},opts);
  const EGuest=P.create(guest,guestCallbacks,opts);
  await EHost.start();await flush();await EGuest.start();await flush();
  check(EHost.ready()&&EGuest.ready(),"Reconnect test room synchronized");
  let terminalWatch="";
  const W3=P.watch(room,{receive:()=>{},status:s=>{terminalWatch=s;}},watchOpts);
  await W3.start();await flush();check(EHost.watcherCount()===1,"Final watcher confirmed");
  EHost.leave();await flush();await advance(2000);
  check(!EHost.ready()&&!EGuest.ready()&&gs==="Opponent left"&&terminalWatch==="Room ended","Host departure reaches guest and spectator");
  await advance(40000);check(!peers.size&&!timers.size,"Explicit host departure leaves no signaling peers or retry timers");
  EGuest.stop();W3.stop();
  // A missing host cannot keep the returning guest or viewer retrying forever.
  const FGuest=P.create(guest,guestCallbacks,opts);
  let suspendedWatch="";
  const FWatch=P.watch(room,{receive:()=>{},status:s=>{suspendedWatch=s;}},watchOpts);
  await FGuest.start();await FWatch.start();await flush();await advance(119999);
  check(gs.includes("Reconnecting")&&suspendedWatch.includes("Reconnecting"),"Retries continue inside two-minute window");
  await advance(1);
  check(gs==="Reconnection paused"&&suspendedWatch==="Reconnection paused"&&!peers.size&&!timers.size,"Both guest and viewer suspend and release signaling peers after two minutes");
  const pausedConnects=connects;await advance(86400000);
  check(connects===pausedConnects&&!timers.size,"No automatic room retries overnight");
  const FHost=P.create(host,{paired:()=>true,snapshot:()=>hostState,generation:()=>hostGeneration,series:()=>hostSeries,receive:()=>{},status:s=>{hs=s;}},opts);
  await FHost.start();await flush();await advance(120001);
  check(hs.includes("Waiting")&&peers.has("hanamikoji-"+room+"-0")&&!timers.size,"Healthy paired host passively waits without retrying");
  await FGuest.resume();await flush();await FWatch.resume();await flush();
  check(FGuest.ready()&&FHost.ready()&&suspendedWatch==="Spectating"&&eq(hostState,guestState),"Same room resumes after suspension without changing match");
  // A subsequent outage receives a fresh two-minute window.
  FHost.stop();await flush();await advance(119999);
  check(gs.includes("Reconnecting"),"Successful connection reset retry budget");
  await advance(1);check(gs==="Reconnection paused"&&suspendedWatch==="Reconnection paused"&&!peers.size&&!timers.size,"Subsequent outage pauses independently");
  FGuest.stop();FWatch.stop();
  console.log("Passed simulated live connection tests",{connects,hostReceived,guestReceived});
}
module.exports=connectionTests().catch(e=>{throw e;});
