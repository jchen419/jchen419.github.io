"use strict";
(function appMain(){
  "use strict";
  const E=globalThis.Hanamikoji,forcedFinal=globalThis.HanamikojiForcedAction,selection=globalThis.HanamikojiSelection;
  const bots={"0.1":globalThis.HanamikojiBotV01,"0.2":globalThis.HanamikojiBotV02,"0.3":globalThis.HanamikojiBotV03,"0.4":globalThis.HanamikojiBotV04,"0.5":globalThis.HanamikojiBotV05};
  // Prefer worker inference on HTTP(S); use the same WASM policy on the page under file:.
  bots["0.6"]=Object.freeze({name:"Neural v0.6"});
  const $=id=>document.getElementById(id),preferenceKey="hanamikoji.players";
  const Save=globalThis.HanamikojiSave,IO=globalThis.HanamikojiIO,Online=globalThis.HanamikojiOnline;
  let restored=null,restoreIssue=false,legacyLoaded=false,preferred=["local","0.5"],animations=true,savedMatchIdentity=null;
  try{
    const saved=localStorage.getItem(preferenceKey);
    if(saved){const p=JSON.parse(saved);if(Array.isArray(p)&&p.length===2&&p.every(x=>Save.controllerTypes.includes(x)))preferred=p;}
    else {const old=localStorage.getItem("hanamikoji.opponent");if(Object.hasOwn(bots,old))preferred=["local",old];}
    animations=localStorage.getItem("hanamikoji.animations")!=="off";
    const match=localStorage.getItem(Save.key),legacy=match===null?localStorage.getItem(Save.legacyKey):null;
    if(match!==null){restored=IO.restore(match);savedMatchIdentity=match;}
    else if(legacy!==null){restored=IO.restore(Save.migrate(legacy));legacyLoaded=true;}
  }catch{restoreIssue=true;}
  function config(order){
    if(order[1]==="local"&&order[0]!=="local")return {players:[order[1],order[0]],starter:1};
    return {players:order.slice(),starter:0};
  }
  const defaultConfig=config(preferred.includes("remote")?["local","0.5"]:preferred);
  let players=restored?.players??defaultConfig.players;
  let online=restored?.online??null,joining=null,transport=null,networkStatus="",networkPhase="idle",networkReady=false,hostStarter=preferred.includes("remote")?config(preferred).starter:0,rematchPending=null,remoteRematchPending=null;
  let lobby=null,lobbyView=null,lobbyEnabled=false,lobbySuspended=false,withdrawnRoom=null;
  let watching=null,watchPending=null,watchBackup=null;
  const roomCodeKey="hanamikoji.roomCode",awaitingHostKey="hanamikoji.awaitingHost",hostBackupKey="hanamikoji.hostBackup";
  let codeHost=null,roomCode=null,codeLookup=null,roomProbe=null,guestRoomCode=null,awaitingHost=null,hostBackup=null;
  const leftRoomKey="hanamikoji.leftRoom",leftRoomCodeKey="hanamikoji.leftRoomCode";
  let leftRoom=null,leftRoomCode=null;
  try{leftRoom=localStorage.getItem(leftRoomKey);leftRoomCode=localStorage.getItem(leftRoomCodeKey);}catch{}
  const spectatingKey="hanamikoji.noSpectatingRooms",noSpectatingRooms=new Set();
  try{const saved=JSON.parse(localStorage.getItem(spectatingKey));if(Array.isArray(saved))for(const room of saved)if(typeof room==="string"&&/^[0-9a-f]{32}$/.test(room))noSpectatingRooms.add(room);}catch{}
  const allowsSpectating=room=>!noSpectatingRooms.has(room);
  function setSpectating(room,allowed){
    if(allowed)noSpectatingRooms.delete(room);else noSpectatingRooms.add(room);
    try{localStorage.setItem(spectatingKey,JSON.stringify([...noSpectatingRooms]));}catch{}
  }
  const roomSeat=m=>m?m.room+":"+m.seat:null;
  const playerNameKey="hanamikoji.playerName",opponentNamesKey="hanamikoji.opponentNames";
  let playerName="";
  const opponentNames=new Map();
  try{
    playerName=Online.cleanName(localStorage.getItem(playerNameKey));
    const entries=JSON.parse(localStorage.getItem(opponentNamesKey));
    if(Array.isArray(entries))for(const pair of entries.slice(-16))if(Array.isArray(pair)&&/^[0-9a-f]{32}:[01]$/.test(pair[0]))opponentNames.set(pair[0],Online.cleanName(pair[1]));
  }catch{}
  const opponentName=(meta=online)=>opponentNames.get(roomSeat(meta))??"";
  function rememberOpponentName(meta,value){
    if(value===undefined)return false;
    const name=Online.cleanName(value),id=roomSeat(meta);
    if(!id||opponentName(meta)===name)return false;
    opponentNames.delete(id);opponentNames.set(id,name);
    while(opponentNames.size>16)opponentNames.delete(opponentNames.keys().next().value);
    try{localStorage.setItem(opponentNamesKey,JSON.stringify([...opponentNames]));}catch{}
    return true;
  }
  function canonicalNames(meta=online){
    if(!meta)return ["",""];
    return meta.seat===0?[playerName,opponentName(meta)]:[opponentName(meta),playerName];
  }
  function roomNameSummary(value,paired){
    const [host,guest]=Online.cleanNames(value);
    if(!paired)return host;
    return host||guest?(host||"Host")+" vs. "+(guest||"Guest"):"";
  }
  const roomLeft=()=>online?.mode==="live"&&leftRoom===roomSeat(online);
  const liveRoom=()=>online?.mode==="live"&&!roomLeft();
  function setRoomLeft(meta,left){
    if(!meta||!left&&leftRoom!==roomSeat(meta))return;
    leftRoom=left?roomSeat(meta):null;
    // Capture the alias before stopping/releasing the host's code peer.
    leftRoomCode=left?(cleanCode(meta.seat===0?roomCode:guestRoomCode)??savedRoomCode(meta.room)??cleanCode(lobbyView?.codes?.[meta.room])):null;
    try{
      if(left){localStorage.setItem(leftRoomKey,leftRoom);if(leftRoomCode!==null)localStorage.setItem(leftRoomCodeKey,leftRoomCode);else localStorage.removeItem(leftRoomCodeKey);}
      else{localStorage.removeItem(leftRoomKey);localStorage.removeItem(leftRoomCodeKey);}
    }catch{}
  }
  const opponentLeftKey="hanamikoji.opponentLeft";
  let opponentLeftRoom=null;
  try{opponentLeftRoom=localStorage.getItem(opponentLeftKey);}catch{}
  const opponentLeft=()=>online?.mode==="live"&&opponentLeftRoom===roomSeat(online);
  function markOpponentLeft(meta,left){
    if(!meta||!left&&opponentLeftRoom!==roomSeat(meta))return;
    opponentLeftRoom=left?roomSeat(meta):null;
    try{if(left)localStorage.setItem(opponentLeftKey,opponentLeftRoom);else localStorage.removeItem(opponentLeftKey);}catch{}
  }
  const onlineBusy=()=>!!joining||!!codeLookup||!!roomProbe||!!watchPending;
  const waitingHost=()=>liveRoom()&&online.seat===0&&awaitingHost===online.room&&networkPhase==="waiting";
  function connectionText(){
    if(opponentLeft()&&(networkPhase==="idle"||networkPhase==="left"))return otherSubject()+" left";
    if(networkPhase==="waiting"&&online?.seat===0&&awaitingHost!==online.room)return "Waiting for reconnection…";
    return networkStatus||"Connecting…";
  }
  const cleanCode=code=>typeof code==="string"&&/^\d{3}$/.test(code)?code:null;
  try{
    if(online?.seat===0&&online.mode==="live"){
      if(sessionStorage.getItem(awaitingHostKey)===online.room||sessionStorage.getItem("hanamikoji.publicRoom")===online.room)awaitingHost=online.room;
      sessionStorage.removeItem("hanamikoji.publicRoom");
      if(awaitingHost){const b=JSON.parse(sessionStorage.getItem(hostBackupKey));if(b?.room===awaitingHost&&typeof b.save==="string")hostBackup=b;}
    }
    if(online?.seat===1)guestRoomCode=savedRoomCode(online.room);
  }catch{}
  const tutorialKey="hanamikoji.actionTutorialSeen";
  let tutorialSeen=false;
  try{tutorialSeen=localStorage.getItem(tutorialKey)==="yes";}catch{}
  function completeTutorial(){
    if(tutorialSeen)return;
    tutorialSeen=true;try{localStorage.setItem(tutorialKey,"yes");}catch{}
  }
  let state=restored?restored.state:E.newGame(Math.random,defaultConfig.starter),
    selected=restored?.selected??[],timer=null,archive=restored?.archive??[],decisionSeed=restored?.decisionSeed??Save.randomSeed();
  let replay=restored?.replay??globalThis.HanamikojiReplay.create(),neuralMoves=restored?.neuralMoves??[],priorWins=Save.seriesScore(restored?.series);
  const isBot=p=>Object.hasOwn(bots,players[p]),localTwo=()=>!watching&&players.every(x=>x==="local"),spectator=()=>!!watching||isBot(0)&&isBot(1);
  const firstStarter=()=>state.starter^((state.round-1)%2),rematchStarter=()=>1-firstStarter(),orderedPlayers=()=>firstStarter()===0?players.slice():players.slice().reverse();
  // Online scores are stored in host-seat order; local scores in engine-seat order.
  function seriesBefore(){const score=online?Save.seriesScore(online.series):priorWins.slice();return online?.seat===1?score.reverse():score;}
  function seriesFor(next){
    if(online)return [0,0];
    const score=Save.matchScore(priorWins,state);
    if(players[0]===next[0]&&players[1]===next[1])return score;
    return players[0]===next[1]&&players[1]===next[0]?score.reverse():[0,0];
  }
  const actor=()=>state.phase==="act"?state.turn:state.phase==="choose"?1-state.pending.actor:null;
  // Identical local controllers retain physical seat labels across rematches.
  const playerNumber=p=>!watching&&players[0]===players[1]?p+1:p===firstStarter()?1:2;
  let viewer=0,viewerConfirmed=!localTwo(),handover=false,paused=true,stepPending=false,animating=false,liveMotion=null,lastSaved=true,epoch=0;
  let fireworks=null,fireworksFrame=null;
  function orient(v,seat){
    if(seat===0)return v;
    const swap=x=>[x[1],x[0]],flip=x=>x===null?null:1-x;
    return {...v,player:0,starter:flip(v.starter),turn:flip(v.turn),winner:flip(v.winner),owners:v.owners.map(flip),
      scores:swap(v.scores),handSizes:swap(v.handSizes),used:swap(v.used),table:swap(v.table),
      secretSizes:swap(v.secretSizes),discardSizes:swap(v.discardSizes),
      revealedSecrets:v.revealedSecrets?swap(v.revealedSecrets):null,revealedDiscards:v.revealedDiscards?swap(v.revealedDiscards):null,
      revealedDeal:v.revealedDeal?{initialHands:swap(v.revealedDeal.initialHands),draws:swap(v.revealedDeal.draws)}:null,
      pending:v.pending?{...v.pending,actor:flip(v.pending.actor)}:null,
      events:v.events.map(e=>e.kind==="score"?e:{...e,player:flip(e.player)})};
  }
  const ownView=()=>orient(E.view(state,viewer),viewer);
  // A forced action needs no new viewer. Use the acting seat's private
  // observation only for the engine decision, never for rendering.
  const forcedFor=p=>p===null?null:forcedFinal(E.view(state,p));
  const privacyLocked=()=>localTwo()&&actor()!==null&&(!viewerConfirmed||handover);
  function persist(){
    if(watching)return true;
    try{
      const encoded=online?Online.encode(online,state,archive,selected,decisionSeed):Save.encode(players,state,archive,null,selected,decisionSeed,neuralMoves,priorWins);
      saveEssential(Save.key,encoded);
      savedMatchIdentity=encoded;
      if(legacyLoaded){localStorage.removeItem?.(Save.legacyKey);legacyLoaded=false;}
      return true;
    }catch{return false;}
  }
  let replayAt=null,historyStamp=null,replayStamp=null,variation=null,preferredLine=null,treeRevision=0;
  const variationTrees=new Map();
  const reviewKey="hanamikoji.review.v1",analysisKey="hanamikoji.analysis.v1";
  let restoringReview=false,reviewSaveError=false,analysisSaveError=false,lastReviewText=null,lastAnalysisText=null;
  let branchSelection=[],branchJob=null,branchError="";
  const openHistoryRounds=new Map();
  let historySelectedRound=null,sidebarTab="history";
  let replayPlaying=false,replayTimer=null,replayMotion=null;
  const replayInterval=700;
  const Review=globalThis.HanamikojiReplay,reviewScroll=new Map();
  function rememberReviewScroll(id){
    const n=$(id);if(n&&!n.hidden)reviewScroll.set(id,{top:n.scrollTop||0,left:n.scrollLeft||0,node:n});
  }
  function restoreReviewScroll(id){
    const n=$(id),saved=reviewScroll.get(id);if(n&&saved&&saved.node===n){n.scrollTop=saved.top;n.scrollLeft=saved.left;}
  }
  const reviewStamp=()=>[state,state.events.length,archive,viewer,players,neuralMoves.length,...subjectNames()];
  const sameStamp=(a,b)=>!!a&&a.length===b.length&&a.every((x,i)=>x===b[i]);
  const moveDisplay=globalThis.HanamikojiMoveDisplay.create(counter),ReviewCache=globalThis.HanamikojiReviewCache;
  const exactCache=ReviewCache.solverCache(()=>globalThis.HanamikojiMinimax?.createClient());
  const analysisPanel=globalThis.HanamikojiAnalysisPanel.create({select:openReplay,moveDisplay,minimaxFactory:exactCache.client,onReportChange:report=>{paintFindings(report);positionPanel.refresh();persistAnalysis();}});
  const positionPanel=globalThis.HanamikojiPositionPanel.create({moveDisplay,minimaxFactory:exactCache.client,onChoose:startPositionVariation,findNode:(round,id)=>variationTrees.get(round)?.nodes.get(id),
    reportResult:(round,step,version)=>analysisPanel.positionResult(round,step,version),onChange:()=>{persistReview();persistAnalysis();}});
  // Keep review data out of the portable match and network snapshots.
  // Exact autosave identity prevents stale review data attaching to a
  // different match. A watched game never replaces the player's save.
  function canSaveReview(){
    return !restoringReview&&!watching&&!privacyLocked()&&lastSaved&&savedMatchIdentity&&localStorage.getItem(Save.key)===savedMatchIdentity;
  }
  function reviewMatch(){return {players,state,archive,replay,decisionSeed,neuralMoves,seatName,playerNumber};}
  // If another app on the origin uses the remaining quota, sacrifice
  // only disposable analysis before retrying an authoritative save.
  function saveEssential(key,encoded){
    try{localStorage.setItem(key,encoded);}
    catch(error){
      if(error?.name!=="QuotaExceededError"||localStorage.getItem(analysisKey)===null)throw error;
      localStorage.removeItem(analysisKey);lastAnalysisText=null;
      localStorage.setItem(key,encoded);
    }
  }
  function persistReview(){
    if(restoringReview||watching)return;
    try{
      if(!canSaveReview())return;
      if(state.phase!=="gameOver"){
        // A waiting room temporarily replaces the main autosave. Its
        // cancellable backup still owns the completed game's review data.
        // Preserve those keys until pairing or intentional replacement.
        if(awaitingHost===online?.room&&hostBackup?.save)return;
        // Recorded history is already rebuilt from the main autosave.
        // Do not persist private review positions of unfinished games.
        if(localStorage.getItem(reviewKey)!==null)localStorage.removeItem(reviewKey);
        if(localStorage.getItem(analysisKey)!==null)localStorage.removeItem(analysisKey);
        lastReviewText=lastAnalysisText=null;reviewSaveError=analysisSaveError=false;return;
      }
      const packLine=line=>line?{round:line.d.round,line:variationTrees.get(line.d.round)?.packLine(line)}:null;
      const data={version:1,match:savedMatchIdentity,viewer,at:replayAt,trees:[...variationTrees.values()].map(t=>t.snapshot()),active:packLine(variation),preferred:variation===preferredLine?null:packLine(preferredLine),rounds:[...openHistoryRounds],historyPreference:{...historyPreference},sidebarTab,judge:$("position-judge").value,analysisOpen:$("replay-analysis").open};
      const encoded=JSON.stringify(data);
      if(encoded!==lastReviewText){saveEssential(reviewKey,encoded);lastReviewText=encoded;}
      reviewSaveError=false;
    }catch{reviewSaveError=true;}
    updateReviewSaveWarning();
  }
  function persistAnalysis(){
    if(restoringReview||watching||state.phase!=="gameOver")return;
    try{
      if(!canSaveReview())return;
      const data=analysisPanel.snapshotState();
      // reset/hide intentionally clears the report's match binding before
      // replacing the active game. Never overwrite its completed review
      // save with an empty position cache in that interval.
      if(!data)return;
      const position=positionPanel.snapshotState();
      // Bound the whole persisted analysis payload before touching storage.
      // If quota is still tight, reduce the disposable budget, down to
      // metadata only; never remove the saved match or the branch tree.
      for(let limit=ReviewCache.budget;;limit=Math.floor(limit/2)){
        const encoded=limit>=4096?ReviewCache.pack(savedMatchIdentity,data,position,limit):null;
        try{
          if(encoded===null){
            localStorage.removeItem(analysisKey);lastAnalysisText=null;
          }else if(encoded!==lastAnalysisText){localStorage.setItem(analysisKey,encoded);lastAnalysisText=encoded;}
          analysisSaveError=false;break;
        }catch(error){if(error?.name!=="QuotaExceededError"||encoded===null)throw error;}
      }
    }catch{analysisSaveError=true;}
    updateReviewSaveWarning();
  }
  function updateReviewSaveWarning(){
    const toggle=$("history-toggle");
    if(reviewSaveError||analysisSaveError)setTitle(toggle,(toggle.getAttribute("aria-expanded")==="true"?"Hide":"Show")+" history (H) · "+(reviewSaveError?"Review not saved":"Analysis not saved")+" — browser storage unavailable or full");
    else if(toggle.title?.includes("not saved"))setTitle(toggle,(toggle.getAttribute("aria-expanded")==="true"?"Hide":"Show")+" history (H)");
  }
  function restoreSavedReview(){
    if(state.phase!=="gameOver"||!savedMatchIdentity)return;
    restoringReview=true;
    try{
      const raw=JSON.parse(localStorage.getItem(reviewKey)||"null");
      if(raw?.version===1&&raw.match===savedMatchIdentity){
        const m=reviewMatch(),records=globalThis.HanamikojiAnalysis.completed(m).records;
        const loaded=new Map();
        for(const item of raw.trees??[]){
          const record=records.find(r=>r.round===item.round);
          if(!record||loaded.has(item.round))throw Error("Invalid saved round");
          const tree=globalThis.HanamikojiVariationTree.create(m,record);tree.restore(item);loaded.set(item.round,tree);
        }
        const unpackLine=entry=>{
          if(!entry)return null;
          const tree=loaded.get(entry.round);
          if(!tree)throw Error("Missing saved tree");
          return tree.unpackLine(entry.line);
        };
        const active=unpackLine(raw.active),preferred=active??unpackLine(raw.preferred);
        if(raw.at&&!replay.get(raw.at.round,raw.at.step,0))throw Error("Invalid saved review position");
        if(active&&(!raw.at||raw.at.round!==active.d.round||raw.at.step!==active.d.step+1))throw Error("Invalid variation anchor");
        // Commit restored review state only once every tree validates.
        for(const [round,tree] of loaded)variationTrees.set(round,tree);
        variation=active;preferredLine=preferred;replayAt=raw.at??null;
        if(raw.viewer===0||raw.viewer===1){viewer=localTwo()?raw.viewer:0;viewerConfirmed=true;}
        for(const [round,open] of raw.rounds??[])if(records.some(r=>r.round===round)&&typeof open==="boolean")openHistoryRounds.set(round,open);
        // Legacy review saves had a separate variation opponent. Use it
        // only as a fallback; the saved Analysis judge takes precedence below.
        if(["manual",...branchVersions].includes(raw.opponent))$("position-judge").value=raw.opponent==="manual"?"none":raw.opponent;
        if(["none",...branchVersions].includes(raw.judge))$("position-judge").value=raw.judge;
        for(const key of ["desktop","narrow","portrait","landscape"])if(typeof raw.historyPreference?.[key]==="boolean")historyPreference[key]=raw.historyPreference[key];
        sidebarTab=raw.sidebarTab==="analysis"?"analysis":"history";
        $("replay-analysis").open=!!raw.analysisOpen;
        if(active){expandAncestors(active.nodes[active.index]);openHistoryRounds.set(active.d.round,true);}
        treeRevision++;
      }
    }catch{variationTrees.clear();variation=preferredLine=replayAt=null;openHistoryRounds.clear();reviewSaveError=true;}
    try{
      const raw=ReviewCache.unpack(JSON.parse(localStorage.getItem(analysisKey)||"null"));
      if(raw?.version===1&&raw.match===savedMatchIdentity){
        const match=reviewMatch(),M=globalThis.HanamikojiMinimax;
        if(analysisPanel.restoreState(match,raw.data)){
          const records=globalThis.HanamikojiAnalysis.completed(match).records;
          for(const [,report] of raw.data.entries)for(const dec of report.decisions??[])if(dec.minimax?.status==="checked")try{
            const record=records.find(r=>r.round===dec.round);
            if(record)exactCache.remember(M.capture(match,record,dec.step),dec.minimax);
          }catch{}
        }
        if(positionPanel.restoreState(raw.position)){
          for(const e of raw.position.entries)if(e.result?.minimax?.status==="checked")try{
            const node=variationTrees.get(e.treeRound)?.nodes.get(e.id);
            if(node?.state)exactCache.remember(M.fromState(node.state),e.result.minimax);
          }catch{}
        }
        // The essential review record may be newer if analysis was trimmed.
        const savedReview=JSON.parse(localStorage.getItem(reviewKey)||"null");
        if(savedReview?.match===savedMatchIdentity&&["none",...branchVersions].includes(savedReview.judge))$("position-judge").value=savedReview.judge;
      }
    }catch{analysisSaveError=true;}
  }
  function renderRestoredReview(){
    try{render();}catch(error){
      if(!restoringReview)throw error;
      analysisPanel.reset();positionPanel.reset();replayStamp=null;render();
    }finally{restoringReview=false;}
    markReplay(true);persistReview();persistAnalysis();runOpenMatchReport();
  }
  // Returning from a temporary room is equivalent to a reload of the
  // exact previous match, not to importing a different game.
  function resumeSavedReview(){
    lastSaved=persist();
    if(!lastSaved||state.phase!=="gameOver")return;
    restoreSavedReview();syncHistoryPanel();renderRestoredReview();
  }
  let worker=null,workerJob=null,workerDisabled=false,requestId=0;
  let neuralBackend=null,mainNeuralBot=null,neuralPreparing=null,neuralGate=null,neuralProblem=null,newGameRequest=null;
  const currentNeuralError=()=>neuralProblem?.state===state?neuralProblem.message:"";
  const checkingNeural=()=>neuralGate?.state===state;
  const needsNeural=()=>!watching&&!online&&players.includes("0.6")&&state.phase!=="gameOver";
  const neuralBlocked=()=>checkingNeural()||!!currentNeuralError()||needsNeural()&&!neuralBackend;
  const neuralStatus=()=>currentNeuralError()?"v0.6 unavailable":checkingNeural()||needsNeural()&&!neuralBackend?"Checking v0.6…":"";
  function releaseJob(job){if(job?.timeout!==null&&job?.timeout!==undefined)clearTimeout(job.timeout);}
  function dropWorker(){
    const old=worker;worker=null;
    if(neuralBackend==="worker")neuralBackend=null;
    if(old)old.terminate();
  }
  function stopSearch(){
    const job=workerJob;
    // An idle neural worker retains its initialized model. In-flight neural
    // results can be ignored by request ID; a preflight may safely finish.
    if(!job){if(neuralBackend!=="worker")dropWorker();return;}
    if(job.check)return;
    workerJob=null;releaseJob(job);
    if(job.version!=="0.6")dropWorker();
    job.resolve(null);
  }
  function workerFailure(error=Error("Search worker unavailable")){
    const wasNeural=neuralBackend==="worker";
    workerDisabled=true;const job=workerJob;workerJob=null;releaseJob(job);dropWorker();
    if(job)job.reject(error);
    else if(wasNeural&&needsNeural())failNeural(error);
  }
  function workerDecision(v,seed,version,check=false){
    return new Promise((resolve,reject)=>{
      try{
        if(workerJob)throw Error("Search worker is busy");
        if(!worker){
          const instance=new Worker("bot-worker.js?v=3.3.1");worker=instance;
          instance.onmessage=e=>{
            const job=workerJob;if(worker!==instance||!job||e.data.id!==job.id)return;
            workerJob=null;releaseJob(job);
            if(e.data.error)job.reject(Error(e.data.error));
            else if(job.check){if(e.data.ready===true)job.resolve(true);else job.reject(Error("Neural readiness check was not acknowledged"));}
            else if(job.version==="0.6"&&e.data.fallback)job.reject(Error("Outdated worker attempted a v0.5 fallback"));
            else job.resolve({move:e.data.move,actualController:job.version});
          };
          instance.onerror=instance.onmessageerror=()=>{if(worker===instance)workerFailure();};
        }
        const id=++requestId;
        workerJob={id,resolve,reject,version,check,timeout:null};
        if(version==="0.6")workerJob.timeout=setTimeout(()=>{if(workerJob?.id===id)workerFailure(Error("v0.6 execution timed out"));},60000);
        worker.postMessage({id,view:v,seed,version,check});
      }catch(error){
        if(workerJob?.resolve===resolve)workerFailure(error);else reject(error);
      }
    });
  }
  function prepareNeural(){
    if(neuralBackend)return Promise.resolve();
    if(neuralPreparing)return neuralPreparing;
    neuralPreparing=(async()=>{
      if(globalThis.location?.protocol!=="file:"&&!workerDisabled&&typeof Worker==="function"){
        try{await workerDecision(null,0,"0.6",true);neuralBackend="worker";return;}
        catch(error){dropWorker();console.warn("Neural worker unavailable; checking v0.6 on the main thread:",error);}
      }
      // This is the same v0.6 network, not a substitute bot.
      const api=globalThis.HanamikojiNeural;
      if(!api)throw Error("Missing v0.6 neural adapter");
      try{
        const bot=await api.loadBrowser();api.checkReady(bot);
        mainNeuralBot=bot;neuralBackend="main";
      }catch(error){api.resetBrowser?.();throw error;}
    })();
    const task=neuralPreparing;
    task.then(()=>{if(neuralPreparing===task)neuralPreparing=null;},()=>{if(neuralPreparing===task)neuralPreparing=null;});
    return task;
  }
  function invalidateNeural(){
    if(neuralBackend==="worker")dropWorker();
    if(neuralBackend==="main")globalThis.HanamikojiNeural?.resetBrowser?.();
    neuralBackend=null;mainNeuralBot=null;
  }
  function failNeural(error){
    invalidateNeural();neuralProblem={state,message:error?.message||String(error||"Neural decision failed")};
    paused=true;stepPending=false;render();
  }
  function checkCurrentNeural(onReady=null){
    if(checkingNeural())return;
    const gate={state};neuralGate=gate;neuralProblem=null;
    render();
    prepareNeural().then(()=>{
      if(neuralGate!==gate)return;
      neuralGate=null;
      if(state!==gate.state){schedule();return;}
      render();if(onReady)onReady();else schedule();
    },error=>{
      if(neuralGate!==gate)return;
      neuralGate=null;
      if(state!==gate.state){schedule();return;}
      failNeural(error);
    });
  }
  async function decision(v,bot,acting,target,seed){
    if(bot===bots["0.6"]){
      // The match is gated until the real engine has passed preflight.
      if(neuralBackend==="worker")return workerDecision(v,seed,"0.6");
      if(neuralBackend==="main")return {move:mainNeuralBot.decide(v),actualController:"0.6"};
      throw Error("v0.6 is not ready");
    }
    if((bot===bots["0.3"]||bot===bots["0.4"]||bot===bots["0.5"])&&!workerDisabled&&typeof Worker==="function"){
      const version=bot===bots["0.5"]?"0.5":bot===bots["0.4"]?"0.4":"0.3";
      try{return await workerDecision(v,seed,version);}catch(e){
        workerDisabled=true;dropWorker();if(state!==target)return null;
        if(needsNeural()&&!neuralBackend){schedule();return null;}
      }
    }
    const rng=Save.rng(seed);
    return {move:acting?bot.move(v,rng):bot.choose(v,rng),actualController:null};
  }
  const neuralSummary=()=>Save.neuralSummary(players,[...archive,state],neuralMoves,replay);
  function shownBotVersion(p,summary=neuralSummary()){
    const s=summary.find(x=>x.seat===p);
    if(!s)return players[p];
    if(s.fallback)return s.neural||s.unverified?"0.6/0.5":"0.5 (fallback)";
    return s.unverified?"0.6 (?)":"0.6";
  }
  function botVersionTitle(p,summary){
    const note=IO.neuralNote(summary.filter(s=>s.seat===p),seatName);
    return (bots[players[p]]?.name??"Human")+(note?" · "+note:"");
  }
  const palette=["#c5ad53","#b09bc7","#ba5443","#d99b45","#7d9fc9","#87ae55","#d9a0c1"];
  const {itemNames,scoreText,historyTitle}=IO;
  function actionIcon(n,k){n.style.setProperty("--action-position",((k-1)*100/3)+"%");}
  function paint(node,index){node.style.setProperty("--suit",palette[index]);node.style.setProperty("--art-position",(index*100/6)+"%");}
  const seatName=p=>localTwo()||spectator()?"Player "+playerNumber(p):p===0?"You":"Opponent";
  const name=p=>seatName(p^viewer);
  function displaySeatName(p){
    if(watching)return watching.playerNames?.[p]||seatName(p);
    if(isBot(p))return "v"+players[p];
    if(!localTwo()&&p===0)return playerName||seatName(p);
    if(online?.mode==="live"&&p===1)return opponentName()||seatName(p);
    return seatName(p);
  }
  const boardName=(p,summary)=>isBot(p^viewer)&&!watching?"v"+shownBotVersion(p^viewer,summary):displaySeatName(p^viewer);
  function subject(p){
    const seat=p^viewer,label=displaySeatName(seat);
    // Equal names or versions still need an unambiguous actor in prose.
    return label===displaySeatName(1-seat)?label+" (P"+playerNumber(seat)+")":label;
  }
  const subjectNames=()=>[subject(0),subject(1)];
  const genericNames=()=>[name(0),name(1)];
  const isSelfLabel=p=>!watching&&!localTwo()&&!isBot(p^viewer)&&(p^viewer)===0&&!playerName;
  const possessive=label=>label+"’s";
  const otherSubject=()=>subject(1);
  const opponentTurn=()=>possessive(otherSubject())+" turn";
  function el(tag,cls,txt){const node=document.createElement(tag);if(cls)node.className=cls;if(txt!==undefined)node.textContent=txt;return node;}
  function card(id,opts={}){
    const s=E.suits[E.suitOf(id)],n=el(opts.click?"button":"span","card"+(opts.mini?" mini":"")+(opts.selected?" selected":"")+(opts.badge?" pair-"+opts.badge.toLowerCase():""));
    paint(n,E.suitOf(id));n.dataset.cardId=String(id);
    const description=s.value+" · "+itemNames[E.suitOf(id)];
    n.title=description;n.setAttribute("aria-label",description);
    if(!opts.click)n.setAttribute("role","img");
    if(opts.badge)n.append(el("span","badge",opts.badge));
    if(opts.click){n.type="button";n.setAttribute("aria-label",description+" card");n.setAttribute("aria-pressed",String(!!opts.selected));n.disabled=!!opts.disabled;n.addEventListener("click",opts.click);}
    return n;
  }
  const setText=(n,value)=>{value=String(value);if(n.textContent!==value)n.textContent=value;};
  const setTitle=(n,value)=>{if(n.title!==value)n.title=value;};
  const setAttr=(n,k,value)=>{value=String(value);if(n.getAttribute(k)!==value)n.setAttribute(k,value);};
  const setPhase=(n,phase)=>{if(n.dataset.phase!==phase)n.dataset.phase=phase;};
  const show=(id,yes)=>{const n=$(id);if(n.hidden!==!yes)n.hidden=!yes;};
  // Stamps describe displayed content, including its visibility, not the
  // underlying hidden deal. Build a region only when its presentation changes.
  const contentStamps=new WeakMap();
  function renderChildren(box,stamp,build){
    if(sameStamp(contentStamps.get(box),stamp))return;
    box.replaceChildren(...build());contentStamps.set(box,stamp);
  }
  function renderSlots(id,count){
    renderChildren($(id),["arrival",count],()=>Array.from({length:count},()=>arrivalSlot()));
  }
  function clearSelection(){selected=[];}
  function replaceWithCards(id,cards){
    renderChildren($(id),["faces",...cards],()=>cards.length?cards.map(c=>card(c,{mini:true})):[el("span","empty","—")]);
  }
  function hiddenCard(description,mini=false){
    const back=el("span","card"+(mini?" mini":"")+" back");
    back.title=description;back.setAttribute("role","img");back.setAttribute("aria-label",description);
    return back;
  }
  function replaceWithBacks(id,count,description){
    renderChildren($(id),["backs",count,description],()=>count?Array.from({length:count},()=>hiddenCard(description,true)):[el("span","empty","—")]);
  }
  function renderScore(id,v,p){
    const box=$(id),s=v.scores[p],label=scoreText(v,p);
    setTitle(box,label);setAttr(box,"aria-label",label);
    renderChildren(box,[s.favors,s.points],()=>{
      const group=el("span","score-group"),favor=el("span","favor-score"),icon=el("span","score-blossom");
      icon.setAttribute("aria-hidden","true");favor.append(icon,el("b","",String(s.favors)));
      const rule=el("span","score-rule");rule.setAttribute("aria-hidden","true");
      group.append(favor,rule,el("span","points-score",String(s.points)));return [group];
    });
  }
  function updateMarker(m,o){
    const cls="favor"+(o===0?" you":o===1?" bot":"");
    if(m.className!==cls)m.className=cls;
    setTitle(m,"Victory marker: "+(o===null?"neutral":name(o).toLowerCase()));
    setAttr(m,"aria-label",m.title);
  }
  function marker(o){
    const m=el("span");m.setAttribute("role","img");updateMarker(m,o);return m;
  }
  function counter(index,tooltips=true){
    const n=el("span","counter");
    paint(n,index);
    const label=E.suits[index].value+" · "+itemNames[index];
    if(tooltips)n.title=label;
    n.setAttribute("role","img");n.setAttribute("aria-label",tooltips?label:E.suits[index].label);
    return n;
  }
  function updateCountRow(n,count,index){
    if(n.children.length===count)return;
    n.style.setProperty("--share",(100/Math.max(1,count))+"%");
    n.style.setProperty("--overlap-offset",(3*Math.max(0,count-1)/Math.max(1,count))+"px");
    // Keep the unaffected rows and retain the existing tokens where possible.
    const items=Array.from(n.children).slice(0,count);
    while(items.length<count){const c=counter(index);c.setAttribute("aria-hidden","true");items.push(c);}
    n.replaceChildren(...items);
  }
  function countRow(count,index){
    const n=el("div","row-count");updateCountRow(n,count,index);return n;
  }
  function arrivalSlot(departing=false){const n=el("span",departing===true?"card departure-slot":"card arrival-slot");n.setAttribute("aria-hidden","true");return n;}
  function handWithArrival(box,ids,draw,p,kind,make){
    const slot=draw?.player===p?draw.id:null;
    // Reserve the exact sorted position, but do not paint or expose the drawn ID.
    const order=(slot===null?ids.slice():ids.concat(slot)).sort((a,b)=>a-b);
    renderChildren(box,[kind,...order.map(id=>id===slot?null:id)],()=>order.map(id=>id===slot?arrivalSlot():make(id)));
  }
  function renderDeck(v){
    setText($("deck"),v.deckSize+1);
    const revealed=v.revealedUnused!==null&&v.revealedUnused!==undefined;
    show("deck",!revealed);show("unused",revealed);
    renderChildren($("unused"),[revealed?E.suitOf(v.revealedUnused):null],()=>{
      if(!revealed)return [];
      const n=counter(E.suitOf(v.revealedUnused));
      n.title="Unused card: "+n.title;n.setAttribute("aria-label",n.title);return [n];
    });
  }
  function renderBoard(v,position=state,draw=null,frame=null,review=false){
    // Use the displayed phase, not the authoritative state: the full rows
    // remain available until the scoring animation reaches its reveal.
    setPhase($("board-panel"),v.phase);
    const provenance=neuralSummary();
    for(const [id,p] of [["bottom-name",0],["top-name",1]]){
      const n=$(id),label=boardName(p,provenance),seat=p^viewer;
      const number="P"+playerNumber(seat),badge=$(p===0?"bottom-player-number":"top-player-number");
      setText(badge,number);
      setTitle(badge,"Player "+playerNumber(seat));
      setText(n,label);
      setTitle(n,isBot(seat)&&!watching?label+" · "+botVersionTitle(seat,provenance):label);
    }
    setText($("round"),v.round);renderDeck(v);
    const score=Save.matchScore(seriesBefore(),review||v.phase==="gameOver"?state:null);
    for(const [id,p] of [["bot-match-score",1],["human-match-score",0]]){
      const node=$(id),wins=score[p^viewer];setText(node,"("+wins+")");setTitle(node,name(p)+" · "+wins+" game"+(wins===1?"":"s")+" won in this series");setAttr(node,"aria-label",node.title);
    }
    const upper=$("spectator-hand"),visible=frame?frame.bot?.hand:spectator()?E.view(position,1).hand:null;
    show("spectator-hand",true);
    setAttr(upper,"aria-label",name(1)+" hand ("+v.handSizes[1]+")");
    if(visible)handWithArrival(upper,visible,draw,1^viewer,"visible",id=>card(id));
    else{
      const arrival=draw?.player===(1^viewer);
      renderChildren(upper,["hidden",v.handSizes[1],arrival],()=>{
        const backs=Array.from({length:v.handSizes[1]},()=>hiddenCard("Hidden opponent card"));
        if(arrival)backs.push(arrivalSlot());return backs;
      });
    }
    renderScore("bot-score",v,1);renderScore("human-score",v,0);
    renderActions(v,1);
    updateBoardColumns(v);
    setText($("hand-name"),name(0)==="You"?"Your hand":name(0)+" hand");
    for(const [id,p,label] of [["secret",0,"Secret"],["discards",0,"Discards"],["bot-secret",1,"Secret"],["bot-discards",1,"Discards"]]){
      setText($(id+"-label"),label);setTitle($(id+"-label"),name(p)+" · "+label);
      setAttr($(id),"aria-label",name(p)+" "+label.toLowerCase());
    }
  }
  function actionMarkers(v,p,ready=null,pulse=false,branch=false){
    return E.actions.slice(1).map((a,i)=>{
      const k=i+1,used=v.used[p].includes(k),latest=v.used[p].at(-1)===k,enabled=(p===0||branch)&&ready===k&&!used;
      // Use the same artwork, state and tooltip on both rails. Only the
      // currently playable action needs to be a button; passive icons are
      // spans, so their tooltips also work where disabled buttons do not.
      const m=el(enabled?"button":"span","marker"+(used?" used":"")+(latest?" latest":"")+(enabled?" action-btn selected"+(pulse?" tutorial-confirm":""):""));
      actionIcon(m,k);
      m.title=a.name+" — "+(latest?"last action":used?"used":"available")+" · "+a.description;
      if(enabled){
        m.type="button";m.setAttribute("aria-label","Play "+a.name+" · "+a.description);
        if(branch)m.dataset.variationInput="true";
        m.addEventListener("click",()=>{
          if(branch){commitBranchMove({action:k,cards:branchSelection.slice()});return;}
          const current=ownView();
          if(replayAt||!canPlay()||privacyLocked()||players[viewer]!=="local"||selection.action(current,selected)!==k)return;
          commitMove(viewer,k,selected.slice(),null,true);
        });
      }else{m.setAttribute("role","img");m.setAttribute("aria-label",m.title);}
      return m;
    });
  }
  function renderActions(v,p,ready=null,pulse=false,branch=false){
    renderChildren($(p===0?"actions":"bot-actions"),[branch,ready,ready!==null&&pulse,...v.used[p]],()=>actionMarkers(v,p,ready,pulse,branch));
  }
  function updateBoardColumns(v){
    const board=$("board"),own=E.counts(v.table[0]),opp=E.counts(v.table[1]);
    // Keep the immutable portrait artwork and markers mounted, even while
    // moving between replay frames or revealing one suit at a time.
    if(!board.children.length)board.replaceChildren(...E.suits.map((s,i)=>{
      const col=el("div","suit-column"),tile=el("div","suit-tile");
      paint(tile,i);tile.title=s.value+" · "+itemNames[i];
      tile.append(marker(v.owners[i]));
      col.append(countRow(opp[i],i),tile,countRow(own[i],i));
      col.setAttribute("role","group");return col;
    }));
    for(let i=0;i<E.suits.length;i++){
      const col=board.children[i];
      updateCountRow(col.children[0],opp[i],i);updateCountRow(col.children[2],own[i],i);
      updateMarker(col.children[1].children[0],v.owners[i]);
      setAttr(col,"aria-label",itemNames[i]+" ("+E.suits[i].value+"): "+name(1)+" "+opp[i]+", "+name(0)+" "+own[i]+", Victory marker: "+(v.owners[i]===null?"neutral":name(v.owners[i])));
    }
  }
  function renderAction(v,draw=null,review=false){
    const allowed=!review&&canPlay()&&!privacyLocked()&&players[viewer]==="local",forced=allowed?forcedFinal(v):null,canAct=allowed&&v.phase==="act"&&v.turn===0&&forced===null;
    const limit=selection.limit(v),ready=allowed?selection.action(v,selected):null;
    show("action-panel",v.phase==="act"||v.phase==="choose"||review&&v.phase==="scoring");
    const canChoose=allowed&&v.phase==="choose"&&v.pending.actor===1&&forced===null;
    const tutorial=!tutorialSeen&&(canAct||canChoose);
    $("status").classList.toggle("tutorial-status",tutorial);
    renderActions(v,0,canAct?ready:null,tutorial);
    const hand=$("hand");
    setAttr(hand,"aria-label",name(0)+" hand ("+v.hand.length+")");
    handWithArrival(hand,v.hand,draw,viewer,review?"review":"live",id=>{
      if(review)return card(id);
      return card(id,{click:()=>{
        if(replayAt||!canPlay()||privacyLocked()||players[viewer]!=="local")return;
        const next=selection.toggle(ownView(),selected,id);
        if(next===selected)return;
        selected=next;render();
      }});
    });
    if(!review)for(const n of hand.children){
      if(n.dataset.cardId===undefined)continue;
      const index=selected.indexOf(Number(n.dataset.cardId)),marked=canAct&&index>=0,
        badge=marked&&selected.length===4?(index<2?"A":"B"):null;
      const cls="card"+(marked?" selected":"")+(badge?" pair-"+badge.toLowerCase():"");
      if(n.className!==cls)n.className=cls;
      setAttr(n,"aria-pressed",marked);
      const disabled=!canAct||(!marked&&selected.length>=limit);
      if(n.disabled!==disabled)n.disabled=disabled;
      renderChildren(n,[badge],()=>badge?[el("span","badge",badge)]:[]);
    }
    setText($("hint"),forced!==null?(typeof forced==="number"?"Choosing automatically…":"Playing "+E.actions[forced.action].name+" automatically…"):tutorial&&canChoose?(v.pending.action===3?"Choose one card":"Choose one pair"):!canAct?"":!selected.length?"Select cards, then an action.":ready===4?"Pairs A and B · tap Competition":ready?"Tap "+E.actions[ready].name:"Select or deselect cards.");
  }
  let choiceSide=0;
  function renderChoice(v,offerStage=null,caption="",review=false,branch=false){
    const maskOffer=offerStage==="arriving"||offerStage==="departing";
    const box=$("choice-panel");
    show("choice-panel",v.phase==="choose");
    if(v.phase!=="choose"){renderChildren(box,["none"],()=>[]);return;}
    const side=v.pending.actor;
    if(choiceSide!==side){
      $(choiceSide===1?"upper-offer":"lower-offer").replaceChildren();
      $(side===1?"upper-offer":"lower-offer").replaceChildren(box);
      choiceSide=side;
    }
    const human=branch||!review&&side===1&&players[viewer]==="local"&&!privacyLocked(),gift=v.pending.action===3;
    setAttr(box,"role","group");setAttr(box,"aria-label",name(side)+" offered "+E.actions[v.pending.action].name);
    const automatic=!review&&forcedFinal({...v,player:1-side})!==null;
    const enabled=(branch||human&&canPlay())&&!automatic;
    // Public choices only; masked animation stages retain their placeholders.
    renderChildren(box,[side,review,branch,human,enabled,offerStage,maskOffer?caption:"",subject(side),subject(1-side),v.pending.action,...v.pending.groups.flat()],()=>{
    const heading=el("h2","offer-caption",maskOffer?caption:automatic?"Choosing automatically…":human?(gift?"Choose one card":"Choose one pair"):subject(side)+" offered");
    const detail=el("p","offer-caption",maskOffer?"":human?"Keep your choice; opponent gets the rest.":subject(1-side)+" to choose.");
    const grid=el("div","offer-grid");
    grid.dataset.action=String(v.pending.action);
    v.pending.groups.forEach((g,i)=>{
      const b=el(review&&!branch?"div":"button","offer-group");if(!review||branch){b.type="button";b.disabled=!enabled;if(branch)b.dataset.variationInput="true";}b.append(el("span","offer-caption",gift?"Card "+(i+1):"Pair "+String.fromCharCode(65+i)));b.setAttribute("aria-label",(human?"Take ":"")+(gift?"card ":"pair ")+(gift?i+1:String.fromCharCode(65+i))+(maskOffer?"":" · "+g.map(id=>E.suits[E.suitOf(id)].label).join(", ")));
      const cards=el("span","offer-cards");g.forEach(id=>cards.append(maskOffer?arrivalSlot(offerStage==="departing"):card(id)));b.append(cards);
      if(!review||branch)b.addEventListener("click",()=>{if(branch){commitBranchMove(i);return;}if(replayAt||!canPlay()||players[viewer]!=="local"||state.phase!=="choose"||state.pending.actor===viewer||forcedFor(viewer)!==null)return;commitChoice(viewer,i);});grid.append(b);
    });
    return [heading,detail,grid];
    });
  }
  function advanceRound(continuous=false){
    if(replayAt||state.phase!=="roundEnd"||!canPlay()||online&&Online.nextActor(state)!==0)return;
    pauseActions();paused=!continuous;stepPending=false;
    archive.push(E.view(state,0));state=E.nextRound(state);
    afterMove();
  }
  function playAgain(continuous=false){
    if(watching||replayAt||state.phase!=="gameOver")return;
    if(online){requestOnlineRematch();return;}
    if(!canPlay())return;
    if(players.includes("0.6")&&!neuralBackend){checkCurrentNeural(()=>playAgain(continuous));return;}
    pauseActions();paused=!(continuous&&spectator());stepPending=false;
    const starter=rematchStarter();priorWins=Save.matchScore(priorWins,state);resetHistory();archive=[];neuralMoves=[];replay.clear();state=E.newGame(Math.random,starter);if(localTwo())viewerConfirmed=false;
    afterMove();
  }
  function renderResult(v,review=false){
    const ended=v.phase==="gameOver"||v.phase==="roundEnd",s=$("result-panel");
    show("result-panel",ended&&!review&&!watching&&!roomLeft());
    if(!ended||review||watching||roomLeft()){renderChildren(s,["none"],()=>[]);return;}
    const over=v.phase==="gameOver";
    const waiting=online&&!over&&Online.nextActor(state)!==0,manualGuest=over&&online?.mode==="links"&&online.seat===1;
    const liveRematch=over&&online?.mode==="live",requested=liveRematch&&rematchPending!==null,invited=liveRematch&&remoteRematchPending!==null;
    const rematchLabel=opponentLeft()?otherSubject()+" left":manualGuest?"Waiting for host":requested?(invited?"Starting rematch…":"Waiting for "+(opponentName()||"opponent")+"…"):invited?"Accept rematch":"Play again";
    const label=over?rematchLabel:waiting?"Waiting for "+(opponentName()||"opponent"):localTwo()&&viewerConfirmed&&viewer===1-state.starter?seatName(viewer)+" — start next round":"Next round";
    const disabled=over&&online?!!joining||animating||manualGuest||opponentLeft()||rematchPending!==null:!canPlay()||!!waiting;
    renderChildren(s,[over,label,disabled,manualGuest],()=>{
    const b=el("button","primary",label);b.type="button";b.disabled=disabled;
    if(manualGuest)b.title="The host starts the rematch and sends its next turn link.";
    if(over&&!b.disabled){
      b.setAttribute("aria-keyshortcuts","N");
      b.title=rematchLabel+" (N)";
    }
    b.addEventListener("click",()=>{if(over)playAgain();else advanceRound();});return [b];
    });
  }
  function historyEntry(e,v,plain=false,other=null,recorded=true,compact=false){
    const line=el("li","");
    const plainNames=suits=>suits.map(i=>E.suits[i].label).join(", ");
    IO.describe(e,v,text=>{if(!(plain||compact)||text!==".")line.append(document.createTextNode(compact&&text===": "?" ":text));},ids=>{
      const suits=ids.map(E.suitOf).sort((a,b)=>a-b);
      if(plain)line.append(document.createTextNode(plainNames(suits)));
      else line.append(moveDisplay.suitGroup(suits,{boxed:true}));
    },recorded?subjectNames():genericNames(),other,e=>{
      const display=globalThis.HanamikojiAnalysis.moveDisplay(v,{action:e.action,cards:e.groups.flat()});
      if(plain){
        const groups=display.groups.map(plainNames);
        line.append(document.createTextNode(display.label+" "+(e.action===4?groups.map(g=>"["+g+"]").join(" / "):groups[0])));
      }else{
        const move=moveDisplay.move(display,"history-offer-move");
        // Let the action name share the caption's text line, then keep
        // both Competition pairs together below it in the narrow sidebar.
        if(compact&&e.action===4){
          line.append(document.createTextNode(display.label));
          move.children[0].hidden=true;move.classList.add("position-event-pairs");
        }
        line.append(move);
      }
    },!recorded);
    if(recorded&&e.kind!=="score"&&players[e.player^viewer]==="0.6"){
      const actual=Save.actualController("0.6",neuralMoves,v.round,v.events.indexOf(e)+1,replay,e.player^viewer);
      if(actual!=="0.6"&&actual!=="forced"){
        const suffix=" · "+IO.controllerLabel("0.6",actual);
        line.append(plain?document.createTextNode(suffix):el("span","muted small",suffix));
      }
    }
    return line;
  }
  async function copyExport(){
    const field=$("export-text"),status=$("export-status"),text=field.value;
    let copied=false;
    field.focus();field.select();
    try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);copied=true;}}catch{}
    if(!copied)try{copied=document.execCommand("copy");}catch{}
    if($("export-dialog").open&&field.value===text)status.textContent=copied?"Copied!":"Copy the selected text manually.";
  }
  function showExport(title,description,note,encode,label="GAME CODE"){
    const status=$("export-status"),field=$("export-text"),dialog=$("export-dialog");
    field.value="";status.textContent="";
    $("export-title").textContent=title;$("export-note").textContent=description;setText($("export-label"),label);
    $("export-provenance").textContent=note;$("export-provenance").hidden=!note;
    try{field.value=encode();}
    catch(e){status.textContent=e.message||"Unable to export this match.";}
    $("export-copy").disabled=!field.value;
    stopReplayPlayback();dialog.showModal();if(field.value)copyExport();
  }
  function openExport(){
    if(privacyLocked())return;pauseSpectator();
    showExport("Export game","Unfinished game data contains hidden cards.",IO.neuralNote(neuralSummary(),seatName),
      ()=>IO.exportGame(players,state,archive,selected,decisionSeed,online,neuralMoves,priorWins));
  }
  function canSendTurnLink(){
    return online?.mode==="links"&&!joining&&!animating&&!replayAt&&Online.nextActor(state)!==0;
  }
  function copyTurnLink(){
    if(!canSendTurnLink())return;
    showExport("Copy turn link","Send this link to your opponent.","",()=>shareBase()+Online.turn(online,state,archive),"TURN LINK");
  }
  const latestPosition=()=>replay.locations().at(-1);
  const atSame=(a,b)=>!!a&&!!b&&a.round===b.round&&a.step===b.step;
  const inVariation=()=>variation?.index!=null;
  const activeNode=()=>inVariation()?variation.nodes[variation.index]:null;
  const visiblePosition=()=>activeNode()??replayAt??latestPosition();
  // Motion owns a presentation-only History target. Keep replayAt and
  // variation.index at the settled position until the flight completes.
  const historyMotionTarget=()=>branchJob?.motion?.historyTarget??replayMotion?.historyTarget??liveMotion?.historyTarget??null;
  let findingsReport=null;
  function paintFindings(report){
    findingsReport=report;
    const map=new Map((report?.decisions??[]).map(d=>[d.round+":"+(d.step+1),d]));
    for(const b of $("history").querySelectorAll("[data-step]")){
      const d=map.get(b.dataset.round+":"+b.dataset.step),classification=d?.proof?.classification;
      const mm=d?.minimax,miss=mm?.status==="checked"&&mm.played<mm.best;
      const kind=miss?"proven":classification==="risked-immediate-loss"?"risk":classification==="missed-guaranteed-win"||classification==="missed-immediate-win"?"proven":d?.judges.some(j=>!j.agrees)?"disagree":"";
      const note=miss?"Perfect info minimax: "+(mm.classification==="missed-win"?"missed forced win":"avoidable loss"):kind==="risk"?"Immediate-loss risk":kind==="proven"?"Missed guaranteed win":kind==="disagree"?"Judge disagreement":"";
      b.dataset.finding=kind;
      b.setAttribute("aria-label",b.dataset.label+(note?" · "+note:""));
      b.title=b.dataset.label+(note?" · "+note:"");
    }
  }
  function historyButton(r,step,label){
    const b=el("button","timeline-item");b.type="button";b.dataset.round=r.round;b.dataset.step=step;b.dataset.label=label;
    b.title=label;b.setAttribute("aria-label",label);
    b.addEventListener("click",()=>{openReplay(r.round,step);closeHistoryDrawer();});
    return b;
  }
  const actionGlyph=k=>moveDisplay.actionGlyph(k);
  function setHistoryRoundOpen(block,open){
    openHistoryRounds.set(Number(block.dataset.round),open);
    const heading=block.children[0];
    heading.setAttribute("aria-expanded",String(open));
    heading.children[0].textContent=open?"▾":"▸";
    for(const n of Array.from(block.children).slice(1))n.hidden=!open;
  }
  function historyRoundHeading(r,block){
    const b=el("button","timeline-round-heading");b.type="button";
    b.append(el("span","history-chevron"),el("span","history-round-title","Round "+r.round));
    b.addEventListener("click",()=>{setHistoryRoundOpen(block,b.getAttribute("aria-expanded")!=="true");persistReview();});
    return b;
  }
  function treeFor(round){
    let tree=variationTrees.get(round);if(tree)return tree;
    const match={players,state,archive,replay,decisionSeed,neuralMoves},record=globalThis.HanamikojiAnalysis.completed(match).records.find(r=>r.round===round);
    if(!record)return null;
    tree=globalThis.HanamikojiVariationTree.create(match,record);
    variationTrees.set(round,tree);return tree;
  }
  function nodeFrame(node){
    if(node.recorded)return replay.get(node.round,node.step,viewer,spectator());
    const s=node.state;
    return {human:E.view(s,viewer),bot:E.view(s,1-viewer),canReveal:true,unused:s.removed};
  }
  function recordedNode(round,step){return variationTrees.get(round)?.recorded.get(step);}
  function variantRows(parent){return parent?.children.filter(n=>!n.recorded)??[];}
  function expandAncestors(node){
    for(let n=node.parent;n&&!n.recorded;n=n.parent)if(n.collapsed){n.collapsed=false;treeRevision++;}
  }
  function branchContext(node){
    for(let n=node;n&&!n.recorded;n=n.parent)if(n.context)return n.context;
    return null;
  }
  function branchButton(node){
    const frame=nodeFrame(node),v=orient(frame.human,viewer),step=node.eventStep,e=v.events[step-1],info=Review.turnInfo(v.events,step);
    const label=node.source==="deal"?"Variation · Round "+node.round+" start · "+subject(v.starter)+" starts (recorded deal)":"Variation · "+info.label+": "+historyEntry(e,v,true,frame.bot,false).textContent;
    const b=el("button","timeline-item timeline-variation-step");
    b.type="button";b.dataset.variationId=node.id;b.dataset.variationRound=node.round;b.dataset.variationTree=node.treeRound;b.title=label;b.setAttribute("aria-label",label);
    b.addEventListener("click",()=>{selectTreeNode(node);closeHistoryDrawer();});
    if(node.source==="deal"){b.classList.add("timeline-start");b.textContent="R"+node.round+" start";return b;}
    const l=node.line,p="P"+playerNumber(l.seat);
    if(l.action===0){
      b.classList.add("timeline-response");
      b.append(moveDisplay.suitGroup(l.display.groups[0],{boxed:true,tooltips:false}),el("span","timeline-choice","→"),el("span","timeline-player",p));
    }else{
      const m=moveDisplay.move(l.display,"history-offer-move","",{tooltips:false});m.children[0].hidden=true;
      b.append(el("span","timeline-number",info.turn+"."),el("span","timeline-player",p),actionGlyph(l.action),m);
    }
    return b;
  }
  function deleteBranchMove(node){
    const tree=variationTrees.get(node.treeRound);
    if(!tree||node.recorded||tree.nodes.get(node.id)!==node||privacyLocked())return;
    const selected=activeNode(),oldLine=variation;
    clearBranchInput();
    const parent=tree.remove(node);
    if(!parent)return;
    treeRevision++;
    const exists=n=>tree.nodes.get(n.id)===n;
    const affected=line=>line?.d.round===node.treeRound&&line.nodes.some(n=>!exists(n));
    stopReplayPlayback(false);
    if(affected(oldLine)){
      const removedSelection=!exists(selected),survivor=removedSelection?parent:selected;
      const nodes=tree.path(oldLine.origin,survivor);
      if(survivor.recorded&&(removedSelection||nodes.every(n=>n.recorded)))openReplay(survivor.round,survivor.step);
      else activateLine(oldLine,nodes,nodes.indexOf(survivor));
    }else{
      if(affected(preferredLine))preferredLine=null;
      render();markReplay(false);
    }
    positionPanel.prune();focusBoard();
  }
  function branchDeleteButton(node){
    const b=el("button","history-delete-move","×");
    b.type="button";b.dataset.deleteVariationId=node.id;b.dataset.deleteVariationRound=node.round;b.dataset.deleteVariationTree=node.treeRound;
    b.title="Delete this move and all its descendants";
    b.setAttribute("aria-label",b.title);
    b.addEventListener("click",()=>deleteBranchMove(node));
    return b;
  }
  function branchRow(node){
    const row=el("div","history-variation-row");
    row.append(branchButton(node),branchDeleteButton(node));return row;
  }
  function toggleTreeBranch(node){
    node.collapsed=!node.collapsed;treeRevision++;
    const selected=historyMotionTarget()?.node??activeNode();
    if(node.collapsed&&selected&&selected!==node&&variationTrees.get(node.treeRound).ancestors(selected).includes(node))selectTreeNode(node);
    else{renderHistory(ownView());markReplay(false);}
    persistReview();focusBoard();
  }
  function variationTimeline(first){
    const row=el("div","timeline-variation");
    row.setAttribute("role","group");row.setAttribute("aria-label","Variation");row.dataset.branchId=first.id;
    const head=el("div","history-branch-head"),hook=el("button","history-branch-hook","↳");
    hook.type="button";hook.setAttribute("aria-expanded",String(!first.collapsed));hook.title=(first.collapsed?"Expand":"Collapse")+" variation";hook.setAttribute("aria-label",hook.title);
    hook.addEventListener("click",()=>toggleTreeBranch(first));
    const firstButton=branchButton(first);firstButton.dataset.branchHead="true";
    head.append(hook,firstButton,branchDeleteButton(first));row.append(head);
    const body=el("div","history-branch-body");body.hidden=first.collapsed;
    function descend(parent){
      const [main,...alternatives]=parent.children;
      if(!main)return;
      body.append(branchRow(main));
      for(const n of alternatives)body.append(variationTimeline(n));
      descend(main);
    }
    descend(first);row.append(body);
    return row;
  }
  function renderHistory(v){
    const list=$("history");
    syncSidebarTabs();
    if(privacyLocked()){historyStamp=null;list.replaceChildren();show("review-analysis",false);return;}
    // Analysis is a post-match tool. Keep it available when reviewing any
    // position of a finished match, but out of the layout during play.
    show("review-analysis",state.phase==="gameOver"&&!animating);
    // During a live scoring transition the current round is presented
    // through its final decision, without the not-yet-revealed score.
    const stamp=[...reviewStamp(),treeRevision,v.events.length,v.phase];
    if(sameStamp(historyStamp,stamp)){markReplay(false);return;}
    historyStamp=stamp;
    const rounds=[...archive.map(r=>orient(replay.get(r.round,r.events.length,viewer).human,viewer)),v];
    const focused=list.contains(document.activeElement)?document.activeElement.closest?.("button[data-step]"):null;
    const focusAt=focused?{round:Number(focused.dataset.round),step:Number(focused.dataset.step)}:null;
    const oldTop=list.scrollTop||0,oldLeft=list.scrollLeft||0,selectedRound=historyMotionTarget()?.at.round??visiblePosition()?.round;
    const recorded=el("div","timeline-recorded");recorded.append(...rounds.map(r=>{
      const block=el("div","timeline-round");block.dataset.round=r.round;
      const start=historyButton(r,0,"Round "+r.round+" · Start · "+subject(r.starter)+" started");
      start.classList.add("timeline-start");start.textContent="R"+r.round+" start";
      block.append(historyRoundHeading(r,block),start);
      const other=spectator()&&r.round===state.round?E.view(state,1):null;
      let group=null;
      for(const [i,e] of r.events.entries()){
        const info=Review.turnInfo(r.events,i+1),full="Round "+r.round+" · "+info.label+": "+historyEntry(e,r,true,other).textContent;
        const b=historyButton(r,i+1,full);
        if(e.kind==="score"){
          // Scores in the history are always in player-number order, not viewer order.
          const p1=playerNumber(viewer)===1?0:1,p2=1-p1;
          b.classList.add("timeline-reveal");
          b.append(el("span","","Reveal"),el("span","history-reveal-score",r.scores[p1].points+"–"+r.scores[p2].points));
          b.dataset.label+=" · P1: "+scoreText(r,p1)+" · P2: "+scoreText(r,p2);
          block.append(b);continue;
        }
        const p="P"+playerNumber(e.player^viewer);
        if(e.kind!=="choice"){
          group=el("div","timeline-turn");group.dataset.turn=info.turn;
          b.append(el("span","timeline-number",info.turn+"."),el("span","timeline-player",p),actionGlyph(e.action));
          if(e.kind==="offer"){
            const display=globalThis.HanamikojiAnalysis.moveDisplay(r,{action:e.action,cards:e.groups.flat()});
            const m=moveDisplay.move(display,"history-offer-move","",{tooltips:false});m.children[0].hidden=true;b.append(m);
          }else{
            const revealed=e.action===1?r.revealedSecrets:r.revealedDiscards;
            const ids=e.player===0?(e.action===1?r.secret:r.discard):revealed?revealed[1]:other?(e.action===1?other.secret:other.discard):null;
            if(ids)b.append(moveDisplay.suitGroup(ids.map(E.suitOf).sort((a,b)=>a-b),{boxed:true,tooltips:false}));
            else{
              // The action's card count is public; the suits are not.
              const hidden=el("span","history-hidden-cards move-group");
              hidden.setAttribute("aria-hidden","true");
              for(let k=0;k<E.actions[e.action].size;k++)hidden.append(el("span","history-hidden-counter"));
              b.append(hidden);
            }
          }
          group.append(b,...variantRows(recordedNode(r.round,i)).map(variationTimeline));block.append(group);
        }else{
          b.classList.add("timeline-response");
          b.append(moveDisplay.suitGroup(e.taken.map(E.suitOf).sort((a,b)=>a-b),{boxed:true,tooltips:false}),el("span","timeline-choice","→"),el("span","timeline-player",p));
          (group??block).append(b,...variantRows(recordedNode(r.round,i)).map(variationTimeline));
        }
        if(e.kind!=="score"&&players[e.player^viewer]==="0.6"&&!["0.6","forced"].includes(Save.actualController("0.6",neuralMoves,r.round,i+1,replay,e.player^viewer)))b.append(el("span","timeline-fallback","*"));
      }
      setHistoryRoundOpen(block,openHistoryRounds.get(r.round)??r.round===selectedRound);
      return block;
    }));
    list.replaceChildren(recorded);list.scrollTop=oldTop;list.scrollLeft=oldLeft;
    paintFindings(findingsReport);
    if(focusAt)[...list.querySelectorAll("[data-step]")].find(b=>atSame({round:Number(b.dataset.round),step:Number(b.dataset.step)},focusAt))?.focus({preventScroll:true});
    markReplay(!replayAt);
  }
  function markReplay(scroll){
    const list=$("history"),target=historyMotionTarget(),at=target?.at??visiblePosition(),node=target?target.node:activeNode();

    let active=null;
    for(const b of list.querySelectorAll("[data-step]")){
      const selected=(!node||node.recorded)&&atSame({round:Number(b.dataset.round),step:Number(b.dataset.step)},at);
      const lineIndex=inVariation()?variation.nodes.findIndex(n=>n.recorded&&n.round===Number(b.dataset.round)&&n.step===Number(b.dataset.step)):-1;
      if(lineIndex>=0)b.dataset.lineIndex=lineIndex;else delete b.dataset.lineIndex;
      b.classList.toggle("replay-selected",selected);
      if(selected){active=b;b.setAttribute("aria-current","step");}else b.removeAttribute("aria-current");
    }
    for(const b of list.querySelectorAll(".timeline-variation-step")){
      const matches=n=>!n.recorded&&Number(b.dataset.variationId)===n.id&&Number(b.dataset.variationTree)===n.treeRound;
      const selected=!!node&&matches(node),lineIndex=inVariation()?variation.nodes.findIndex(matches):-1;
      if(lineIndex>=0)b.dataset.lineIndex=lineIndex;else delete b.dataset.lineIndex;
      b.classList.toggle("replay-selected",selected);
      if(selected){active=b;b.setAttribute("aria-current","step");}else b.removeAttribute("aria-current");
    }
    const historyRound=node?.treeRound??at?.round,roundChanged=historyRound!==historySelectedRound;
    historySelectedRound=historyRound??null;
    const block=Array.from(list.children[0]?.children??[]).find(n=>Number(n.dataset.round)===historyRound);
    if(active&&block&&(scroll||roundChanged)&&block.children[0].getAttribute("aria-expanded")!=="true")setHistoryRoundOpen(block,true);
    if(scroll&&active&&!$("timeline").hidden&&!$("history-pane").hidden){
      const a=active.getBoundingClientRect(),r=list.getBoundingClientRect();
      if(a.top<r.top)list.scrollTop+=a.top-r.top-4;
      else if(a.bottom>r.bottom)list.scrollTop+=a.bottom-r.bottom+4;
      const content=Array.from(active.children).filter(n=>!n.hidden&&!n.className?.includes("timeline-action")).map(n=>n.getBoundingClientRect()).filter(x=>x.width>0);
      const right=content.length?Math.max(...content.map(x=>x.right)):Math.min(a.right,a.left+80);
      const hook=active.dataset.branchHead==="true"?active.previousElementSibling:null;
      const left=hook?hook.getBoundingClientRect().left:a.left;
      // clientWidth excludes the vertical scrollbar. Reveal the entire
      // notation and hook when they fit; prioritize the cards if too wide.
      // The delete control sticks to the right edge of a hypothetical row.
      // Reserve its width so auto-scrolling cannot put suit circles under it.
      const deleteButton=active.nextElementSibling;
      const deleteWidth=deleteButton?.className==="history-delete-move"?deleteButton.getBoundingClientRect().width:0;
      const width=Math.max(1,(list.clientWidth||r.width)-deleteWidth),edge=r.left+width;
      if(right-left>width-4){if(right>edge-2)list.scrollLeft+=right-edge+2;else if(right<r.left+2)list.scrollLeft+=right-edge+2;}
      else if(left<r.left)list.scrollLeft+=left-r.left;
      else if(right>edge-2)list.scrollLeft+=right-edge+2;
    }
    return active;
  }
  function updateAnalysis(at,frame){
    if(!at||!frame||privacyLocked())return;
    const stamp=[...reviewStamp(),at.round,at.step];
    if(!sameStamp(replayStamp,stamp)){
      replayStamp=stamp;
      analysisPanel.update(reviewMatch(),at,frame.canReveal);
    }
    updatePositionAnalysis();
  }
  function updatePositionAnalysis(){
    if(privacyLocked()){positionPanel.update(null);return;}
    const available=state.phase==="gameOver"&&!$("timeline").hidden;
    const analysisVisible=available&&(sidebarTab==="analysis"||historyPortrait())&&!document.hidden;
    const hide=()=>available?positionPanel.suspend():positionPanel.update(null);
    if(animating||replayMotion||branchJob||replayPlaying){
      if(analysisVisible)positionPanel.update({caption:"Position analysis",blocked:"Analysis paused during playback."});
      else hide();
      return;
    }
    const at=visiblePosition(),frame=replayAt?replayFrame():replay.get(at.round,at.step,viewer,spectator());
    if(!frame)return;
    const caption=$("replay-event"),active=activeNode();
    renderChildren(caption,[...reviewStamp(),at.round,at.step,active,frame.canReveal],()=>{
      const v=orient(frame.human,viewer),event=v.events.at(-1);
      return event?Array.from(historyEntry(event,v,false,frame.bot,!inVariation()||!!active?.recorded,true).childNodes):[document.createTextNode(subject(v.starter)+" started.")];
    });
    if(!analysisVisible){hide();return;}
    const p=branchActor(frame.human),node=p!==null?(activeNode()??treeFor(at.round)?.recorded.get(at.step)):null;
    const info=Review.turnInfo(frame.human.events),label="R"+at.round+" · "+info.label;
    positionPanel.update({node,caption:label+(p===null?"":" · P"+playerNumber(p)+(frame.human.phase==="choose"?" to choose":" to play")),blocked:node?.state?null:frame.human.phase==="scoring"?"Reveal position; no decision.":"Round complete."});
  }
  function syncSidebarTabs(){
    const available=state.phase==="gameOver"&&!animating&&!privacyLocked(),split=historyPortrait();
    if(!available)sidebarTab="history";
    show("review-tabs",!split);show("review-split-headings",split);
    show("analysis-tab",available);show("analysis-pane-heading",available);
    for(const tab of ["history","analysis"]){
      const b=$(tab+"-tab"),selected=sidebarTab===tab,pane=$(tab==="history"?"history-pane":"position-pane");
      setAttr(b,"aria-selected",String(selected));b.tabIndex=!split&&selected?0:-1;
      setAttr(pane,"role",split?"region":"tabpanel");
      setAttr(pane,"aria-labelledby",split?tab+"-pane-heading":tab+"-tab");
    }
    show("history-pane",split||sidebarTab==="history");
    show("position-pane",available&&(split||sidebarTab==="analysis"));
  }
  function setSidebarTab(tab,keyboard=false){
    if(historyPortrait()||tab==="analysis"&&(state.phase!=="gameOver"||privacyLocked()||animating))return;
    sidebarTab=tab;syncSidebarTabs();updatePositionAnalysis();
    if(tab==="history")markReplay(true);
    persistReview();
    if(keyboard)$(tab+"-tab").focus({preventScroll:true});else focusBoard();
  }
  function replayFrame(at=replayAt,index=inVariation()?variation.index:null){
    const node=index===null?null:variation.nodes[index];
    return node?nodeFrame(node):replay.get(at.round,at.step,viewer,spectator());
  }
  // Interactive review is isolated from live selection, network traffic,
  // autosave and the live controller. Only already revealed rounds qualify.
  const branchActor=s=>s?.phase==="act"?s.turn:s?.phase==="choose"?1-s.pending.actor:null;
  function canExplore(frame){
    return !!replayAt&&state.phase==="gameOver"&&!privacyLocked()&&!!frame?.canReveal&&!!frame.bot&&branchActor(frame.human)!==null&&
      !replayPlaying&&!replayMotion&&!branchJob&&!document.querySelector("dialog[open]");
  }
  function reviewTooltip(frame){
    if(inVariation())return variation.manual?"Interactive variation; recorded game unchanged.":"Potential perfect info continuation; recorded game unchanged.";
    return state.phase==="gameOver"&&frame?.canReveal&&branchActor(frame.human)!==null?"Review the recorded position or play a move to explore a variation.":"Read-only historical position.";
  }
  const branchVersions=["0.1","0.2","0.3","0.4","0.5","0.6"];
  function branchVersion(){
    const selected=$("position-judge").value;
    return selected==="none"?null:branchVersions.includes(selected)?selected:"0.5";
  }
  function branchInputFrame(){
    return replayAt&&!privacyLocked()?replayFrame():null;
  }
  function renderBranchCards(frame,v){
    if(!canExplore(frame)||frame.human.phase!=="act")return;
    const p=branchActor(frame.human),side=p^viewer,ids=(side===0?frame.human:frame.bot).hand.slice().sort((a,b)=>a-b);
    const actions=E.actions.slice(1).map((_,i)=>i+1).filter(k=>!v.used[side].includes(k)&&k<=ids.length),max=Math.max(0,...actions);
    branchSelection=branchSelection.filter(id=>ids.includes(id)).slice(0,max);
    const hand=$(side===0?"hand":"spectator-hand");
    renderChildren(hand,["variation-input",p,...ids],()=>ids.map(id=>{
      const n=card(id,{click:()=>{
        const current=branchInputFrame();
        if(!canExplore(current)||current.human.phase!=="act"||branchActor(current.human)!==p)return;
        const selected=branchSelection.includes(id);
        if(selected)branchSelection=branchSelection.filter(x=>x!==id);
        else if(branchSelection.length<max)branchSelection=branchSelection.concat(id);
        renderBranchCards(current,orient(current.human,viewer));
      }});n.dataset.variationInput="true";return n;
    }));
    for(const n of hand.children){
      const i=branchSelection.indexOf(Number(n.dataset.cardId)),marked=i>=0,badge=marked&&branchSelection.length===4?(i<2?"A":"B"):null;
      n.className="card"+(marked?" selected":"")+(badge?" pair-"+badge.toLowerCase():"");
      setAttr(n,"aria-pressed",marked);n.disabled=!marked&&branchSelection.length>=max;
      renderChildren(n,[badge],()=>badge?[el("span","badge",badge)]:[]);
    }
    renderActions(v,side,actions.includes(branchSelection.length)?branchSelection.length:null,false,true);
  }
  function releaseBranchJob(job){
    job?.finishMotion?.();
    if(job?.timer!=null)clearTimeout(job.timer);
    if(job?.worker)job.worker.terminate();
    if(job?.cancel)job.cancel(null);
    if(job){job.timer=null;job.worker=null;job.cancel=null;}
  }
  function clearBranchInput(keepJob=false){
    branchSelection=[];branchError="";
    if(!keepJob&&branchJob){const job=branchJob;branchJob=null;releaseBranchJob(job);}
  }
  function branchMoveContext(parent,move){
    const human=branchActor(parent.state),v=E.view(parent.state,human),display=globalThis.HanamikojiAnalysis.moveDisplay(v,move);
    if(inVariation()&&parent!==variation.origin)return {d:variation.d,c:variation.c,origin:variation.origin,manual:true,human};
    return {d:{round:parent.round,step:parent.step},c:{display},origin:parent,manual:true,human};
  }
  function branchForced(node){
    const p=branchActor(node.state);
    return p===null?null:forcedFinal(E.view(node.state,p));
  }
  function recordedNextDeal(node){
    if(!node||node.recorded||node.state?.phase!=="roundEnd"||node.round>=state.round)return null;
    const match={players,state,archive,replay,decisionSeed,neuralMoves};
    const r=globalThis.HanamikojiAnalysis.completed(match).records.find(r=>r.round===node.round+1);
    return r?rootMinimax().capture(match,r,0).state:null;
  }
  function continueBranchRound(){
    const parent=activeNode(),deal=recordedNextDeal(parent);
    if(!deal||branchJob||replayPlaying||replayMotion||privacyLocked())return;
    const tree=variationTrees.get(parent.treeRound),human=variation.human??deal.starter;
    const context={d:variation.d,c:variation.c,origin:variation.origin,manual:true,human};
    const result=tree.nextRound(parent,deal,context);if(result.created)treeRevision++;
    playBranchSequence(tree,parent,result.node,context,human,branchVersion(),false);
    focusBoard();
  }
  function renderBranchRoundResult(stage){
    const node=activeNode();
    if(stage||branchJob||!node||node.recorded||node.state?.phase!=="roundEnd")return;
    const deal=recordedNextDeal(node);
    if(!deal)return;
    show("result-panel",true);
    renderChildren($("result-panel"),["variation-next-round",node.treeRound,node.id,replayPlaying],()=>{
      const b=el("button","primary","Next round");b.type="button";b.disabled=replayPlaying||!!replayMotion;
      b.title="Continue the variation using the next recorded deal";
      b.dataset.variationInput="true";b.addEventListener("click",continueBranchRound);return [b];
    });
  }
  function selectExploredNode(tree,node,context,keepJob=false){
    const nodes=tree.path(context.origin,node);
    activateLine(context,nodes,nodes.indexOf(node),false,false,keepJob);
  }
  function commitBranchMove(move){
    const frame=branchInputFrame();if(!canExplore(frame))return;
    const at=visiblePosition(),currentNode=activeNode(),tree=treeFor(currentNode?.treeRound??at.round),parent=currentNode??tree?.recorded.get(at.step);
    if(!parent?.state)return;
    const human=branchActor(parent.state),context=branchMoveContext(parent,move);
    let result;
    try{result=tree.append(parent,move,context,"manual");}catch(error){branchError=error.message||String(error);renderReplay();return;}
    const {node,created}=result;
    if(!created&&node.recorded&&!inVariation()){openReplay(node.round,node.step);focusBoard();return;}
    if(created)treeRevision++;
    // Preserve the existing origin when deliberately re-entering a branch.
    // The actor of the explicit move is the human for this continuation.
    const previous=node.context;
    const replyContext=!created&&previous&&(!inVariation()||parent===variation.origin)?
      {...previous,manual:true,human}:context;
    playBranchSequence(tree,parent,node,replyContext,human,branchVersion(),true);
    focusBoard();
  }
  async function branchDecision(job,v,seed){
    // Keep expensive search off the UI thread on HTTP origins. This worker
    // is separate from the authoritative game's controller and is canceled
    // when the user navigates elsewhere.
    if(!job.worker&&!job.workerFailed&&globalThis.location?.protocol!=="file:"&&typeof Worker==="function"&&["0.3","0.4","0.5","0.6"].includes(job.version)){
      try{job.worker=new Worker("bot-worker.js?v=3.3.1");}catch{}
    }
    if(job.worker)try{return await new Promise((resolve,reject)=>{
      const worker=job.worker,id=++job.serial;
      const finish=(value,error=null)=>{
        if(job.timer!=null)clearTimeout(job.timer);
        job.timer=null;job.cancel=null;
        if(error)reject(error);else resolve(value);
      };
      job.cancel=()=>finish(null);
      worker.onmessage=e=>{if(e.data.id!==id)return;finish(e.data.move,e.data.error?Error(e.data.error):null);};
      worker.onerror=worker.onmessageerror=()=>finish(null,Error("Variation judge worker failed"));
      job.timer=setTimeout(()=>finish(null,Error("Variation judge timed out")),60000);
      try{worker.postMessage({id,view:v,seed,version:job.version});}catch(error){finish(null,error);}
    });}catch(error){
      if(branchJob!==job)return null;
      // A failed worker must not suppress the reply. Try the identical
      // bot on the main thread, never silently substitute another version.
      job.worker?.terminate();job.worker=null;job.workerFailed=true;
    }
    const judge=job.judge??(job.judge=await globalThis.HanamikojiAnalysis.browserJudge(job.version));
    if(branchJob!==job)return null;
    const rng=Save.rng(seed);
    return typeof judge.decide==="function"?await judge.decide(v,rng):await (v.phase==="choose"?judge.choose(v,rng):judge.move(v,rng));
  }
  // Use exactly the live/replay choreography, with its own cancellation
  // token. The displayed History target advances immediately, while the
  // actual review cursor settles only after the transition.
  function animateBranchStep(job,parent,node){
    if(!shouldAnimate()||parent.round!==node.round)return null;
    const before=nodeFrame(parent),after=nodeFrame(node);
    let settle;
    const done=new Promise(resolve=>{settle=resolve;});
    const finish=()=>{
      if(job.motion){cancelMotion(job.motion);job.motion=null;}
      job.finishMotion=null;settle();
    };
    const motion=createMotion((frame,stage)=>renderReplay({frame,...stage}),
      m=>branchJob===job&&job.motion===m,finish,
      ()=>{if(privacyLocked()||document.hidden){clearBranchInput();render();return false;}return true;});
    job.motion=motion;job.finishMotion=finish;
    motion.historyTarget={at:node,node};
    try{
      expandAncestors(node);
      renderPlayback();renderReplayStatus(after,true);
      renderHistory(ownView());markReplay(true);updatePositionAnalysis();
      if(animateTransition(before,after,motion))return done;
    }catch{}
    finish();return null;
  }
  // Only explicit board play or Next round starts this sequence. Browsing
  // saved nodes never computes a bot move or inserts a forced action.
  async function playBranchSequence(tree,parent,node,context,human,version,animate){
    const job={version,serial:0,timer:null,worker:null,cancel:null,motion:null,finishMotion:null,phase:"playing"};
    branchJob=job;
    try{
      while(branchJob===job){
        persistReview();
        const flight=animate?animateBranchStep(job,parent,node):null;
        if(flight)await flight;
        if(branchJob!==job)return;
        const p=branchActor(node.state),forced=branchForced(node),bot=p!==null&&version&&p!==human;
        if(forced===null&&!bot){
          branchJob=null;releaseBranchJob(job);
          selectExploredNode(tree,node,context,true);return;
        }
        job.phase=forced!==null?"forced":"thinking";
        selectExploredNode(tree,node,context,true);
        if(branchJob!==job||activeNode()!==node)return;
        parent=node;
        if(forced!==null){
          const result=tree.append(parent,forced,context,"forced");
          if(result.created)treeRevision++;
          node=result.node;
        }else if(parent.preferred)node=parent.preferred;
        else{
          const v=E.view(parent.state,p),seed=(decisionSeed^Math.imul(parent.round,0x9e3779b9)^Math.imul(parent.step+1,0x85ebca6b)^p)>>>0;
          const m=await branchDecision(job,v,seed);
          if(branchJob!==job||activeNode()!==parent)return;
          if(m==null)throw Error("Judge returned no move");
          const result=tree.append(parent,m,context,"bot");if(result.created)treeRevision++;
          node=result.node;
        }
        job.phase="playing";animate=true;
      }
    }catch(error){
      if(branchJob===job){branchJob=null;releaseBranchJob(job);branchError=(version?"v"+version+": ":"")+(error?.message||String(error));renderReplay();}
    }finally{if(branchJob===job){branchJob=null;releaseBranchJob(job);renderReplay();}}
  }
  function renderReplayStatus(frame,moving=false){
    const v=orient(frame.human,viewer),event=v.events.at(-1),info=Review.turnInfo(v.events),starter=subject(v.starter);
    // Do not announce the round result before its reveal animation settles.
    const phase=event?.kind==="hidden"||event?.kind==="offer"?subject(event.player)+" · "+E.actions[event.action].name:event?.kind==="choice"?subject(event.player)+" chose":event?.kind==="score"?(moving?"Scoring":v.phase==="gameOver"?subject(v.winner)+(isSelfLabel(v.winner)?" won":" wins"):"Round complete"):starter+(isSelfLabel(v.starter)?" start":" starts");
    const text=info.label+" · "+phase;
    const actor=branchActor(frame.human),version=branchVersion();
    const extra=moving?"":branchJob?branchJob.phase==="thinking"?" · v"+branchJob.version+" thinking…":branchJob.phase==="forced"?" · Forced action…":"":branchError?" · "+branchError:inVariation()&&variation.manual&&actor!==null?" · P"+playerNumber(actor)+" "+(frame.human.phase==="choose"?"to choose":"to play")+(version?"":" (manual)"):"";
    setText($("status"),text+extra);
  }
  function renderReplay(stage=null){
    if(!replayAt||privacyLocked())return;
    const {round,step}=replayAt,frame=stage?.frame??replayFrame();
    if(!frame){stopReplayPlayback(false);replayAt=null;renderPosition(state);return;}
    const v=orient(frame.human,viewer),b=frame.bot;
    // Animation stages leave the incoming move's caption untouched.
    if(!stage)renderReplayStatus(frame);
    setTitle($("status"),branchError||reviewTooltip(frame));
    $("replay-live").textContent=inVariation()?"Original →":"Latest →";$("replay-live").title=inVariation()?"Return to original move":"Return to latest position (End)";
    show("replay-live",true);renderPlayback();
    setPhase($("play-area"),v.phase);
    renderBoard(v,null,stage?.draw,frame,true);renderAction(v,stage?.draw,true);renderChoice(v,stage?.offerStage,stage?.caption,true,!stage&&canExplore(frame));renderResult(v,true);
    if(!stage){renderBranchCards(frame,v);renderBranchRoundResult(stage);}
    renderPiles(v,b,stage);
    if(!stage){renderHistory(ownView());updateAnalysis(replayAt,inVariation()?replay.get(round,step,viewer,spectator()):frame);}
    fitPortraits();
  }
  function focusBoard(){
    // Return keyboard control without jumping away from the current scroll position.
    // A handoff or another modal may have opened as a result of the action.
    if(!document.querySelector("dialog[open]"))$("board-panel").focus({preventScroll:true});
  }
  function activateLine(context,nodes,index=1,focusHistory=false,automatic=false,keepJob=false){
    if(!nodes.length)return;
    const tree=variationTrees.get(context.d.round);
    tree.prefer(nodes.at(-1));
    variation={...context,nodes,index:null};
    selectVariation(index,focusHistory,automatic,keepJob);
  }
  function startPositionVariation(node,c){
    if(!replayAt||!canExplore(replayFrame())||!node?.state)return;
    const at=visiblePosition(),tree=variationTrees.get(node.treeRound);
    if(!tree||tree.nodes.get(node.id)!==node||(activeNode()??tree.recorded.get(at.step))!==node)return;
    const context=inVariation()&&node!==variation.origin?
      {d:variation.d,c:variation.c,origin:variation.origin,manual:variation.manual,human:variation.human}:
      {d:{round:node.round,step:node.step},c:{display:c.display},origin:node};
    const before=tree.revision;
    let suffix;
    if(c.line?.length)suffix=tree.addLine(node,c.line,context);
    else{
      const v=E.view(node.state,branchActor(node.state)),m=globalThis.HanamikojiAnalysis.legal(v).find(m=>globalThis.HanamikojiAnalysis.key(v,m)===c.key);
      if(m===undefined)return;
      const child=tree.append(node,m,context,"manual").node;
      suffix=[node,...tree.tail(child)];
    }
    const ancestors=tree.ancestors(node),prefix=ancestors.slice(ancestors.indexOf(context.origin),-1);
    if(tree.revision!==before)treeRevision++;
    activateLine(context,prefix.concat(suffix),prefix.length+1);focusBoard();
  }
  function selectTreeNode(node,focusHistory=false){
    if(privacyLocked()||state.phase!=="gameOver")return;
    if(node.recorded){openReplay(node.round,node.step);return;}
    if(inVariation()&&variation.nodes.includes(node)){selectVariation(variation.nodes.indexOf(node),focusHistory);return;}
    const tree=variationTrees.get(node.treeRound),context=branchContext(node);
    if(!tree||!context)return;
    const nodes=tree.path(context.origin,node);
    activateLine(context,nodes,nodes.indexOf(node),focusHistory);
  }
  function selectVariation(index,focusHistory=false,automatic=false,keepJob=false){
    if(!variation||privacyLocked()||state.phase!=="gameOver")return;
    clearBranchInput(keepJob);
    if(!automatic)stopReplayPlayback(false);
    clearFireworks();replayAt={round:variation.d.round,step:variation.d.step+1};
    variation.index=Math.max(0,Math.min(variation.nodes.length-1,index));
    preferredLine=variation;
    expandAncestors(activeNode());
    if(variation.index===variation.nodes.length-1||["roundEnd","gameOver"].includes(nodeFrame(activeNode()).human.phase))stopReplayPlayback(false);
    render();
    const active=markReplay(true);persistReview();if(focusHistory)active?.focus({preventScroll:true});
  }
  function hideVariation(){
    if(!variation)return;
    const {round,step}=replayAt;
    openReplay(round,step);focusBoard();
  }
  function rootMinimax(){return globalThis.HanamikojiMinimax;}
  function openReplay(round,step,automatic=false,keepLine=false){
    if(privacyLocked())return;
    const frame=replay.get(round,step,viewer,spectator());
    if(!frame)return;
    // Pause on arrival at a scored round, not on its pre-reveal frame.
    if(!automatic||frame.human.phase==="roundEnd"||frame.human.phase==="gameOver")stopReplayPlayback(false);
    clearBranchInput();variation=null;if(!keepLine)preferredLine=null;
    clearFireworks();
    const at={round,step},latest=latestPosition();
    if(atSame(at,latest)){returnToLive();return;}
    if(!replayAt&&(spectator()||animating))pauseSpectator();
    replayAt=at;render();markReplay(true);persistReview();
  }
  function returnToLive(){
    clearBranchInput();stopReplayPlayback(false);variation=null;preferredLine=null;replayAt=null;render();markReplay(true);schedule();
  }
  function resetHistory(){
    clearBranchInput();stopReplayPlayback(false);variation=null;preferredLine=null;variationTrees.clear();treeRevision++;replayAt=null;historyStamp=null;replayStamp=null;findingsReport=null;reviewScroll.clear();
    openHistoryRounds.clear();historySelectedRound=null;
    $("history").replaceChildren();$("history").scrollTop=0;$("history").scrollLeft=0;
    $("replay-event").replaceChildren();contentStamps.delete($("replay-event"));$("replay-analysis").open=false;hideReportHelp();sidebarTab="history";positionPanel.reset();analysisPanel.reset();exactCache.clear();
    show("replay-live",false);show("review-analysis",false);show("analysis-tab",false);show("analysis-pane-heading",false);show("history-pane",true);show("position-pane",false);
  }
  function stepReplay(delta,focusHistory=false,automatic=false){
    if(!automatic)stopReplayPlayback(false);
    if(privacyLocked())return;
    if(inVariation()){
      if(delta<0&&variation.index===0){
        const locs=replay.locations(),i=locs.findIndex(p=>atSame(p,activeNode())),at=locs[i-1];
        if(at)openReplay(at.round,at.step,automatic,true);
      }else{selectVariation(variation.index+delta,focusHistory,automatic);return;}
    }else{
      const here=visiblePosition();
      if(delta>0&&preferredLine&&atSame(here,preferredLine.origin)){
        const line=preferredLine;activateLine(line,line.nodes,1,focusHistory,automatic);return;
      }
      const locs=replay.locations(),i=locs.findIndex(p=>atSame(p,here)),at=locs[i+delta];
      if(at)openReplay(at.round,at.step,automatic,true);
      else if(replayAt)renderReplay();
    }
    if(focusHistory)markReplay(true)?.focus({preventScroll:true});
  }
  function historyRows(){
    const rows=[];
    function walk(node,hidden=false){
      hidden=hidden||node.hidden;
      if(node.dataset?.step!==undefined||node.dataset?.variationId!==undefined)rows.push({node,hidden});
      for(const child of Array.from(node.children??[]))walk(child,hidden);
    }
    walk($("history"));return rows;
  }
  function stepHistoryRows(delta,focusHistory=false){
    // Retain the visible incoming row as the reference for row-wise
    // navigation, even when cancelling its animation.
    const rows=historyRows(),i=rows.findIndex(r=>r.node.getAttribute("aria-current")==="step");
    stopReplayPlayback(false);
    for(let j=i+delta;j>=0&&j<rows.length;j+=delta){
      const {node:b,hidden}=rows[j];if(hidden)continue;
      if(b.dataset.variationId!==undefined){
        const node=variationTrees.get(Number(b.dataset.variationTree))?.nodes.get(Number(b.dataset.variationId));
        if(node)selectTreeNode(node,focusHistory);
      }else{
        openReplay(Number(b.dataset.round),Number(b.dataset.step));
        if(focusHistory)markReplay(true)?.focus({preventScroll:true});
      }
      return;
    }
    // At a list boundary, don't leave a cancelled flight's highlight.
    if(replayAt&&!branchJob?.motion)renderReplay();
  }
  // Historical playback has its own clock. Never schedule a controller
  // decision or modify the live spectator's paused/step state from it.
  function replayCanStep(){
    return !!replayAt&&!privacyLocked()&&(inVariation()?variation.index<variation.nodes.length-1:!atSame(replayAt,latestPosition()));
  }
  function stopReplayPlayback(refresh=true){
    if(replayTimer!==null){clearTimeout(replayTimer);replayTimer=null;}
    const changed=replayPlaying;replayPlaying=false;
    if(replayMotion){
      clearReplayMotion();
      if(refresh&&replayAt&&!privacyLocked())stepReplay(1,false,true);
    }
    if(changed&&refresh){if(replayAt&&!privacyLocked()&&!replayMotion)renderReplay();else renderPlayback();}
  }
  function scheduleReplayPlayback(){
    if(!replayPlaying)return;
    if(!replayCanStep()||document.hidden||document.querySelector("dialog[open]")){stopReplayPlayback();return;}
    replayTimer=setTimeout(()=>{
      replayTimer=null;
      if(!replayPlaying||!replayCanStep()||document.hidden||document.querySelector("dialog[open]")){stopReplayPlayback();return;}
      advanceReplay();
    },shouldAnimate()?80:replayInterval);
  }
  function toggleReplayPlayback(){
    if(replayPlaying){stopReplayPlayback();return;}
    if(!replayCanStep()||document.querySelector("dialog[open]")||document.hidden)return;
    clearBranchInput();replayPlaying=true;
    // Like live Spectator mode, Play on a round result opens the next
    // recorded round immediately and then resumes its autoplay.
    if(replayFrame().human.phase==="roundEnd")advanceReplay();
    else{renderReplay();scheduleReplayPlayback();}
  }
  function clearReplayMotion(){
    const m=replayMotion;if(!m)return;
    replayMotion=null;cancelMotion(m);
  }
  function finishReplayMotion(){
    clearReplayMotion();
    if(!replayAt||privacyLocked()){stopReplayPlayback();return;}
    stepReplay(1,false,true);
    if(replayPlaying)scheduleReplayPlayback();
  }
  function advanceReplay(){
    if(!replayCanStep()||replayMotion)return;
    if(shouldAnimate()){
      const locs=replay.locations(),index=locs.findIndex(p=>atSame(p,replayAt));
      const enteringBranch=!inVariation()&&preferredLine&&atSame(visiblePosition(),preferredLine.origin);
      const next=inVariation()?replayFrame(replayAt,variation.index+1):!enteringBranch&&locs[index+1]&&locs[index+1].round===replayAt.round?replayFrame(locs[index+1],null):null;
      if(next&&next.human.round===replayFrame().human.round){
        try{
          const before=replayFrame();
          replayMotion=createMotion(
            (frame,stage)=>renderReplay({frame,...stage}),
            m=>replayMotion===m,
            finishReplayMotion,
            ()=>{if(privacyLocked()||document.hidden){stopReplayPlayback();return false;}return true;}
          );
          const node=inVariation()?variation.nodes[variation.index+1]:null;
          replayMotion.historyTarget={at:node??locs[index+1],node};
          if(node)expandAncestors(node);
          renderPlayback();
          renderReplayStatus(next,true);
          renderHistory(ownView());markReplay(true);updatePositionAnalysis();
          if(animateTransition(before,next,replayMotion))return;
          clearReplayMotion();
        }catch{clearReplayMotion();}
      }
    }
    finishReplayMotion();
  }
  function updateHandover(){
    const p=actor();
    handover=localTwo()&&p!==null&&forcedFor(p)===null&&(!viewerConfirmed||viewer!==p);
  }
  function syncHandover(){
    const d=$("handover-dialog");
    if(handover){
      const p=actor(),next=seatName(p),other=seatName(1-p),choosing=state.phase==="choose";
      const task=choosing?(state.pending.action===3?"choose a card":"choose a pair"):"play an action";
      $("handover-title").textContent=next+" — "+task;
      // Responses retain the offer’s turn number; the next action advances it.
      $("handover-position").textContent="Round "+state.round+" · Move "+(Review.turnInfo(state.events).turn+(choosing?0:1))+(choosing?" · Response":"");
      show("handover-detail",choosing);
      $("handover-detail").textContent=choosing?other+" played "+E.actions[state.pending.action].name+". Choose "+(state.pending.action===3?"one of the three offered cards.":"one of the two offered pairs."):"";
      $("handover-instructions").textContent=other+": pass the device to "+next+".";
      $("handover-continue").textContent="I'm "+next+" — reveal my hand";
      if(!d.open&&!document.querySelector("dialog[open]"))d.showModal();
    }else if(d.open)d.close();
  }
  function showSvg(id,yes){
    const n=$(id),hidden=n.getAttribute("hidden")!==null;
    if(yes&&hidden)n.removeAttribute("hidden");else if(!yes&&!hidden)n.setAttribute("hidden","");
  }
  function gameMode(){
    if(replayAt&&!privacyLocked())return inVariation()?"Variation":"Replay";
    return watching?"Spectating":roomLeft()?"Replay":online?online.mode==="live"?"Online":"Turn-link":localTwo()?"Local 2-player":spectator()?"Spectating":"VS bot";
  }
  function renderPlayback(){
    const mode=gameMode(),reviewing=!!replayAt&&!privacyLocked();
    positionPanel.setJudgeLocked(!!branchJob);
    setText($("game-mode"),mode);
    setTitle($("game-mode"),reviewing?reviewTooltip(replayFrame()):mode==="Replay"?"Room closed; read-only game.":"");
    setTitle(document,"Hanamikoji · "+mode);
    show("turn-link-send",canSendTurnLink());
    show("neural-retry",!reviewing&&!!currentNeuralError());
    show("spectator-controls",spectator()&&!watching||reviewing);
    setAttr($("animation-toggle"),"aria-pressed",animations);
    const motion=animations?"on":"off";
    for(const id of ["actions","status"]){
      const node=$(id);if(node.dataset.tutorialMotion!==motion)node.dataset.tutorialMotion=motion;
    }
    setTitle($("animation-toggle"),(animations?"Disable animations":"Enable animations")+" (A)");
    showSvg("animation-slash",!animations);
    if(reviewing){
      const canStep=replayCanStep(),nextRound=canStep&&replayFrame().human.phase==="roundEnd",
        toggle=$("playback-toggle"),step=$("playback-step"),label=replayPlaying?"Pause replay":nextRound?"Play next round":"Play replay";
      toggle.disabled=!!branchJob||(!canStep||!!replayMotion)&&!replayPlaying;step.disabled=!!branchJob||!canStep||replayPlaying||!!replayMotion;
      setTitle(toggle,replayPlaying?"Pause autoplay (Space)":"Autoplay (Space)");setAttr(toggle,"aria-label",label);setAttr(toggle,"aria-keyshortcuts","Space");
      setText($("playback-label"),replayPlaying?"Pause":"Play");
      showSvg("playback-play",!replayPlaying);showSvg("playback-pause",replayPlaying);
      const stepLabel=nextRound?"Step to next round":"Step one position";
      setTitle(step,"Step forward one position");setAttr(step,"aria-label",stepLabel);
      return;
    }
    const nextRound=state.phase==="roundEnd"&&!animating,nextGame=state.phase==="gameOver"&&!animating;
    const toggle=$("playback-toggle"),toggleDisabled=neuralBlocked()||actor()===null&&(animating?paused:!(nextRound||nextGame));
    if(toggle.disabled!==toggleDisabled)toggle.disabled=toggleDisabled;
    const playbackLabel=nextGame?"Play again":nextRound?"Play next round":paused?"Play":"Pause";
    setTitle(toggle,nextGame?playbackLabel:paused?"Autoplay (Space)":"Pause autoplay (Space)");
    if(nextGame)toggle.removeAttribute("aria-keyshortcuts");else setAttr(toggle,"aria-keyshortcuts","Space");
    setText($("playback-label"),paused?"Play":"Pause");
    setAttr(toggle,"aria-label",playbackLabel);
    showSvg("playback-play",paused);showSvg("playback-pause",!paused);
    const step=$("playback-step"),stepDisabled=neuralBlocked()||!paused||stepPending||animating||actor()===null&&!nextRound;
    if(step.disabled!==stepDisabled)step.disabled=stepDisabled;
    setTitle(step,"Step forward one position");
    setAttr(step,"aria-label",nextRound?"Deal next round":"Step one decision");
  }
  function savePosition(){
    const changed=replay.record(state);
    if(changed)decisionSeed=Save.randomSeed();
    lastSaved=persist();
  }
  function render(){
    updateHandover();savePosition();
    if(privacyLocked()&&replayMotion)stopReplayPlayback(false);
    if(animating||replayMotion||branchJob?.motion){renderPlayback();return;}
    if(replayAt&&!privacyLocked()){renderReplay();syncHandover();}
    else renderPosition(state);
    persistReview();
  }
  // Render a presentation snapshot, never mutate the authoritative state.
  // During a flight the next observation is not yet painted or described.
  function liveFrame(position=state){
    return {human:E.view(position,viewer),bot:spectator()?E.view(position,1-viewer):null};
  }
  function renderPiles(v,other,stage,locked=false){
    // One visibility and placeholder policy for both presentation paths.
    const os=v.revealedSecrets?v.revealedSecrets[1]:other?.secret,
      od=v.revealedDiscards?v.revealedDiscards[1]:other?.discard;
    for(const [id,cards,count,secret,own] of [
      ["secret",locked?null:v.secret,v.secretSizes[0],true,true],
      ["discards",locked?null:v.discard,v.discardSizes[0],false,true],
      ["bot-secret",os,v.secretSizes[1],true,false],
      ["bot-discards",od,v.discardSizes[1],false,false]
    ]){
      if(stage?.pileArrival?.id===id){renderSlots(id,stage.pileArrival.count);continue;}
      if(secret&&stage?.maskSecrets){renderSlots(id,count);continue;}
      if(cards)replaceWithCards(id,cards);
      else replaceWithBacks(id,count,own?(secret?"Hidden secret":"Hidden discards"):secret?"Opponent's unrevealed secret":"Opponent's face-down discard");
    }
  }
  function renderPosition(position,stage=null){
    const locked=privacyLocked(),frame=stage?.frame??liveFrame(position),
      raw=orient(frame.human,viewer),v=locked?{...raw,hand:[],secret:[],discard:[]}:raw;
    let status;
    if(v.phase==="gameOver")status=subject(v.winner)+(isSelfLabel(v.winner)?" won the game":" wins");
    else if(v.phase==="roundEnd")status="Round complete";
    else if(handover)status="Pass to "+seatName(actor());
    else if(spectator())status=subject(v.phase==="choose"?1-v.pending.actor:v.turn)+(v.phase==="choose"?" to choose":" to play")+(paused&&!watching?" · Paused":"");
    else if(localTwo()){
      const p=actor(),forced=forcedFor(p);
      status=forced!==null?seatName(p)+" · automatic "+(typeof forced==="number"?"response":E.actions[forced.action].name):name(0)+(v.phase==="choose"?" to choose":" to play");
    }
    else if(v.phase==="choose")status=v.pending.actor===1?(forcedFinal(v)!==null?"Choosing automatically…":v.pending.action===3?"Choose one card":"Choose one pair"):otherSubject()+" is choosing…";
    else status=v.turn===0?(forcedFinal(v)!==null&&canPlay()?"Playing automatically…":isSelfLabel(0)?"Your turn":possessive(subject(0))+" turn"):online?opponentTurn():otherSubject()+" is thinking…";
    if(liveRoom()&&!networkReady&&(v.phase!=="gameOver"||rematchPending!==null||networkPhase==="left"||networkPhase==="paused"||opponentLeft())){
      status=connectionText();
      if(waitingHost()&&cleanCode(roomCode)!==null)status="Room "+roomCode+" · "+status;
    }
    if(online&&online.mode==="links"&&Online.nextActor(position)===1)status=opponentTurn();
    if(roomLeft()){const code=cleanCode(leftRoomCode)??savedRoomCode(online.room);status=opponentLeft()?otherSubject()+" left · Room"+(code!==null?" "+code:"")+" closed":"Left room"+(code!==null?" "+code:"");}
    if(stage)status=stage.caption;
    else if(neuralStatus())status=neuralStatus();
    if(watching&&(!watching.ready||["left","error"].includes(watching.phase)))status=watching.status||"Connecting…";
    show("replay-live",false);$("replay-live").textContent="Latest →";$("replay-live").title="Return to latest position (End)";
    const statusSuffix=!lastSaved?" · Not saved":restoreIssue?" · Previous save unavailable":"";
    $("status").title=currentNeuralError()||(!lastSaved?"Browser storage unavailable; a reload may lose this match.":restoreIssue?"The previous match could not be restored.":v.phase==="roundEnd"?"Victory markers carry over to the next round.":"");
    restoreIssue=false;
    setPhase($("play-area"),v.phase);
    if(!stage)renderOnline();
    renderPlayback();
    renderBoard(v,position,stage?.draw,frame);renderAction(v,stage?.draw,!!watching);renderChoice(v,stage?.offerStage,stage?.caption,!!watching);renderResult(v);
    if(!stage&&!neuralStatus()&&!locked&&!spectator()&&$("hint").textContent&&(status==="Your turn"||status===possessive(subject(0))+" turn"||localTwo())){
      setText($("status"),(localTwo()?name(0)+" · ":"")+$("hint").textContent+(!lastSaved?" · Not saved":""));
    }else setText($("status"),status+statusSuffix);
    if(locked){resetHistory();$("export-text").value="";}
    renderPiles(v,frame.bot,stage,locked);
    if(!stage){
      renderHistory(v);
      if(!locked){const at=latestPosition();if(at)updateAnalysis(at,replay.get(at.round,at.step,viewer,spectator()));}
      syncHandover();
    }
    fitPortraits();
  }
  function canPlay(){return !newGameRequest&&!neuralBlocked()&&!watching&&!joining&&!handover&&!animating&&!roomLeft()&&(!online||online.mode==="links"||networkReady);}
  function schedule(){
    if(timer!==null){clearTimeout(timer);timer=null;}
    if(newGameRequest||checkingNeural()||currentNeuralError())return;
    if(needsNeural()&&!neuralBackend){checkCurrentNeural();return;}
    if(!canPlay()||workerJob)return;
    const p=actor();if(p===null)return;
    const acting=state.phase==="act",target=state,step=state.events.length,run=epoch,seed=decisionSeed;
    const valid=()=>state===target&&state.events.length===step&&run===epoch&&canPlay()&&actor()===p&&(!localTwo()||!document.querySelector("dialog[open]"));
    const forced=forcedFor(p),local=players[p]==="local";
    if(local){
      if(localTwo()?document.querySelector("dialog[open]"):p!==viewer)return;
      if(forced===null)return;
    }else if(!isBot(p)||online||spectator()&&paused&&!stepPending)return;
    if(forced!==null){
      timer=setTimeout(()=>{timer=null;if(valid()){
        stepPending=false;
        if(typeof forced==="number")commitChoice(p,forced);else commitMove(p,forced.action,forced.cards);
      }},animations?200:0);
      return;
    }
    const bot=bots[players[p]];
    timer=setTimeout(async()=>{
      timer=null;if(!valid())return;
      const v=E.view(state,p);let result;
      try{
        result=await decision(v,bot,acting,target,seed);
        if(players[p]==="0.6"&&result!==null){
          const m=result.move,legal=acting?Number.isInteger(m?.action)&&m.action>=1&&m.action<=4&&!v.used[p].includes(m.action)&&Array.isArray(m.cards)&&m.cards.length===m.action&&new Set(m.cards).size===m.cards.length&&m.cards.every(id=>v.hand.includes(id)):Number.isInteger(m)&&m>=0&&m<v.pending.groups.length;
          if(!legal)throw Error("v0.6 returned an invalid decision");
        }
      }catch(error){if(state===target&&run===epoch&&state.events.length===step){if(players[p]==="0.6")failNeural(error);else throw error;}return;}
      if(!valid()||result===null||result.move===null||online||joining)return;
      const {move:m,actualController}=result;
      stepPending=false;
      if(acting)commitMove(p,m.action,m.cards,actualController);else commitChoice(p,m,actualController);
    },animations?(spectator()?80:150):0);
  }
  function renderSpectatorPlayback(){
    if(neuralStatus()){render();return;}
    renderPlayback();
    if(!animating&&!replayAt&&actor()!==null){
      const status=subject(actor()^viewer)+(state.phase==="choose"?" to choose":" to play")+(paused?" · Paused":"");
      setText($("status"),status+(!lastSaved?" · Not saved":""));
      setTitle($("status"),lastSaved?"":"Browser storage unavailable; a reload may lose this match.");
    }
  }
  function pauseSpectator(){
    if(branchJob){clearBranchInput();render();}
    // Opening a dialog pauses historical playback. Only spectators pause
    // live automatic play; normal opponents can still move during a dialog.
    stopReplayPlayback();clearFireworks();
    if(watching){if(animating){finishAnimation();render();}return;}
    if(spectator()){
      if(paused&&!stepPending&&!animating&&timer===null&&!workerJob)return;
      const wasAnimating=animating;
      paused=true;stepPending=false;pauseActions();
      if(wasAnimating)render();else renderSpectatorPlayback();
    }else if(animating){finishAnimation();render();schedule();}
  }
  function finishAnimation(){
    if(liveMotion){cancelMotion(liveMotion);liveMotion=null;}
    animating=false;
    if(spectator()&&actor()===null){paused=true;stepPending=false;}
  }
  function clearFireworks(){
    if(fireworksFrame!==null){window.cancelAnimationFrame(fireworksFrame);fireworksFrame=null;}
    fireworks?.remove();fireworks=null;
  }
  function celebrateWin(){
    // Celebrate fresh results only. Both online peers use their own seat 0,
    // so the same check works for the host and guest regardless of who moved.
    if(replayAt||state.phase!=="gameOver"||!(spectator()||players[0]==="local"&&(online||isBot(1))&&state.winner===0))return;
    startFireworks();
  }
  function startFireworks(particleWidth=6){
    if(!Number.isFinite(particleWidth)||particleWidth<=0||particleWidth>12)throw new RangeError("Particle width must be greater than 0 and at most 12 CSS pixels.");
    if(!shouldAnimate())return false;
    clearFireworks();
    // One transparent canvas and batched strokes, rather than hundreds of
    // independently composited glowing DOM elements. All animation uses
    // elapsed time, so dropped frames do not lengthen the fade.
    if(typeof window.requestAnimationFrame!=="function"||typeof window.cancelAnimationFrame!=="function")return false;
    const canvas=el("canvas","victory-fireworks");canvas.setAttribute("aria-hidden","true");
    const ctx=canvas.getContext?.("2d",{alpha:true});if(!ctx)return false;
    // Celebration-only PRNG: choose new centers and colors once per cycle,
    // independently of deal/decision randomness. Keep the three bursts apart
    // and their centers far enough from screen edges for the full radius.
    const random=Save.rng(Save.randomSeed());
    const colors=["#f6d27d","#f39bc2","#9adfe0","#b6a6fa","#ffae77","#b8e78b","#8ec4ff","#ff9d94","#d5edaf"];
    const between=(lo,hi)=>lo+(hi-lo)*random();
    let bursts=[],cycle=-1;
    function nextBursts(){
      const previous=new Set(bursts.map(b=>b[2]));
      const available=colors.filter(c=>!previous.has(c));
      const flipped=random()<.5;
      const band=upper=>upper?[.24,.39]:[.61,.76];
      const side=band(!flipped),middle=band(flipped);
      const centers=[[between(.19,.34),between(...side)],[between(.66,.81),between(...side)],[between(.38,.62),between(...middle)]];
      // Vary the launch order too, without repeating a color within a cycle.
      for(let i=centers.length-1;i>0;i--){
        const j=Math.floor(random()*(i+1));[centers[i],centers[j]]=[centers[j],centers[i]];
      }
      return centers.map(([x,y],i)=>[x,y,available.splice(Math.floor(random()*available.length),1)[0],i*170]);
    }
    const rings=[[56,.78,.22],[40,.57,.20],[28,.36,.21],[16,.16,.20]],rays=[];
    // Share deterministic geometry between the three bursts; no game RNG.
    for(let ring=0;ring<rings.length;ring++){
      const [count,radius,spread]=rings[ring];
      for(let i=0;i<count;i++){
        const angle=(360*i/count+ring*7.5)*Math.PI/180;
        const variation=((i*7+ring*3)%11)/10;
        const x=Math.cos(angle),y=Math.sin(angle),reach=radius+variation*spread;
        rays.push({x,y,dx:x*reach,dy:y*reach});
      }
    }
    let width=0,height=0,deviceScale=0,radius=0,length=0,start=null,nextPaint=0;
    const frameInterval=1000/30;
    const glowWidth=particleWidth*(5/1.8),reducedMotion=window.matchMedia?.("(prefers-reduced-motion: reduce)");
    // The overlay is disposable between frames. A single whole-surface
    // clear lets the browser use its full-clear fast path; skip clears when
    // already blank (including immediately after a backing-store resize).
    let painted=false;
    const smooth=t=>t*t*(3-2*t);
    function frame(now){
      if(fireworks!==canvas)return;
      fireworksFrame=null;
      if(!animations||document.hidden||reducedMotion?.matches){clearFireworks();return;}
      if(start===null){start=now;nextPaint=now;}
      // Paint at most 30 frames per second on average, regardless of display
      // refresh rate. Keep the clock aligned to 30 Hz rather than drifting
      // whenever a callback is late; never draw catch-up frames. A small
      // tolerance avoids missing a slot due to fractional timestamps.
      if(now+.5<nextPaint){fireworksFrame=window.requestAnimationFrame(frame);return;}
      nextPaint+=(1+Math.floor((now+.5-nextPaint)/frameInterval))*frameInterval;
      // Reuse the same canvas and particle geometry. Only the three burst
      // descriptors change at cycle boundaries, not on every frame.
      const time=now-start,nextCycle=Math.floor(time/2050),elapsed=time%2050;
      if(cycle!==nextCycle){bursts=nextBursts();cycle=nextCycle;}
      // Cap backing-store pixels as well as device-pixel ratio; a 4K or
      // high-DPI display need not rasterize a full-resolution overlay.
      const w=Math.max(1,window.innerWidth||1),h=Math.max(1,window.innerHeight||1),dpr=window.devicePixelRatio||1;
      if(width!==w||height!==h||deviceScale!==dpr){
        width=w;height=h;deviceScale=dpr;
        const scale=Math.min(dpr,1.5,Math.sqrt(1000000/(w*h)));
        canvas.width=Math.max(1,Math.floor(w*scale));canvas.height=Math.max(1,Math.floor(h*scale));
        const sx=canvas.width/w,sy=canvas.height/h;
        ctx.setTransform(sx,0,0,sy,0,0);
        ctx.lineCap="round";
        radius=Math.min(w*.15,h*.22);length=Math.max(3,Math.min(7,w*.0055));
        painted=false;
      }
      if(painted)ctx.clearRect(0,0,width,height);
      painted=false;
      // Nothing is painted between cycles once the preceding burst is
      // cleared. Keep the frame clock running without a second timer.
      for(const [x,y,color,delay] of bursts){
        const t=(elapsed-delay)/1550;if(t<=0||t>=1)continue;
        const progress=1-Math.pow(1-t,1.65);
        const alpha=.9*(t<.14?smooth(t/.14):t>.70?smooth((1-t)/.30):1);
        const trail=length*(.35+Math.sin(Math.PI*t)),distance=radius*progress,cx=x*width,cy=y*height;
        painted=true;
        ctx.beginPath();
        for(const ray of rays){
          const px=cx+ray.dx*distance,py=cy+ray.dy*distance;
          ctx.moveTo(px,py);ctx.lineTo(px+ray.x*trail,py+ray.y*trail);
        }
        // Two strokes per burst give a soft halo without per-particle
        // shadowBlur or hundreds of opacity/compositing layers.
        ctx.strokeStyle=color;ctx.globalAlpha=alpha*.19;ctx.lineWidth=glowWidth;ctx.stroke();
        ctx.globalAlpha=alpha;ctx.lineWidth=particleWidth;ctx.stroke();
      }
      if(painted)ctx.globalAlpha=1;
      fireworksFrame=window.requestAnimationFrame(frame);
    }
    document.body.append(canvas);fireworks=canvas;
    fireworksFrame=window.requestAnimationFrame(frame);
    return true;
  }
  // Console-only cosmetic preview: no match, score, save or bot changes.
  window.HanamikojiFireworks=Object.freeze({preview:startFireworks,stop:clearFireworks});
  function settleAnimation(){finishAnimation();render();celebrateWin();schedule();}
  function shouldAnimate(){return animations&&!document.hidden&&!document.querySelector("dialog[open]")&&typeof document.body?.append==="function"&&!(typeof window.matchMedia==="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)&&typeof Element!=="undefined"&&typeof Element.prototype.animate==="function";}
  function rect(n){if(!n?.getBoundingClientRect)return null;const r=n.getBoundingClientRect();return r.width&&r.height?r:null;}
  function handBox(p){return $(p===viewer?"hand":"spectator-hand");}
  function handOrigin(p,id,index=0){
    const box=handBox(p),backs=box.querySelectorAll?.(".back")??[];
    return rect(box.querySelector?.('[data-card-id="'+id+'"]'))||rect(backs[index])||rect(backs[0])||rect(box)||rect($("deck"));
  }
  function fly(id,from,to,back,duration,delay,fillSlot,motionList){
    if(!from||!to)return;
    const n=back?el("span","card back"):card(id);
    n.classList.add("flight-card");n.setAttribute("aria-hidden","true");
    const width=Math.max(22,Math.min(72,from.width,from.height*101/138)),height=width*138/101;
    const x=from.left+(from.width-width)/2,y=from.top+(from.height-height)/2;
    n.style.left=x+"px";n.style.top=y+"px";n.style.width=width+"px";n.style.height=height+"px";
    document.body.append(n);motionList.push(n);
    const dx=to.left+to.width/2-x-width/2,dy=to.top+to.height/2-y-height/2;
    const fit=Math.min(to.width/width,to.height/height),scale=fillSlot?fit:Math.min(1.25,Math.max(.3,fit));
    n.animate([{transform:"translate(0,0)",opacity:1},{transform:"translate(0,0)",opacity:1,offset:.16},{transform:"translate("+dx+"px,"+dy+"px) scale("+scale+")",opacity:1}],{duration,delay,fill:"both",easing:"ease-in-out"});
  }
  function tableTarget(p,id){
    const col=$("board").children[E.suitOf(id)],row=col?.children[p===viewer?2:0],r=rect(row)||rect(col);
    if(!r)return null;
    const width=Math.min(r.width,r.height,24);
    return {left:r.left+(r.width-width)/2,top:r.top,width,height:r.height};
  }
  function awardMarkerMotion(i,owner,previous){
    const tile=$("board").children[i]?.children[1],m=tile?.children[0],r=rect(m),t=rect(tile);
    if(!r||!t||!m?.animate)return null;
    const center=owner===null?t.top+t.height/2:owner===viewer?t.top+t.height-r.height/2-1:t.top+r.height/2+1;
    const frames=owner===previous?[{opacity:1},{opacity:.55},{opacity:1}]:[{translate:"0px 0px"},{translate:"0px "+(center-r.top-r.height/2)+"px"}];
    return m.animate(frames,{duration:500,fill:"forwards",easing:"ease-in-out"});
  }
  const snapshot=s=>JSON.parse(JSON.stringify(s));
  // Shared motion lifecycle; each caller supplies a render target and
  // completion callback, rather than a separate choreography.
  function createMotion(render,active,finish,guard=()=>true){
    const m={timer:null,flights:[],markers:[],render,finish};
    m.later=(delay,fn)=>{
      m.timer=setTimeout(()=>{
        m.timer=null;
        if(!active(m))return;
        try{if(guard())fn();}catch{finish();}
      },delay);
    };
    return m;
  }
  function clearMotionFlights(m){for(const n of m.flights)n.remove();m.flights=[];}
  function cancelMotion(m){
    if(m.timer!==null){clearTimeout(m.timer);m.timer=null;}
    clearMotionFlights(m);
    for(const motion of m.markers)motion.cancel?.();
    m.markers=[];
  }
  function liveAnimationSource(){
    if(!shouldAnimate()||localTwo()&&!viewerConfirmed||replayAt)return null;
    return liveFrame();
  }
  // One transition sequence for live play and replay, using only the
  // before/after views the board is authorized to display.
  function animateTransition(before,after,m){
    const old=before.human,end=after.human,events=end.events.slice(old.events.length),event=events[0];
    if(!event)return false;
    const clear=()=>clearMotionFlights(m),later=m.later;
    const p=event.player,kind=event.action,hidden=event.kind==="hidden",choice=event.kind==="choice";
    // One caption for the move, rather than a succession of captions
    // for its draw, allocation, reveal and award stages.
    const caption=event.kind==="score"?"Scoring":choice?subject(p^viewer)+" chose":subject(p^viewer)+" · "+E.actions[kind].name;
    const showStage=(frame,extra={})=>m.render(frame,{caption,...extra});
    const views=f=>[f.human,f.bot].filter(Boolean);
    const forSeat=(f,p)=>p===viewer?f.human:f.bot;
    const base=snapshot(after),scored=events.some(e=>e.kind==="score");
    let draw=null;
    if(end.deckSize<old.deckSize){
      const p=end.turn,v=forSeat(after,p),prior=forSeat(before,p),id=v&&prior?v.hand.find(c=>!prior.hand.includes(c)):null;
      if(v&&id===undefined)throw Error("Missing animation draw");
      draw={player:p,id:id??null};
      for(const x of views(base)){x.deckSize++;x.handSizes[p]--;if(x.player===p&&id!=null)x.hand=x.hand.filter(c=>c!==id);}
    }
    // Recorded scoring is its own timeline position; live play and a
    // variation may combine the last decision and scoring.
    if(scored)for(const x of views(base)){
      x.phase="act";x.winner=null;x.owners=old.owners.slice();x.scores=E.score(x.owners);
      x.table=x.table.map((cards,p)=>cards.filter(id=>!x.revealedSecrets[p].includes(id)));
      x.events=x.events.filter(e=>e.kind!=="score");
      x.revealedSecrets=x.revealedDiscards=x.revealedDeal=x.revealedUnused=null;
    }
    const hold=()=>{clear();showStage(after);later(240,m.finish);};
    function reveal(){
      showStage(base);
      const origins=[rect($("secret")),rect($("bot-secret"))];
      showStage(base,{maskSecrets:true});
      for(let q=0;q<2;q++)for(const id of end.revealedSecrets[q])fly(id,origins[q===viewer?0:1],tableTarget(q,id),false,460,0,false,m.flights);
      later(460,()=>{
        clear();const awarded=snapshot(base);
        for(const x of views(awarded))x.table=end.table.map(cards=>cards.slice());
        showStage(awarded,{maskSecrets:true});
        function award(i){
          if(i===end.owners.length){hold();return;}
          const owner=end.owners[i],motion=awardMarkerMotion(i,owner,awarded.human.owners[i]);
          if(motion)m.markers.push(motion);
          later(500,()=>{
            if(motion){motion.cancel?.();m.markers.pop();}
            for(const x of views(awarded)){x.owners[i]=owner;x.scores=E.score(x.owners);}
            showStage(awarded,{maskSecrets:true});award(i+1);
          });
        }
        award(0);
      });
    }
    if(event.kind==="score"){reveal();return true;}
    function landed(){
      clear();
      if(scored){reveal();return;}
      if(draw){
        showStage(base,{draw});
        later(140,()=>{
          const box=handBox(draw.player),slot=box.querySelector?.(".arrival-slot");
          fly(draw.id,rect($("deck")),rect(slot)||rect(box),true,430,0,!!slot,m.flights);later(430,hold);
        });
      }else hold();
    }
    const known=!!forSeat(before,p);
    let ids;
    if(choice)ids=old.pending.groups.flat();
    else if(hidden)ids=known?forSeat(base,p)[kind===1?"secret":"discard"].slice():Array(kind).fill(null);
    else ids=event.groups.flat();
    const origins=ids.map((id,i)=>choice?rect($("choice-panel").querySelector?.('[data-card-id="'+id+'"]'))||rect($("choice-panel")):handOrigin(p,id,i));
    if(choice){
      showStage(before,{offerStage:"departing"});
      ids.forEach((id,i)=>fly(id,origins[i],tableTarget(event.taken.includes(id)?p:1-p,id),false,680,i*25,false,m.flights));
    }else if(hidden){
      const pile=p===viewer?(kind===1?"secret":"discards"):(kind===1?"bot-secret":"bot-discards");
      showStage(base,{pileArrival:{id:pile,count:ids.length}});
      const slots=$(pile).querySelectorAll(".arrival-slot");
      ids.forEach((id,i)=>{
        const source=origins[i],to=rect(slots[i]),origin=source&&to?{left:source.left,width:source.width,height:source.height,top:to.top+(to.height-source.height)/2}:source;
        fly(id,origin,to,!known,680,i*25,true,m.flights);
      });
    }else{
      showStage(base,{offerStage:"arriving"});
      const slots=$("choice-panel").querySelectorAll(".arrival-slot");
      ids.forEach((id,i)=>fly(id,origins[i],rect(slots[i])||rect($("choice-panel")),!known,680,i*25,!!slots[i],m.flights));
    }
    later(680+Math.max(0,ids.length-1)*25,landed);
    return true;
  }
  function recordController(p,step,actual){
    if(players[p]==="0.6"&&["0.5","0.6"].includes(actual))neuralMoves.push([state.round,step,actual]);
  }
  function commitMove(p,action,cards,actual=null,manual=false){
    const info=liveAnimationSource(),step=state.events.length+1;
    E.play(state,p,action,cards);if(manual)completeTutorial();recordController(p,step,actual);afterMove(info);
  }
  function commitChoice(p,index,actual=null){
    const info=liveAnimationSource(),step=state.events.length+1;
    E.choose(state,p,index);recordController(p,step,actual);afterMove(info);
  }
  function afterMove(info=null,publish=true){
    clearSelection();updateHandover();
    animating=!!info&&!handover&&!replayAt;
    if(animating){
      savePosition();
      try{
        liveMotion=createMotion((frame,stage)=>renderPosition(state,{frame,...stage}),m=>animating&&liveMotion===m,settleAnimation);
        const after=liveFrame(),scored=after.human.events.at(-1)?.kind==="score",at={round:state.round,step:state.events.length-(scored?1:0)};
        // The final action and scoring share a live animation, unlike
        // recorded replay. Don't expose hidden suits, scores, or the
        // Reveal row until the live result settles.
        const historyFrame=scored?replay.get(at.round,at.step,viewer,spectator()):after;
        liveMotion.historyTarget={at,node:null};
        renderHistory(orient(historyFrame.human,viewer));markReplay(true);
        if(!animateTransition(info,after,liveMotion)){finishAnimation();render();}
      }catch{finishAnimation();render();}
    }else{finishAnimation();render();}
    if(online?.mode==="live"){if(publish)transport?.publish();else transport?.publishSpectators?.();}
    // A catch-up snapshot can score without a single-move animation.
    if(!animating){if(online||watching)celebrateWin();schedule();}
  }
  function stopTransport(){
    cancelCodeLookup();cancelRoomProbe();const previous=transport;transport=null;networkReady=false;networkPhase="idle";remoteRematchPending=null;previous?.stop();
  }
  function pauseActions(){epoch++;if(timer!==null){clearTimeout(timer);timer=null;}stopSearch();finishAnimation();clearFireworks();}
  function clearLink(){try{if(/^#(?:(?:room|turn|game)=|[2345]\.)/.test(location.hash))window.history.replaceState(null,"",location.href.split("#")[0]);}catch{}}
  function shareBase(){
    if(location.protocol==="file:")return "https://jchen419.github.io/hanamikoji/";
    return location.href.split("#")[0];
  }
  function setAwaitingHost(room,backup=null){
    awaitingHost=room;
    hostBackup=room===null?null:backup?{...backup,room}:hostBackup?.room===room?hostBackup:null;
    // Watching temporarily replaces the board, not the saved match.
    if(watching)return;
    try{
      if(room===null)sessionStorage.removeItem(awaitingHostKey);else sessionStorage.setItem(awaitingHostKey,room);
      if(hostBackup)sessionStorage.setItem(hostBackupKey,JSON.stringify(hostBackup));else sessionStorage.removeItem(hostBackupKey);
    }catch{}
  }
  function savedRoomCode(room){
    try{const saved=JSON.parse(sessionStorage.getItem(roomCodeKey));return saved?.room===room?cleanCode(saved.code):null;}catch{return null;}
  }
  function rememberGuestCode(code){
    if(online?.seat!==1)return;
    guestRoomCode=cleanCode(code);
    try{
      if(guestRoomCode!==null)sessionStorage.setItem(roomCodeKey,JSON.stringify({room:online.room,code:guestRoomCode}));
      else if(savedRoomCode(online.room)!==null)sessionStorage.removeItem(roomCodeKey);
    }catch{}
  }
  function cancelCodeLookup(){
    const pending=codeLookup;codeLookup=null;pending?.task.stop();
  }
  function cancelRoomProbe(){const pending=roomProbe;roomProbe=null;pending?.task.stop();}
  function syncRoomCode(){
    const room=liveRoom()&&online.seat===0&&transport&&!joining&&networkPhase!=="paused"?online.room:null;
    if(codeHost&&codeHost.room!==room){
      const old=codeHost;codeHost=null;roomCode=null;old.task.stop();
    }
    if(!room||codeHost||!globalThis.HanamikojiRoomCode)return;
    const preferred=savedRoomCode(room);
    const entry={room,task:null};
    entry.task=globalThis.HanamikojiRoomCode.host(room,preferred,code=>{
      if(codeHost!==entry)return;
      roomCode=code;
      if(code!==null)try{sessionStorage.setItem(roomCodeKey,JSON.stringify({room,code}));}catch{}
      if(waitingHost())render();else renderOnline();
      // An alias can arrive or change after the first game handshake.
      if(online?.room===room&&online.seat===0)transport?.publish();
    });
    codeHost=entry;entry.task.start();
  }
  const spectatorCount=count=>count?count+" spectator"+(count===1?"":"s"):"";
  // Only share an alias confirmed by the current live connection, never a
  // saved or lobby-cached code that may now belong to another room.
  function invitationCode(){
    if(!liveRoom()||joining||watching||!transport)return null;
    return cleanCode(online.seat===0?(networkReady||networkPhase==="waiting"?roomCode:null):networkReady?guestRoomCode:null);
  }
  function paintLobby(){
    const view=lobbyView,own=watching?.room??(liveRoom()?online.room:null);
    const rooms=(view?.rooms??[]).filter(room=>room!==own&&room!==withdrawnRoom);
    const labels=rooms.map(room=>cleanCode(view?.codes?.[room]));
    const playing=rooms.map(room=>view?.playing?.[room]===true),watchable=rooms.map(room=>view?.spectating?.[room]!==false),counts=rooms.map((room,i)=>watchable[i]?view?.spectators?.[room]??0:0);
    const roomNames=rooms.map((room,i)=>roomNameSummary(view?.names?.[room],playing[i]));
    const ownNames=own===null?"":roomNameSummary(watching?watching.playerNames:canonicalNames(),watching?true:online.seat===1||awaitingHost!==own);
    const ownCount=own===null?0:online?.seat===0?transport?.watcherCount?.()??0:view?.spectators?.[own]??0;
    const ownCode=own===null?null:(watching?(watching.ready?watching.code:null):online.seat===0?roomCode:networkReady?guestRoomCode:null)??cleanCode(view?.codes?.[own]);
    const shareCode=invitationCode();
    const ownRole=own===null?"":watching?"Spectating":online.seat===0?"Host":"Guest";
    // Only a host awaiting its first opponent may change this room setting.
    // Once paired, awaitingHost is cleared even if the opponent disconnects.
    const canToggleSpectating=ownRole==="Host"&&waitingHost()&&!networkReady&&!onlineBusy();
    const occupied=spectatorCount(ownCount);
    const ownWatchable=own===null||watching|| (online?.seat===0?allowsSpectating(own):view?.spectating?.[own]!==false);
    const ownStatus=own===null?"":[watching?(watching.ready?occupied:watching.status||"Connecting…"):joining?"Previous match":networkReady?occupied:connectionText(),ownWatchable||canToggleSpectating?"":"No spectating"].filter(Boolean).join(" · ");
    const hasRooms=own!==null||rooms.length>0,unavailable=view?.status??"Lobby unavailable. You can still import a room code.";
    const status=view?.ready?view.participants+" "+(view.participants===1?"player":"players")+" in lobby":hasRooms?(view?.status==="Connecting to lobby…"?"Connecting…":view?.status==="Lobby disconnected. Retrying…"?"Retrying…":"Lobby unavailable"):"";
    setText($("online-lobby-status"),status);setTitle($("online-lobby-status"),!view?.ready&&hasRooms?unavailable:"");
    setText($("online-rooms-empty"),hasRooms?"":view?.ready?"No rooms (use “Host game” to create one)":unavailable);show("online-rooms-empty",!hasRooms);
    renderChildren($("online-rooms"),[onlineBusy(),own,ownCode,shareCode,ownRole,ownStatus,ownWatchable,canToggleSpectating,ownNames,...rooms,...labels,...playing,...watchable,...counts,...roomNames],()=>{
      const rows=[];
      if(own!==null){
        const row=el("div","online-room own-room");
        const label=el("span","","Room"+(ownCode!==null?" "+ownCode:"")+(ownNames?" · "+ownNames:"")+(ownStatus?" · "+ownStatus:""));label.title=label.textContent;
        row.append(label,el("span","online-room-role",ownRole));
        if(!watching){
          const reconnect=el("button","secondary online-room-reconnect","↻");reconnect.type="button";
          reconnect.title="Reconnect";reconnect.setAttribute("aria-label","Reconnect");reconnect.disabled=onlineBusy();
          reconnect.addEventListener("click",()=>{if(!onlineBusy()&&online?.room===own&&online.mode==="live")startTransport(online);});
          const link=el("button","secondary online-room-link");link.type="button";
          link.title=shareCode===null?"Room code unavailable":"Copy invitation link";link.setAttribute("aria-label","Copy invitation link");link.disabled=onlineBusy()||shareCode===null;
          link.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 13.5a4 4 0 0 0 5.7 0l4-4A4 4 0 0 0 14 3.8l-2.3 2.3M14 10.5a4 4 0 0 0-5.7 0l-4 4A4 4 0 0 0 10 20.2l2.3-2.3"/></svg>';
          link.addEventListener("click",()=>{if(!onlineBusy()&&online?.room===own)copyRoomLink(own);});
          row.append(reconnect,link);
          if(canToggleSpectating){
            const eye=el("button","secondary online-room-spectating");eye.type="button";eye.disabled=onlineBusy();
            eye.title=ownWatchable?"Disable spectating":"Enable spectating";
            eye.setAttribute("aria-label","Allow spectating");eye.setAttribute("aria-pressed",String(ownWatchable));
            eye.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'+(ownWatchable?'':'<path d="M3 3l18 18" stroke="#2a3d43" stroke-width="4"/><path d="M3 3l18 18"/>')+'</svg>';
            eye.addEventListener("click",()=>{
              if(onlineBusy()||watching||!waitingHost()||networkReady||online.room!==own)return;
              const allowed=!allowsSpectating(own),focused=document.activeElement===eye;
              setSpectating(own,allowed);
              transport?.updateSpectating?.();
              syncLobby();
              if(focused)$("online-rooms").querySelector(".online-room-spectating")?.focus({preventScroll:true});
            });
            row.append(eye);
          }
        }
        if(watching&&!watching.ready&&!["left","error"].includes(watching.phase)){
          const reconnect=el("button","secondary online-room-reconnect","↻");reconnect.type="button";reconnect.title="Reconnect";reconnect.setAttribute("aria-label","Reconnect");reconnect.disabled=onlineBusy();
          reconnect.addEventListener("click",()=>{if(!onlineBusy()&&watching?.room===own)watching.task.resume?.(true);});row.append(reconnect);
        }
        const leave=el("button","secondary online-room-leave","Leave");leave.type="button";
        leave.title="Leave room";leave.setAttribute("aria-label","Leave room");leave.disabled=onlineBusy();
        leave.addEventListener("click",()=>leaveRoom(own));
        row.append(leave);rows.push(row);
      }
      for(const [i,room] of rooms.entries()){
        const action=playing[i]?(watchable[i]?"Spectate":null):"Join";
        const status=[playing[i]?spectatorCount(counts[i]):"Waiting for opponent",watchable[i]?"":"No spectating"].filter(Boolean).join(" · ");
        const row=el("div","online-room"),label=el("span","",(labels[i]===null?"Room (no code)":"Room "+labels[i])+(roomNames[i]?" · "+roomNames[i]:"")+(status?" · "+status:""));
        label.title=label.textContent;row.append(label);
        if(action){
          const button=el("button","secondary",action);button.type="button";button.disabled=onlineBusy();
          button.setAttribute("aria-label",action+" room"+(labels[i]!==null?" "+labels[i]:roomNames[i]?" · "+roomNames[i]:" (no code)"));
          button.addEventListener("click",()=>{if(!onlineBusy()){checkRoom(room,cleanCode(view?.codes?.[room]));}});
          row.append(button);
        }
        rows.push(row);
      }
      return rows;
    });
  }
  function syncLobby(){
    const hosting=!joining&&liveRoom()&&online.seat===0;
    const advertised=hosting&&(networkPhase==="connected"&&networkReady||awaitingHost===online.room&&networkPhase==="waiting")?online.room:null;
    const occupied=advertised!==null&&networkReady,count=occupied?(transport?.watcherCount?.()??0):0;
    if(lobbyEnabled&&!lobbySuspended&&globalThis.navigator?.onLine!==false&&!lobby&&globalThis.HanamikojiLobby){
      const next=globalThis.HanamikojiLobby.create(view=>{if(lobby===next){lobbyView=view;if(view.ready&&withdrawnRoom&&!view.rooms.includes(withdrawnRoom))withdrawnRoom=null;if($("online-dialog").open)paintLobby();}});
      lobby=next;lobby.advertise(advertised,roomCode,occupied,count,allowsSpectating(advertised),advertised?canonicalNames():["",""]);lobby.start();
    }
    lobby?.advertise(advertised,roomCode,occupied,count,allowsSpectating(advertised),advertised?canonicalNames():["",""]);
    paintLobby();
  }
  function renderOnline(){
    syncRoomCode();
    const busy=onlineBusy();
    $("online-connection").textContent=roomProbe?"Checking room…":watchPending?watchPending.status||"Connecting to room…":joining?networkStatus||"Connecting…":"";
    $("online-host").disabled=busy;$("online-starter").disabled=busy;
    syncLobby();
  }
  function commitPlayerName(){
    const field=$("online-player-name"),next=Online.cleanName(field.value);
    field.value=next;if(next===playerName)return;
    playerName=next;try{localStorage.setItem(playerNameKey,next);}catch{}
    if(liveRoom()||joining)transport?.publish();
    syncLobby();render();
  }
  function openOnline(){
    $("online-player-name").value=playerName;
    $("online-starter").value=String(hostStarter);
    $("online-message").textContent="";
    pauseSpectator();const d=$("online-dialog");if(!d.open)d.showModal();
    renderOnline();
  }
  async function copyRoomLink(room){
    const code=invitationCode();if(code===null||online?.room!==room)return;
    const url=shareBase()+"#room="+code;
    let copied=false;
    try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);copied=true;}}catch{}
    if(!$("online-dialog").open||online?.room!==room||invitationCode()!==code)return;
    if(copied){$("online-message").textContent="Link copied.";return;}
    $("online-dialog").close();
    showExport("Copy invitation link","Share this link to open the room. Room codes may be reused after a room disconnects or closes.","",()=>url,"INVITATION LINK");
  }
  function installMatch(r){
    setAwaitingHost(null);rematchPending=remoteRematchPending=null;resetHistory();state=r.state;archive=r.archive;replay=r.replay;players=r.players.slice();neuralMoves=r.neuralMoves??[];
    const sameGuest=online?.seat===1&&r.online?.seat===1&&online.room===r.online.room;
    online=r.online??null;if(!sameGuest)guestRoomCode=online?.seat===1?savedRoomCode(online.room):null;priorWins=Save.seriesScore(r.series);selected=r.selected;decisionSeed=r.decisionSeed;restoreIssue=false;
    viewer=0;viewerConfirmed=!localTwo();paused=true;stepPending=false;handover=false;
  }
  function ensureCompatible(r){
    const previous=watching?watchBackup:{online,state,archive},m=previous?.online;
    if(!m||!r.online||m.room!==r.online.room)return;
    if(m.seat!==r.online.seat)throw Error("This link is for the other player. Open it in their browser.");
    const order=Online.compare(Online.canonical(m,previous.state,previous.archive),Online.canonical(r.online,r.state,r.archive),m,r.online);
    if(order<0)throw Error("This link or save is older than your current game.");
  }
  function acceptImport(r,turnLink=false){
    ensureCompatible(r);leaveWatch(false);
    // A final turn link extending our current game is a new result, not an
    // archived match import. Do not celebrate old or unrelated finished games.
    const freshResult=!!(turnLink&&online&&r.online&&online.room===r.online.room&&
      online.seat===r.online.seat&&Online.generation(online)===Online.generation(r.online)&&
      state.phase!=="gameOver"&&r.state.phase==="gameOver");
    pauseActions();stopTransport();joining=null;setRoomLeft(r.online,false);markOpponentLeft(r.online,false);installMatch(r);networkStatus="";
    clearLink();render();if(liveRoom()&&state.phase!=="gameOver")startTransport(online);else schedule();
    return freshResult;
  }
  function finishImport(dialogId,freshResult=false){
    $(dialogId).close();
    if(state.phase==="gameOver"){
      if(freshResult)celebrateWin();
      else{
        const first=replay.locations()[0];
        if(first)openReplay(first.round,first.step);
      }
    }
    syncHandover();schedule();
  }
  // Live rematches require both seats' consent for this exact generation.
  // Turn links are asynchronous: the guest chooses when to import the deal.
  function beginRematch(){
    if(!online||online.seat!==0||state.phase!=="gameOver")return;
    const generation=Online.generation(online);
    if(online.mode==="live"&&(!networkReady||rematchPending!==generation||remoteRematchPending!==generation))return;
    if(generation===0xffffffff){rematchPending=remoteRematchPending=null;networkStatus="Match generation limit reached.";render();return;}
    const starter=rematchStarter(),series=Save.matchScore(online.series,state);
    pauseActions();resetHistory();archive=[];neuralMoves=[];replay=Review.create();
    state=E.newGame(Math.random,starter);online={...online,generation:generation+1,series};rematchPending=remoteRematchPending=null;
    paused=true;stepPending=false;clearSelection();clearLink();afterMove();
  }
  function sendRematchRequest(){
    if(!online||state.phase!=="gameOver"||rematchPending!==Online.generation(online))return;
    if(online.mode==="links"||online.seat===0&&networkReady&&remoteRematchPending===rematchPending)beginRematch();
    else if(networkReady)transport?.requestRematch();
  }
  function requestOnlineRematch(){
    if(!online||roomLeft()||opponentLeft()||joining||animating||state.phase!=="gameOver"||rematchPending!==null||online.mode==="links"&&online.seat!==0)return;
    clearFireworks();rematchPending=Online.generation(online);
    if(online.mode==="links"||networkReady)sendRematchRequest();
    else startTransport(online);
    render();
  }
  function startTransport(meta){
    if(!joining&&roomSeat(meta)===roomSeat(online)){setRoomLeft(meta,false);markOpponentLeft(meta,false);}
    stopTransport();pauseActions();
    networkStatus="Connecting…";networkPhase="connecting";
    let channel;
    channel=globalThis.HanamikojiPeer.create(meta,{
      roomCode:()=>online?.room===meta.room&&online.seat===0?roomCode:null,
      watchers:()=>{if(transport===channel)syncLobby();},
      pending:()=>joining?.room===meta.room,
      paired:()=>meta.seat===0&&awaitingHost!==meta.room,
      allowSpectating:()=>allowsSpectating(meta.room),
      playerName:()=>playerName,
      playerNames:()=>canonicalNames(meta),
      snapshot:()=>joining?.room===meta.room?(joining.provisional?Online.canonical(joining.provisional.online,joining.provisional.state,joining.provisional.archive):null):online&&online.room===meta.room&&online.seat===meta.seat?Online.canonical(online,state,archive):null,
      generation:()=>joining?.room===meta.room?Online.generation(joining.provisional?.online):online&&online.room===meta.room?Online.generation(online):0,
      series:()=>joining?.room===meta.room?Save.seriesScore(joining.provisional?.online?.series):online&&online.room===meta.room?Save.seriesScore(online.series):[0,0],
      rematchRequested:()=>!!(online&&online.room===meta.room&&online.seat===meta.seat&&state.phase==="gameOver"&&rematchPending===Online.generation(online)),
      receive:(rounds,generation=0,series=[0,0],code,remoteName)=>{
        if(transport!==channel)return;
        const r=Online.fromCanonical({...meta,generation,series},rounds),canonical=Online.canonical(r.online,r.state,r.archive);
        if(joining){
          if(joining.room!==meta.room)throw Error("Wrong room.");
          const previous=joining.provisional;
          if(!previous||Online.compare(Online.canonical(previous.online,previous.state,previous.archive),canonical,previous.online,r.online)>0)joining.provisional=r;
          if(code!==undefined)joining.code=code;
          if(remoteName!==undefined)joining.remoteName=remoteName;
          return;
        }
        if(!online||online.room!==meta.room||online.seat!==meta.seat)throw Error("Wrong game.");
        const order=Online.compare(Online.canonical(online,state,archive),canonical,online,r.online);
        const renamed=rememberOpponentName(meta,remoteName);
        if(renamed){syncLobby();if(order===0){render();channel.publishSpectators?.();}}
        if(order>0&&Online.generation(r.online)>Online.generation(online)){
          pauseActions();installMatch(r);if(meta.seat===1&&code!==undefined)rememberGuestCode(code);clearLink();render();channel.publishSpectators?.();schedule();return;
        }
        if(meta.seat===1&&code!==undefined&&guestRoomCode!==cleanCode(code)){rememberGuestCode(code);renderOnline();}
        if(order<0){channel.publish();return;}
        if(order>0){
          const interrupted=animating;pauseActions();if(interrupted)render();
          let info=null;
          if(r.state.round===state.round){
            const added=r.state.events.slice(state.events.length).filter(e=>e.kind!=="score");
            if(added.length===1)info=liveAnimationSource();
          }
          state=r.state;archive=r.archive;replay=r.replay;afterMove(info,false);
        }
      },
      rematch:(generation,requested)=>{
        if(transport!==channel||!online||online.mode!=="live"||state.phase!=="gameOver"||Online.generation(online)!==generation)return;
        const next=requested?generation:null;
        if(remoteRematchPending===next)return;
        remoteRematchPending=next;
        if(online.seat===0&&networkReady&&rematchPending===generation&&requested)beginRematch();
        else render();
      },
      status:(message,ready,phase)=>{
        if(transport!==channel)return;
        networkStatus=message;networkReady=ready;networkPhase=phase;
        if(joining&&(phase==="error"||phase==="left")){
          // No new match was committed during synchronization. Restore the
          // previous transport, if any, and leave the dialog usable.
          joining=null;stopTransport();networkStatus="";
          $("online-message").textContent=message;
          if(liveRoom()&&!opponentLeft()&&state.phase!=="gameOver")startTransport(online);
          else{renderOnline();render();schedule();}
          return;
        }
        if(ready&&joining){
          const r=joining.provisional,hint=joining.code,remoteName=joining.remoteName;
          if(!r)throw Error("Missing synchronized game.");
          setRoomLeft(r.online,false);markOpponentLeft(r.online,false);
          installMatch(r);joining=null;rememberGuestCode(hint??null);rememberOpponentName(r.online,remoteName);clearLink();
          $("online-message").textContent="";
          if($("online-dialog").open)$("online-dialog").close();
        }
        if(phase==="left"&&!joining){
          // The transport finishes its departure ACKs independently. Detach
          // the board immediately, release the alias and withdraw the listing.
          setRoomLeft(meta,true);markOpponentLeft(meta,true);setAwaitingHost(null);
          withdrawnRoom=meta.room;transport=null;networkReady=false;networkPhase="idle";
          rematchPending=remoteRematchPending=null;pauseActions();stopReplayPlayback(false);clearLink();
        }
        else if(ready)markOpponentLeft(meta,false);
        if(!ready&&animating){finishAnimation();}
        if(!ready)remoteRematchPending=null;
        const firstPair=ready&&meta.seat===0&&awaitingHost===meta.room;
        if(firstPair){
          setAwaitingHost(null);
          if($("online-dialog").open)$("online-dialog").close();
        }
        renderOnline();
        if(ready&&rematchPending!==null)sendRematchRequest();
        render();schedule();
      }
    });
    transport=channel;render();channel.start();
  }
  // A watched match is a separate read-only session. It cannot replace the
  // player's own autosave, acquire a player seat, or drive a controller.
  function cancelPendingWatch(){
    const pending=watchPending;watchPending=null;pending?.task.stop();
  }
  function leaveWatch(restore=true,reconnect=false){
    cancelPendingWatch();
    if(!watching)return;
    pauseActions();
    const old=watching,backup=watchBackup;watching=null;watchBackup=null;old.task.stop();
    if(restore&&backup){
      installMatch(backup);viewer=backup.viewer;viewerConfirmed=backup.viewerConfirmed;
      guestRoomCode=backup.guestRoomCode;setAwaitingHost(backup.awaitingHost,backup.hostBackup);
      networkStatus="";
      resumeSavedReview();
      if(reconnect&&liveRoom()&&!opponentLeft())startTransport(online);
    }else resetHistory();
  }
  function startWatch(room,code=null){
    if(onlineBusy()||watching?.room===room||online?.room===room)return;
    if(!globalThis.HanamikojiPeer?.watch){$("online-message").textContent="Spectating is unavailable in this version.";return;}
    const entry={room,code:cleanCode(code),status:"Connecting to room…",ready:false,task:null,rounds:null,meta:null,playerNames:["",""]};
    entry.task=globalThis.HanamikojiPeer.watch(room,{
      receive:(rounds,generation,series,code,playerNames)=>{
        if(watchPending!==entry&&watching!==entry)return;
        const meta={room,seat:0,mode:"live",generation,series},r=Online.fromCanonical(meta,rounds);
        const order=entry.meta?Online.compare(entry.rounds,rounds,entry.meta,meta):1;
        if(order<0)return;
        entry.code=cleanCode(code);
        const nextNames=playerNames===undefined?entry.playerNames:Online.cleanNames(playerNames),renamed=nextNames.some((n,i)=>n!==entry.playerNames[i]);entry.playerNames=nextNames;
        if(watchPending===entry){
          if(!watching){
            lastSaved=persist();persistReview();persistAnalysis();
            watchBackup={state,archive,replay,players:players.slice(),online,series:priorWins,selected,decisionSeed,neuralMoves,viewer,viewerConfirmed,guestRoomCode,awaitingHost,hostBackup};
          }else watching.task.stop();
          watchPending=null;pauseActions();stopTransport();watching=entry;
          entry.meta=meta;entry.rounds=rounds;
          installMatch({...r,online:null,players:["local","local"],series});
          $("online-dialog").close();render();return;
        }
        const newer=entry.meta.generation!==generation;
        entry.meta=meta;entry.rounds=rounds;
        if(order===0){renderOnline();if(renamed)render();return;}
        if(newer){
          pauseActions();installMatch({...r,online:null,players:["local","local"],series});render();return;
        }
        // Preserve a selected historical position while the live game advances.
        // If a new live move arrives during an animation, settle before the next.
        if(animating){finishAnimation();render();}
        const added=r.state.round===state.round?r.state.events.slice(state.events.length).filter(e=>e.kind!=="score"):[];
        const info=added.length===1&&!replayAt?liveAnimationSource():null;
        state=r.state;archive=r.archive;replay=r.replay;priorWins=Save.seriesScore(series);
        if(replayAt){render();return;}
        afterMove(info,false);
      },
      status:(status,ready,phase)=>{
        if(watchPending!==entry&&watching!==entry)return;
        entry.status=status;entry.ready=ready;entry.phase=phase;
        if(watchPending===entry&&(phase==="left"||phase==="error"||phase==="paused")){
          cancelPendingWatch();$("online-message").textContent=status;renderOnline();
        }else if(watchPending===entry)renderOnline();
        else{renderOnline();render();}
      }
    });
    watchPending=entry;$("online-message").textContent="Your current game is kept while you spectate.";renderOnline();entry.task.start();
  }
  function captureHostBackup(){
    const prior=watching?watchBackup:{state,archive,players,online,series:priorWins,selected,decisionSeed,neuralMoves,viewer,viewerConfirmed,guestRoomCode,awaitingHost,hostBackup};
    if(!prior)return null;
    // Hosting again while waiting should not replace the original backup.
    if(prior.awaitingHost&&prior.awaitingHost===prior.online?.room)return prior.hostBackup;
    if(!watching){lastSaved=persist();persistReview();persistAnalysis();}
    try{
      const save=prior.online?Online.encode(prior.online,prior.state,prior.archive,prior.selected,prior.decisionSeed):
        Save.encode(prior.players,prior.state,prior.archive,null,prior.selected,prior.decisionSeed,prior.neuralMoves,prior.series);
      return {save,viewer:prior.viewer,viewerConfirmed:prior.viewerConfirmed,guestRoomCode:prior.guestRoomCode};
    }catch{return null;}
  }
  function canCancelHost(){
    return !onlineBusy()&&!watching&&liveRoom()&&online.seat===0&&awaitingHost===online.room&&!networkReady;
  }
  function cancelHost(){
    if(!canCancelHost())return;
    const room=online.room,backup=hostBackup;
    let restoredMatch=null;
    if(backup)try{restoredMatch=IO.restore(backup.save);}catch{}
    if(!restoredMatch){
      // Old waiting-room saves or unavailable storage may lack a backup.
      restoredMatch=Save.restore(Save.encode(defaultConfig.players,E.newGame(Math.random,defaultConfig.starter),[],null,[],Save.randomSeed()));
    }
    pauseActions();stopTransport();syncRoomCode();
    withdrawnRoom=room;lobby?.advertise(null);
    installMatch(restoredMatch);
    if(backup&&restoredMatch){
      if(backup.viewer===0||backup.viewer===1)viewer=backup.viewer;
      if(typeof backup.viewerConfirmed==="boolean")viewerConfirmed=backup.viewerConfirmed;
      if(online?.seat===1)guestRoomCode=cleanCode(backup.guestRoomCode);
    }
    networkStatus="";clearLink();
    $("online-message").textContent="";
    resumeSavedReview();
    if(liveRoom()&&!opponentLeft()&&state.phase!=="gameOver")startTransport(online);else{render();schedule();}
    if($("online-dialog").open)$("online-host").focus({preventScroll:true});
  }
  function leaveRoom(room){
    if(onlineBusy())return;
    if(watching?.room===room){
      leaveWatch(true,true);renderOnline();render();schedule();
    }else if(liveRoom()&&online.room===room){
      if(canCancelHost()){cancelHost();return;}
      // Keep the last position and history, but leave the network session.
      // Persist the detached seat separately from the portable game format
      // so a reload cannot silently rejoin a room the player left.
      pauseActions();stopReplayPlayback(false);
      const old=transport;transport=null;networkReady=false;networkPhase="idle";
      if(old?.leave)old.leave();else old?.stop();
      const wasHost=online.seat===0;
      setRoomLeft(online,true);markOpponentLeft(online,false);setAwaitingHost(null);rematchPending=remoteRematchPending=null;
      if(wasHost)withdrawnRoom=room;
      syncRoomCode();networkStatus="";clearLink();
      $("online-message").textContent="";
      renderOnline();render();
    }else return;
    if($("online-dialog").open)$("online-host").focus({preventScroll:true});
  }
  function newHumanGame(mode,starter){
    const backup=mode==="live"?captureHostBackup():null;
    leaveWatch(false);pauseActions();stopTransport();rematchPending=null;resetHistory();priorWins=[0,0];
    online={room:Online.newRoom(),seat:0,mode};if(mode==="live")setSpectating(online.room,true);guestRoomCode=null;setAwaitingHost(mode==="live"?online.room:null,backup);
    players=["local","remote"];viewer=0;viewerConfirmed=true;handover=false;paused=true;stepPending=false;
    state=E.newGame(Math.random,starter);archive=[];neuralMoves=[];replay=Review.create();clearSelection();
    clearLink();networkStatus="";
    if(mode==="live")startTransport(online);else{render();schedule();}
  }
  function hostOnline(){
    if(onlineBusy())return;commitPlayerName();
    hostStarter=$("online-starter").value==="1"?1:0;
    $("online-message").textContent="";
    newHumanGame("live",hostStarter);
  }
  function joinOnline(input){
    if(onlineBusy())return;
    const text=input.trim(),code=Online.shortCode(text),room=Online.invitation(text);
    if(code!==null){
      if(code===roomCode){$("online-message").textContent="This is your room code. Send it to your opponent.";return;}
      if(!globalThis.HanamikojiRoomCode){$("online-message").textContent="Room code lookup unavailable. Join through the lobby.";return;}
      const pending={task:null};
      pending.task=globalThis.HanamikojiRoomCode.lookup(code,(resolved,error)=>{
        if(codeLookup!==pending)return;
        codeLookup=null;
        if(resolved===null){$("online-message").textContent=error;renderOnline();return;}
        checkRoom(resolved,code);
      });
      codeLookup=pending;$("online-message").textContent="Looking up room "+code+"…";renderOnline();pending.task.start();
      return;
    }
    if(room)checkRoom(room);
  }
  function checkRoom(room,code=null){
    if(onlineBusy())return;
    // Returning players can always request their own reserved seat.
    if(online?.room===room||watchBackup?.online?.room===room){joinRoom(room,code);return;}
    const pending={task:null};
    pending.task=globalThis.HanamikojiPeer.probe(room,(result,error)=>{
      if(roomProbe!==pending)return;
      roomProbe=null;
      if(!result){$("online-message").textContent=error;renderOnline();return;}
      const hint=result.code??code;
      if(result.availability==="watch"){startWatch(room,hint);return;}
      if(result.availability==="join"){joinRoom(room,hint);return;}
      $("online-message").textContent=result.availability==="occupied"?"This room does not allow spectating.":"Room is reserved for its players while reconnecting.";renderOnline();
    });
    roomProbe=pending;$("online-message").textContent="";renderOnline();pending.task.start();
  }
  function joinRoom(room,code=null){
    if(onlineBusy())return;
    leaveWatch(true,false);
    if(online?.room===room){
      if(roomLeft()||opponentLeft()){$("online-message").textContent="This room has closed. Host a new game instead.";renderOnline();return;}
      if(online.seat===0){$("online-message").textContent="This is your own room.";renderOnline();return;}
      if(code!==null)rememberGuestCode(code);online.mode="live";clearLink();startTransport(online);return;
    }
    joining={room,seat:1,mode:"live",code};$("online-message").textContent="Your current game is kept until the host connects.";
    startTransport(joining);
  }
  $("online-player-name").addEventListener("change",commitPlayerName);
  $("online-player-name").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();commitPlayerName();}});
  $("online-toggle").addEventListener("click",()=>openOnline());
  $("online-host").addEventListener("click",hostOnline);
  $("turn-link-send").addEventListener("click",copyTurnLink);
  $("online-mode").addEventListener("click",()=>{
    if(!online||onlineBusy()||!$("new-game-dialog").open)return;
    pauseActions();$("new-game-dialog").close();
    if(online.mode==="live"){
      stopTransport();setAwaitingHost(null);rematchPending=null;online.mode="links";networkStatus="";render();schedule();
    }else{
      online.mode="live";startTransport(online);openOnline();
      $("online-message").textContent="Your opponent must also choose live connection.";
    }
  });
  $("online-dialog").addEventListener("close",()=>{
    commitPlayerName();cancelCodeLookup();cancelRoomProbe();cancelPendingWatch();if(!joining){renderOnline();syncHandover();schedule();return;}
    joining=null;stopTransport();networkStatus="";
    if(liveRoom()&&!opponentLeft()&&state.phase!=="gameOver")startTransport(online);else{render();schedule();}
  });
  function handleGameLink(){
    const hash=location.hash;
    if(!/^#(?:(?:room|turn|game)=|[2345]\.)/.test(hash))return;
    if(document.querySelector("dialog[open]"))return;
    openImport(location.href);
  }
  window.addEventListener("hashchange",handleGameLink);
  function stopLobby(){const old=lobby;lobby=null;lobbyView=null;old?.stop();}
  window.addEventListener("offline",()=>{stopLobby();paintLobby();});
  function resumeConnections(){
    if(document.hidden||globalThis.navigator?.onLine===false)return;
    if(watching)watching.task.resume?.(true);else if(liveRoom()&&!joining)transport?.resume?.(true);
  }
  window.addEventListener("online",()=>{syncLobby();resumeConnections();});
  window.addEventListener("pagehide",()=>{persistReview();persistAnalysis();lobbySuspended=true;stopLobby();});
  window.addEventListener("pageshow",()=>{if(lobbySuspended){lobbySuspended=false;syncLobby();resumeConnections();}});

  function updatePlayerMenus(){
    const a=$("player-1"),b=$("player-2"),both=a.value==="local"&&b.value==="local";
    for(const [i,x] of [a,b].entries()){
      const opt=x.querySelector?.('option[value="local"]');if(opt)opt.textContent=both?"Player "+(i+1)+" (local)":"You";
    }
    const remote=[a.value,b.value].includes("remote"),valid=!remote||[a.value,b.value].filter(x=>x==="local").length===1;
    a.disabled=b.disabled=$("swap-players").disabled=!!newGameRequest;
    $("start-game").disabled=!valid||!!newGameRequest;$("player-mode-hint").textContent=!valid?"A turn-link opponent must play against you.":both?"Local two-player · pass the device between decisions.":remote?"Exchange turn links after each turn. Open incoming links or use Import.":Object.hasOwn(bots,a.value)&&Object.hasOwn(bots,b.value)?"Spectator mode · starts paused.":"";$("player-mode-hint").hidden=!$("player-mode-hint").textContent;
  }
  $("new-game").addEventListener("click",()=>{
    pauseSpectator();const p=watching&&watchBackup?watchBackup.players.slice():orderedPlayers();
    $("player-1").value=p[0];$("player-2").value=p[1];$("new-game-neural-status").textContent="";updatePlayerMenus();
    $("new-game-warning").hidden=state.phase==="gameOver";
    // Keep the mode-switch implementation, but do not expose it in New game.
    show("online-mode",false);$("online-mode").disabled=onlineBusy();
    if(online)$("online-mode").textContent=online.mode==="live"?"Continue current match via turn links":"Continue current match live";
    $("new-game-dialog").showModal();
  });
  for(const id of ["player-1","player-2"])$(id).addEventListener("change",()=>{$("new-game-neural-status").textContent="";updatePlayerMenus();});
  $("swap-players").addEventListener("click",()=>{const a=$("player-1"),b=$("player-2");[a.value,b.value]=[b.value,a.value];updatePlayerMenus();});
  function startConfiguredGame(order,c){
    try{localStorage.setItem(preferenceKey,JSON.stringify(order));}catch{}
    if(order.includes("remote")){newHumanGame("links",c.starter);$("new-game-dialog").close();return;}
    leaveWatch(true,false);priorWins=seriesFor(c.players);
    pauseActions();stopTransport();setAwaitingHost(null);guestRoomCode=null;rematchPending=null;joining=online=null;networkStatus="";
    players=c.players;viewer=0;viewerConfirmed=!localTwo();paused=true;stepPending=false;handover=false;
    resetHistory();archive=[];neuralMoves=[];replay=globalThis.HanamikojiReplay.create();state=E.newGame(Math.random,c.starter);clearSelection();
    $("new-game-dialog").close();render();schedule();
  }
  $("start-game").addEventListener("click",()=>{
    if(newGameRequest)return;
    const order=[$("player-1").value,$("player-2").value],c=config(order);
    if(!Save.validPlayers(c.players))return;
    if(!c.players.includes("0.6")||neuralBackend){startConfiguredGame(order,c);return;}
    const request={};newGameRequest=request;pauseActions();updatePlayerMenus();
    $("new-game-neural-status").textContent="Checking v0.6…";
    prepareNeural().then(()=>{
      if(newGameRequest!==request||!$("new-game-dialog").open){if(!$("new-game-dialog").open)schedule();return;}
      newGameRequest=null;updatePlayerMenus();startConfiguredGame(order,c);
    },error=>{
      if(newGameRequest!==request||!$("new-game-dialog").open){if(!$("new-game-dialog").open)schedule();return;}
      newGameRequest=null;updatePlayerMenus();$("new-game-neural-status").textContent="v0.6 unavailable. Retry or select another version. ("+(error.message||String(error))+")";
    });
  });
  $("neural-retry").addEventListener("click",()=>{if(!currentNeuralError()||replayAt)return;checkCurrentNeural();});
  $("new-game-dialog").addEventListener("close",()=>{if(newGameRequest){newGameRequest=null;updatePlayerMenus();}});
  $("handover-dialog").addEventListener("cancel",e=>e.preventDefault());
  $("handover-continue").addEventListener("click",()=>{
    if(!handover||actor()===null)return;
    viewer=actor();viewerConfirmed=true;handover=false;$("handover-dialog").close();render();schedule();
  });
  $("animation-toggle").addEventListener("click",()=>{
    animations=!animations;try{localStorage.setItem("hanamikoji.animations",animations?"on":"off");}catch{}
    if(!animations)clearFireworks();
    if(!animations&&branchJob?.motion)branchJob.finishMotion();
    else if(!animations&&replayMotion)finishReplayMotion();
    else if(!animations&&animating){finishAnimation();render();schedule();}else renderPlayback();
  });
  $("playback-toggle").addEventListener("click",()=>{
    if($("playback-toggle").disabled)return;
    if(replayAt){toggleReplayPlayback();return;}
    if(!spectator()||watching)return;
    if(state.phase==="roundEnd"&&!animating){advanceRound(true);return;}
    if(state.phase==="gameOver"&&!animating){playAgain(true);return;}
    if(paused){paused=false;stepPending=false;renderSpectatorPlayback();schedule();}
    else pauseSpectator();
  });
  $("playback-step").addEventListener("click",()=>{
    if($("playback-step").disabled)return;
    if(replayAt){if(replayCanStep()&&!replayPlaying&&!document.querySelector("dialog[open]"))advanceReplay();return;}
    if(!spectator()||watching)return;
    if(state.phase==="roundEnd"){advanceRound();return;}
    stepPending=true;renderPlayback();schedule();
  });
  $("rules-toggle").addEventListener("click",()=>{pauseSpectator();$("rules").showModal();});
  function editingText(target){
    return !!target?.closest?.("textarea,input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),select,[contenteditable]:not([contenteditable=false])");
  }
  // Dismiss without intercepting the underlying click, including controls.
  document.addEventListener("click",()=>{if(fireworks)clearFireworks();},true);
  // Pointer interaction returns keyboard control to the board, including
  // clicks on scrollable panes and the non-button part of a candidate row.
  // Deliberate Tab activation, text editing and open dialogs remain native.
  document.addEventListener("click",e=>{
    if(!(e.detail>0)||editingText(e.target)||e.target?.closest?.("dialog")||$("analysis-report-help-text").contains(e.target))return;
    focusBoard();
  });
  // A native select can close without a change (same option, Escape, or
  // another click). Watch :open while a pointer-opened picker is visible,
  // without affecting a select reached deliberately through Tab.
  let pointerSelect=null,selectWatch=null,selectWasOpen=false;
  function pickerOpen(field){
    try{return field.matches?.(":open")??null;}catch{return null;}
  }
  function stopSelectWatch(){
    if(selectWatch!==null)window.cancelAnimationFrame(selectWatch);
    selectWatch=null;pointerSelect=null;selectWasOpen=false;
  }
  function finishSelectWatch(){
    const field=pointerSelect;stopSelectWatch();
    if(document.activeElement===field)focusBoard();
  }
  function watchSelect(){
    selectWatch=null;
    if(!pointerSelect)return;
    if(document.activeElement!==pointerSelect){stopSelectWatch();return;}
    if(pickerOpen(pointerSelect)===true){
      selectWasOpen=true;
      selectWatch=window.requestAnimationFrame(watchSelect);
    }else if(selectWasOpen)finishSelectWatch();
  }
  function scheduleSelectWatch(){
    if(selectWatch===null)selectWatch=window.requestAnimationFrame(watchSelect);
  }
  for(const id of ["position-judge","analysis-filter"]){
    const field=$(id);
    field.addEventListener("pointerdown",()=>{
      if(pointerSelect!==field){stopSelectWatch();pointerSelect=field;}
      if(document.activeElement===field)scheduleSelectWatch();
    });
    field.addEventListener("focus",()=>{if(pointerSelect===field)scheduleSelectWatch();});
    field.addEventListener("click",()=>{if(pointerSelect===field)scheduleSelectWatch();});
    field.addEventListener("keydown",e=>{if(pointerSelect===field&&e.key==="Tab")stopSelectWatch();});
    field.addEventListener("blur",()=>{if(pointerSelect===field)stopSelectWatch();});
    field.addEventListener("change",()=>{if(pointerSelect===field)finishSelectWatch();});
  }
  // Also cover the first game key immediately after dismissal, before a
  // frame is painted, or when the browser cannot expose :open. Treat that
  // key as board input rather than changing the still-focused select.
  const redirectedSelectKeys=new WeakSet();
  function keyboardTarget(e){
    if(redirectedSelectKeys.has(e))return $("board-panel");
    if(pointerSelect&&pointerSelect===e.target&&!e.defaultPrevented&&!e.isComposing&&!e.altKey&&!e.metaKey&&!e.shiftKey&&
      /^(Arrow(Left|Right|Up|Down)|Home|End|Page(Up|Down)| |[ahmn])$/i.test(e.key)&&
      (!e.ctrlKey||["ArrowLeft","ArrowRight"].includes(e.key))&&pickerOpen(pointerSelect)!==true&&!document.querySelector("dialog[open]")){
      finishSelectWatch();redirectedSelectKeys.add(e);
      return $("board-panel");
    }
    return e.target;
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){hideReportHelp();persistReview();persistAnalysis();stopReplayPlayback();if(branchJob){clearBranchInput();render();}clearFireworks();}
    else resumeConnections();
    updatePositionAnalysis();
  });
  document.addEventListener("keydown",e=>{
    if(e.defaultPrevented)return;
    if(e.key==="Escape"&&fireworks){clearFireworks();return;}
    if(e.key==="Escape"&&!document.querySelector("dialog[open]")&&closeHistoryDrawer()){e.preventDefault();return;}
    const target=keyboardTarget(e);
    if(e.defaultPrevented||e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||editingText(target))return;
    if(document.querySelector("dialog[open]"))return;
    const key=e.key.toLowerCase();
    if(key==="a"||key==="m"){
      e.preventDefault();$(key==="a"?"animation-toggle":"music-toggle").click();return;
    }
    if(key==="h"&&!privacyLocked()){
      e.preventDefault();setHistoryOpen($("timeline").hidden);focusBoard();return;
    }
    if(key==="n"&&!replayAt&&state.phase==="gameOver"&&!animating){
      const result=$("result-panel"),button=result.children[0];
      if(!result.hidden&&button&&!button.disabled){e.preventDefault();playAgain(spectator());}
      return;
    }
    if(key!==" ")return;
    if(!replayAt&&state.phase==="gameOver"&&($("result-panel").contains(target)||spectator()&&$("playback-toggle").contains(target))){
      // Keep N as the rematch shortcut; Enter can still activate the button.
      e.preventDefault();return;
    }
    // Ordinary Tab-focused controls retain native Space activation.
    // History move rows are navigation targets: Space plays their line.
    const historyMove=target?.dataset?.step!==undefined||target?.dataset?.variationId!==undefined;
    if((target?.closest?.("button,summary")&&!historyMove)||$("analysis-table-wrap").contains(target))return;
    if(replayAt&&!privacyLocked()||spectator()&&!watching&&(state.phase!=="gameOver"||animating)){
      e.preventDefault();const control=$("playback-toggle");if(!control.disabled)control.click();
    }
  });
  $("export-toggle").addEventListener("click",openExport);
  $("export-copy").addEventListener("click",copyExport);
  function openImport(text=""){
    pauseSpectator();$("import-text").value=text;$("import-status").textContent="";
    $("import-dialog").showModal();$("import-text").focus();
  }
  $("import-toggle").addEventListener("click",()=>openImport());
  $("import-submit").addEventListener("click",()=>{
    const text=$("import-text").value.trim();
    if(Online.invitation(text)||Online.shortCode(text)!==null){
      if(onlineBusy()){$("import-status").textContent="Another room connection is in progress.";return;}
      $("import-dialog").close();openOnline();joinOnline(text);return;
    }
    let freshResult;
    try{freshResult=acceptImport(IO.restore(text),/(?:^|#)turn=/.test(text));}
    catch(e){$("import-status").textContent=e.message||"Unable to import this match.";return;}
    $("import-text").value="";$("import-status").textContent="";
    finishImport("import-dialog",freshResult);
  });
  $("history-tab").addEventListener("click",e=>setSidebarTab("history",e.detail===0));
  $("analysis-tab").addEventListener("click",e=>setSidebarTab("analysis",e.detail===0));
  $("replay-live").addEventListener("click",()=>{if(inVariation())hideVariation();else returnToLive();});
  // The history list uses native vertical scrolling, independently of
  // the board and without changing the selected position.
  $("history-toggle").addEventListener("click",()=>setHistoryOpen($("timeline").hidden));
  function runOpenMatchReport(){
    if(state.phase==="gameOver"&&!privacyLocked()&&!$("review-analysis").hidden&&$("replay-analysis").open)analysisPanel.run();
  }
  // Panel listeners first update their own caches. Refresh variation status,
  // then generate a new match report only if its disclosure is open.
  $("position-judge").addEventListener("change",()=>{
    if(replayAt&&!replayMotion&&!privacyLocked())renderReplay();
    persistReview();persistAnalysis();runOpenMatchReport();
  });
  $("analysis-table-wrap").addEventListener("scroll",()=>rememberReviewScroll("analysis-table-wrap"));
  // Keep the help outside the report's layout/containment. Fixed
  // coordinates are clamped to the visible viewport, including on zoomed
  // or short mobile screens, rather than the summary's available space.
  const reportHelp=$("analysis-report-help"),reportTip=$("analysis-report-help-text");
  let reportHelpPinned=false;
  function hideReportHelp(){reportTip.hidden=true;reportHelpPinned=false;}
  function placeReportHelp(){
    if(reportTip.hidden)return;
    if($("review-analysis").hidden||document.hidden){hideReportHelp();return;}
    const visual=window.visualViewport,margin=8;
    const left=visual?.offsetLeft??0,top=visual?.offsetTop??0,
      right=left+(visual?.width??(document.documentElement.clientWidth||window.innerWidth)),
      bottom=top+(visual?.height??window.innerHeight);
    const anchor=reportHelp.getBoundingClientRect();
    if(anchor.bottom<=top||anchor.top>=bottom||anchor.right<=left||anchor.left>=right){hideReportHelp();return;}
    const width=Math.min(440,Math.max(0,right-left-2*margin)),
      fullHeight=Math.max(0,bottom-top-2*margin);
    if(width<=0||fullHeight<=0){hideReportHelp();return;}
    reportTip.style.width=width+"px";reportTip.style.maxHeight=fullHeight+"px";
    const height=reportTip.getBoundingClientRect().height;
    const below=Math.max(0,bottom-margin-anchor.bottom),above=Math.max(0,anchor.top-top-margin);
    const useBelow=height<=below||below>=above;
    const room=useBelow?below:above;
    // Prefer a complete box on one side of the button. If it is too
    // tall, scroll within it; use the whole viewport on very short screens.
    const cap=height<=room?fullHeight:room>=Math.min(112,fullHeight)?room:fullHeight;
    reportTip.style.maxHeight=cap+"px";
    const visibleHeight=Math.min(height,cap);
    const x=Math.max(left+margin,Math.min(anchor.left,right-margin-width));
    const y=Math.max(top+margin,Math.min(useBelow?anchor.bottom:anchor.top-visibleHeight,bottom-margin-visibleHeight));
    reportTip.style.left=x+"px";reportTip.style.top=y+"px";
  }
  function showReportHelp(){reportTip.hidden=false;placeReportHelp();}
  function leaveReportHelp(e){
    if(reportHelpPinned||reportHelp.contains(e.relatedTarget)||reportTip.contains(e.relatedTarget)||document.activeElement===reportHelp)return;
    hideReportHelp();
  }
  reportTip.hidden=true;
  reportHelp.addEventListener("pointerenter",showReportHelp);
  reportHelp.addEventListener("pointerleave",leaveReportHelp);
  reportTip.addEventListener("pointerleave",leaveReportHelp);
  reportHelp.addEventListener("focus",showReportHelp);
  reportHelp.addEventListener("blur",e=>{if(!reportHelpPinned&&!reportTip.contains(e.relatedTarget))hideReportHelp();});
  reportHelp.addEventListener("click",e=>{
    e.preventDefault();
    if(e.detail>0){reportHelpPinned=true;focusBoard();}
    else reportHelp.focus({preventScroll:true});
    showReportHelp();
  });
  document.addEventListener("pointerdown",e=>{
    if(!reportHelp.contains(e.target)&&!reportTip.contains(e.target))hideReportHelp();
  },true);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&!reportTip.hidden){e.preventDefault();hideReportHelp();focusBoard();}
  },true);
  document.addEventListener("scroll",e=>{if(e.target!==reportTip)placeReportHelp();},true);
  window.visualViewport?.addEventListener("resize",placeReportHelp);
  window.visualViewport?.addEventListener("scroll",placeReportHelp);
  $("replay-analysis").addEventListener("toggle",()=>{
    restoreReviewScroll("analysis-table-wrap");persistReview();persistAnalysis();runOpenMatchReport();placeReportHelp();
  });
  $("analysis-filter").addEventListener("change",persistAnalysis);
  for(const id of ["new-game-dialog","rules","import-dialog","export-dialog"])$(id).addEventListener("close",()=>{syncHandover();schedule();});
  for(const id of ["new-game-dialog","rules","import-dialog","export-dialog","online-dialog","handover-dialog"])
    $(id).addEventListener("close",focusBoard);
  document.addEventListener("keydown",e=>{
    const target=keyboardTarget(e);
    if(e.defaultPrevented||e.isComposing||e.metaKey||e.altKey||e.shiftKey||editingText(target)||privacyLocked()||document.querySelector("dialog[open]"))return;
    // Backward navigation can enter review from live play. Forward
    // navigation and line endpoints use review/history focus (or a result
    // screen), leaving ordinary page scrolling available elsewhere.
    const key=e.key;
    if(!historyPortrait()&&(target===$("history-tab")||target===$("analysis-tab"))&&!$("analysis-tab").hidden&&["ArrowLeft","ArrowRight"].includes(key)){
      e.preventDefault();setSidebarTab(sidebarTab==="history"?"analysis":"history",true);return;
    }
    // A deliberately focused report scrollport keeps native scrolling.
    if($("analysis-table-wrap").contains(target))return;
    const onTimeline=$("timeline").contains(target),focusHistory=onTimeline&&(historyPortrait()?$("history-pane").contains(target):sidebarTab==="history");
    const atResult=!animating&&(state.phase==="roundEnd"||state.phase==="gameOver");
    const backward=key==="ArrowLeft"||key==="ArrowUp",forward=key==="ArrowRight"||key==="ArrowDown";
    const endpoint=key==="Home"||key==="End",page=key==="PageUp"||key==="PageDown";
    if(!replayAt&&!onTimeline&&!backward&&key!=="PageUp"&&!(atResult&&(endpoint||page)))return;
    if(e.ctrlKey){
      // Preserve the original Ctrl+Left/Right shortcuts for round starts.
      if(key!=="ArrowLeft"&&key!=="ArrowRight")return;
      e.preventDefault();
      const at=Review.jump(replay.locations(),visiblePosition(),key==="ArrowLeft"?"PageUp":"NextRound");
      if(at)openReplay(at.round,at.step);
    }else if(backward||forward){
      e.preventDefault();if(key==="ArrowUp"||key==="ArrowDown")stepHistoryRows(backward?-1:1,focusHistory);else stepReplay(backward?-1:1,focusHistory);
    }else if(endpoint||page){
      e.preventDefault();
      // Home/End always address the original match, not an active branch.
      if(page&&inVariation()){
        let i;
        if(key==="PageUp"){
          // Match the hook rows rendered by variationTimeline: every
          // hypothetical child of a recorded node starts a branch, while
          // only non-first children of hypothetical nodes start nested ones.
          // Search strictly backward on the active line, never into siblings.
          const previous=variation.nodes.findLastIndex((n,j)=>j<variation.index&&!n.recorded&&n.parent&&(n.parent.recorded||n.parent.children[0]!==n));
          i=Math.max(0,previous);
        }else{
          const round=activeNode().round,ns=variation.nodes,last=ns.findLastIndex(n=>n.round===round);
          i=variation.index===last&&last<ns.length-1?ns.findLastIndex(n=>n.round===ns[last+1].round):last;
        }
        selectVariation(i,focusHistory);return;
      }
      const at=Review.jump(replay.locations(),visiblePosition(),key);
      if(at){openReplay(at.round,at.step);if(focusHistory)markReplay(true)?.focus({preventScroll:true});}
    }
  },true);
  // A redirected key must never also perform the native select action,
  // even when the current board position has no matching shortcut.
  document.addEventListener("keydown",e=>{if(redirectedSelectKeys.has(e))e.preventDefault();});
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).close()));
  // Review docks beside the board on desktop and short landscape,
  // below it in phone portrait, and uses an optional overlay otherwise.
  // Keep independent visibility preferences for each layout.
  const shell=document.querySelector(".shell.grouped");
  const boardPanel=document.querySelector(".shell .board-panel");
  const fitQuery=typeof window.matchMedia==="function"?window.matchMedia("(min-width:601px)"):null;
  const historyPreference={desktop:null,narrow:null,portrait:null,landscape:null};
  const historyDesktop=()=>window.innerWidth>=900;
  // Match the short-landscape rail layout in CSS, before the desktop
  // breakpoint, so a phone never needs an overlay over its cards.
  const historyLandscape=()=>window.innerWidth>=601&&window.innerWidth<=1100&&window.innerHeight<=520&&window.innerWidth>=window.innerHeight;
  function historyPortrait(){return window.innerWidth<=600&&window.innerHeight>window.innerWidth;}
  const historyLayout=()=>historyLandscape()?"landscape":historyDesktop()?"desktop":historyPortrait()?"portrait":"narrow";
  function syncHistoryPanel(){
    const layout=historyLayout(),open=historyPreference[layout]??layout!=="narrow";
    const panel=$("timeline"),toggle=$("history-toggle");
    panel.hidden=!open;
    shell?.classList.toggle("history-docked",open&&(layout==="desktop"||layout==="landscape"));
    shell?.classList.toggle("history-drawer",open&&layout==="narrow");
    shell?.classList.toggle("history-bottom",open&&layout==="portrait");
    toggle.setAttribute("aria-expanded",String(open));toggle.title=(open?"Hide":"Show")+" history (H)";
  }
  function setHistoryOpen(open){
    historyPreference[historyLayout()]=open;
    syncHistoryPanel();syncSidebarTabs();
    if(boardPanel){fitPortraits();measureLanterns();}
    if(open)markReplay(true);
    else focusBoard();
    updatePositionAnalysis();persistReview();
  }
  function closeHistoryDrawer(){
    if(historyLayout()!=="narrow"||$("timeline").hidden)return false;
    setHistoryOpen(false);return true;
  }
  let fitViewport=null;
  function fitPortraits(){
    if(!shell||!boardPanel||!fitQuery||typeof getComputedStyle!=="function")return;
    // Snap card widths and gaps to device pixels, including fractional zoom.
    // The hand's origin also needs to be aligned: otherwise tiny layout
    // rounding errors can cross a device-pixel boundary across seven cards.
    const dpr=window.devicePixelRatio||1,pixel=1/dpr+"px";
    if(shell.style.getPropertyValue("--device-pixel")!==pixel)shell.style.setProperty("--device-pixel",pixel);
    const x=$("upper-area").getBoundingClientRect().left,shift=(Math.round(x*dpr)/dpr-x)+"px";
    if(boardPanel.style.getPropertyValue("--hand-shift")!==shift)boardPanel.style.setProperty("--hand-shift",shift);
    if(!fitQuery.matches){fitViewport=null;if(shell.style.getPropertyValue("--fit-portrait-w"))shell.style.removeProperty("--fit-portrait-w");if(historyPortrait())measureLanterns();return;}
    const viewport=[window.innerWidth,window.innerHeight,dpr,shell.classList.contains("history-docked")].join(":");
    // Keep the reviewed board at its existing scale, even at the end of
    // a variation. A real viewport/zoom change still permits a fresh fit.
    if(inVariation()&&fitViewport===viewport&&shell.style.getPropertyValue("--fit-portrait-w"))return;
    const first=$("board").children[0]?.children[1];
    if(!first)return;
    const top=shell.querySelector(".topbar"),status=shell.querySelector(".statusbar");
    if(!top||!status)return;
    const px=(style,key)=>parseFloat(style[key])||0;
    const style=getComputedStyle(shell),b=getComputedStyle(boardPanel);
    const boardWidth=boardPanel.getBoundingClientRect().width-px(b,"borderLeftWidth")-px(b,"borderRightWidth")-px(b,"paddingLeft")-px(b,"paddingRight");
    const gap=px(getComputedStyle($("board")),"columnGap");
    const cap=Math.min(144,Math.floor((boardWidth-6*gap)/7));
    const panels=[top,status,boardPanel];
    let total=panels.reduce((h,n)=>h+n.getBoundingClientRect().height,0);
    total+=px(style,"paddingTop")+px(style,"paddingBottom")+(panels.length-1)*px(style,"rowGap");
    const portrait=first.getBoundingClientRect();
    if(!portrait.height||cap<=0)return;
    // The shell width is independent of fitted portraits. History's
    // scrolling content and retained branches never consume board height.
    const fixed=Math.round(total-portrait.height);
    const ideal=Math.min(cap,Math.max(32,Math.floor((window.innerHeight-fixed-2)*108/154)));
    const value=ideal+"px";fitViewport=viewport;
    if(shell.style.getPropertyValue("--fit-portrait-w")!==value)shell.style.setProperty("--fit-portrait-w",value);
  }
  // Side windows follow the outside edges of the board/sidebar pair.
  // Size the overlay from the board without participating in its layout.
  function measureLanterns(){
    if(!boardPanel||!shell)return;
    const r=boardPanel.getBoundingClientRect(),root=document.documentElement;
    const right=shell.classList.contains("history-docked")?$("timeline").getBoundingClientRect().right:r.right;
    for(const [key,value] of [["--side-gutter",Math.max(0,Math.min(r.left,(root.clientWidth||window.innerWidth)-right))+"px"],["--board-height",Math.max(0,r.height)+"px"]]){
      if(root.style.getPropertyValue(key)!==value)root.style.setProperty(key,value);
    }
    const top=(boardPanel.offsetTop??(r.top-shell.getBoundingClientRect().top))+"px",height=r.height+"px";
    for(const [key,value] of [["--history-top",top],["--history-height",height]]){
      if(shell.style.getPropertyValue(key)!==value)shell.style.setProperty(key,value);
    }
  }
  restoreSavedReview();syncHistoryPanel();
  if(boardPanel){
    window.addEventListener("resize",()=>{
      const wasHidden=$("timeline").hidden,wasBottom=shell?.classList.contains("history-bottom");
      syncHistoryPanel();syncSidebarTabs();fitPortraits();measureLanterns();placeReportHelp();
      if(wasHidden!==$("timeline").hidden||wasBottom!==shell?.classList.contains("history-bottom")){
        if(!$("timeline").hidden)markReplay(true);
        updatePositionAnalysis();
      }
    });
    if(typeof ResizeObserver==="function"){
      new ResizeObserver(measureLanterns).observe(boardPanel);
      // Observe only portrait-independent regions; changing the portrait
      // size must not schedule another fit through its own dimensions.
      let fitFrame=null;
      const observer=new ResizeObserver(()=>{
        if(fitFrame!==null)return;
        fitFrame=window.requestAnimationFrame(()=>{fitFrame=null;fitPortraits();measureLanterns();});
      });
      if(shell){observer.observe(shell.querySelector(".topbar"));observer.observe(shell.querySelector(".statusbar"));}
    }
    measureLanterns();
  }
  renderRestoredReview();
  // Start discovery after the first board render, without waiting for signaling.
  // Upgrade saved explicit departures from the old reserved-room behavior.
  if(opponentLeft()&&!roomLeft())setRoomLeft(online,true);
  lobbyEnabled=true;syncLobby();
  if(liveRoom()&&!opponentLeft())startTransport(online);else schedule();
  handleGameLink();
})();
