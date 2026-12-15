"use strict";
(function appMain(){
  "use strict";
  const E=globalThis.Hanamikoji,forcedFinal=globalThis.HanamikojiForcedAction,selection=globalThis.HanamikojiSelection;
  const bots={"0.1":globalThis.HanamikojiBotV01,"0.2":globalThis.HanamikojiBotV02,"0.3":globalThis.HanamikojiBotV03,"0.4":globalThis.HanamikojiBotV04,"0.5":globalThis.HanamikojiBotV05};
  const $=id=>document.getElementById(id),preferenceKey="hanamikoji.opponent";
  const Save=globalThis.HanamikojiSave;
  let level="0.5",restored=null,restoreIssue=false;
  try{
    const saved=localStorage.getItem(preferenceKey);if(Object.hasOwn(bots,saved))level=saved;
    const match=localStorage.getItem(Save.key);
    if(match!==null)restored=Save.restore(match);
  }catch{restoreIssue=true;}
  if(restored)level=restored.level;
  let B=bots[level],state=restored?restored.state:E.newGame(),
    selected=restored?.selected??[],timer=null,archive=restored?.archive??[],decisionSeed=restored?.decisionSeed??Save.randomSeed();
  const replay=restored?.replay??globalThis.HanamikojiReplay.create();
  function persist(){
    try{
      localStorage.setItem(Save.key,Save.encode(level,state,archive,null,selected,decisionSeed));
      return true;
    }catch{return false;}
  }
  let replayAt=null,historyScroll=0;
  const narrowHistory=()=>typeof window.matchMedia==="function"&&window.matchMedia("(max-width:759px)").matches;
  let worker=null,workerJob=null,workerDisabled=false,requestId=0;
  function stopSearch(){
    const job=workerJob;workerJob=null;
    if(worker){worker.terminate();worker=null;}
    if(job)job.resolve(null);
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
          worker=new Worker("bot-worker.js?v=1.0.8");
          worker.onmessage=e=>{
            const job=workerJob;if(!job||e.data.id!==job.id)return;
            workerJob=null;
            if(e.data.error)job.reject(new Error(e.data.error));else job.resolve(e.data.move);
          };
          worker.onerror=workerFailure;
          worker.onmessageerror=workerFailure;
        }
        const id=++requestId;
        workerJob={id,resolve,reject};
        worker.postMessage({id,view:v,seed,version});
      }catch(e){workerFailure();reject(e);}
    });
  }
  async function decision(v,bot,acting,target,seed){
    if((bot===bots["0.3"]||bot===bots["0.4"]||bot===bots["0.5"])&&!workerDisabled&&typeof Worker==="function"){
      const version=bot===bots["0.5"]?"0.5":bot===bots["0.4"]?"0.4":"0.3";
      try{return await workerDecision(v,seed,version);}catch(e){workerFailure();if(state!==target)return null;}
    }
    const rng=Save.rng(seed);
    return acting?bot.move(v,rng):bot.choose(v,rng);
  }
  const palette=["#c5ad53","#b09bc7","#ba5443","#d99b45","#7d9fc9","#87ae55","#d9a0c1"];
  const itemNames=["Scroll","Flute","Fan","Shamisen","Umbrella","Tea set","Flowers"];
  function actionIcon(n,k){n.style.setProperty("--action-position",((k-1)*100/3)+"%");}
  function paint(node,index){node.style.setProperty("--suit",palette[index]);node.style.setProperty("--art-position",(index*100/6)+"%");}
  const name=p=>p===0?"You":"Opponent";
  const labels=cards=>cards.map(id=>itemNames[E.suitOf(id)]).join(", ");
  function el(tag,cls,txt){const node=document.createElement(tag);if(cls)node.className=cls;if(txt!==undefined)node.textContent=txt;return node;}
  function card(id,opts={}){
    const s=E.suits[E.suitOf(id)],n=el(opts.click?"button":"span","card"+(opts.mini?" mini":"")+(opts.selected?" selected":"")+(opts.badge?" pair-"+opts.badge.toLowerCase():""));
    paint(n,E.suitOf(id));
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
  function scoreText(v,p){const s=v.scores[p];return s.favors+" favor"+(s.favors===1?"":"s")+" · "+s.points+" pts";}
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
    m.title=o===null?"Neutral":o===0?"Your favor":"Opponent's favor";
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
  function renderBoard(v){
    $("bot-version").textContent="· v"+level;$("bot-version").title=B.name;
    $("round").textContent=v.round;$("deck").textContent=v.deckSize;
    $("bot-hand").textContent="("+v.handSizes[1]+")";
    renderScore("bot-score",v,1);renderScore("human-score",v,0);
    $("bot-actions").replaceChildren(...actionMarkers(v,1));
    $("board").replaceChildren(...boardColumns(v));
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
      col.setAttribute("aria-label",itemNames[i]+" ("+s.value+"): opponent "+opp[i]+", you "+own[i]+", favor "+(v.owners[i]===null?"neutral":name(v.owners[i])));
      return col;
    });
  }
  function renderAction(v){
    const forced=forcedFinal(v),canAct=v.phase==="act"&&v.turn===0&&!forced;
    const limit=selection.limit(v),ready=selection.action(v,selected);
    show("action-panel",v.phase==="act"||v.phase==="choose");
    $("actions").replaceChildren(...E.actions.slice(1).map((a,i)=>{
      const k=i+1,used=v.used[0].includes(k),enabled=ready===k,b=el("button","action-btn"+(enabled?" selected":"")+(used?" used":""));
      b.type="button";b.disabled=!enabled;
      actionIcon(b,k);
      b.title=a.name+" — "+(used?"Used this round":enabled?"Play now: "+a.description:a.description);
      b.setAttribute("aria-label",enabled?"Play "+a.name:b.title);
      b.addEventListener("click",()=>{
        const current=E.view(state,0);
        if(selection.action(current,selected)!==k)return;
        E.play(state,0,k,selected.slice());clearSelection();render();schedule();
      });return b;
    }));
    $("hand-size").textContent="("+v.hand.length+")";
    $("hand").replaceChildren(...v.hand.slice().sort((a,b)=>a-b).map((id,i)=>{
      const index=selected.indexOf(id),marked=canAct&&index>=0;
      return card(id,{selected:marked,disabled:!canAct||(!marked&&selected.length>=limit),badge:marked&&selected.length===4?(index<2?"A":"B"):null,click:event=>{
        const next=selection.toggle(E.view(state,0),selected,id);
        if(next===selected)return;
        const focused=document.activeElement===event.currentTarget;
        selected=next;render();
        if(focused)$("hand").children[i]?.focus({preventScroll:true});
      }});
    }));
    $("hint").textContent=forced?"Playing final "+E.actions[forced.action].name+"…":!canAct?"":!selected.length?"Select cards, then an action.":ready===4?"Pairs A and B · tap Competition":ready?"Tap "+E.actions[ready].name:"Select or deselect cards.";
  }
  function renderChoice(v){
    show("choice-panel",v.phase==="choose");
    if(v.phase!=="choose")return;
    const human=v.pending.actor===1,box=$("choice-panel"),gift=v.pending.action===3;
    box.replaceChildren(el("h2","",human?(gift?"Choose one card":"Choose one pair"):"Your offer"),el("p","muted small",human?"Your selection goes to your side; the opponent receives the rest.":"The opponent is choosing what to take."));
    const grid=el("div","offer-grid");
    v.pending.groups.forEach((g,i)=>{
      const b=el("button","offer-group");b.type="button";b.disabled=!human;b.append(el("span","",gift?"Card "+(i+1):"Pair "+String.fromCharCode(65+i)));
      const cards=el("span","offer-cards");g.forEach(id=>cards.append(card(id)));b.append(cards);
      b.addEventListener("click",()=>{E.choose(state,0,i);clearSelection();render();schedule();});grid.append(b);
    });
    box.append(grid);
  }
  function renderResult(v){
    const ended=v.phase==="gameOver"||v.phase==="roundEnd";show("result-panel",ended);
    if(!ended)return;
    const won=v.winner===0,over=v.phase==="gameOver",s=$("result-panel");
    s.replaceChildren(el("h2","",over?(won?"You win!":"Opponent wins"):"Round complete"),el("p","",over?scoreText(v,v.winner)+" · All hidden cards revealed.":"Neither side has reached a winning condition. Favor markers carry over."));
    const b=el("button","primary",over?"Play again":"Next round");b.type="button";
    b.addEventListener("click",()=>{
      if(over){archive=[];replay.clear();closeReplay();state=E.newGame();}
      else{archive.push(E.view(state,0));state=E.nextRound(state);}
      clearSelection();render();schedule();
    });s.append(b);
  }
  function historyCards(cards){
    const group=el("span","history-cards");
    for(const id of cards)group.append(counter(E.suitOf(id)));
    return group;
  }
  const cardText=ids=>ids.map(id=>{const i=E.suitOf(id);return E.suits[i].label+" ("+itemNames[i]+")";}).join(", ");
  function historyEntry(e,v,plain=false){
    const subject=e.player===0?"You":"Opponent",line=el("li","");
    const words=text=>line.append(document.createTextNode(text));
    const cards=ids=>{
      if(plain)words(cardText(ids));
      else line.append(historyCards(ids));
    };
    if(e.kind==="hidden"){
      words(subject+" played "+E.actions[e.action].name);
      if(e.player===0){words(": ");cards(e.action===1?v.secret:v.discard);}
      words(".");
    }else if(e.kind==="offer"){
      words(subject+" offered ");
      e.groups.forEach((g,i)=>{
        if(i)words(" / ");
        words("[");cards(g);words("]");
      });words(".");
    }else if(e.kind==="choice"){
      words(subject+" took ");cards(e.taken);
      words("; "+(e.player===0?"opponent":"you")+" received ");cards(e.given);words(".");
    }else if(e.kind==="score"){
      words("Secrets: you ");cards(v.revealedSecrets[0]);words("; opponent ");cards(v.revealedSecrets[1]);words(". Discards: you ");cards(v.revealedDiscards[0]);words("; opponent ");cards(v.revealedDiscards[1]);words(". Unused: ");cards([v.revealedUnused]);words(".");
    }
    return line;
  }
  const roundComplete=r=>r.phase==="gameOver"||r.phase==="roundEnd";
  const historyTitle=r=>"Round "+r.round+(roundComplete(r)?" · Complete":" · In progress");
  const historySummary=r=>name(r.starter)+" started"+(roundComplete(r)?" · You: "+scoreText(r,0)+" · Bot: "+scoreText(r,1):"");
  function historyText(v){
    const heading="Hanamikoji · v1.1.0"+(B.name?" · Bot: "+B.name:"");
    const rounds=[...archive,v].map(r=>[
      historyTitle(r),historySummary(r),
      ...(r.events.length?r.events.map((e,i)=>(i+1)+". "+historyEntry(e,r,true).textContent):["No actions yet."]),
      ...(r.revealedDeal?["Initial hands (6 cards each):", "You: "+cardText(r.revealedDeal.initialHands[0]),"Bot: "+cardText(r.revealedDeal.initialHands[1]),"Draw order (one card per turn; first draw included):","You: "+cardText(r.revealedDeal.draws[0]),"Bot: "+cardText(r.revealedDeal.draws[1])]:[])
    ].join("\n"));
    return [heading,...rounds].join("\n\n");
  }
  async function copyHistory(){
    const button=$("history-copy"),status=$("history-copy-status"),manual=$("history-copy-text");
    const text=historyText(E.view(state,0));
    manual.hidden=true;manual.value="";status.textContent="";
    let copied=false;
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText){
        await navigator.clipboard.writeText(text);copied=true;
      }
    }catch{}
    if(!copied){
      manual.value=text;manual.hidden=false;manual.focus();manual.select();
      manual.setSelectionRange(0,text.length);
      try{copied=document.execCommand("copy");}catch{}
      if(copied){manual.hidden=true;manual.value="";button.focus();}
    }
    status.textContent=copied?"Copied!":"Copy the selected text manually.";
  }
  function renderHistory(v){
    const list=$("history"),rounds=[...archive,v],dialog=$("history-dialog");
    const oldTop=list.scrollTop;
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
      block.append(heading,el("p","muted small",historySummary(r)));
      const events=el("ol","");
      r.events.forEach((e,i)=>{
        const line=historyEntry(e,r),b=el("button","history-event");
        b.type="button";b.title="Replay this position";
        b.setAttribute("aria-label","Replay round "+r.round+", move "+(i+1)+": "+historyEntry(e,r,true).textContent);
        const text=el("span","history-event-text");
        text.append(...Array.from(line.childNodes));b.append(text);line.append(b);
        b.dataset.round=r.round;b.dataset.step=i+1;
        b.addEventListener("click",()=>openReplay(r.round,i+1));events.append(line);
      });
      if(r.events.length===0)events.append(el("li","empty","No actions yet."));
      block.append(events);
      return block;
    }));
    if(dialog.open){
      // Bot turns rebuild the list; keep the user's keyboard position.
      if(focused)list.querySelector('button[data-round="'+focusRound+'"][data-step="'+focusStep+'"]')?.focus({preventScroll:true});
      list.scrollTop=atBottom&&!replayAt&&!focused?list.scrollHeight:oldTop;
    }
    markReplay(false);
  }
  function markReplay(scroll){
    const list=$("history");
    for(const b of list.querySelectorAll("[data-step]")){
      const active=!!replayAt&&Number(b.dataset.round)===replayAt.round&&Number(b.dataset.step)===replayAt.step;
      b.classList.toggle("replay-selected",active);
      if(active){
        b.setAttribute("aria-current","step");
        if(scroll&&list.clientHeight>0){
          const a=b.getBoundingClientRect(),r=list.getBoundingClientRect();
          if(a.top<r.top)list.scrollTop+=a.top-r.top-6;
          else if(a.bottom>r.bottom)list.scrollTop+=a.bottom-r.bottom+6;
        }
      }else b.removeAttribute("aria-current");
    }
  }
  function replayCards(id,ids,count,description){
    const box=$(id);box.replaceChildren();
    if(ids){ids.slice().sort((a,b)=>a-b).forEach(c=>box.append(card(c)));}
    else for(let i=0;i<count;i++){
      const n=el("span","card back");n.setAttribute("role","img");n.setAttribute("aria-label",description);n.title=description;box.append(n);
    }
    if(!box.childNodes.length)box.append(el("span","empty","—"));
  }
  function renderReplay(){
    if(!replayAt)return;
    const {round,step}=replayAt,locs=replay.locations(),i=locs.findIndex(x=>x.round===round&&x.step===step);
    let frame=replay.get(round,step,$("replay-reveal").checked);
    if(!frame)return;
    const v=frame.human,b=frame.bot;
    $("replay-reveal").disabled=!frame.canReveal;
    if(!frame.canReveal)$("replay-reveal").checked=false;
    $("replay-reveal").title=frame.canReveal?"Show the opponent's cards at this position":"Opponent cards stay hidden until this round ends.";
    $("replay-prev").disabled=i<=0;$("replay-next").disabled=i>=locs.length-1;
    $("replay-position").textContent="Round "+round+" · "+(step?"Move "+step:"Start")+" ("+(i+1)+"/"+locs.length+")";
    const event=v.events.at(-1),caption=$("replay-event");caption.replaceChildren();
    if(event)caption.append(...Array.from(historyEntry(event,v).childNodes));else caption.textContent=name(v.starter)+" started.";
    const phase=v.phase==="scoring"?"Before reveal":v.phase==="gameOver"?"Game over":v.phase==="roundEnd"?"Round complete":
      v.phase==="choose"?name(1-v.pending.actor)+" to choose":name(v.turn)+" to play";
    $("replay-state").textContent=phase+" · Deck: "+v.deckSize;
    renderScore("replay-human-score",v,0);renderScore("replay-bot-score",v,1);
    $("replay-board").replaceChildren(...boardColumns(v));
    $("replay-bot-actions").replaceChildren(...actionMarkers(v,1));$("replay-human-actions").replaceChildren(...actionMarkers(v,0));
    $("replay-human-hand-label").textContent="Your hand ("+v.handSizes[0]+")";
    $("replay-bot-hand-label").textContent="Opponent hand ("+v.handSizes[1]+")";
    replayCards("replay-human-hand",v.hand,0,"");
    replayCards("replay-bot-hand",b?b.hand:null,v.handSizes[1],"Hidden opponent card");
    replayCards("replay-secret",v.secret,0,"");
    replayCards("replay-discards",v.discard,0,"");
    replayCards("replay-bot-secret",v.revealedSecrets?v.revealedSecrets[1]:b?b.secret:null,v.secretSizes[1],"Hidden opponent secret");
    replayCards("replay-bot-discards",v.revealedDiscards?v.revealedDiscards[1]:b?b.discard:null,v.discardSizes[1],"Hidden opponent discard");
    replayCards("replay-unused",v.revealedUnused===null?null:[v.revealedUnused],1,"Unused card");
    show("replay-offer",!!v.pending);
    if(v.pending){
      $("replay-offer-title").textContent=name(v.pending.actor)+" offered";
      $("replay-offer-groups").replaceChildren(...v.pending.groups.map(g=>{
        const box=el("div","replay-offer-group");g.forEach(id=>box.append(card(id)));return box;
      }));
    }
  }
  function openReplay(round,step){
    if(!replay.get(round,step))return;
    const opening=!replayAt;
    if(opening){$("replay-reveal").checked=false;historyScroll=$("history").scrollTop;}
    replayAt={round,step};
    const h=$("history-dialog");
    h.classList.add("history-expanded");
    $("replay-panel").hidden=false;
    $("history-replay").textContent="Hide replay";$("history-replay").setAttribute("aria-expanded","true");
    if(opening)$("replay-panel").scrollTop=0;
    renderReplay();markReplay(true);
    // The active history step is indicated by markReplay, not lingering focus.
    $("replay-panel").focus({preventScroll:true});
  }
  function closeReplay(){
    const dialog=$("history-dialog"),wasExpanded=!!replayAt;
    dialog.classList.remove("history-expanded");
    $("replay-panel").hidden=true;$("replay-reveal").checked=false;
    $("history-replay").textContent="Replay";$("history-replay").setAttribute("aria-expanded","false");
    if(wasExpanded&&dialog.open&&narrowHistory()){
      $("history").scrollTop=historyScroll;markReplay(true);
    }
    replayAt=null;markReplay(false);
  }
  function stepReplay(delta){
    if(!replayAt)return;
    const locs=replay.locations(),i=locs.findIndex(x=>x.round===replayAt.round&&x.step===replayAt.step);
    if(locs[i+delta]){replayAt=locs[i+delta];renderReplay();markReplay(true);}
  }
  function render(){
    const changed=replay.record(state);
    if(changed)decisionSeed=Save.randomSeed();
    const saved=persist(),v=E.view(state,0);
    let status;
    if(v.phase==="gameOver")status=v.winner===0?"You won the game":"Opponent won the game";
    else if(v.phase==="roundEnd")status="Round scored · next round available";
    else if(v.phase==="choose")status=v.pending.actor===1?"Your choice":"Opponent is choosing…";
    else status=v.turn===0?(forcedFinal(v)?"Playing final action…":"Your turn"):"Opponent is thinking…";
    $("status").textContent=status+(!saved?" · Not saved":restoreIssue?" · Previous save unavailable":"");
    $("status").title=!saved?"Browser storage unavailable; a reload may lose this match.":restoreIssue?"The previous match could not be restored.":"Match saved locally";
    restoreIssue=false;
    $("play-area").dataset.phase=v.phase;
    renderBoard(v);renderAction(v);renderChoice(v);renderResult(v);
    replaceWithCards("secret",v.secret);replaceWithCards("discards",v.discard);
    if(v.revealedUnused!==null)replaceWithCards("unused",[v.revealedUnused]);
    else replaceWithBacks("unused",1,"Unused card (face down)");
    if(v.revealedSecrets)replaceWithCards("bot-secret",v.revealedSecrets[1]);
    else replaceWithBacks("bot-secret",v.secretSizes[1],"Opponent's unrevealed secret");
    if(v.revealedDiscards)replaceWithCards("bot-discards",v.revealedDiscards[1]);
    else replaceWithBacks("bot-discards",v.discardSizes[1],"Opponent's face-down discard");
    renderHistory(v);
    if(changed&&replayAt&&$("history-dialog").open)renderReplay();
  }
  function schedule(){
    if(timer!==null){clearTimeout(timer);timer=null;}
    const forced=forcedFinal(E.view(state,0));
    if(forced){
      const target=state,step=state.events.length;
      timer=setTimeout(()=>{
        timer=null;if(state!==target||state.events.length!==step)return;
        const m=forcedFinal(E.view(state,0));if(!m)return;
        E.play(state,0,m.action,m.cards);clearSelection();render();schedule();
      },300);
      return;
    }
    const acting=state.phase==="act"&&state.turn===1,choosing=state.phase==="choose"&&state.pending.actor===0;
    if(!acting&&!choosing)return;
    const target=state,bot=B,seed=decisionSeed;
    timer=setTimeout(async()=>{
      timer=null;if(state!==target)return;
      const v=E.view(state,1),m=await decision(v,bot,acting,target,seed);
      if(state!==target||m===null)return;
      if(acting)E.play(state,1,m.action,m.cards);
      else E.choose(state,1,m);
      clearSelection();render();schedule();
    },550);
  }
  $("new-game").addEventListener("click",()=>{
    $("bot-level").value=level;
    $("new-game-warning").hidden=state.phase==="gameOver";
    $("new-game-dialog").showModal();
  });
  $("start-game").addEventListener("click",()=>{
    const next=$("bot-level").value;
    if(!Object.hasOwn(bots,next))return;
    level=next;B=bots[level];
    try{localStorage.setItem(preferenceKey,level);}catch{}
    archive=[];replay.clear();closeReplay();state=E.newGame();stopSearch();clearSelection();
    $("new-game-dialog").close();render();schedule();
  });
  $("rules-toggle").addEventListener("click",()=>{$("rules").showModal();});
  function openHistory(){
    const dialog=$("history-dialog");
    if(dialog.open)return;
    $("history-copy-status").textContent="";
    $("history-copy-text").hidden=true;$("history-copy-text").value="";
    closeReplay();dialog.showModal();
    const list=$("history");
    list.scrollTop=0;list.querySelector(".replay-start")?.focus({preventScroll:true});
  }
  function editingText(target){
    return !!target?.closest?.("textarea,input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),select,[contenteditable]:not([contenteditable=false])");
  }
  $("history-toggle").addEventListener("click",openHistory);
  document.addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||editingText(e.target))return;
    if(e.key.toLowerCase()==="h"&&!document.querySelector("dialog[open]")){
      e.preventDefault();openHistory();
    }
  });
  $("history-copy").addEventListener("click",copyHistory);
  $("history-replay").addEventListener("click",()=>{
    if(replayAt){closeReplay();return;}
    const last=replay.locations().at(-1);if(last)openReplay(last.round,last.step);
  });
  $("replay-prev").addEventListener("click",()=>stepReplay(-1));
  $("replay-next").addEventListener("click",()=>stepReplay(1));
  $("replay-reveal").addEventListener("change",renderReplay);
  $("history-dialog").addEventListener("close",closeReplay);
  $("history-dialog").addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||editingText(e.target))return;
    const delta=e.key==="ArrowRight"||e.key==="ArrowDown"?1:e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:0;
    if(!delta)return;
    e.preventDefault();
    if(replayAt)stepReplay(delta);
    else if(delta>0){
      const list=$("history");
      const button=e.target.closest?.("button[data-step]")||list.querySelector(".replay-start");
      if(button&&list.contains(button))openReplay(Number(button.dataset.round),Number(button.dataset.step));
    }
  });
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).close()));
  // Side windows use the actual panel edge, including scrollbar and narrow layouts.
  const boardPanel=document.querySelector(".shell .board-panel");
  function measureLanterns(){
    const r=boardPanel.getBoundingClientRect(),root=document.documentElement;
    root.style.setProperty("--side-gutter",Math.max(0,Math.min(r.left,root.clientWidth-r.right))+"px");
    root.style.setProperty("--board-height",Math.max(0,r.height)+"px");
  }
  if(boardPanel){window.addEventListener("resize",measureLanterns);if(typeof ResizeObserver==="function")new ResizeObserver(measureLanterns).observe(boardPanel);measureLanterns();}
  render();schedule();
})();
