"use strict";
(function appMain(){
  "use strict";
  const E=globalThis.Hanamikoji,B=globalThis.HanamikojiBot;
  const $=id=>document.getElementById(id);
  let state=E.newGame(),selectedAction=null,selected=[],timer=null;
  const name=p=>p===0?"You":"Opponent";
  const labels=cards=>cards.map(id=>E.suits[E.suitOf(id)].label).join(", ");
  function el(tag,cls,txt){const node=document.createElement(tag);if(cls)node.className=cls;if(txt!==undefined)node.textContent=txt;return node;}
  function card(id,opts={}){
    const s=E.suits[E.suitOf(id)],n=el(opts.click?"button":"span","card"+(opts.mini?" mini":"")+(opts.selected?" selected":""));
    n.style.setProperty("--suit",s.color);
    n.append(el("span","",s.label),el("small","",s.value+" pt"+(s.value===1?"":"s")));
    if(opts.badge)n.append(el("span","badge",opts.badge));
    if(opts.click){n.type="button";n.setAttribute("aria-label",s.label+" card");n.setAttribute("aria-pressed",String(!!opts.selected));n.disabled=!!opts.disabled;n.addEventListener("click",opts.click);}
    return n;
  }
  const show=(id,yes)=>{$(id).hidden=!yes;};
  function clearSelection(){selectedAction=null;selected=[];}
  function replaceWithCards(id,cards){const box=$(id);box.replaceChildren();if(!cards.length)box.append(el("span","empty","—"));else cards.forEach(c=>box.append(card(c,{mini:true})));}
  function scoreText(v,p){const s=v.scores[p];return s.favors+"/4 favors · "+s.points+"/11 pts";}
  function marker(o){return el("span","favor"+(o===0?" you":o===1?" bot":""),o===0?"You":o===1?"Bot":"—");}
  function countRow(count,ahead,human,suit){
    const n=el("div","row-count"+(ahead?" ahead":"")+(human?" human":""));
    n.append(el("span","",String(count)));
    const dots=el("span","dots");for(let i=0;i<count;i++)dots.append(el("i","dot"));
    n.style.setProperty("--suit",suit.color);n.append(dots);return n;
  }
  function renderBoard(v){
    $("round").textContent=v.round;$("deck").textContent=v.deckSize;
    $("bot-hand").textContent="· "+v.handSizes[1]+" cards in hand";
    $("bot-score").textContent=scoreText(v,1);$("human-score").textContent=scoreText(v,0);
    $("bot-actions").replaceChildren(...E.actions.slice(1).map((a,i)=>el("span","marker"+(v.used[1].includes(i+1)?" used":""),(i+1)+" "+a.name)));
    const own=E.counts(v.table[0]),opp=E.counts(v.table[1]);
    $("board").replaceChildren(...E.suits.map((s,i)=>{
      const col=el("div","suit-column"),tile=el("div","suit-tile");
      tile.style.setProperty("--suit",s.color);
      tile.append(el("strong","",s.label),el("span","value",s.value+" points"),marker(v.owners[i]));
      col.append(countRow(opp[i],opp[i]>own[i],false,s),tile,countRow(own[i],own[i]>opp[i],true,s));
      col.setAttribute("aria-label",s.label+": opponent "+opp[i]+", you "+own[i]+", favor "+(v.owners[i]===null?"neutral":name(v.owners[i])));
      return col;
    }));
  }
  function renderAction(v){
    const canAct=v.phase==="act"&&v.turn===0;
    show("action-panel",v.phase==="act");
    $("actions").replaceChildren(...E.actions.slice(1).map((a,i)=>{
      const k=i+1,used=v.used[0].includes(k),b=el("button","action-btn"+(selectedAction===k?" selected":"")+(used?" used":""));
      b.type="button";b.disabled=!canAct||used||v.hand.length<k;b.setAttribute("aria-pressed",String(selectedAction===k));
      b.append(el("strong","",k+" · "+a.name),el("span","",used?"Used this round":a.description));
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
    const four=selectedAction===4;show("pair-preview",four);
    if(four)$("pair-preview").replaceChildren(el("div","","Pair A · "+(labels(selected.slice(0,2))||"—")),el("div","","Pair B · "+(labels(selected.slice(2))||"—")));
    $("selection-info").textContent=selectedAction?selected.length+" / "+selectedAction+" selected":"";
    $("hint").textContent=!canAct?"Opponent is deciding.":!selectedAction?"Select an unused action to begin.":four?"Select the two A cards first, then the two B cards.":E.actions[selectedAction].description;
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
    b.addEventListener("click",()=>{state=over?E.newGame():E.nextRound(state);clearSelection();render();schedule();});s.append(b);
  }
  function renderHistory(v){
    const list=$("history");
    list.replaceChildren(...v.events.map(e=>{
      let message;
      if(e.kind==="hidden")message=name(e.player)+" played "+E.actions[e.action].name+" (face down).";
      else if(e.kind==="offer")message=name(e.player)+" offered "+e.groups.map(g=>"["+labels(g)+"]").join(" / ")+".";
      else if(e.kind==="choice")message=name(e.player)+" took "+labels(e.taken)+"; "+name(1-e.player).toLowerCase()+" received "+labels(e.given)+".";
      else message="Secrets revealed: you "+labels(v.revealedSecrets[0])+"; opponent "+labels(v.revealedSecrets[1])+".";
      return el("li","",message);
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
    if((state.phase==="act"||state.phase==="choose")&&!window.confirm("Start a new game? Your current game will be lost."))return;
    state=E.newGame();clearSelection();render();schedule();
  });
  $("rules-toggle").addEventListener("click",()=>{
    const open=$("rules").hidden;show("rules",open);$("rules-toggle").setAttribute("aria-expanded",String(open));
  });
  render();schedule();
})();
