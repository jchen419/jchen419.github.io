"use strict";
(function appMain(){
  "use strict";
  const E=globalThis.Hanamikoji,B=globalThis.HanamikojiBot;
  const $=id=>document.getElementById(id);
  let state=E.newGame(),selectedAction=null,selected=[],timer=null,archive=[];
  const palette=["#c5ad53","#b09bc7","#ba5443","#d99b45","#7d9fc9","#87ae55","#d9a0c1"];
  const itemNames=["Scroll","Flute","Fan","Shamisen","Umbrella","Tea set","Flowers"];
  function actionIcon(n,k){n.style.setProperty("--action-position",((k-1)*100/3)+"%");}
  function paint(node,index){node.style.setProperty("--suit",palette[index]);node.style.setProperty("--art-position",(index*100/6)+"%");}
  const name=p=>p===0?"You":"Opponent";
  const labels=cards=>cards.map(id=>itemNames[E.suitOf(id)]).join(", ");
  function el(tag,cls,txt){const node=document.createElement(tag);if(cls)node.className=cls;if(txt!==undefined)node.textContent=txt;return node;}
  function card(id,opts={}){
    const s=E.suits[E.suitOf(id)],n=el(opts.click?"button":"span","card"+(opts.mini?" mini":"")+(opts.selected?" selected":""));
    paint(n,E.suitOf(id));
    const description=itemNames[E.suitOf(id)]+" · "+s.value+" points";
    n.title=description;n.setAttribute("aria-label",description);
    if(!opts.click)n.setAttribute("role","img");
    if(opts.badge)n.append(el("span","badge",opts.badge));
    if(opts.click){n.type="button";n.setAttribute("aria-label",description+" card");n.setAttribute("aria-pressed",String(!!opts.selected));n.disabled=!!opts.disabled;n.addEventListener("click",opts.click);}
    return n;
  }
  const show=(id,yes)=>{$(id).hidden=!yes;};
  function clearSelection(){selectedAction=null;selected=[];}
  function replaceWithCards(id,cards){const box=$(id);box.replaceChildren();if(!cards.length)box.append(el("span","empty","—"));else cards.forEach(c=>box.append(card(c,{mini:true})));}
  function scoreText(v,p){const s=v.scores[p];return s.favors+"/4 favors · "+s.points+"/11 pts";}
  function marker(o){
    const m=el("span","favor"+(o===0?" you":o===1?" bot":""),"✿");
    m.title=o===null?"Neutral":o===0?"Your favor":"Opponent's favor";
    m.setAttribute("aria-label",m.title);return m;
  }
  function countRow(count,ahead,human,suit){
    const n=el("div","row-count"+(ahead?" ahead":"")+(human?" human":""));
    n.append(el("span","count-number",String(count)));
    const dots=el("span","dots");for(let i=0;i<count;i++)dots.append(el("i","dot"));
    n.style.setProperty("--suit",suit.color);n.append(dots);return n;
  }
  function renderBoard(v){
    $("round").textContent=v.round;$("deck").textContent=v.deckSize;
    $("bot-hand").textContent="· "+v.handSizes[1]+" cards in hand";
    $("bot-score").textContent=scoreText(v,1);$("human-score").textContent=scoreText(v,0);
    $("bot-actions").replaceChildren(...E.actions.slice(1).map((a,i)=>{
      const used=v.used[1].includes(i+1),m=el("span","marker"+(used?" used":""));
      actionIcon(m,i+1);m.title=a.name+(used?" — used":" — available");
      m.setAttribute("role","img");m.setAttribute("aria-label",m.title);return m;
    }));
    const own=E.counts(v.table[0]),opp=E.counts(v.table[1]);
    $("board").replaceChildren(...E.suits.map((s,i)=>{
      const col=el("div","suit-column"),tile=el("div","suit-tile");
      paint(tile,i);
      tile.title=itemNames[i]+" · "+s.value+" points";
      tile.append(marker(v.owners[i]));
      col.append(countRow(opp[i],opp[i]>own[i],false,s),tile,countRow(own[i],own[i]>opp[i],true,s));
      col.setAttribute("role","group");
      col.setAttribute("aria-label",itemNames[i]+" ("+s.value+" points): opponent "+opp[i]+", you "+own[i]+", favor "+(v.owners[i]===null?"neutral":name(v.owners[i])));
      return col;
    }));
  }
  function renderAction(v){
    const canAct=v.phase==="act"&&v.turn===0;
    show("action-panel",v.phase==="act"||v.phase==="choose");
    show("action-selection",v.phase==="act");
    show("play-controls",v.phase==="act");
    $("actions").replaceChildren(...E.actions.slice(1).map((a,i)=>{
      const k=i+1,used=v.used[0].includes(k),b=el("button","action-btn"+(selectedAction===k?" selected":"")+(used?" used":""));
      b.type="button";b.disabled=!canAct||used||v.hand.length<k;b.setAttribute("aria-pressed",String(selectedAction===k));
      actionIcon(b,k);
      b.title=a.name+" — "+(used?"Used this round":a.description);
      b.setAttribute("aria-label",b.title);
      b.addEventListener("click",()=>{selectedAction=k;selected=[];render();});return b;
    }));
    $("hand-size").textContent="("+v.hand.length+")";
    $("hand").replaceChildren(...v.hand.slice().sort((a,b)=>a-b).map(id=>{
      const index=selected.indexOf(id);
      return card(id,{selected:index>=0,disabled:!canAct||!selectedAction,badge:index>=0&&selectedAction===4?(index<2?"A":"B"):null,click:()=>{
        if(!canAct||!selectedAction)return;
        if(selected.includes(id))selected=selected.filter(c=>c!==id);
        else if(selected.length<selectedAction)selected.push(id);
        render();
      }});
    }));
    const four=selectedAction===4&&canAct;show("pair-preview",four);
    if(four)$("pair-preview").replaceChildren(el("div","","Pair A · "+(labels(selected.slice(0,2))||"—")),el("div","","Pair B · "+(labels(selected.slice(2))||"—")));
    $("selection-info").textContent=selectedAction?selected.length+" / "+selectedAction+" selected":"";
    $("hint").textContent=!canAct?"":!selectedAction?"Choose an action.":four?"Select pair A, then pair B.":"Select "+selectedAction+" card"+(selectedAction===1?"":"s")+".";
    $("clear").disabled=!canAct||!selected.length;$("submit").disabled=!canAct||!selectedAction||selected.length!==selectedAction;
    $("submit").textContent=selectedAction?"Play "+E.actions[selectedAction].name:"Confirm action";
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
    s.replaceChildren(el("h2","",over?(won?"You win!":"Opponent wins"):"Round complete"),el("p","",over?scoreText(v,v.winner)+" · All secrets revealed.":"Neither side has reached a winning condition. Favor markers carry over."));
    const b=el("button","primary",over?"Play again":"Next round");b.type="button";
    b.addEventListener("click",()=>{
      if(over){archive=[];state=E.newGame();}
      else{archive.push(E.view(state,0));state=E.nextRound(state);}
      clearSelection();render();schedule();
    });s.append(b);
  }
  function historyEntry(e,v){
    const subject=e.player===0?"You":"Opponent";
    if(e.kind==="hidden"){
      let detail="";
      if(e.player===0)detail=": "+labels(e.action===1?v.secret:v.discard);
      return subject+" played "+E.actions[e.action].name+" (face down)"+detail+".";
    }
    if(e.kind==="offer")return subject+" offered "+e.groups.map(g=>"["+labels(g)+"]").join(" / ")+".";
    if(e.kind==="choice")return subject+" took "+labels(e.taken)+"; "+(e.player===0?"opponent":"you")+" received "+labels(e.given)+".";
    if(e.kind==="score")return "Secrets revealed: you "+labels(v.revealedSecrets[0])+"; opponent "+labels(v.revealedSecrets[1])+".";
    return "";
  }
  function renderHistory(v){
    const list=$("history"),rounds=[...archive,v].reverse();
    list.replaceChildren(...rounds.map(r=>{
      const complete=r.phase==="gameOver"||r.phase==="roundEnd";
      const block=el("section","history-round");
      const title=el("h3","","Round "+r.round+(complete?" · Complete":" · In progress"));
      block.append(title,el("p","muted small",name(r.starter)+" started"+(complete?" · You "+r.scores[0].favors+" favors / "+r.scores[0].points+" pts · Bot "+r.scores[1].favors+" favors / "+r.scores[1].points+" pts":"")));
      const events=el("ol","");
      r.events.forEach(e=>events.append(el("li","",historyEntry(e,r))));
      if(r.events.length===0)events.append(el("li","empty","No actions yet."));
      block.append(events);
      return block;
    }));
  }
  function render(){
    const v=E.view(state,0);
    let status;
    if(v.phase==="gameOver")status=v.winner===0?"You won the game":"Opponent won the game";
    else if(v.phase==="roundEnd")status="Round scored · next round available";
    else if(v.phase==="choose")status=v.pending.actor===1?"Your choice":"Opponent is choosing…";
    else status=v.turn===0?"Your turn":"Opponent is thinking…";
    $("status").textContent=status;
    renderBoard(v);renderAction(v);renderChoice(v);renderResult(v);
    replaceWithCards("secret",v.secret);replaceWithCards("discards",v.discard);
    $("bot-hidden").textContent=v.revealedSecrets?"Secret: "+labels(v.revealedSecrets[1])+" · "+v.discardSizes[1]+" discarded":v.secretSizes[1]+" secret · "+v.discardSizes[1]+" discarded";
    renderHistory(v);
  }
  function schedule(){
    if(timer!==null){clearTimeout(timer);timer=null;}
    const acting=state.phase==="act"&&state.turn===1,choosing=state.phase==="choose"&&state.pending.actor===0;
    if(!acting&&!choosing)return;
    const target=state;
    timer=setTimeout(()=>{
      timer=null;if(state!==target)return;
      const v=E.view(state,1);
      if(acting){const m=B.move(v);E.play(state,1,m.action,m.cards);}
      else E.choose(state,1,B.choose(v));
      clearSelection();render();schedule();
    },550);
  }
  $("submit").addEventListener("click",()=>{
    if(state.phase!=="act"||state.turn!==0||!selectedAction||selected.length!==selectedAction)return;
    E.play(state,0,selectedAction,selected);clearSelection();render();schedule();
  });
  $("clear").addEventListener("click",()=>{selected=[];render();});
  $("new-game").addEventListener("click",()=>{
    if(state.phase!=="gameOver"&&!window.confirm("Start a new game? The current match and its history will be lost."))return;
    archive=[];state=E.newGame();clearSelection();render();schedule();
  });
  $("rules-toggle").addEventListener("click",()=>{$("rules").showModal();});
  $("history-toggle").addEventListener("click",()=>{$("history-dialog").showModal();});
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).close()));
  render();schedule();
})();
