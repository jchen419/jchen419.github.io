"use strict";
(function appMain(){
  "use strict";
  const E=globalThis.Hanamikoji,forcedFinal=globalThis.HanamikojiForcedAction,selection=globalThis.HanamikojiSelection;
  const bots={"0.1":globalThis.HanamikojiBotV01,"0.2":globalThis.HanamikojiBotV02,"0.3":globalThis.HanamikojiBotV03,"0.4":globalThis.HanamikojiBotV04,"0.5":globalThis.HanamikojiBotV05};
  // Prefer worker inference on HTTP(S); use the same WASM policy on the page under file:.
  bots["0.6"]=Object.freeze({name:"Neural v0.6"});
  const $=id=>document.getElementById(id),preferenceKey="hanamikoji.players";
  const Save=globalThis.HanamikojiSave,IO=globalThis.HanamikojiIO,Online=globalThis.HanamikojiOnline;
  let restored=null,restoreIssue=false,legacyLoaded=false,preferred=["local","0.5"],animations=true;
  try{
    const saved=localStorage.getItem(preferenceKey);
    if(saved){const p=JSON.parse(saved);if(Array.isArray(p)&&p.length===2&&p.every(x=>Save.controllerTypes.includes(x)))preferred=p;}
    else {const old=localStorage.getItem("hanamikoji.opponent");if(Object.hasOwn(bots,old))preferred=["local",old];}
    animations=localStorage.getItem("hanamikoji.animations")!=="off";
    const match=localStorage.getItem(Save.key),legacy=match===null?localStorage.getItem(Save.legacyKey):null;
    if(match!==null)restored=IO.restore(match);
    else if(legacy!==null){restored=IO.restore(Save.migrate(legacy));legacyLoaded=true;}
  }catch{restoreIssue=true;}
  function config(order){
    if(order[1]==="local"&&order[0]!=="local")return {players:[order[1],order[0]],starter:1};
    return {players:order.slice(),starter:0};
  }
  const defaultConfig=config(preferred.includes("remote")?["local","0.5"]:preferred);
  let players=restored?.players??defaultConfig.players;
  let online=restored?.online??null,joining=null,transport=null,networkStatus="",networkReady=false,onlineSetup=false,onlineFieldAuto="",hostStarter=0;
  let state=restored?restored.state:E.newGame(Math.random,defaultConfig.starter),
    selected=restored?.selected??[],timer=null,archive=restored?.archive??[],decisionSeed=restored?.decisionSeed??Save.randomSeed();
  let replay=restored?.replay??globalThis.HanamikojiReplay.create(),neuralMoves=restored?.neuralMoves??[];
  const isBot=p=>Object.hasOwn(bots,players[p]),localTwo=()=>players.every(x=>x==="local"),spectator=()=>isBot(0)&&isBot(1);
  const firstStarter=()=>state.starter^((state.round-1)%2),orderedPlayers=()=>firstStarter()===0?players.slice():players.slice().reverse();
  const actor=()=>state.phase==="act"?state.turn:state.phase==="choose"?1-state.pending.actor:null;
  const playerNumber=p=>p===firstStarter()?1:2;
  let viewer=0,viewerConfirmed=!localTwo(),handover=false,paused=true,stepPending=false,animating=false,animationTimer=null,flights=[],markerMotions=[],lastSaved=true,epoch=0;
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
  const forcedFor=p=>p===null?null:forcedFinal(orient(E.view(state,p),p));
  const privacyLocked=()=>localTwo()&&actor()!==null&&(!viewerConfirmed||handover);
  function persist(){
    try{
      localStorage.setItem(Save.key,online?Online.encode(online,state,archive,selected,decisionSeed):Save.encode(players,state,archive,null,selected,decisionSeed,neuralMoves));
      if(legacyLoaded){localStorage.removeItem?.(Save.legacyKey);legacyLoaded=false;}
      return true;
    }catch{return false;}
  }
  let replayAt=null,historyScroll=0,historyScrollLeft=0,historyStamp=null,replayStamp=null;
  const historyScrollIds=["history-dialog","history-layout","history","replay-panel","analysis-table-wrap","analysis-ranking-wrap"];
  const reviewScroll=new Map();
  let historyFocus=null;
  // Native dialogs are display:none when closed, which can discard scroll
  // offsets. Capture them while laid out, independently of the retained DOM.
  function scrollVisible(id){
    const node=$(id);
    if(!node||node.hidden)return false;
    if(id==="history"&&replayAt&&narrowHistory())return false;
    if(id==="analysis-table-wrap"&&(!replayAt||!$("replay-analysis").open||!$("analysis-results").open||$("analysis-results").hidden))return false;
    return !node.getClientRects||node.getClientRects().length>0;
  }
  function rememberReviewScroll(id){
    if(!$("history-dialog").open||!scrollVisible(id))return;
    const node=$(id);
    reviewScroll.set(id,{top:node.scrollTop||0,left:node.scrollLeft||0,node});
  }
  function restoreReviewScroll(id){
    if(!$("history-dialog").open||!scrollVisible(id))return;
    const saved=reviewScroll.get(id);
    if(!saved)return;
    const node=$(id);
    if(id==="analysis-ranking-wrap"&&saved.node!==node)return;
    node.scrollTop=saved.top;node.scrollLeft=saved.left;
  }
  function dismissHistory(){
    const dialog=$("history-dialog");
    if(!dialog.open)return;
    for(const id of historyScrollIds)rememberReviewScroll(id);
    // The close button itself is not a useful place to resume a review.
    if(dialog.contains(document.activeElement)&&document.activeElement!==$("history-close"))historyFocus=document.activeElement;
    dialog.close();
  }
  const reviewStamp=()=>[state,state.events.length,archive,viewer,players,neuralMoves.length];
  const sameStamp=(a,b)=>!!a&&a.length===b.length&&a.every((x,i)=>x===b[i]);
  const moveDisplay=globalThis.HanamikojiMoveDisplay.create(counter);
  const analysisPanel=globalThis.HanamikojiAnalysisPanel.create({select:openReplay,moveDisplay,onRankingOpen:()=>restoreReviewScroll("analysis-ranking-wrap"),onRankingScroll:()=>rememberReviewScroll("analysis-ranking-wrap")});
  const narrowHistory=()=>typeof window.matchMedia==="function"&&window.matchMedia("(max-width:759px)").matches;
  let worker=null,workerJob=null,workerDisabled=false,requestId=0;
  let mainJob=null,mainNeuralFailed=false;
  function stopSearch(){
    const job=workerJob,local=mainJob;workerJob=mainJob=null;
    if(worker){worker.terminate();worker=null;}
    if(job)job.resolve(null);
    if(local)local.resolve(null);
  }
  function workerFailure(){
    workerDisabled=true;const job=workerJob;workerJob=null;
    if(worker){worker.terminate();worker=null;}
    if(job)job.reject(new Error("Search worker unavailable"));
  }
  function workerDecision(v,seed,version){
    return new Promise((resolve,reject)=>{
      try{
        if(!worker){
          worker=new Worker("bot-worker.js?v=3.2.0");
          worker.onmessage=e=>{
            const job=workerJob;if(!job||e.data.id!==job.id)return;
            workerJob=null;
            if(e.data.error)job.reject(new Error(e.data.error));else{
              job.resolve({move:e.data.move,actualController:e.data.fallback?"0.5":job.version});
            }
          };
          worker.onerror=workerFailure;
          worker.onmessageerror=workerFailure;
        }
        const id=++requestId;
        workerJob={id,resolve,reject,version};
        worker.postMessage({id,view:v,seed,version});
      }catch(e){workerFailure();reject(e);}
    });
  }
  function mainNeuralDecision(v){
    return new Promise((resolve,reject)=>{
      const job={resolve,reject};mainJob=job;
      Promise.resolve().then(()=>{
        if(mainJob!==job)return null;
        return globalThis.HanamikojiNeural.loadBrowser();
      }).then(bot=>{
        if(mainJob!==job)return;
        const move=bot.decide(v);
        mainJob=null;resolve({move,actualController:"0.6"});
      }).catch(error=>{
        if(mainJob!==job)return;
        mainJob=null;mainNeuralFailed=true;reject(error);
      });
    });
  }
  async function decision(v,bot,acting,target,seed){
    const neural=bot===bots["0.6"],local=neural&&globalThis.location?.protocol==="file:";
    if(!local&&(neural||bot===bots["0.3"]||bot===bots["0.4"]||bot===bots["0.5"])&&!workerDisabled&&typeof Worker==="function"){
      const version=neural?"0.6":bot===bots["0.5"]?"0.5":bot===bots["0.4"]?"0.4":"0.3";
      try{return await workerDecision(v,seed,version);}catch(e){workerFailure();if(state!==target)return null;}
    }
    if(neural&&!mainNeuralFailed){
      try{return await mainNeuralDecision(v);}catch(e){console.warn("Neural v0.6 unavailable; using v0.5:",e);if(state!==target)return null;}
    }
    if(neural)bot=bots["0.5"];
    const rng=Save.rng(seed);
    return {move:acting?bot.move(v,rng):bot.choose(v,rng),actualController:neural?"0.5":null};
  }
  const neuralSummary=()=>Save.neuralSummary(players,[...archive,state],neuralMoves);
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
  const names=()=>[name(0),name(1)];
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
  const show=(id,yes)=>{$(id).hidden=!yes;};
  function clearSelection(){selected=[];}
  function replaceWithCards(id,cards){const box=$(id);box.replaceChildren();if(!cards.length)box.append(el("span","empty","—"));else cards.forEach(c=>box.append(card(c,{mini:true})));}
  function replaceWithBacks(id,count,description){
    const box=$(id);box.replaceChildren();
    if(!count)box.append(el("span","empty","—"));
    for(let i=0;i<count;i++){
      const back=el("span","card mini back");
      back.title=description;back.setAttribute("role","img");back.setAttribute("aria-label",description);
      box.append(back);
    }
  }
  function renderScore(id,v,p){
    const box=$(id),s=v.scores[p],label=scoreText(v,p);
    box.title=label;box.setAttribute("aria-label",label);
    const group=el("span","score-group"),favor=el("span","favor-score"),icon=el("span","score-blossom");
    icon.setAttribute("aria-hidden","true");favor.append(icon,el("b","",String(s.favors)));
    const rule=el("span","score-rule");rule.setAttribute("aria-hidden","true");
    group.append(favor,rule,el("span","points-score",String(s.points)));box.replaceChildren(group);
  }
  function marker(o){
    const m=el("span","favor"+(o===0?" you":o===1?" bot":""));
    m.title="Victory marker: "+(o===null?"neutral":name(o).toLowerCase());
    m.setAttribute("role","img");m.setAttribute("aria-label",m.title);return m;
  }
  function counter(index){
    const n=el("span","counter");
    paint(n,index);
    n.title=E.suits[index].value+" · "+itemNames[index];
    n.setAttribute("role","img");n.setAttribute("aria-label",n.title);
    return n;
  }
  function countRow(count,index){
    const n=el("div","row-count");
    n.style.setProperty("--share",(100/Math.max(1,count))+"%");
    n.style.setProperty("--overlap-offset",(3*Math.max(0,count-1)/Math.max(1,count))+"px");
    // One matching numbered token for each face-up item; no zero indicator.
    for(let i=0;i<count;i++){
      const c=counter(index);c.setAttribute("aria-hidden","true");n.append(c);
    }
    return n;
  }
  function arrivalSlot(departing=false){const n=el("span",departing===true?"card departure-slot":"card arrival-slot");n.setAttribute("aria-hidden","true");return n;}
  function handWithArrival(ids,draw,p,make){
    const slot=draw?.player===p?draw.id:null;
    // Reserve the exact sorted position, but do not paint or expose the drawn ID.
    const order=slot===null?ids.slice():ids.concat(slot);
    return order.sort((a,b)=>a-b).map(id=>id===slot?arrivalSlot():make(id));
  }
  function renderBoard(v,position=state,draw=null){
    document.title="Hanamikoji · "+(online?(online.mode==="live"?"Online (live)":"Online (turn links)"):localTwo()?"Local 2-player":spectator()?"v"+players[0]+" vs. v"+players[1]:"Bot v"+players[1]);
    $("bottom-name").textContent=name(0);$("top-name").textContent=name(1);
    const provenance=neuralSummary();
    $("bot-version").textContent=isBot(1^viewer)?"· v"+shownBotVersion(1^viewer,provenance):online?"· Human":"";
    $("bot-version").title=botVersionTitle(1^viewer,provenance);
    $("human-version").textContent=isBot(viewer)?"· v"+shownBotVersion(viewer,provenance):"";
    $("human-version").title=isBot(viewer)?botVersionTitle(viewer,provenance):"";
    $("round").textContent=v.round;$("deck").textContent=v.deckSize;
    $("bot-hand").textContent="("+v.handSizes[1]+")";
    // Keep the hand row stable during moves and scoring, then reclaim its
    // space on the displayed round/game result. It returns with the new deal.
    const showUpperHand=spectator()&&v.phase!=="roundEnd"&&v.phase!=="gameOver";
    show("spectator-hand",showUpperHand);
    $("spectator-hand").replaceChildren(...(showUpperHand?handWithArrival(E.view(position,1).hand,draw,1,id=>card(id)):[]));
    renderScore("bot-score",v,1);renderScore("human-score",v,0);
    $("bot-actions").replaceChildren(...actionMarkers(v,1));
    $("board").replaceChildren(...boardColumns(v));
    $("hand-name").textContent=name(0)==="You"?"Your hand":name(0)+" hand";
    for(const prefix of ["","replay-"]){
      $(prefix+"secret-label").textContent=(name(0)==="You"?"YOUR":name(0).toUpperCase())+" SECRET";
      $(prefix+"discards-label").textContent=(name(0)==="You"?"YOUR":name(0).toUpperCase())+" DISCARDS";
      $(prefix+"bot-secret-label").textContent=name(1).toUpperCase()+" SECRET";
      $(prefix+"bot-discards-label").textContent=name(1).toUpperCase()+" DISCARDS";
    }
    $("board-panel").classList.toggle("spectating",showUpperHand);
  }
  function actionMarkers(v,p){
    return E.actions.slice(1).map((a,i)=>{
      const used=v.used[p].includes(i+1),latest=v.used[p][v.used[p].length-1]===i+1;
      const m=el("span","marker"+(used?" used":"")+(latest?" latest":""));
      actionIcon(m,i+1);m.title=a.name+(latest?" — last action":used?" — used":" — available");
      m.setAttribute("role","img");m.setAttribute("aria-label",m.title);return m;
    });
  }
  function boardColumns(v){
    const own=E.counts(v.table[0]),opp=E.counts(v.table[1]);
    return E.suits.map((s,i)=>{
      const col=el("div","suit-column"),tile=el("div","suit-tile");
      paint(tile,i);
      tile.title=s.value+" · "+itemNames[i];
      tile.append(marker(v.owners[i]));
      col.append(countRow(opp[i],i),tile,countRow(own[i],i));
      col.setAttribute("role","group");
      col.setAttribute("aria-label",itemNames[i]+" ("+s.value+"): "+name(1)+" "+opp[i]+", "+name(0)+" "+own[i]+", Victory marker: "+(v.owners[i]===null?"neutral":name(v.owners[i])));
      return col;
    });
  }
  function renderAction(v,draw=null){
    const allowed=canPlay()&&!privacyLocked()&&players[viewer]==="local",forced=allowed&&forcedFinal(v),canAct=allowed&&v.phase==="act"&&v.turn===0&&!forced;
    const limit=selection.limit(v),ready=allowed?selection.action(v,selected):null;
    show("action-panel",v.phase==="act"||v.phase==="choose");
    $("actions").replaceChildren(...E.actions.slice(1).map((a,i)=>{
      const k=i+1,used=v.used[0].includes(k),enabled=ready===k,b=el("button","action-btn"+(enabled?" selected":"")+(used?" used":""));
      b.type="button";b.disabled=!enabled;
      actionIcon(b,k);
      b.title=a.name+" — "+(used?"Used this round":enabled?"Play now: "+a.description:a.description);
      b.setAttribute("aria-label",enabled?"Play "+a.name:b.title);
      b.addEventListener("click",()=>{
        const current=ownView();
        if(!canPlay()||privacyLocked()||players[viewer]!=="local"||selection.action(current,selected)!==k)return;
        commitMove(viewer,k,selected.slice());
      });return b;
    }));
    $("hand-size").textContent="("+v.hand.length+")";
    $("hand").replaceChildren(...handWithArrival(v.hand,draw,viewer,id=>{
      const index=selected.indexOf(id),marked=canAct&&index>=0;
      return card(id,{selected:marked,disabled:!canAct||(!marked&&selected.length>=limit),badge:marked&&selected.length===4?(index<2?"A":"B"):null,click:event=>{
        if(!canPlay()||privacyLocked()||players[viewer]!=="local")return;
        const next=selection.toggle(ownView(),selected,id);
        if(next===selected)return;
        const focused=document.activeElement===event.currentTarget;
        selected=next;render();
        if(focused)$("hand").querySelector?.('[data-card-id="'+id+'"]')?.focus({preventScroll:true});
      }});
    }));
    $("hint").textContent=forced?"Playing final "+E.actions[forced.action].name+"…":!canAct?"":!selected.length?"Select cards, then an action.":ready===4?"Pairs A and B · tap Competition":ready?"Tap "+E.actions[ready].name:"Select or deselect cards.";
  }
  function renderChoice(v,offerStage=null,caption=""){
    const maskOffer=offerStage==="arriving"||offerStage==="departing";
    show("choice-panel",v.phase==="choose");
    if(v.phase!=="choose")return;
    const human=v.pending.actor===1&&players[viewer]==="local"&&!privacyLocked(),box=$("choice-panel"),gift=v.pending.action===3;
    box.replaceChildren(el("h2","",maskOffer?caption:human?(gift?"Choose one card":"Choose one pair"):name(v.pending.actor)+" offered"),el("p","muted small",maskOffer?"":human?"Your selection goes to your side; the opponent receives the rest.":name(1-v.pending.actor)+" to choose."));
    const grid=el("div","offer-grid");
    v.pending.groups.forEach((g,i)=>{
      const b=el("button","offer-group");b.type="button";b.disabled=!human||!canPlay();b.append(el("span","",gift?"Card "+(i+1):"Pair "+String.fromCharCode(65+i)));
      const cards=el("span","offer-cards");g.forEach(id=>cards.append(maskOffer?arrivalSlot(offerStage==="departing"):card(id)));b.append(cards);
      b.addEventListener("click",()=>{if(!canPlay()||players[viewer]!=="local"||state.phase!=="choose"||state.pending.actor===viewer)return;commitChoice(viewer,i);});grid.append(b);
    });
    box.append(grid);
  }
  function advanceRound(continuous=false){
    if(state.phase!=="roundEnd"||!canPlay()||online&&Online.nextActor(state)!==0)return;
    pauseActions();paused=!continuous;stepPending=false;
    archive.push(E.view(state,0));state=E.nextRound(state);
    afterMove();
  }
  function renderResult(v){
    const ended=v.phase==="gameOver"||v.phase==="roundEnd";show("result-panel",ended);
    if(!ended)return;
    const over=v.phase==="gameOver",s=$("result-panel");
    s.replaceChildren(el("h2","",over?(name(v.winner)==="You"?"You win!":name(v.winner)+" wins"):"Round complete"),el("p","",over?scoreText(v,v.winner)+" · All hidden cards revealed.":"Neither side has reached a winning condition. Victory markers carry over."));
    const waiting=online&&!over&&Online.nextActor(state)!==0;
    const b=el("button","primary",over?"Play again":waiting?"Waiting for opponent":localTwo()&&viewerConfirmed&&viewer===1-state.starter?seatName(viewer)+" — start next round":"Next round");b.type="button";
    b.disabled=!over&&(waiting||!canPlay());
    b.addEventListener("click",()=>{
      if(!over){advanceRound();return;}
      if(online){hostStarter=firstStarter();openOnline(true);return;}
      if(!canPlay())return;
      pauseActions();paused=true;stepPending=false;
      const starter=firstStarter();resetHistory();archive=[];neuralMoves=[];replay.clear();state=E.newGame(Math.random,starter);if(localTwo())viewerConfirmed=false;
      afterMove();
    });s.append(b);
  }
  function historyEntry(e,v,plain=false,other=null){
    const line=el("li","");
    const plainNames=suits=>suits.map(i=>E.suits[i].label+" ("+itemNames[i]+")").join(", ");
    IO.describe(e,v,text=>line.append(document.createTextNode(text)),ids=>{
      const suits=ids.map(E.suitOf).sort((a,b)=>a-b);
      if(plain)line.append(document.createTextNode(plainNames(suits)));
      else line.append(moveDisplay.suitGroup(suits,{boxed:true}));
    },names(),other,e=>{
      const display=globalThis.HanamikojiAnalysis.moveDisplay(v,{action:e.action,cards:e.groups.flat()});
      if(plain){
        const groups=display.groups.map(plainNames);
        line.append(document.createTextNode(display.label+" "+(e.action===4?groups.map(g=>"["+g+"]").join(" / "):groups[0])));
      }else line.append(moveDisplay.move(display,"history-offer-move"));
    });
    if(e.kind!=="score"&&players[e.player^viewer]==="0.6"){
      const actual=Save.actualController("0.6",neuralMoves,v.round,v.events.indexOf(e)+1);
      if(actual!=="0.6"){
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
    if($("export-dialog").open&&field.value===text)status.textContent=copied?"Copied!":"Copy the selected game code manually.";
  }
  function openExport(){
    if(privacyLocked())return;pauseSpectator();
    const status=$("export-status"),field=$("export-text"),dialog=$("export-dialog");
    field.value="";status.textContent="";
    const note=IO.neuralNote(neuralSummary(),seatName);
    $("export-provenance").textContent=note;$("export-provenance").hidden=!note;
    try{field.value=IO.exportGame(players,state,archive,selected,decisionSeed,online,neuralMoves);}
    catch(e){status.textContent=e.message||"Unable to export this match.";}
    $("export-copy").disabled=!field.value;
    dialog.showModal();if(field.value)copyExport();
  }
  function renderHistory(v){
    const list=$("history"),dialog=$("history-dialog");
    if(privacyLocked()){historyStamp=null;list.replaceChildren();return;}
    const stamp=reviewStamp();
    // Selection changes, pause/repaint and reopening must not rebuild an
    // unchanged move list or discard its focused row.
    if(sameStamp(historyStamp,stamp))return;
    historyStamp=stamp;
    const rounds=[...archive.map(r=>orient(replay.get(r.round,r.events.length,viewer).human,viewer)),v];
    const oldTop=list.scrollTop,oldLeft=list.scrollLeft||0;
    const focused=list.contains(document.activeElement)?document.activeElement.closest("button[data-step]"):null;
    const focusRound=focused?.dataset.round,focusStep=focused?.dataset.step;
    const atBottom=list.scrollHeight-list.clientHeight-oldTop<40;
    list.replaceChildren(...rounds.map(r=>{
      const block=el("section","history-round");
      const title=el("h3","",historyTitle(r)),start=el("button","replay-start","Start");
      start.type="button";start.title="Replay from the start of round "+r.round;
      start.dataset.round=r.round;start.dataset.step=0;
      start.addEventListener("click",()=>openReplay(r.round,0));
      const heading=el("div","history-round-heading");heading.append(title,start);
      block.append(heading,el("p","muted small",name(r.starter)+" started"));
      const events=el("ol","");
      const other=spectator()&&r.round===state.round?E.view(state,1):null;
      r.events.forEach((e,i)=>{
        const line=historyEntry(e,r,false,other),b=el("button","history-event");
        b.type="button";b.title="Replay this position";
        b.setAttribute("aria-label","Replay round "+r.round+", move "+(i+1)+": "+historyEntry(e,r,true,other).textContent);
        const text=el("span","history-event-text");
        text.append(...Array.from(line.childNodes));b.append(text);line.append(b);
        b.dataset.round=r.round;b.dataset.step=i+1;
        b.addEventListener("click",()=>openReplay(r.round,i+1));events.append(line);
      });
      if(r.events.length===0)events.append(el("li","empty","No actions yet."));
      block.append(events);
      // A completed round's result belongs after its scoring/reveal event.
      if(r.phase==="roundEnd"||r.phase==="gameOver"){
        block.append(el("p","muted small history-round-result",name(0)+": "+scoreText(r,0)+" · "+name(1)+": "+scoreText(r,1)));
      }
      return block;
    }));
    if(dialog.open&&scrollVisible("history")){
      // Bot turns rebuild the list; keep the user's keyboard position.
      if(focused)list.querySelector('button[data-round="'+focusRound+'"][data-step="'+focusStep+'"]')?.focus({preventScroll:true});
      list.scrollTop=atBottom&&!replayAt&&!focused?list.scrollHeight:oldTop;
      list.scrollLeft=oldLeft;
      rememberReviewScroll("history");
    }
    markReplay(false);
  }
  function markReplay(scroll){
    const list=$("history");let selectedButton=null;
    for(const b of list.querySelectorAll("[data-step]")){
      const active=!!replayAt&&Number(b.dataset.round)===replayAt.round&&Number(b.dataset.step)===replayAt.step;
      b.classList.toggle("replay-selected",active);
      if(active){
        selectedButton=b;
        b.setAttribute("aria-current","step");
        if(scroll&&list.clientHeight>0){
          const a=b.getBoundingClientRect(),r=list.getBoundingClientRect();
          if(a.top<r.top)list.scrollTop+=a.top-r.top-6;
          else if(a.bottom>r.bottom)list.scrollTop+=a.bottom-r.bottom+6;
        }
      }else b.removeAttribute("aria-current");
    }
    return selectedButton;
  }
  function replayCards(id,ids,count,description){
    const box=$(id);box.replaceChildren();
    if(ids){ids.slice().sort((a,b)=>a-b).forEach(c=>box.append(card(c)));}
    else for(let i=0;i<count;i++){
      const n=el("span","card back");n.setAttribute("role","img");n.setAttribute("aria-label",description);n.title=description;box.append(n);
    }
    if(!box.childNodes.length)box.append(el("span","empty","—"));
  }
  function captureAnalysisAnchor(){
    const panel=$("replay-panel");
    if(panel.hidden||panel.scrollTop<=0||!$("replay-analysis").open||panel.clientHeight<=0)return null;
    const viewport=panel.getBoundingClientRect(),nav=$("replay-nav").getBoundingClientRect();
    const top=Math.max(viewport.top,nav.bottom),bottom=viewport.bottom;
    // Prefer the actual selected-move result, then the nearby section
    // headings. The nodes themselves survive renderReplay().
    for(const id of ["analysis-selected","analysis-title","analysis-settings","analysis-results"]){
      const node=$(id),rect=node.getBoundingClientRect();
      if(!node.hidden&&rect.bottom>rect.top&&rect.bottom>top&&rect.top<bottom)return {panel,node,top:rect.top};
    }
    return null;
  }
  function restoreAnalysisAnchor(anchor){
    if(!anchor)return;
    const {panel,node,top}=anchor,delta=node.getBoundingClientRect().top-top;
    if(Number.isFinite(delta)&&Math.abs(delta)>.5)panel.scrollTop+=delta;
  }
  function renderReplay(){
    if(!replayAt||privacyLocked())return;
    const {round,step}=replayAt,stamp=[...reviewStamp(),round,step];
    if(sameStamp(replayStamp,stamp))return;
    const anchor=captureAnalysisAnchor(),locs=replay.locations(),i=locs.findIndex(x=>x.round===round&&x.step===step);
    const frame=replay.get(round,step,viewer,spectator());
    if(!frame)return;
    replayStamp=stamp;
    const v=orient(frame.human,viewer),b=frame.bot;
    $("replay-prev").disabled=i<=0;$("replay-next").disabled=i>=locs.length-1;
    $("replay-position").textContent="Round "+round+" · "+(step?"Move "+step:"Start")+" ("+(i+1)+"/"+locs.length+")";
    const event=v.events.at(-1),caption=$("replay-event");caption.replaceChildren();
    if(event)caption.append(...Array.from(historyEntry(event,v,false,b).childNodes));else caption.textContent=name(v.starter)+" started.";
    const phase=v.phase==="scoring"?"Before reveal":v.phase==="gameOver"?"Game over":v.phase==="roundEnd"?"Round complete":
      v.phase==="choose"?name(1-v.pending.actor)+" to choose":name(v.turn)+" to play";
    $("replay-state").textContent=phase+" · Deck: "+v.deckSize;
    renderScore("replay-human-score",v,0);renderScore("replay-bot-score",v,1);
    $("replay-board").replaceChildren(...boardColumns(v));
    $("replay-bot-actions").replaceChildren(...actionMarkers(v,1));$("replay-human-actions").replaceChildren(...actionMarkers(v,0));
    const provenance=neuralSummary();
    for(const [id,p] of [["replay-human-hand-label",0],["replay-bot-hand-label",1]]){
      const seat=p^viewer,node=$(id),label=name(p)==="You"?"Your":name(p);
      node.textContent=(spectator()?label+" · v"+shownBotVersion(seat,provenance):label+" hand"+(isBot(seat)&&players[seat]==="0.6"?" · v"+shownBotVersion(seat,provenance):""))+" ("+v.handSizes[p]+")";
      node.title=isBot(seat)?botVersionTitle(seat,provenance):"";
    }
    replayCards("replay-human-hand",v.hand,0,"");
    replayCards("replay-bot-hand",b?b.hand:null,v.handSizes[1],"Hidden opponent card");
    replayCards("replay-secret",v.secret,0,"");
    replayCards("replay-discards",v.discard,0,"");
    replayCards("replay-bot-secret",v.revealedSecrets?v.revealedSecrets[1]:b?b.secret:null,v.secretSizes[1],"Hidden opponent secret");
    replayCards("replay-bot-discards",v.revealedDiscards?v.revealedDiscards[1]:b?b.discard:null,v.discardSizes[1],"Hidden opponent discard");
    replayCards("replay-unused",frame.unused===null?null:[frame.unused],1,"Unused card");
    show("replay-offer",!!v.pending);
    if(v.pending){
      $("replay-offer-title").textContent=name(v.pending.actor)+" offered";
      $("replay-offer-groups").replaceChildren(...v.pending.groups.map(g=>{
        const box=el("div","replay-offer-group");g.forEach(id=>box.append(card(id)));return box;
      }));
    }
    analysisPanel.update({players,state,archive,replay,decisionSeed,neuralMoves,seatName},replayAt,frame.canReveal);
    restoreAnalysisAnchor(anchor);
  }
  function openReplay(round,step){
    if(privacyLocked()||!replay.get(round,step,viewer,spectator()))return;
    const opening=!replayAt;
    if(opening){
      historyScroll=$("history").scrollTop;
      historyScrollLeft=$("history").scrollLeft||0;
      rememberReviewScroll("history");
    }
    replayAt={round,step};
    const h=$("history-dialog");
    h.classList.add("history-expanded");
    $("replay-panel").hidden=false;
    $("history-replay").textContent="Hide replay";$("history-replay").setAttribute("aria-expanded","true");
    if(opening){
      $("replay-panel").scrollTop=0;$("replay-panel").scrollLeft=0;
      reviewScroll.delete("replay-panel");reviewScroll.delete("analysis-table-wrap");
    }
    renderReplay();markReplay(true);
    // The active history step is indicated by markReplay, not lingering focus.
    $("replay-panel").focus({preventScroll:true});
  }
  // The explicit Hide replay action is distinct from closing the entire
  // dialog. A new match or a private handoff additionally resets the view.
  function closeReplay(reset=false){
    if(reset)analysisPanel.reset();else analysisPanel.hide();
    const dialog=$("history-dialog"),wasExpanded=!!replayAt;
    dialog.classList.remove("history-expanded");
    $("replay-panel").hidden=true;
    $("history-replay").textContent="Replay";$("history-replay").setAttribute("aria-expanded","false");
    if(!reset&&wasExpanded&&dialog.open&&narrowHistory()){
      $("history").scrollTop=historyScroll;$("history").scrollLeft=historyScrollLeft;
      markReplay(true);
    }
    replayAt=null;replayStamp=null;markReplay(false);
  }
  function resetHistory(){
    closeReplay(true);
    historyStamp=null;historyScroll=historyScrollLeft=0;historyFocus=null;
    reviewScroll.clear();
    $("history").replaceChildren();
    for(const id of ["replay-human-hand","replay-bot-hand","replay-secret","replay-discards","replay-bot-secret","replay-bot-discards","replay-unused","replay-event","replay-offer-groups","replay-board","replay-human-actions","replay-bot-actions","replay-human-score","replay-bot-score"])$(id).replaceChildren();
    $("replay-position").textContent=$("replay-state").textContent="";
    $("replay-offer").hidden=true;
    $("replay-analysis").open=false;
    for(const id of historyScrollIds){const node=$(id);if(node){node.scrollTop=0;node.scrollLeft=0;}}
  }
  function stepReplay(delta,focusHistory=false){
    if(!replayAt||privacyLocked())return;
    const locs=replay.locations(),i=locs.findIndex(x=>x.round===replayAt.round&&x.step===replayAt.step);
    if(locs[i+delta]){replayAt=locs[i+delta];renderReplay();}
    else if(!focusHistory)return;
    const button=markReplay(true);
    if(focusHistory){
      // The history list is not rendered on narrow expanded layouts.
      // Keep keyboard navigation in Replay there instead of focusing a
      // hidden element or changing the visible pane.
      const target=!narrowHistory()&&button&&(!button.getClientRects||button.getClientRects().length)?button:$("replay-panel");
      target.focus({preventScroll:true});
    }
  }
  function updateHandover(){
    const p=actor();
    handover=localTwo()&&p!==null&&!forcedFor(p)&&(!viewerConfirmed||viewer!==p);
  }
  function syncHandover(){
    const d=$("handover-dialog");
    if(handover){
      const p=actor(),next=seatName(p),other=seatName(1-p),choosing=state.phase==="choose";
      const task=choosing?(state.pending.action===3?"choose a card":"choose a pair"):"play an action";
      $("handover-title").textContent=next+" — "+task;
      // History indexes each engine event, including choices and automatic
      // actions. Show the next event's number rather than the last completed one.
      $("handover-position").textContent="Round "+state.round+" · Move "+(state.events.length+1);
      show("handover-detail",choosing);
      $("handover-detail").textContent=choosing?other+" played "+E.actions[state.pending.action].name+". Choose "+(state.pending.action===3?"one of the three offered cards.":"one of the two offered pairs."):"";
      $("handover-instructions").textContent=other+": pass the device to "+next+".";
      $("handover-continue").textContent="I'm "+next+" — reveal my hand";
      if(!d.open&&!document.querySelector("dialog[open]"))d.showModal();
    }else if(d.open)d.close();
  }
  function showSvg(id,yes){if(yes)$(id).removeAttribute("hidden");else $(id).setAttribute("hidden","");}
  function renderPlayback(){
    show("spectator-controls",spectator());
    $("animation-toggle").setAttribute("aria-pressed",String(animations));
    $("animation-toggle").title=(animations?"Disable animations":"Enable animations")+" (A)";
    showSvg("animation-slash",!animations);
    const nextRound=state.phase==="roundEnd"&&!animating;
    $("playback-toggle").disabled=actor()===null&&(animating?paused:!nextRound);
    $("playback-toggle").title=(nextRound?"Play next round":paused?"Play":"Pause")+" (Space)";
    $("playback-label").textContent=paused?"Play":"Pause";
    $("playback-toggle").setAttribute("aria-label",nextRound?"Play next round":paused?"Play":"Pause");
    showSvg("playback-play",paused);showSvg("playback-pause",!paused);
    $("playback-step").disabled=!paused||stepPending||animating||actor()===null&&!nextRound;
    $("playback-step").title=(nextRound?"Deal next round":"Step one decision")+" (N)";
    $("playback-step").setAttribute("aria-label",nextRound?"Deal next round":"Step one decision");
  }
  function savePosition(){
    const changed=replay.record(state);
    if(changed)decisionSeed=Save.randomSeed();
    lastSaved=persist();
  }
  function render(){
    updateHandover();savePosition();
    if(animating){renderPlayback();return;}
    renderPosition(state);
  }
  // Render a presentation snapshot, never mutate the authoritative state.
  // During a flight the next observation is not yet painted or described.
  function renderPosition(position,stage=null){
    const locked=privacyLocked(),raw=orient(E.view(position,viewer),viewer),v=locked?{...raw,hand:[],secret:[],discard:[]}:raw;
    let status;
    if(v.phase==="gameOver")status=name(v.winner)+(name(v.winner)==="You"?" won the game":" wins");
    else if(v.phase==="roundEnd")status="Round scored · next round available";
    else if(handover)status="Pass to "+seatName(actor());
    else if(spectator())status=name(v.phase==="choose"?1-v.pending.actor:v.turn)+(v.phase==="choose"?" to choose":" to play")+(paused?" · Paused":"");
    else if(localTwo()){
      const p=actor(),forced=forcedFor(p);
      status=forced?seatName(p)+" · automatic "+E.actions[forced.action].name:name(0)+(v.phase==="choose"?" to choose":" to play");
    }
    else if(v.phase==="choose")status=v.pending.actor===1?"Your choice":"Opponent is choosing…";
    else status=v.turn===0?(forcedFinal(v)&&canPlay()?"Playing final action…":"Your turn"):online?"Opponent’s turn":"Opponent is thinking…";
    if(online&&v.phase!=="gameOver"&&online.mode==="live"&&!networkReady)status=networkStatus||"Connecting…";
    if(online&&online.mode==="links"&&Online.nextActor(position)===1)status="Send turn link";
    if(stage)status=stage.caption;
    $("status").textContent=status+(!lastSaved?" · Not saved":restoreIssue?" · Previous save unavailable":"");
    $("status").title=!lastSaved?"Browser storage unavailable; a reload may lose this match.":restoreIssue?"The previous match could not be restored.":"";
    restoreIssue=false;
    $("play-area").dataset.phase=v.phase;
    if(!stage)renderOnline();
    renderPlayback();
    renderBoard(v,position,stage?.draw);renderAction(v,stage?.draw);renderChoice(v,stage?.offerStage,stage?.caption);renderResult(v);
    if(locked){
      resetHistory();
      if($("history-dialog").open)$("history-dialog").close();
      replaceWithBacks("secret",raw.secretSizes[0],"Hidden secret");
      replaceWithBacks("discards",raw.discardSizes[0],"Hidden discards");
      $("export-text").value="";
    }else{replaceWithCards("secret",v.secret);replaceWithCards("discards",v.discard);}
    if(v.revealedUnused!==null||spectator())replaceWithCards("unused",[spectator()?position.removed:v.revealedUnused]);
    else replaceWithBacks("unused",1,"Unused card (face down)");
    const other=spectator()?E.view(position,1):null;
    if(v.revealedSecrets||other)replaceWithCards("bot-secret",v.revealedSecrets?v.revealedSecrets[1]:other.secret);
    else replaceWithBacks("bot-secret",v.secretSizes[1],"Opponent's unrevealed secret");
    if(v.revealedDiscards||other)replaceWithCards("bot-discards",v.revealedDiscards?v.revealedDiscards[1]:other.discard);
    else replaceWithBacks("bot-discards",v.discardSizes[1],"Opponent's face-down discard");
    if(stage?.maskSecrets){
      $("secret").replaceChildren(...v.secret.map(()=>arrivalSlot()));
      $("bot-secret").replaceChildren(...Array.from({length:v.secretSizes[1]},arrivalSlot));
    }
    if(!stage){
      renderHistory(v);
      if(replayAt&&$("history-dialog").open&&!locked)renderReplay();
      syncHandover();
    }
  }
  function canPlay(){return !joining&&!handover&&!animating&&(!online||online.mode==="links"||networkReady);}
  function schedule(){
    if(timer!==null){clearTimeout(timer);timer=null;}
    if(!canPlay()||workerJob||mainJob)return;
    const p=actor();if(p===null)return;
    const acting=state.phase==="act",target=state,step=state.events.length,run=epoch,seed=decisionSeed;
    const valid=()=>state===target&&state.events.length===step&&run===epoch&&canPlay()&&actor()===p&&(!localTwo()||!document.querySelector("dialog[open]"));
    if(players[p]==="local"){
      if(localTwo()?document.querySelector("dialog[open]"):p!==viewer)return;
      const forced=forcedFor(p);if(!forced)return;
      timer=setTimeout(()=>{timer=null;if(valid())commitMove(p,forced.action,forced.cards);},animations?200:0);
      return;
    }
    if(!isBot(p)||online||spectator()&&paused&&!stepPending)return;
    const bot=bots[players[p]];
    timer=setTimeout(async()=>{
      timer=null;if(!valid())return;
      const v=E.view(state,p),result=await decision(v,bot,acting,target,seed);
      if(!valid()||result===null||result.move===null||online||joining)return;
      const {move:m,actualController}=result;
      stepPending=false;
      if(acting)commitMove(p,m.action,m.cards,actualController);else commitChoice(p,m,actualController);
    },animations?(spectator()?80:150):0);
  }
  function pauseSpectator(){
    // Opening any dialog settles an in-flight move. Only spectators pause
    // automatic play; normal opponents can still move while a dialog is open.
    clearFireworks();
    if(spectator()){paused=true;stepPending=false;pauseActions();render();}
    else if(animating){finishAnimation();render();schedule();}
  }
  function clearFlights(){for(const n of flights)n.remove();flights=[];}
  function finishAnimation(){
    if(animationTimer!==null){clearTimeout(animationTimer);animationTimer=null;}
    clearFlights();
    for(const m of markerMotions)m.cancel?.();markerMotions=[];
    animating=false;
    if(spectator()&&actor()===null){paused=true;stepPending=false;}
  }
  function clearFireworks(){
    if(fireworksFrame!==null){window.cancelAnimationFrame(fireworksFrame);fireworksFrame=null;}
    fireworks?.remove();fireworks=null;
  }
  function celebrateWin(){
    // Only celebrate a newly animated match result, never an import/repaint.
    // Spectator wins and local human wins against a bot qualify.
    if(state.phase!=="gameOver"||!(spectator()||!online&&players[0]==="local"&&isBot(1)&&state.winner===0))return;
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
        rays.push({x:Math.cos(angle),y:Math.sin(angle),reach:radius+variation*spread});
      }
    }
    let width=0,height=0,scale=0,start=null;
    const smooth=t=>t*t*(3-2*t);
    function frame(now){
      if(fireworks!==canvas)return;
      fireworksFrame=null;
      if(!animations||document.hidden||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches){clearFireworks();return;}
      if(start===null)start=now;
      // Reuse the same canvas and particle geometry. Only the three burst
      // descriptors change at cycle boundaries, not on every frame.
      const time=now-start,nextCycle=Math.floor(time/2050),elapsed=time%2050;
      if(cycle!==nextCycle){bursts=nextBursts();cycle=nextCycle;}
      // Cap backing-store pixels as well as device-pixel ratio; a 4K or
      // high-DPI display need not rasterize a full-resolution overlay.
      const w=Math.max(1,window.innerWidth||1),h=Math.max(1,window.innerHeight||1);
      const dpr=Math.min(window.devicePixelRatio||1,1.5,Math.sqrt(1800000/(w*h)));
      if(width!==w||height!==h||scale!==dpr){
        width=w;height=h;scale=dpr;
        canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
        ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
        ctx.lineCap="round";
      }
      ctx.clearRect(0,0,width,height);
      const radius=Math.min(width*.15,height*.22),length=Math.max(3,Math.min(7,width*.0055));
      for(const [x,y,color,delay] of bursts){
        const t=(elapsed-delay)/1550;if(t<=0||t>=1)continue;
        const progress=1-Math.pow(1-t,1.65);
        const alpha=.9*(t<.14?smooth(t/.14):t>.70?smooth((1-t)/.30):1);
        const trail=length*(.35+Math.sin(Math.PI*t));
        ctx.beginPath();
        for(const ray of rays){
          const distance=radius*ray.reach*progress,px=x*width+ray.x*distance,py=y*height+ray.y*distance;
          ctx.moveTo(px,py);ctx.lineTo(px+ray.x*trail,py+ray.y*trail);
        }
        // Two strokes per burst give a soft halo without per-particle
        // shadowBlur or hundreds of opacity/compositing layers.
        ctx.strokeStyle=color;ctx.globalAlpha=alpha*.19;ctx.lineWidth=particleWidth*(5/1.8);ctx.stroke();
        ctx.globalAlpha=alpha;ctx.lineWidth=particleWidth;ctx.stroke();
      }
      ctx.globalAlpha=1;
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
  function handBox(p){return $(p===viewer?"hand":spectator()?"spectator-hand":"bot-hand");}
  function handOrigin(p,id){
    const box=handBox(p);
    return rect(box.querySelector?.('[data-card-id="'+id+'"]'))||rect(box)||rect($("deck"));
  }
  function fly(id,from,to,back=false,duration=680,delay=0,fillSlot=false){
    if(!from||!to)return;
    const n=back?el("span","card back"):card(id);
    n.classList.add("flight-card");n.setAttribute("aria-hidden","true");
    const width=Math.max(22,Math.min(72,from.width,from.height*101/138)),height=width*138/101;
    const x=from.left+(from.width-width)/2,y=from.top+(from.height-height)/2;
    n.style.left=x+"px";n.style.top=y+"px";n.style.width=width+"px";n.style.height=height+"px";
    document.body.append(n);flights.push(n);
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
  const snapshot=s=>JSON.parse(JSON.stringify(s));
  function animationOrigins(kind,p,ids){
    if(!shouldAnimate()||localTwo()&&!viewerConfirmed)return null;
    return {kind,p,ids,before:snapshot(state),from:ids.map(id=>kind==="choice"?rect($("choice-panel").querySelector?.('[data-card-id="'+id+'"]'))||rect($("choice-panel")):handOrigin(p,id))};
  }
  function animateTransition(info){
    if(!info||handover)return false;
    const {kind,p,ids,from,before}=info,base=snapshot(state);
    const scored=base.phase==="gameOver"||base.phase==="roundEnd";
    let draw=null;
    for(let q=0;q<2;q++)if(base.draws[q].length>before.draws[q].length){
      const id=base.draws[q].pop();base.hands[q]=base.hands[q].filter(c=>c!==id);base.deck.push(id);draw={player:q,id};
    }
    // The engine scores atomically; the display first shows just the public
    // allocations, then reveals Secrets and finally awards the suits.
    if(scored){base.phase="act";base.winner=null;base.owners=before.owners.slice();base.events=base.events.filter(e=>e.kind!=="score");}
    const later=(delay,fn)=>{animationTimer=setTimeout(()=>{animationTimer=null;if(!animating)return;try{fn();}catch{settleAnimation();}},delay);};
    const hold=()=>{clearFlights();renderPosition(state,{caption:scored?"Round scored":state.phase==="choose"?name((1-state.pending.actor)^viewer)+" to choose":name(state.turn^viewer)+" to play"});later(240,settleAnimation);};
    function reveal(){
      renderPosition(base,{caption:"Revealing Secrets…"});
      const origins=[rect($("secret")),rect($("bot-secret"))];
      renderPosition(base,{caption:"Revealing Secrets…",maskSecrets:true});
      for(let q=0;q<2;q++)for(const id of state.secret[q])fly(id,origins[q===viewer?0:1],tableTarget(q,id),false,460);
      later(460,()=>{
        clearFlights();
        const awarded=snapshot(base);
        awarded.table=state.table.map((cards,q)=>cards.concat(state.secret[q]));
        renderPosition(awarded,{caption:"Awarding suits…",maskSecrets:true});
        // Adjudicate in board order, leaving later markers and scores at
        // their previous values. A tied suit gets a gentle pulse, not a move.
        function award(i){
          if(i===state.owners.length){hold();return;}
          const owner=state.owners[i],tile=$("board").children[i]?.children[1],m=tile?.children[0],r=rect(m),t=rect(tile);
          if(r&&t&&m?.animate){
            const center=owner===null?t.top+t.height/2:owner===viewer?t.top+t.height-r.height/2-1:t.top+r.height/2+1;
            const frames=owner===awarded.owners[i]
              ?[{opacity:1},{opacity:.55},{opacity:1}]
              :[{translate:"0px 0px"},{translate:"0px "+(center-r.top-r.height/2)+"px"}];
            markerMotions.push(m.animate(frames,{duration:500,fill:"forwards",easing:"ease-in-out"}));
          }
          later(500,()=>{
            awarded.owners[i]=owner;
            renderPosition(awarded,{caption:"Awarding suits…",maskSecrets:true});
            award(i+1);
          });
        }
        award(0);
      });
    }
    function landed(){
      clearFlights();
      if(scored){reveal();return;}
      if(draw){
        renderPosition(base,{caption:name(draw.player^viewer)+" drawing…",draw});
        // Let the dashed destination register before moving the face-down card.
        later(140,()=>{
          const box=handBox(draw.player),slot=box.querySelector?.(".arrival-slot"),target=rect(slot)||rect(box);
          fly(draw.id,rect($("deck")),target,true,430,0,!!slot);
          later(430,hold);
        });
      }else hold();
    }
    let moving=snapshot(base),caption;
    if(kind==="choice"){
      const e=state.events.filter(e=>e.kind==="choice").at(-1);
      moving=before;caption="Allocating cards…";
      renderPosition(moving,{caption,offerStage:"departing"});
      ids.forEach((id,i)=>fly(id,from[i],tableTarget(e.taken.includes(id)?p:1-p,id),false,680,i*25));
    }else if(kind===1||kind===2){
      if(kind===1)moving.secret=before.secret;else moving.discard=before.discard;
      caption=name(p^viewer)+" · "+E.actions[kind].name;
      renderPosition(moving,{caption});
      const target=rect($(p===viewer?(kind===1?"secret":"discards"):(kind===1?"bot-secret":"bot-discards")));
      ids.forEach((id,i)=>fly(id,from[i],target,p!==viewer&&!spectator(),680,i*25));
    }else{
      caption=name(p^viewer)+" · "+E.actions[kind].name;
      renderPosition(moving,{caption,offerStage:"arriving"});
      const slots=$("choice-panel").querySelectorAll?.(".arrival-slot")??[];
      ids.forEach((id,i)=>fly(id,from[i],rect(slots[i])||rect($("choice-panel")),p!==viewer&&!spectator(),680,i*25,!!slots[i]));
    }
    later(680+Math.max(0,ids.length-1)*25,landed);return true;
  }
  function recordController(p,step,actual){
    if(players[p]==="0.6"&&["0.5","0.6"].includes(actual))neuralMoves.push([state.round,step,actual]);
  }
  function commitMove(p,action,cards,actual=null){
    const info=animationOrigins(action,p,cards),step=state.events.length+1;
    E.play(state,p,action,cards);recordController(p,step,actual);afterMove(info);
  }
  function commitChoice(p,index,actual=null){
    const info=animationOrigins("choice",p,state.pending.groups.flat()),step=state.events.length+1;
    E.choose(state,p,index);recordController(p,step,actual);afterMove(info);
  }
  function afterMove(info=null,publish=true){
    clearSelection();updateHandover();
    animating=!!info&&!handover;
    if(animating){
      savePosition();
      try{if(!animateTransition(info)){finishAnimation();render();}}catch{finishAnimation();render();}
    }else{finishAnimation();render();}
    if(publish&&online?.mode==="live")transport?.publish();
    if(!animating)schedule();
  }
  function stopTransport(){
    const previous=transport;transport=null;networkReady=false;previous?.stop();
  }
  function pauseActions(){epoch++;if(timer!==null){clearTimeout(timer);timer=null;}stopSearch();finishAnimation();clearFireworks();}
  function clearLink(){try{if(/^#(?:(?:room|turn|game)=|[23]\.)/.test(location.hash))window.history.replaceState(null,"",location.href.split("#")[0]);}catch{}}
  function shareBase(){
    if(location.protocol==="file:")return "https://jchen419.github.io/hanamikoji/";
    return location.href.split("#")[0];
  }
  function outgoingLink(){
    if(onlineSetup||joining||!online)return "";
    if(online.mode==="links")return Online.nextActor(state)!==0?shareBase()+Online.turn(online,state,archive):"";
    return shareBase()+"#room="+online.room;
  }
  function setOnlineField(value=""){
    $("online-input").value=value;onlineFieldAuto=value;
  }
  function renderOnline(){
    show("online-toggle",!!online||!!joining);
    if(online)$("online-toggle").textContent=online.mode==="links"&&Online.nextActor(state)!==0?"Send link":"Online";
    else $("online-toggle").textContent="Online";
    const setup=onlineSetup||!online,session=!setup&&!!online;
    show("online-setup",setup);show("online-session",session);
    $("online-connection").textContent=joining||session?(online?.mode==="links"&&!joining?"Turn-link mode":networkStatus||"Disconnected"):"";
    $("online-host").disabled=!!joining;$("online-join").disabled=!!joining;
    $("online-invite").hidden=!session||online.seat!==0||online.mode!=="live";
    $("online-turn").hidden=!session||online.mode!=="links";
    $("online-turn").disabled=!session||Online.nextActor(state)===0;
    if(session){
      $("online-seat").textContent=online.seat===0?"Host":"Guest";
      $("online-reconnect").hidden=online.mode!=="live";
      $("online-mode").textContent=online.mode==="live"?"Use turn links":"Use live connection";
    }
    if($("online-dialog").open){
      const field=$("online-input"),suggested=outgoingLink();
      // Never erase a pasted incoming link as the network status updates.
      if(field.value===onlineFieldAuto&&session&&!joining)setOnlineField(suggested);
      $("online-link-label").textContent=setup?"INVITATION OR TURN LINK":online.mode==="live"?"ROOM INVITATION / PASTE A LINK":suggested?"TURN LINK TO SEND / PASTE A LINK":"PASTE THE OPPONENT'S TURN LINK";
    }
  }
  function openOnline(setup=false,input=""){
    onlineSetup=setup;setOnlineField(input);$("online-message").textContent="";
    pauseSpectator();const d=$("online-dialog");if(!d.open)d.showModal();
    renderOnline();if(setup&&input)$("online-input").focus();
  }
  async function copyOnlineLink(url){
    setOnlineField(url);const out=$("online-input");out.focus();out.select();
    let copied=false;
    try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);copied=true;}}catch{}
    if(!copied)try{copied=document.execCommand("copy");}catch{}
    $("online-message").textContent=copied?"Link copied.":"Select and copy this link.";
  }
  function installMatch(r){
    resetHistory();state=r.state;archive=r.archive;replay=r.replay;players=r.players.slice();neuralMoves=r.neuralMoves??[];
    online=r.online??null;selected=r.selected;decisionSeed=r.decisionSeed;restoreIssue=false;
    viewer=0;viewerConfirmed=!localTwo();paused=true;stepPending=false;handover=false;
  }
  function ensureCompatible(r){
    if(!online||!r.online||online.room!==r.online.room)return;
    if(online.seat!==r.online.seat)throw Error("This link is for the other player. Open it in their browser.");
    const order=Online.compare(Online.canonical(online,state,archive),Online.canonical(r.online,r.state,r.archive));
    if(order<0)throw Error("This link or save is older than your current game.");
  }
  function acceptImport(r){
    ensureCompatible(r);
    pauseActions();stopTransport();joining=null;installMatch(r);networkStatus="";
    clearLink();render();if(online?.mode==="live"&&state.phase!=="gameOver")startTransport(online);else schedule();
  }
  function finishImport(dialogId){
    $(dialogId).close();
    if(state.phase==="gameOver"){
      openHistory();
      const first=replay.locations()[0];
      if(first)openReplay(first.round,first.step);
    }else if($("history-dialog").open)$("history-dialog").close();
    syncHandover();schedule();
  }
  function startTransport(meta){
    stopTransport();pauseActions();
    networkStatus="Connecting…";
    let channel;
    channel=globalThis.HanamikojiPeer.create(meta,{
      snapshot:()=>online&&online.room===meta.room&&online.seat===meta.seat?Online.canonical(online,state,archive):null,
      receive:rounds=>{
        const r=Online.fromCanonical(meta,rounds),canonical=Online.canonical(meta,r.state,r.archive);
        if(joining){
          if(joining.room!==meta.room)throw Error("Wrong room.");
          installMatch(r);joining=null;onlineSetup=false;clearLink();
          $("online-dialog").close();render();return;
        }
        if(!online||online.room!==meta.room||online.seat!==meta.seat)throw Error("Wrong game.");
        const order=Online.compare(Online.canonical(online,state,archive),canonical);
        if(order>0){
          const interrupted=animating;pauseActions();if(interrupted)render();
          let info=null;
          if(r.state.round===state.round){
            const added=r.state.events.slice(state.events.length).filter(e=>e.kind!=="score");
            if(added.length===1){
              const e=added[0];
              if(e.kind==="choice")info=animationOrigins("choice",e.player,state.pending?.groups.flat()??[]);
              else if(e.kind==="offer")info=animationOrigins(e.action,e.player,e.groups.flat());
              else if(e.kind==="hidden")info=animationOrigins(e.action,e.player,(e.action===1?r.state.secret:r.state.discard)[e.player]);
            }
          }
          state=r.state;archive=r.archive;replay=r.replay;afterMove(info,false);
        }
      },
      status:(message,ready)=>{
        if(transport!==channel)return;
        networkStatus=message;networkReady=ready;render();schedule();
      }
    });
    transport=channel;render();channel.start();
  }
  function hostOnline(){
    if(joining)return;
    pauseActions();stopTransport();resetHistory();online={room:Online.newRoom(),seat:0,mode:"live"};
    players=["local","remote"];viewer=0;viewerConfirmed=true;handover=false;paused=true;stepPending=false;state=E.newGame(Math.random,hostStarter);archive=[];neuralMoves=[];replay=globalThis.HanamikojiReplay.create();clearSelection();
    onlineSetup=false;setOnlineField();clearLink();$("online-message").textContent="Share the invitation with one opponent.";
    startTransport(online);
  }
  function joinOnline(){
    if(joining)return;
    const text=$("online-input").value.trim(),room=Online.invitation(text);
    if(!room){
      try{
        const r=IO.restore(text);if(!r.online)throw Error("This is a bot game. Use Import from the main toolbar.");
        acceptImport(r);onlineSetup=false;finishImport("online-dialog");
      }catch(err){$("online-message").textContent=err.message;}
      return;
    }
    if(online?.room===room){
      if(online.seat===0){$("online-message").textContent="This is your host invitation. Send it to your opponent.";return;}
      online.mode="live";onlineSetup=false;setOnlineField();clearLink();startTransport(online);return;
    }
    joining={room,seat:1,mode:"live"};$("online-message").textContent="Your current game is kept until the host connects.";
    startTransport(joining);
  }
  $("online-toggle").addEventListener("click",()=>openOnline(!online));
  $("online-host").addEventListener("click",hostOnline);
  $("online-join").addEventListener("click",joinOnline);
  $("online-invite").addEventListener("click",()=>{if(online?.seat===0)copyOnlineLink(shareBase()+"#room="+online.room);});
  $("online-turn").addEventListener("click",()=>{if(online?.mode==="links"&&Online.nextActor(state)!==0)copyOnlineLink(shareBase()+Online.turn(online,state,archive));});
  $("online-reconnect").addEventListener("click",()=>{if(online?.mode==="live")startTransport(online);});
  $("online-mode").addEventListener("click",()=>{
    if(!online||joining)return;
    setOnlineField();
    if(online.mode==="live"){
      stopTransport();online.mode="links";networkStatus="";$("online-message").textContent="Play your turn and send the resulting link. Do not play the same game in multiple tabs.";render();schedule();
    }else{online.mode="live";$("online-message").textContent="Your opponent must also choose live connection.";startTransport(online);}
  });
  $("online-dialog").addEventListener("close",()=>{
    if(!joining)return;
    joining=null;stopTransport();networkStatus="";
    if(online?.mode==="live"&&state.phase!=="gameOver")startTransport(online);else{render();schedule();}
  });
  function handleGameLink(){
    const hash=location.hash;
    if(!/^#(?:(?:room|turn|game)=|[23]\.)/.test(hash))return;
    if(document.querySelector("dialog[open]"))return;
    if(/^#(?:game=|[23]\.)/.test(hash))openImport(location.href);else openOnline(true,location.href);
  }
  window.addEventListener("hashchange",handleGameLink);

  function updatePlayerMenus(){
    const a=$("player-1"),b=$("player-2"),both=a.value==="local"&&b.value==="local";
    for(const [i,x] of [a,b].entries()){
      const opt=x.querySelector?.('option[value="local"]');if(opt)opt.textContent=both?"Player "+(i+1)+" (local)":"You";
    }
    const remote=[a.value,b.value].includes("remote"),valid=!remote||[a.value,b.value].filter(x=>x==="local").length===1;
    $("start-game").disabled=!valid;$("player-mode-hint").textContent=!valid?"An online opponent must play against you.":both?"Local two-player · pass the device between decisions.":remote?"Online match · invite or join a friend.":Object.hasOwn(bots,a.value)&&Object.hasOwn(bots,b.value)?"Spectator mode · starts paused.":"";$("player-mode-hint").hidden=!$("player-mode-hint").textContent;
  }
  $("new-game").addEventListener("click",()=>{
    pauseSpectator();const p=orderedPlayers();
    $("player-1").value=p[0];$("player-2").value=p[1];updatePlayerMenus();
    $("new-game-warning").hidden=state.phase==="gameOver";
    $("new-game-dialog").showModal();
  });
  for(const id of ["player-1","player-2"])$(id).addEventListener("change",updatePlayerMenus);
  $("swap-players").addEventListener("click",()=>{const a=$("player-1"),b=$("player-2");[a.value,b.value]=[b.value,a.value];updatePlayerMenus();});
  $("start-game").addEventListener("click",()=>{
    const order=[$("player-1").value,$("player-2").value],c=config(order);
    if(!Save.validPlayers(c.players))return;
    try{localStorage.setItem(preferenceKey,JSON.stringify(order));}catch{}
    if(order.includes("remote")){hostStarter=c.starter;$("new-game-dialog").close();openOnline(true);return;}
    pauseActions();stopTransport();joining=online=null;networkStatus="";
    players=c.players;viewer=0;viewerConfirmed=!localTwo();paused=true;stepPending=false;handover=false;
    resetHistory();archive=[];neuralMoves=[];replay=globalThis.HanamikojiReplay.create();state=E.newGame(Math.random,c.starter);clearSelection();
    $("new-game-dialog").close();render();schedule();
  });
  $("handover-dialog").addEventListener("cancel",e=>e.preventDefault());
  $("handover-continue").addEventListener("click",()=>{
    if(!handover||actor()===null)return;
    viewer=actor();viewerConfirmed=true;handover=false;$("handover-dialog").close();render();schedule();
  });
  $("animation-toggle").addEventListener("click",()=>{
    animations=!animations;try{localStorage.setItem("hanamikoji.animations",animations?"on":"off");}catch{}
    if(!animations)clearFireworks();
    if(!animations&&animating){finishAnimation();render();schedule();}else renderPlayback();
  });
  $("playback-toggle").addEventListener("click",()=>{
    if(!spectator()||$("playback-toggle").disabled)return;
    if(state.phase==="roundEnd"&&!animating){advanceRound(true);return;}
    if(paused){paused=false;stepPending=false;render();schedule();}
    else pauseSpectator();
  });
  $("playback-step").addEventListener("click",()=>{
    if(!spectator()||$("playback-step").disabled)return;
    if(state.phase==="roundEnd"){advanceRound();return;}
    stepPending=true;renderPlayback();schedule();
  });
  $("rules-toggle").addEventListener("click",()=>{pauseSpectator();$("rules").showModal();});
  function openHistory(){
    if(privacyLocked())return;
    const dialog=$("history-dialog");
    if(dialog.open)return;
    pauseSpectator();
    dialog.showModal();
    // Refresh only if the game actually advanced while hidden. A still-valid
    // report, its disclosures, and the selected replay frame stay mounted.
    if(replayAt)renderReplay();
    const focus=historyFocus&&dialog.contains(historyFocus)&&(!historyFocus.getClientRects||historyFocus.getClientRects().length)?historyFocus:replayAt?$("replay-panel"):$("history").querySelector(".replay-start");
    focus?.focus({preventScroll:true});
    for(const id of historyScrollIds)restoreReviewScroll(id);
  }
  function editingText(target){
    return !!target?.closest?.("textarea,input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),select,[contenteditable]:not([contenteditable=false])");
  }
  $("history-toggle").addEventListener("click",openHistory);
  // Dismiss without intercepting the underlying click, including controls.
  document.addEventListener("click",()=>{if(fireworks)clearFireworks();},true);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)clearFireworks();});
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&fireworks){clearFireworks();return;}
    if(e.defaultPrevented||e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||editingText(e.target))return;
    const key=e.key.toLowerCase();
    if(key==="a"||key==="m"){
      e.preventDefault();$(key==="a"?"animation-toggle":"music-toggle").click();return;
    }
    if(document.querySelector("dialog[open]"))return;
    if(key==="h"){e.preventDefault();openHistory();}
    else if(spectator()&&(key===" "||key==="n")){
      e.preventDefault();const control=$(key===" "?"playback-toggle":"playback-step");if(!control.disabled)control.click();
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
    if(Online.invitation(text)){$("import-dialog").close();openOnline(true,text);return;}
    try{acceptImport(IO.restore(text));}
    catch(e){$("import-status").textContent=e.message||"Unable to import this match.";return;}
    $("import-text").value="";$("import-status").textContent="";
    finishImport("import-dialog");
  });
  $("history-replay").addEventListener("click",()=>{
    if(replayAt){closeReplay();return;}
    const last=replay.locations().at(-1);if(last)openReplay(last.round,last.step);
  });
  $("replay-prev").addEventListener("click",()=>stepReplay(-1));
  $("replay-next").addEventListener("click",()=>stepReplay(1));
  $("history-close").addEventListener("click",dismissHistory);
  $("history-dialog").addEventListener("cancel",e=>{e.preventDefault();dismissHistory();});
  $("history-dialog").addEventListener("close",()=>{syncHandover();schedule();});
  for(const id of historyScrollIds)if(id!=="analysis-ranking-wrap")$(id)?.addEventListener("scroll",()=>rememberReviewScroll(id));
  // Restore a nested table offset even if its disclosure was closed when
  // the dialog was reopened.
  for(const id of ["replay-analysis","analysis-results"])$(id).addEventListener("toggle",()=>{
    restoreReviewScroll("analysis-table-wrap");restoreReviewScroll("analysis-ranking-wrap");
  });
  for(const id of ["new-game-dialog","rules","import-dialog","export-dialog"])$(id).addEventListener("close",()=>{syncHandover();schedule();});
  // Disabling or hiding a focused Analysis control can leave the native
  // dialog open but move activeElement to body. Such key events never pass
  // through the dialog. Capture the replay shortcut at the document instead.
  document.addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    if(!$("history-dialog").open||!replayAt||privacyLocked()||
      (e.key!=="ArrowLeft"&&e.key!=="ArrowRight"))return;
    e.preventDefault();
    stepReplay(e.key==="ArrowRight"?1:-1,true);
  },true);
  $("history-dialog").addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||editingText(e.target)||e.target?.closest?.("#replay-analysis"))return;
    const delta=e.key==="ArrowRight"||e.key==="ArrowDown"?1:e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:0;
    const jumpKey=["Home","End","PageUp","PageDown"].includes(e.key);
    if(!delta&&!jumpKey)return;
    e.preventDefault();
    if(replayAt&&!jumpKey){stepReplay(delta,true);return;}
    const list=$("history"),button=e.target.closest?.("button[data-step]")||list.querySelector(".replay-start");
    const focused=button&&list.contains(button)?{round:Number(button.dataset.round),step:Number(button.dataset.step)}:null;
    const target=jumpKey?globalThis.HanamikojiReplay.jump(replay.locations(),replayAt??focused,e.key):delta>0?focused:null;
    if(target)openReplay(target.round,target.step);
  },true);
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).close()));
  // Side windows use the actual panel edge, including scrollbar and narrow layouts.
  const boardPanel=document.querySelector(".shell .board-panel");
  function measureLanterns(){
    const r=boardPanel.getBoundingClientRect(),root=document.documentElement;
    root.style.setProperty("--side-gutter",Math.max(0,Math.min(r.left,root.clientWidth-r.right))+"px");
    root.style.setProperty("--board-height",Math.max(0,r.height)+"px");
  }
  if(boardPanel){window.addEventListener("resize",measureLanterns);if(typeof ResizeObserver==="function")new ResizeObserver(measureLanterns).observe(boardPanel);measureLanterns();}
  render();if(online?.mode==="live"&&state.phase!=="gameOver")startTransport(online);else schedule();
  handleGameLink();
})();
