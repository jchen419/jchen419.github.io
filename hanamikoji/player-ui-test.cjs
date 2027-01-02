"use strict";
// Real application handlers, deterministic bot doubles, timers and minimal DOM.
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");require("./forced-action.js");require("./selection.js");require("./minimax.js");require("./variation-tree.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO;
const check=(ok,m)=>{if(!ok)throw Error(m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const observed=[];
for(const version of ["01","02","03","04","05"])globalThis["HanamikojiBotV"+version]={
  name:"Bot "+version,
  move(v){observed.push(v);return E.legalMoves(v)[0];},
  choose(v){observed.push(v);return 0;}
};
const nodes=new Map(),storage=new Map(),timers=new Map(),workers=[],motionTrace=[];
let timerId=0,frameId=0,handoffCount=0;const docEvents={},docCaptureEvents={},markerOrder=[],frames=new Map();
const runFrame=now=>{const pending=[...frames.values()];frames.clear();for(const f of pending)f(now);};
globalThis.setTimeout=(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id;};
globalThis.clearTimeout=id=>timers.delete(id);
function runTimer(){const next=timers.entries().next().value;check(next,"Expected a scheduled task");const [id,{fn}]=next;timers.delete(id);return fn();}
async function tick(){await runTimer();}
class FakeElement{
  constructor(tag="div"){
    this.tag=tag;this.open=false;this.hidden=false;this.value="";this.textContent="";this.className="";this.dataset={};this.childNodes=[];this.style={setProperty(k,v){this[k]=v;},getPropertyValue(k){return this[k]??"";},removeProperty(k){delete this[k];}};this.scrollTop=0;this.scrollLeft=0;this.scrollHeight=0;this.clientHeight=0;
    const classes=new Set(),listeners={},attrs={};
    this.classList={add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)};
    this.setAttribute=(k,v)=>attrs[k]=v;this.removeAttribute=k=>delete attrs[k];this.getAttribute=k=>attrs[k]??null;
    this.addEventListener=(k,f)=>(listeners[k]??=[]).push(f);
    this.fire=(k,extra={})=>{if(k==="click"&&this.disabled)return;const event={target:this,currentTarget:this,preventDefault(){this.defaultPrevented=true;},...extra};for(const f of listeners[k]??[])f(event);return event;};
  }
  click(){this.fire('click');}
  append(...xs){this.childNodes.push(...xs);}
  replaceChildren(...xs){this._textContent="";this.childNodes=xs;}
  get textContent(){return (this._textContent??"")+(this.childNodes??[]).map(n=>n.textContent??"").join("");}
  set textContent(value){this._textContent=String(value);this.childNodes=[];}
  get children(){return this.childNodes;}
  showModal(){this.tag="dialog";if(this===nodes.get("handover-dialog"))handoffCount++;this.open=true;}
  close(){if(this.open){this.open=false;this.fire("close");}}
  focus(options){document.activeElement=this;this.focusOptions=options;}
  select(){}
  contains(n){return n===this||this.children.some(c=>c===n||c.contains?.(n));}
  closest(sel){
    if(sel==="button[data-step]")return this.dataset.step!==undefined?this:null;
    if(sel==="button,summary")return ["button","summary"].includes(this.tag)?this:null;
    if(sel.startsWith("textarea,input"))return ["textarea","input","select"].includes(this.tag)?this:null;
    if(sel==="dialog")return this.tag==="dialog"?this:this.parentDialog??null;
    if(sel===".candidate-review,.candidate-export")return this.className.split(" ").some(c=>["candidate-review","candidate-export"].includes(c))?this:null;
    return null;
  }
  querySelector(sel){return this.querySelectorAll(sel)[0]??null;}
  querySelectorAll(sel){const m=sel?.match(/^\[data-card-id="(\d+)"\]$/),cls=sel?.startsWith(".")?sel.slice(1):null;
    const all=n=>n.childNodes?.flatMap(x=>[x,...all(x)])??[];
    return all(this).filter(n=>sel==="[data-step]"?n.dataset?.step!==undefined:m?n.dataset?.cardId===m[1]:cls?n.className?.split(" ").includes(cls):false);
  }
  getContext(type){
    if(this.tag!=="canvas"||type!=="2d")return null;
    return this.context??=(new FakeContext());
  }
  getBoundingClientRect(){return {left:10,top:20,width:50,height:70,right:60,bottom:90};}
  animate(frames,opts){check(!JSON.stringify(frames).includes("NaN"),"Animation has valid coordinates");
    this.animationFrames=frames;
    motionTrace.push({className:this.className,id:this.dataset.cardId??null,frames,opts});
    if(this.className.split(" ").includes("favor")){
      const i=$("board").children.findIndex(c=>c.children[1].children[0]===this);
      check(i>=0&&opts.duration===500,"Victory marker animates for half a second");markerOrder.push(i);
    }
    return {cancel(){}};
  }
  remove(){document.body.childNodes=document.body.childNodes.filter(n=>n!==this);}
}
class FakeContext{
  constructor(){this.strokes=[];this.clears=[];this.transforms=0;this.paths=0;}
  setTransform(...m){check(m.every(Number.isFinite),"Finite canvas scale");this.strokes=[];this.transforms++;}
  clearRect(x,y,w,h){check([x,y,w,h].every(Number.isFinite)&&w>0&&h>0,"Finite canvas clear");this.clears.push([x,y,w,h]);this.strokes=[];}
  beginPath(){this.paths++;this.segments=0;this.firstOrigin=null;this.bounds=[Infinity,Infinity,-Infinity,-Infinity];}
  include(x,y){const b=this.bounds;b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);}
  moveTo(x,y){check(Number.isFinite(x)&&Number.isFinite(y),"Finite spark origin");if(!this.firstOrigin)this.firstOrigin=[x,y];this.include(x,y);}
  lineTo(x,y){check(Number.isFinite(x)&&Number.isFinite(y),"Finite spark endpoint");this.include(x,y);this.segments++;}
  stroke(){this.strokes.push({segments:this.segments,alpha:this.globalAlpha,color:this.strokeStyle,width:this.lineWidth,firstOrigin:this.firstOrigin,bounds:this.bounds.slice()});}
}
globalThis.Element=FakeElement;
function $(id){if(!nodes.has(id))nodes.set(id,new FakeElement());return nodes.get(id);}
function wireSidebar(){
  $("timeline").replaceChildren($("review-tabs"),$("review-split-headings"),$("history-pane"),$("position-pane"));
  $("review-tabs").replaceChildren($("history-tab"),$("analysis-tab"));
  $("review-split-headings").replaceChildren($("history-pane-heading"),$("analysis-pane-heading"));
  $("history-pane").replaceChildren($("history"));
  $("position-pane").replaceChildren($("position-previous-heading"),$("replay-event"),$("position-divider"),$("position-caption"),$("position-judge"),$("position-status"),$("position-results"));
}
wireSidebar();
const fitShell=$("test-shell"),fitMedia={matches:false},windowEvents={};
$("test-topbar").className="topbar";$("test-statusbar").className="statusbar";fitShell.append($("test-topbar"),$("test-statusbar"));
globalThis.document={documentElement:$("test-root"),body:new FakeElement("body"),getElementById:$,createElement:tag=>new FakeElement(tag),createTextNode:text=>({textContent:text}),activeElement:null,
  addEventListener(k,f,options){(options===true||options?.capture?docCaptureEvents:docEvents)[k]??=[];(options===true||options?.capture?docCaptureEvents:docEvents)[k].push(f);},querySelectorAll(){return [];},querySelector(sel){if(sel===".shell.grouped")return fitShell;if(sel===".shell .board-panel")return $("board-panel");return sel==="dialog[open]"?[...nodes.values()].find(x=>x.tag==="dialog"&&x.open)??null:null;}};
globalThis.window={innerWidth:1920,innerHeight:1080,devicePixelRatio:3,requestAnimationFrame:f=>{const id=++frameId;frames.set(id,f);return id;},cancelAnimationFrame:id=>frames.delete(id),addEventListener(k,f){windowEvents[k]=f;},matchMedia:q=>q==="(min-width:601px)"?fitMedia:({matches:false}),history:{replaceState(){location.hash="";}}};
globalThis.location={hash:"",href:"file:///hanamikoji/index.html",protocol:"file:"};
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
globalThis.Worker=class{
  constructor(){workers.push(this);this.terminated=false;}
  postMessage(msg){this.msg=msg;}
  terminate(){this.terminated=true;}
  reply(){const {id,view,check}=this.msg;this.onmessage({data:check?{id,ready:true}:{id,move:view.phase==="act"?E.legalMoves(view)[0]:0}});}
};
const old=JSON.parse(S.encode("0.1",E.newGame(S.rng(18),0),[],null,[],6));old.schema=1;old.level="0.1";delete old.players;storage.set(S.legacyKey,JSON.stringify(old));
require("./game-analysis.js");require("./move-display.js");require("./review-cache.js");require("./analysis-panel.js");require("./position-panel.js");
const lobbies=[];
globalThis.HanamikojiLobby={create(callback){
  const l={callback,room:null,code:null,started:false,stopped:false,advertise(room,code,occupied,count,allowed,names){this.room=room;this.code=room===null?null:code;this.occupied=occupied;this.count=count;this.allowSpectating=allowed;this.names=names;},start(){this.started=true;},stop(){this.stopped=true;}};
  lobbies.push(l);return l;
}};
require("./app.js");
const current=()=>I.restore(storage.get(S.key));
const clicks=id=>id==="replay-prev"?press("ArrowLeft",{target:$("history")}):id==="replay-next"?press("ArrowRight",{target:$("history")}):$(id).fire("click"),reconnectRoom=()=>$("online-rooms").querySelector(".online-room-reconnect").click(),cardIds=id=>$(id).children.filter(n=>n.dataset?.cardId!==undefined).map(n=>Number(n.dataset.cardId)).sort((a,b)=>a-b);
function pointerClick(node){
  node.focus();
  const event={target:node,detail:1,preventDefault(){this.defaultPrevented=true;}};
  for(const f of docCaptureEvents.click??[])f(event);
  node.fire("click",event);
  for(const f of docEvents.click??[])f(event);
}
const boardFocused=()=>document.activeElement===$("board-panel")&&$("board-panel").focusOptions?.preventScroll===true;
const sorted=a=>a.slice().sort((a,b)=>a-b);
const handOrder=id=>$(id).children.map(n=>n.className.split(" ").includes("arrival-slot")?null:Number(n.dataset.cardId));
function checkArrival(id,hand,drawn){
  const expected=sorted(hand).map(c=>c===drawn?null:c);
  check(eq(handOrder(id),expected),"Draw placeholder occupies its final sorted position");
  const slot=$(id).children[expected.indexOf(null)];
  check(slot.dataset.cardId===undefined&&slot.getAttribute("aria-hidden")==="true","Placeholder exposes no card ID or accessible identity");
}
const press=(key,extra={})=>{const event={key,target:document.activeElement,preventDefault(){this.defaultPrevented=true;},...extra};for(const f of docCaptureEvents.keydown??[])f(event);for(const f of docEvents.keydown??[])f(event);return event;};
const descendants=n=>n.children.flatMap(c=>c.children?[c,...descendants(c)]:[c]);
const historyButton=(round,step)=>$("history").querySelectorAll("[data-step]").find(n=>Number(n.dataset.round)===round&&Number(n.dataset.step)===step);
const selectFrame=(round,step)=>{const b=historyButton(round,step);check(b,"Expected timeline position "+round+":"+step);b.fire("click");};
const positionIs=(round,step)=>historyButton(round,step)?.getAttribute("aria-current")==="step";
const offerIds=()=>descendants($("choice-panel")).filter(n=>n.dataset?.cardId!==undefined).map(n=>Number(n.dataset.cardId)).sort((a,b)=>a-b);
const tableCounts=()=>[2,0].map(row=>$("board").children.map(col=>col.children[row].children.length));
const remaining=async()=>{let n=0;while(timers.size&&n++<15)await tick();check(timers.size===0,"Animation settles");};
const remainingReplay=async()=>{let n=0;while(timers.size&&n++<30)await tick();check(timers.size===0,"Replay animation settles");};
function start(a,b,swap=false){clicks("new-game");$("player-1").value=a;$("player-2").value=b;$("player-1").fire("change");if(swap)clicks("swap-players");clicks("start-game");}
function paste(code){clicks("import-toggle");$("import-text").value=code;clicks("import-submit");check(!$("import-dialog").open,"Import closes");}
function play(action){const ids=current().state.hands[current().state.turn].slice(0,action);for(const id of ids){const n=$("hand").children.find(n=>Number(n.dataset?.cardId)===id);check(n&&!n.disabled,"Local card selectable");n.fire("click");}const button=$("actions").children[action-1];check(button.tag==="button"&&!button.disabled&&button.className.split(" ").includes("selected"),"Selected action enabled");check($("actions").children.filter(n=>n.tag==="button").length===1,"Only the playable action is interactive");button.fire("click");}
function auditActions(s,p){
  for(const [id,seat] of [["actions",p],["bot-actions",1-p]]){
    const items=$(id).children,used=s.used[seat];
    check(items.length===4,"Four action items per rail");
    for(let i=0;i<4;i++){
      const k=i+1,item=items[i],classes=item.className.split(" "),played=used.includes(k),latest=used.at(-1)===k;
      check(classes.includes("marker")&&classes.includes("used")===played&&classes.includes("latest")===latest,"Both rails share used and last-action states");
      check(item.title===E.actions[k].name+" — "+(latest?"last action":played?"used":"available")+" · "+E.actions[k].description,"Both rails share descriptive action tooltips");
      if(item.tag==="span")check(item.getAttribute("aria-label")===item.title&&item.getAttribute("role")==="img","Passive action icon exposes its tooltip accessibly");
    }
  }
}
function oneStep(){clicks("playback-step");check(timers.size===1,"Exactly one pending decision");return tick();}
module.exports=(async()=>{
  const F=globalThis.HanamikojiForcedAction,analysisMoves=globalThis.HanamikojiAnalysis.legal;
  const act=(hand,used)=>({phase:"act",player:0,turn:0,hand,used:[used,[]]});
  const choose=groups=>({phase:"choose",player:1,pending:{actor:0,action:groups.length===3?3:4,groups}});
  const examples=[
    [act([12],[2,3,4]),1],[act([12,13],[1,3,4]),1],
    [act([12,13,14],[1,2,4]),1],[act([12,13,14,16],[1,2,3]),1],
    [act([12,13,16,17],[1,2,3]),2],[act([12,13,14,15],[1,2,3]),1],
    [choose([[12],[13],[14]]),1],[choose([[12],[13],[16]]),2],
    [choose([[0,12],[1,13]]),1],[choose([[0,1],[12,13]]),2]
  ];
  for(const [v,n] of examples)check(E.decisionMoves(v).length===n&&eq(E.decisionMoves(v),analysisMoves(v))&&(F(v)!==null)===(n===1),"Forced move uses the same unique suit identity as Analysis");
  check(F(choose([[12],[13],[14]]))===0,"Forced response index zero is not mistaken for absence of a move");
  const startupLobby=lobbies[0];
  check(lobbies.length===1&&startupLobby.started&&startupLobby.room===null&&!$("online-dialog").open,"Initial board starts lobby discovery without advertising a room");
  const startupRoom="a".repeat(32);
  startupLobby.callback({ready:true,rooms:[startupRoom],participants:2,codes:{[startupRoom]:"123"}});
  check(!$("online-rooms").children.length,"Closed lobby caches snapshots without rebuilding room rows");
  check(!storage.has(S.legacyKey)&&eq(current().players,["local","0.1"]),"One-time autosave migration");
  check($("status").title==="","Successful autosave has no redundant status tooltip");
  check($("review-analysis").hidden,"Analysis takes no space during initial play");
  check(current().state.starter===0&&$("game-mode").textContent==="VS bot","Migrated starter and bot mode preserved");
  const portraits=$("board").children.map(c=>c.children[1]),markers=portraits.map(t=>t.children[0]);
  const stablePortraits=()=>check(portraits.every((t,i)=>$("board").children[i].children[1]===t&&t.children[0]===markers[i]),"Portrait and marker DOM stay mounted");
  const initialHand=$("hand").children.slice(),initialUpper=$("spectator-hand").children.slice(),initialPiles=["secret","discards","bot-secret","bot-discards"].map(id=>$(id).children.slice());
  const initialRows=$("board").children.flatMap(c=>[c.children[0],c.children[2]]);
  initialHand[0].focus();initialHand[0].fire("click");stablePortraits();
  check(initialHand.every((n,i)=>$("hand").children[i]===n)&&document.activeElement===initialHand[0],"Selecting cards keeps hand elements and keyboard focus");
  check(initialUpper.every((n,i)=>$("spectator-hand").children[i]===n)&&initialRows.every((n,i)=>n===$("board").children[Math.floor(i/2)].children[i%2?2:0]),"Selection preserves upper hand and board rows");
  check(initialPiles.every((a,i)=>a.every((n,j)=>n===$(["secret","discards","bot-secret","bot-discards"][i]).children[j])),"Selection leaves private piles unchanged");
  pointerClick(initialHand[0]);check(boardFocused(),"Pointer card selection returns keyboard control without scrolling");
  check(I.scoreText({scores:[{points:11,favors:4},{points:5,favors:1}]},0)==="11 pts, 4 suits"&&I.scoreText({scores:[{points:11,favors:4},{points:5,favors:1}]},1)==="5 pts, 1 suit","Points-first score format and singular suit");
  press("A");check($("animation-toggle").getAttribute("aria-pressed")==="false","A toggles animations");
  press("a",{target:{closest:()=>true}});check($("animation-toggle").getAttribute("aria-pressed")==="false","Shortcut leaves text editing alone");
  let musicClicks=0;$("music-toggle").addEventListener("click",()=>musicClicks++);press("m");check(musicClicks===1,"M toggles music");
  const tutorial=$("status"),tutorialKey="hanamikoji.actionTutorialSeen";
  const highlighted=()=>tutorial.classList.contains("tutorial-status");
  function openingOffer(action,starter=1){
    const opening=E.newGame(S.rng(100+action),starter);
    E.play(opening,starter,action,opening.hands[starter].slice(0,action));
    return opening;
  }
  for(const action of [3,4]){
    const opening=openingOffer(action),label=action===3?"Choose one card":"Choose one pair";
    paste(I.exportGame(["local","0.1"],opening,[],[],17));
    check(highlighted()&&tutorial.textContent===label&&!storage.has(tutorialKey),"Tutorial starts at incoming opening Gift or Competition");
    clicks("replay-prev");check(!highlighted(),"Reviewing an opening offer does not highlight the tutorial");
    clicks("replay-live");check(highlighted()&&tutorial.textContent===label,"Returning to the offer restores the response highlight");
    const button=$("choice-panel").children[2].children[0];
    check(!button.disabled,"Opening response is available");button.fire("click");
    check(current().state.phase==="act"&&current().state.turn===0&&highlighted()&&tutorial.textContent==="Select cards, then an action."&&!storage.has(tutorialKey),"Choosing does not finish the tutorial before the first confirmed action");
    paste(I.exportGame(["0.1","0.2"],opening,[],[],17));
    check(!highlighted(),"Spectator offers never show the tutorial highlight");
    paste(I.exportGame(["local","0.1"],openingOffer(action,0),[],[],17));
    check(!highlighted(),"Opponent's response never shows the tutorial highlight");
  }
  paste(I.exportGame(["local","local"],openingOffer(3),[],[],17));
  check($("handover-dialog").open&&!highlighted(),"Local handoff hides the response tutorial");
  clicks("handover-continue");
  check(highlighted()&&tutorial.textContent.endsWith("Choose one card"),"Local two-player response gets the actionable hint");
  $("choice-panel").children[2].children[0].fire("click");
  check(highlighted()&&tutorial.textContent.endsWith("Select cards, then an action.")&&!storage.has(tutorialKey),"Local response keeps tutorial active through first action");
  start("local","0.1",true);
  check(eq(current().players,["local","0.1"])&&current().state.starter===1,"Swap makes bot Player 1 while human remains below");
  await tick();check(observed.at(-1).player===1&&current().state.turn===0,"Upper bot acts first");
  auditActions(current().state,0);
  check(highlighted()&&tutorial.textContent==="Select cards, then an action."&&!storage.has(tutorialKey),"Tutorial highlights the existing status hint on the human's actionable turn");
  const firstCard=$("hand").children[0],firstId=Number(firstCard.dataset.cardId);
  firstCard.fire("click");
  check(highlighted()&&tutorial.textContent==="Tap Secret"&&$("actions").children[0].tag==="button","Selecting a legal action highlights the existing confirmation hint");
  check($("actions").dataset.tutorialMotion==="off"&&tutorial.dataset.tutorialMotion==="off","Both tutorial pulses respect disabled animation");
  $("hand").children.find(n=>Number(n.dataset.cardId)===firstId).fire("click");
  check(highlighted()&&tutorial.textContent==="Select cards, then an action."&&!storage.has(tutorialKey),"Deselecting restores the highlighted selection hint");
  clicks("replay-prev");check(!highlighted(),"Tutorial highlight does not appear during historical review");
  clicks("replay-live");check(highlighted(),"Returning live restores the first-time highlight");
  press("a");check(highlighted()&&tutorial.dataset.tutorialMotion==="on","Status tutorial pulse enabled before selecting a card");
  $("hand").children.find(n=>Number(n.dataset.cardId)===firstId).fire("click");
  check($("actions").children[0].className.includes("tutorial-confirm")&&$("actions").dataset.tutorialMotion==="on"&&tutorial.dataset.tutorialMotion==="on","Legal selection and status hint pulse with animations enabled");
  press("a");
  check($("actions").dataset.tutorialMotion==="off"&&tutorial.dataset.tutorialMotion==="off"&&highlighted()&&$("actions").children[0].tag==="button","Disabling animation stops both pulses without losing selection or hint emphasis");
  $("hand").children.find(n=>Number(n.dataset.cardId)===firstId).fire("click");
  play(1);auditActions(current().state,0);
  check(!highlighted()&&storage.get(tutorialKey)==="yes","First manual action completes tutorial in localStorage");
  check($("actions").children[0].title===$("bot-actions").children[0].title,"Both seats show identical latest Secret tooltip");
  paste(I.exportGame(["local","0.1"],openingOffer(4),[],[],17));
  check(!highlighted()&&tutorial.textContent==="Choose one pair","Completed tutorial does not highlight subsequent offers");
  selectFrame(1,0);check($("status").textContent==="Start · v0.1 starts"&&$("game-mode").textContent==="Replay"&&document.title==="Hanamikoji · Replay","Third-person replay start and mode agree with subject");clicks("replay-live");check($("game-mode").textContent==="VS bot"&&document.title==="Hanamikoji · VS bot"&&$("game-mode").title==="","Latest restores bot mode and clears replay tooltip");
  start("local","local");check($("game-mode").textContent==="Local 2-player","Local mode is displayed");
  check(eq(current().players,["local","local"])&&$("handover-dialog").open&&cardIds("hand").length===0,"First local hand hidden");
  check($("handover-title").textContent==="Player 1 — play an action"&&$("handover-instructions").textContent==="Player 2: pass the device to Player 1."&&$("handover-continue").textContent.includes("Player 1"),"Handoff identifies recipient, task and privacy instructions");
  check($("handover-position").textContent==="Round 1 · Move 1"&&$("handover-detail").hidden,"Initial handoff shows next move without redundant turn text");
  clicks("handover-continue");let r=current();
  check($("bottom-name").textContent==="Player 1"&&eq(cardIds("hand"),sorted(r.state.hands[0])),"First player sees only own hand");
  check(!highlighted(),"Completed tutorial does not return in new game");
  play(1);r=current();
  check($("handover-dialog").open&&cardIds("hand").length===0&&cardIds("secret").length===0&&$("history").children.length===0,"Handover scrubs old private DOM");
  clicks("handover-continue");r=current();
  check($("bottom-name").textContent==="Player 2"&&eq(cardIds("hand"),sorted(r.state.hands[1]))&&cardIds("bot-secret").length===0,"Second player sees only own hand");
  check($("bottom-player-number").textContent==="P2"&&$("top-player-number").textContent==="P1","Player identifiers follow the viewer during handoff");
  auditActions(r.state,1);
  selectFrame(1,0);
  const past=r.replay.get(1,0,1).human;
  check(eq(cardIds("hand"),sorted(past.hand))&&cardIds("spectator-hand").length===0&&cardIds("bot-secret").length===0,"Active replay respects second player's perspective");
  check($("review-analysis").hidden&&$("analysis-run").disabled&&$("analysis-tab").hidden&&$("position-results").children.length===0,"Analysis hidden during replay of an unfinished match");
  check(!$("replay-live").hidden&&$("game-mode").textContent==="Replay","Replay indicated in status bar");
  check(!$("spectator-hand").hidden,"Historical upper area remains visible");
  clicks("replay-live");$("replay-analysis").open=true;play(3);
  check($("handover-dialog").open&&current().state.phase==="choose","Offer requires handover to chooser");
  check($("review-analysis").hidden&&!$("replay-analysis").open&&$("position-results").children.length===0,"Private handoff resets review");
  check($("handover-title").textContent==="Player 1 — choose a card"&&$("handover-detail").textContent.includes("Player 2 played Gift"),"Gift handoff identifies the offer and choice");
  clicks("handover-continue");check($("upper-offer").children[0]===$("choice-panel"),"Opponent offer is placed in upper area");const offer=$("choice-panel").children[2].children[0];check(!offer.disabled,"Local opponent may choose");offer.fire("click");
  check(!$("handover-dialog").open&&current().state.turn===0,"Same player choosing then acting needs no second handover");
  const seat1=E.newGame(S.rng(22),1),code=I.exportGame(["local","local"],seat1,[],[seat1.hands[1][0]],12);
  paste(code);check($("handover-dialog").open&&cardIds("hand").length===0&&eq(current().selected,[seat1.hands[1][0]]),"Local import hides private hand and preserves active selection");
  clicks("handover-continue");check(eq(cardIds("hand"),sorted(seat1.hands[1])),"Imported active hand belongs to correct seat");
  // Test each combination of final actions, both starting seats, and
  // count actual modal openings against the minimum for manual decisions.
  const forcedAction=s=>globalThis.HanamikojiForcedAction(E.view(s,s.phase==="act"?s.turn:1-s.pending.actor));
  let automaticOtherSeat=0,automaticGiftChoice=0,sameSeatNextRound=0,otherSeatNextRound=0,forcedImport=null;
  const auditedHidden=new Set(),auditedOffers=new Set();
  const suitNames=ids=>ids.slice().sort((a,b)=>a-b).map(id=>{const i=E.suitOf(id);return E.suits[i].value+" · "+I.itemNames[i];});
  const plainNames=ids=>ids.slice().sort((a,b)=>a-b).map(id=>E.suits[E.suitOf(id)].label).join(", ");
  const timelineNames=ids=>ids.slice().sort((a,b)=>a-b).map(id=>E.suits[E.suitOf(id)].label);
  function auditHistory(s,p){
    const label=seat=>"Player "+(seat+1);
    const block=$("history").querySelector(".timeline-recorded").children.at(-1),rows=block.querySelectorAll("[data-step]");
    check(rows.length===s.events.length+1&&rows[0].textContent==="R"+s.round+" start","Timeline retains all positions");
    check(block.children.filter(n=>n.dataset.turn!==undefined).length===s.events.filter(e=>e.kind==="hidden"||e.kind==="offer").length,"Only actual actions create numbered turns");
    const snapshots=current().replay;
    function assertFrame(step){
      const expected=snapshots.get(s.round,step,p).human,latest=step===s.events.length;
      if(!latest)check($("status").title==="Read-only historical position."&&$("game-mode").title===$("status").title,"Replay tooltip is concise");
      check(eq(cardIds("hand"),sorted(expected.hand))&&eq(cardIds("secret"),sorted(expected.secret))&&eq(cardIds("discards"),sorted(expected.discard)),"Replay respects viewer's historical cards");
      check(!$("spectator-hand").hidden&&cardIds("spectator-hand").length===0&&$("spectator-hand").children.filter(n=>n.className==="card back").length===expected.handSizes[1-p],"Opponent hand stays face down in both live and review");
      for(const [id,count] of [["bot-secret",expected.secretSizes[1-p]],["bot-discards",expected.discardSizes[1-p]]]){
        check(cardIds(id).length===0&&$(id).children.filter(n=>n.className==="card mini back").length===count,"Unfinished replay hides opposing private piles and unused card");
      }
      check(!$("deck").hidden&&$("unused").hidden&&$("unused").children.length===0&&Number($("deck").textContent)===expected.deckSize+1,"Unused card remains in displayed deck");
      auditActions(expected,p);
      check(positionIs(s.round,step),"Timeline highlights displayed position");
    }
    selectFrame(s.round,0);assertFrame(0);
    s.events.forEach((e,i)=>{
      const b=rows[i+1];
      check(!!b,"History row contains replay button");
      if(e.kind==="hidden"){
        const ids=e.player===p?(e.action===1?s.secret[p]:s.discard[p]):[];
        const text=label(e.player)+" played "+E.actions[e.action].name+(ids.length?": "+plainNames(ids):"");
        check(eq(b.querySelectorAll(".counter").map(n=>n.getAttribute("aria-label")),timelineNames(ids))&&b.querySelectorAll(".counter").every(n=>!n.title),"History hidden-action counters respect viewer without individual tooltips");
        check(b.querySelectorAll(".history-hidden-counter").length===(ids.length?0:E.actions[e.action].size),"Unknown suits show only the public number of hidden-card placeholders");
        check(b.getAttribute("aria-label")==="Round "+s.round+" · "+globalThis.HanamikojiReplay.turnInfo(s.events,i+1).label+": "+text,"History accessibility label respects viewer");
        auditedHidden.add(p+":"+e.player+":"+e.action);
      }
      b.fire("click");assertFrame(i+1);
      if(e.kind==="offer"){
        const groups=e.action===3?[e.groups.flat()]:e.groups.map(g=>g.slice().sort((a,b)=>a-b)).sort((a,b)=>E.suitOf(a[0])-E.suitOf(b[0])||E.suitOf(a[1])-E.suitOf(b[1]));
        for(const box of [b,$("replay-event")]){
          const rendered=box.querySelectorAll(".history-offer-move")[0];
          check(rendered&&rendered.classList.contains("move-display"),"History and Replay use the shared offer renderer");
          const suitGroups=rendered.querySelectorAll(".history-cards");
          check(eq(suitGroups.map(g=>g.children.map(c=>box===b?c.getAttribute("aria-label"):c.title)),groups.map(box===b?timelineNames:suitNames))&&(box!==b||suitGroups.every(g=>g.children.every(c=>!c.title))),"Offer circles use canonical suit order without breaking pairs or adding timeline tooltips");
          check(suitGroups.every(g=>g.classList.contains("move-group")),"Both Gift and Competition use move boxes");
          check(suitGroups.every(g=>g.classList.contains("move-pair")===(e.action===4)),"Only Competition marks two separate pairs");
          check(rendered.querySelectorAll(".move-pair-divider").length===(e.action===4?1:0),"Only Competition has a pair divider");
        }
        const text=label(e.player)+" played "+E.actions[e.action].name+" "+(e.action===3?plainNames(groups[0]):groups.map(g=>"["+plainNames(g)+"]").join(" / "));
        check(b.getAttribute("aria-label")==="Round "+s.round+" · "+globalThis.HanamikojiReplay.turnInfo(s.events,i+1).label+": "+text,"Accessible offer text preserves action and pair groups");
        auditedOffers.add(e.action);
      }
      if(e.kind==="choice"){
        const groups=b.querySelectorAll(".history-cards"),detail=$("replay-event").querySelectorAll(".history-cards");
        check(eq(groups.map(g=>g.children.map(c=>c.getAttribute("aria-label"))),[timelineNames(e.taken)])&&groups[0].children.every(c=>!c.title)&&groups[0].classList.contains("move-group"),"Timeline choice shows only the taken card or pair");
        check(b.children[1].textContent==="→"&&b.children[2].textContent==="P"+(e.player+1),"Timeline points the selected cards toward the recipient");
        check(b.getAttribute("aria-label").includes(" received "),"Choice accessibility label still describes both allocations");
        check(eq(detail.map(g=>g.children.map(c=>c.title)),[suitNames(e.taken),suitNames(e.given)])&&detail.every(g=>g.classList.contains("move-group")),"Analysis caption retains both allocations");
      }
      if(e.kind==="hidden"){
        const ids=e.player===p?(e.action===1?s.secret[p]:s.discard[p]):[];
        check(eq($("replay-event").querySelectorAll(".counter").map(n=>n.title),suitNames(ids)),"Replay caption respects viewer");
        for(const box of [b,$("replay-event")]){
          const groups=box.querySelectorAll(".history-cards");
          check(groups.length===(ids.length?1:0)&&groups.every(g=>g.classList.contains("move-group")),"Visible Secret and Trade-off cards use move boxes; hidden cards remain hidden");
        }
      }
    });
    clicks("replay-live");
  }
  for(const starter of [0,1])for(const last0 of [1,2,3,4])for(const last1 of [1,2,3,4]){
    const initial=E.newGame(S.rng(400+starter*100+last0*10+last1),starter);
    const orders=[last0,last1].map(last=>[...[1,2,3,4].filter(k=>k!==last),last]);
    const baseline=handoffCount;
    paste(I.exportGame(["local","local"],initial,[],[],1));
    let lastViewer=null,expectedHandoffs=0,guard=0;
    while(["act","choose"].includes(current().state.phase)&&guard++<20){
      const s=current().state,p=s.phase==="act"?s.turn:1-s.pending.actor,forced=forcedAction(s);
      if(forced!==null){
        check(!$("handover-dialog").open&&timers.size===1,"No handoff before any forced final action");
        check(lastViewer!==null&&$("bottom-name").textContent==="Player "+(lastViewer+1),"Forced action keeps last confirmed perspective");
        if(p!==lastViewer){
          automaticOtherSeat++;
          check(cardIds("bot-secret").length===0&&cardIds("bot-discards").length===0,"Opposing forced action keeps private piles hidden");
          if(!forcedImport)forcedImport=JSON.parse(JSON.stringify(s));
        }
        const expected=JSON.parse(JSON.stringify(s));if(typeof forced==="number")E.choose(expected,p,forced);else E.play(expected,p,forced.action,forced.cards);
        await tick();check(eq(current().state,expected),"Automatic action uses exactly the forced cards");
        if(forced?.action===3){automaticGiftChoice++;check(current().state.phase==="choose","Forced Gift still creates a choice");}
        continue;
      }
      const needed=lastViewer!==p;
      check($("handover-dialog").open===needed,"Handoff iff the next manual decision belongs to a different or unconfirmed viewer");
      if(needed){
        check($("handover-position").textContent==="Round "+s.round+" · Move "+(globalThis.HanamikojiReplay.turnInfo(s.events).turn+(s.phase==="choose"?0:1))+(s.phase==="choose"?" · Response":""),"Handoff number matches next History event");
        check($("history").children.length===0&&cardIds("hand").length===0&&cardIds("secret").length===0&&cardIds("discards").length===0,"Handoff scrubs prior viewer's private history and replay");
        expectedHandoffs++;clicks("handover-continue");lastViewer=p;
      }
      check(eq(cardIds("hand"),sorted(s.hands[p])),"Manual decision sees only the acting seat's hand");
      if(last0===4&&last1===4)auditHistory(s,p);
      if(s.phase==="act")play(orders[p][s.used[p].length]);
      else $("choice-panel").children[2].children[0].fire("click");
    }
    check(guard<20&&["roundEnd","gameOver"].includes(current().state.phase)&&!$("handover-dialog").open,"Round completes without extra handoff");
    check(handoffCount-baseline===expectedHandoffs,"Actual handoff count equals the minimum for manual decisions");
    const end=current().state,block=$("history").querySelector(".timeline-recorded").children.at(-1),footer=block.children.at(-1);
    check($("review-analysis").hidden===(end.phase!=="gameOver"),"Analysis appears only at match end, not intermediate scoring");
    check(!$("result-panel").hidden&&$("result-panel").children.length===1&&$("result-panel").children[0].tag==="button","Round continuation is a single status-bar button");
    if(end.phase==="roundEnd")check($("status").textContent==="Round complete"&&$("status").title.includes("Victory markers carry over"),"Status bar reports the round result and carry-over");
    check(block.children.length===11&&block.querySelectorAll("[data-step]").length===14&&footer.textContent==="Reveal"+E.view(end,0).scores.map(s=>s.points).join("–"),"Round heading, eight turns, start and scored reveal retain 14 positions");
    const result=E.view(end,lastViewer),other=1-lastViewer;
    check(footer.title.includes("P1: "+I.scoreText(result,0)+" · P2: "+I.scoreText(result,1)),"Reveal tooltip includes scores");
    if(last0===4&&last1===4){
      const revealed=[result.revealedSecrets[lastViewer],result.revealedSecrets[other],result.revealedDiscards[lastViewer],result.revealedDiscards[other],[result.revealedUnused]];
      footer.fire("click");
      const groups=$("replay-event").querySelectorAll(".history-cards");
      check(eq(groups.map(g=>g.children.map(c=>c.title)),revealed.map(suitNames))&&groups.every(g=>g.classList.contains("move-group")),"Reveal caption retains five revealed groups");
      check(!$("replay-event").textContent.endsWith("."),"Reveal caption omits its final period");
      clicks("replay-live");
    }
    if(end.phase==="roundEnd"){
      const nextStarter=1-end.starter,same=lastViewer===nextStarter;
      if(same){sameSeatNextRound++;check($("result-panel").children.at(-1).textContent.includes("Player "+(lastViewer+1)),"Same player gets a named next-round button");}
      else otherSeatNextRound++;
      const beforeCount=handoffCount;
      $("result-panel").children.at(-1).fire("click");
      check(current().state.round===2&&$("handover-dialog").open===!same&&handoffCount-beforeCount===(same?0:1),"New round hands off only if the starter changes viewer");
      if(!same){check($("handover-position").textContent==="Round 2 · Move 1","Move numbering resets for the new round");clicks("handover-continue");}
    }
  }
  check(automaticOtherSeat>0&&automaticGiftChoice>0&&sameSeatNextRound>0&&otherSeatNextRound>0&&forcedImport,"Exercised forced actions, choices and both next-round paths");
  check(auditedHidden.size===8,"Audited Secret and Trade-off history for both viewers, both actors");
  check(auditedOffers.has(3)&&auditedOffers.has(4),"Audited Gift and Competition history notation");
  // Import/reload at an automatic action has no confirmed viewer. Nothing
  // private should be displayed before it executes or the next manual prompt.
  paste(I.exportGame(["local","local"],forcedImport,[],[],1));
  check(!$("handover-dialog").open&&cardIds("hand").length===0&&cardIds("secret").length===0&&$("history").children.length===0,"Unconfirmed forced import stays private without modal");
  check(!press("h").defaultPrevented&&!press("ArrowUp").defaultPrevented&&!press("PageUp").defaultPrevented,"History shortcuts cannot bypass unconfirmed-viewer privacy");clicks("replay-prev");check($("replay-live").hidden&&$("review-analysis").hidden,"Unconfirmed viewer cannot open private history");
  await tick();
  if($("handover-dialog").open)clicks("handover-continue");
  while(timers.size)await tick();
  if($("handover-dialog").open)clicks("handover-continue");
  start("0.1","0.2");r=current();
  check(eq(r.players,["0.1","0.2"])&&r.state.starter===0&&timers.size===0,"Spectator starts paused");
  check($("bottom-name").textContent==="v0.1"&&$("top-name").textContent==="v0.2"&&$("status").textContent.includes("v0.1 to play")&&$("game-mode").textContent==="Spectating","Bot spectator headings, mode and turn status identify versions");
  press(" ");check(timers.size===1,"Spectator playback begins");
  document.body.focus();
  const historyWasHidden=$("timeline").hidden;
  check(press("H").defaultPrevented&&$("timeline").hidden!==historyWasHidden&&$("history-toggle").title===(historyWasHidden?"Hide":"Show")+" history (H)","H toggles History and updates the tooltip");
  check(press("h").defaultPrevented&&$("timeline").hidden===historyWasHidden&&boardFocused()&&timers.size===1&&$("replay-live").hidden,"H restores the panel and board focus without pausing playback");
  press(" ");check(timers.size===0,"Spectator playback pauses");
  check(eq(cardIds("hand"),sorted(r.state.hands[0]))&&eq(cardIds("spectator-hand"),sorted(r.state.hands[1]))&&$("unused").hidden&&!$("deck").hidden&&Number($("deck").textContent)===8,"Both spectator hands visible but deck bottom hidden");
  check(!$("spectator-hand").hidden,"Upper player area is always present");
  // A paused, unfinished game can preview the same cosmetic renderer.
  const previewBefore=JSON.stringify(current().state);
  const restoreAnimationSetting=$("animation-toggle").getAttribute("aria-pressed")==="false";
  if(restoreAnimationSetting)press("a");
  check(window.HanamikojiFireworks.preview(3)===true&&frames.size===1,"Console preview can run before a win");
  runFrame(100);runFrame(850);
  const previewCanvas=document.body.children.find(n=>n.className==="victory-fireworks");
  check(previewCanvas.context.strokes.length===6&&previewCanvas.context.strokes.filter((_,i)=>i%2===1).every(s=>s.width===3),"Custom spark width used");
  check(previewCanvas.context.strokes.filter((_,i)=>i%2===0).every(s=>Math.abs(s.width-3*5/1.8)<1e-9),"Glow scales proportionally");
  check(window.HanamikojiFireworks.preview()===true&&frames.size===1&&document.body.children.filter(n=>n.className==="victory-fireworks").length===1,"Replacing preview does not leak canvas or frames");
  runFrame(100);runFrame(850);
  const defaultPreview=document.body.children.find(n=>n.className==="victory-fireworks");
  check(defaultPreview.context.strokes.filter((_,i)=>i%2===1).every(s=>s.width===6),"Default width unchanged by custom preview");
  {
    const ctx=defaultPreview.context,firstClear=ctx.clears.length;
    check(defaultPreview.width*defaultPreview.height<=1000000,"Reduced backing-store pixel cap");
    const previousPaths=ctx.paths;
    runFrame(858);check(ctx.clears.length===firstClear&&ctx.paths===previousPaths&&frames.size===1,"Frames before the next 30 Hz slot do no drawing or clearing");
    runFrame(884);
    const rects=ctx.clears.slice(firstClear),w=window.innerWidth,h=window.innerHeight,dpr=window.devicePixelRatio;
    check(eq(rects,[[0,0,w,h]]),"Exactly one full-canvas clear per visible frame");
    check(ctx.strokes.length===6&&ctx.paths===previousPaths+3&&frames.size===1,"Next eligible frame still draws all three bursts");
    const beforeBlank=ctx.clears.length;
    runFrame(2000);check(ctx.clears.length===beforeBlank+1&&ctx.strokes.length===0,"Clear the final visible bursts once");
    const blankClears=ctx.clears.length;
    runFrame(2016);runFrame(2100);check(ctx.clears.length===blankClears&&ctx.strokes.length===0&&frames.size===1&&timers.size===0,"Blank frames do not redraw or create extra timers");
    runFrame(2167);check(ctx.strokes.length===2,"Next cycle resumes drawing on the 30 Hz clock");
    const beforeResize=ctx.clears.length,transforms=ctx.transforms;
    window.innerWidth=3840;window.innerHeight=2160;window.devicePixelRatio=2;
    runFrame(2350);
    check(ctx.transforms===transforms+1&&ctx.clears.length===beforeResize&&ctx.strokes.length===4&&defaultPreview.width*defaultPreview.height<=1000000,"Resize clears the old backing store without an extra clear and preserves pixel cap");
    window.innerWidth=w;window.innerHeight=h;window.devicePixelRatio=dpr;
  }
  window.HanamikojiFireworks.stop();
  // All three bursts are active throughout 400–1400 ms. The same clock
  // must paint thirty times in this one-second window at either refresh rate.
  for(const hz of [60,120,144]){
    check(window.HanamikojiFireworks.preview()===true,"Frame cap preview starts");
    const ctx=document.body.children.find(n=>n.className==="victory-fireworks").context;
    const first=Math.ceil(.4*hz);
    for(let i=0;i<=first;i++)runFrame(i*1000/hz);
    const paths=ctx.paths,clears=ctx.clears.length;
    for(let i=first+1;i<=first+hz;i++)runFrame(i*1000/hz);
    check(ctx.paths-paths===90&&ctx.clears.length-clears===30,"Thirty rendered frames and thirty full clears at "+hz+" Hz");
    check(frames.size===1&&timers.size===0,"Frame cap retains one callback and no timers");
    window.HanamikojiFireworks.stop();
  }
  check(frames.size===0&&!document.body.children.some(n=>n.className==="victory-fireworks")&&JSON.stringify(current().state)===previewBefore&&timers.size===0,"Stopping preview leaves match and scheduler unchanged");
  for(const bad of [0,-1,Infinity,NaN,13,"3"]){let rejected=false;try{window.HanamikojiFireworks.preview(bad);}catch(e){rejected=e instanceof RangeError;}check(rejected,"Invalid preview width rejected");}
  if(restoreAnimationSetting)press("a");
  check($("unused").hidden&&$("unused").children.length===0&&eq(cardIds("spectator-hand"),sorted(r.state.hands[1])),"Active spectator reveals both hands but not the bottom card");
  check(document.title==="Hanamikoji · Spectating"&&!$("spectator-controls").hidden,"Spectator title and controls");
  await oneStep();check(current().state.events.length===1&&timers.size===0,"Single step commits one action");
  check(cardIds("secret").length===1&&cardIds("bot-secret").length===0,"Spectator sees first secret");
  await oneStep();check(current().state.events.length===2&&timers.size===0&&cardIds("bot-secret").length===1,"Single step includes upper bot");
  check(observed.every(v=>v.revealedDeal===null&&v.revealedSecrets===null&&v.revealedDiscards===null&&v.hand.length===v.handSizes[v.player]),"Bots get legal observations, not spectator views");
  press(" ");check(timers.size===1,"Space schedules playback");press(" ");check(timers.size===0,"Space pauses playback");press(" ");check(timers.size===1,"Space resumes playback");clicks("replay-prev");check(timers.size===0&&!$("replay-live").hidden,"Review pauses playback");
  const beforeReplayLive=JSON.stringify(current().state);
  clicks("playback-toggle");check(timers.size===1&&$("playback-toggle").getAttribute("aria-label")==="Pause replay","Spectator history uses independent replay clock");
  await tick();check(timers.size===0&&$("replay-live").hidden&&JSON.stringify(current().state)===beforeReplayLive&&$("playback-toggle").getAttribute("aria-label")==="Play","Catching up to live leaves spectator paused without another decision");
  clicks("replay-prev");clicks("playback-step");check(timers.size===0&&$("replay-live").hidden&&JSON.stringify(current().state)===beforeReplayLive,"Replay step to live never schedules a spectator decision");
  clicks("replay-prev");clicks("replay-live");check(timers.size===0,"Returning live does not resume");
  press("a");
  const liveTraceStart=motionTrace.length,beforeTrade=current().state;check(!press("n").defaultPrevented&&timers.size===0,"N does not step during a game");clicks("playback-step");check(timers.size===1,"Step button schedules one step");await tick();
  const afterTrade=current().state,newCard=afterTrade.draws[1].at(-1),tradeCaption=$("status").textContent;
  check(tradeCaption.endsWith(" · Trade-off")&&positionIs(afterTrade.round,afterTrade.events.length),"Live History and status describe the move at animation start");
  check(document.body.children.length>0&&$("playback-step").disabled,"Animated step holds playback through flight");
  check(cardIds("discards").length===0&&eq(cardIds("spectator-hand"),sorted(beforeTrade.hands[1]))&&Number($("deck").textContent)===beforeTrade.deck.length+1,"Trade-off and draw remain hidden during outgoing flight");
  await tick();check(eq(cardIds("discards"),sorted(afterTrade.discard[0]))&&!cardIds("spectator-hand").includes(newCard)&&Number($("deck").textContent)===beforeTrade.deck.length+1,"Discard lands before next draw is revealed");
  check($("spectator-hand").querySelectorAll(".arrival-slot").length===1&&document.body.children.length===0,"Empty draw slot appears before flight");
  check($("status").textContent===tradeCaption&&positionIs(afterTrade.round,afterTrade.events.length),"Live status and History remain unchanged at the draw stage");
  checkArrival("spectator-hand",afterTrade.hands[1],newCard);
  await tick();check($("spectator-hand").querySelectorAll(".arrival-slot").length===1&&document.body.children.length===1&&!cardIds("spectator-hand").includes(newCard),"Dashed draw destination persists during flight");
  await tick();check(eq(cardIds("spectator-hand"),sorted(afterTrade.hands[1]))&&Number($("deck").textContent)===afterTrade.deck.length+1&&$("spectator-hand").querySelectorAll(".arrival-slot").length===0,"Draw only appears on landing");
  check($("status").textContent===tradeCaption,"Live status remains unchanged after draw landing");
  await remaining();check(document.body.children.length===0&&!$("playback-step").disabled,"Animation completes without another decision");
  check($("status").textContent!==tradeCaption,"Live status advances when the move settles");
  await oneStep();const lowerDraw=current().state;
  await tick();checkArrival("hand",lowerDraw.hands[0],lowerDraw.draws[0].at(-1));
  await remaining(); // Other player's Trade-off.
  const beforeOffer=current().state;await oneStep();
  const pendingOffer=current().state;check(pendingOffer.phase==="choose"&&offerIds().length===0&&$("choice-panel").querySelectorAll(".arrival-slot").length===pendingOffer.pending.groups.flat().length&&$("lower-offer").children[0]===$("choice-panel"),"Offer has one empty destination per card on offering side");
  check(eq(tableCounts(),beforeOffer.table.map(E.counts)),"No table changes while offer flies");
  check($("choice-panel").children[2].children.every(b=>!b.getAttribute("aria-label").includes(" · ")),"Arriving offer does not announce card identities early");
  await tick();check(eq(offerIds(),sorted(pendingOffer.pending.groups.flat()))&&$("choice-panel").querySelectorAll(".arrival-slot").length===0,"Filled offer has no arrival outlines");await remaining();
  await oneStep();const chosen=current().state,choiceCaption=$("status").textContent;
  check(choiceCaption.endsWith(" chose")&&positionIs(chosen.round,chosen.events.length),"Live choice selects History before allocation");
  check(offerIds().length===0&&eq(tableCounts(),pendingOffer.table.map(E.counts)),"Choice flies from empty offer slots before table counters change");
  check($("choice-panel").querySelectorAll(".arrival-slot").length===0&&$("choice-panel").querySelectorAll(".departure-slot").length===pendingOffer.pending.groups.flat().length,"Allocation retains invisible departure slots without arrival outlines");
  await tick();check(eq(tableCounts(),chosen.table.map(E.counts)),"Choice allocation appears at landing");
  check($("status").textContent===choiceCaption,"Live choice caption is stable through allocation");
  while(timers.size){await tick();if(timers.size)check($("status").textContent===choiceCaption,"Live choice caption remains stable until settling");}
  clicks("playback-toggle");let guard=0,scoring=false,previousOwners=null,checkedAwards=0;
  const displayedOwners=()=>$("board").children.map(c=>{const cls=c.children[1].children[0].className;return cls.includes(" you")?0:cls.includes(" bot")?1:null;});
  while(timers.size&&guard++<100){
    const prior=current().state;await tick();const after=current().state;
    if(!scoring&&["roundEnd","gameOver"].includes(after.phase)){
      scoring=true;previousOwners=prior.owners.slice();check($("result-panel").hidden&&positionIs(after.round,after.events.length-1)&&!historyButton(after.round,after.events.length)&&$("review-analysis").hidden,"Live scoring shows only the final move in History until reveal settles");
      check(eq(tableCounts(),prior.table.map(E.counts))||eq(tableCounts(),after.table.map(E.counts)),"Secret counters withheld before reveal");
    }
    if(markerOrder.length>checkedAwards){
      check(markerOrder.length===checkedAwards+1&&markerOrder.at(-1)===checkedAwards,"One marker at a time, left to right");
      const partial=previousOwners.map((o,i)=>i<checkedAwards?after.owners[i]:o);
      check(eq(displayedOwners(),partial),"Later markers keep previous owners until their turn");
      for(const p of [0,1])check($(p===0?"human-score":"bot-score").getAttribute("aria-label")===I.scoreText({scores:E.score(partial)},p),"Scores follow each completed award");
      check($("result-panel").hidden,"Result waits for final award");
      check(!$("spectator-hand").hidden&&$("unused").hidden&&$("board-panel").dataset.phase==="act","Full player rows and hidden bottom card persist during award animation");checkedAwards++;
    }
  }
  check(checkedAwards===7&&eq(displayedOwners(),current().state.owners),"All seven suits settle in board order");
  check(scoring&&["roundEnd","gameOver"].includes(current().state.phase)&&timers.size===0&&!$("result-panel").hidden,"Continuous playback settles then stops at scoring");
  check($("board-panel").dataset.phase===current().state.phase,"Scored display enables compact pile-only rows");
  check(!$("spectator-hand").hidden&&$("spectator-hand").children.length===0&&!$("unused").hidden&&$("deck").hidden&&Number($("deck").textContent)===1&&$("unused").children[0].title.includes(I.itemNames[E.suitOf(current().state.removed)]),"Completed scoring preserves player area and reveals bottom card");
  // Compare actual Web Animation calls from forward play and replay.
  const liveTrace=motionTrace.slice(liveTraceStart),paritySave=storage.get(S.key),parityDecisions=observed.length,parityStart=motionTrace.length;
  selectFrame(beforeTrade.round,beforeTrade.events.length);
  clicks("playback-toggle");let replayGuard=0;
  while(timers.size&&replayGuard++<180)await tick();
  check(timers.size===0&&$("replay-live").hidden,"Shared animation pipeline reaches the recorded round result");
  check(eq(motionTrace.slice(parityStart),liveTrace),"Replay and live spectator use identical card and marker animation traces");
  check(storage.get(S.key)===paritySave&&observed.length===parityDecisions&&document.body.children.length===0,"Animation parity replay preserves match and makes no bot decisions");
  press("a");
  const fixture=require("./recorded-games.json").find(f=>f.rounds.length>1),finished=I.restore(fixture.fragment);
  const firstRecord=JSON.parse(S.encode(finished.players,finished.state,finished.archive,null,[],0)).rounds[0];
  const first=S.restore(JSON.stringify({schema:2,players:["0.1","0.2"],decisionSeed:0,selectedAction:null,selected:[],rounds:[firstRecord]}));
  paste(I.exportGame(first.players,first.state,[],[],0));check(current().state.phase==="roundEnd"&&$("review-analysis").hidden,"Analysis stays hidden at imported intermediate round end");
  $("result-panel").children[0].focus();
  check(press("Home").defaultPrevented&&positionIs(1,0)&&!$("replay-live").hidden,"Home starts review from the live round-end screen without timeline focus");
  check($("board-panel").dataset.phase==="act"&&$("review-analysis").hidden,"Historical start restores full rows without revealing Analysis");
  check(press("End").defaultPrevented&&$("replay-live").hidden&&$("board-panel").dataset.phase==="roundEnd","End returns to the compact live round-end screen");
  check(!$("spectator-hand").hidden&&!$("unused").hidden,"Imported round result preserves upper area and reveals bottom card");
  const roundCode=I.exportGame(first.players,first.state,[],[],0);
  check(!$("playback-toggle").disabled&&!$("playback-step").disabled,"Both playback controls available at round end");
  clicks("playback-step");let next=current();
  check(next.state.round===2&&next.state.starter===1-first.state.starter&&next.state.events.length===0&&next.archive.length===1&&timers.size===0,"Step deals next round and remains paused");
  check(!$("spectator-hand").hidden&&$("unused").hidden&&!$("deck").hidden&&eq(cardIds("spectator-hand"),sorted(next.state.hands[1])),"Next deal restores upper hand and deck count");
  paste(roundCode);press(" ");next=current();
  check(next.state.round===2&&next.state.events.length===0&&next.archive.length===1&&timers.size===1,"Play deals next round and schedules first decision");
  await tick();check(current().state.events.length===1&&timers.size===1,"Play continues automatically in next round");
  press(" ");check(timers.size===0,"Pause stops next-round playback");
  paste(roundCode);$("result-panel").children.at(-1).fire("click");check(current().state.round===2&&current().state.starter===1-first.state.starter&&timers.size===0,"Next round button still advances and pauses");
  // A historical round result is a pause boundary even when there are
  // further rounds in the match, with or without move animations.
  const historicalCode=I.exportGame(["0.1","0.2"],finished.state,finished.archive,[],finished.decisionSeed);
  const initialMotion=$("animation-toggle").getAttribute("aria-pressed")==="true";
  for(const animated of [false,true]){
    if(($("animation-toggle").getAttribute("aria-pressed")==="true")!==animated)press("a");
    paste(historicalCode);
    const boundarySave=storage.get(S.key),boundaryDecisions=observed.length,boundaryWorkers=workers.length;
    selectFrame(1,12);clicks("playback-toggle");await remainingReplay();
    check(positionIs(1,13)&&$("board-panel").dataset.phase==="roundEnd"&&!$("replay-live").hidden&&timers.size===0&&$("playback-label").textContent==="Play","Historical round pauses after scoring with motion "+animated);
    check(!$( "playback-toggle").disabled&&!$("playback-step").disabled&&$("playback-toggle").getAttribute("aria-label")==="Play next round"&&$("playback-step").getAttribute("aria-label")==="Step to next round","Replay round end offers explicit next-round controls");
    clicks("playback-step");check(positionIs(2,0)&&timers.size===0&&$("playback-label").textContent==="Play","Step starts next recorded round paused");
    selectFrame(1,13);check(press(" ").defaultPrevented&&positionIs(2,0)&&timers.size===1&&$("playback-label").textContent==="Pause","Play starts next recorded round and resumes autoplay");
    press(" ");check(timers.size===0&&storage.get(S.key)===boundarySave&&observed.length===boundaryDecisions&&workers.length===boundaryWorkers,"Round boundary playback leaves the recorded match unchanged");
  }
  if(($("animation-toggle").getAttribute("aria-pressed")==="true")!==initialMotion)press("a");
  start("0.5","0.5");clicks("playback-step");const pending=runTimer();check(workers.length&&workers.at(-1).msg.view.player===0,"Worker receives acting seat's view");
  const w=workers.at(-1);clicks("playback-toggle");clicks("playback-toggle");await pending;
  check(w.terminated&&current().state.events.length===0&&timers.size===0,"Pause cancels pending search without committing a move");
  start("local","0.1",true);clicks("animation-toggle");await tick();
  check(document.body.children.some(n=>n.className==="card back"&&n.dataset.cardId===undefined),"Hidden opponent move animates face down");
  clicks("animation-toggle");check(document.body.children.length===0,"Animation toggle cancels existing flights");
  // Exercise actual nonzero hand/pile geometry. Empty pile contents have
  // zero dimensions, unlike a populated pile or a reserved arrival slot.
  clicks("animation-toggle");
  {
    const originalRect=FakeElement.prototype.getBoundingClientRect;
    const bounds=(left,center,width)=>{const height=width*138/101,top=center-height/2;return Object.create({left,top,width,height,right:left+width,bottom:top+height});};
    const specs=[["hand",100,480,70],["spectator-hand",100,100,70],["secret",640,480,52.5],["discards",720,480,52.5],["bot-secret",640,100,52.5],["bot-discards",720,100,52.5]];
    FakeElement.prototype.getBoundingClientRect=function(){
      for(const [id,left,center,width] of specs){
        const box=$(id),i=box.children.indexOf(this);
        if(i>=0&&this.className.split(" ").includes("card"))return bounds(left+i*(width+2),center,width);
        if(this===box&&id!=="hand"&&id!=="spectator-hand"&&!box.children.some(n=>n.className.split(" ").includes("card")))return {left,top:center,width:0,height:0,right:left,bottom:center};
      }
      return originalRect.call(this);
    };
    try{
      for(const [p,hidden] of [[0,false],[1,false],[1,true]])for(const action of [1,2]){
        const s=E.newGame(S.rng(71+p*10+action),p);
        if(action===2){
          E.play(s,p,1,s.hands[p].slice(0,1));
          E.play(s,1-p,1,s.hands[1-p].slice(0,1));
        }
        paste(I.exportGame(hidden?["local","0.1"]:["0.1","0.2"],s,[],[],17));
        if(hidden)await tick();else await oneStep();
        const after=current().state,pile=p===0?(action===1?"secret":"discards"):(action===1?"bot-secret":"bot-discards");
        const slots=$(pile).querySelectorAll(".arrival-slot"),moving=document.body.children.filter(n=>n.classList.contains("flight-card"));
        check(slots.length===action&&moving.length===action,"Every hidden-action card has a flight and individual destination");
        check(slots.every(n=>n.dataset.cardId===undefined&&n.getAttribute("aria-hidden")==="true"),"Pile destinations expose no card identities");
        check(new Set(moving.map(n=>n.style.left)).size===action,"Trade-off flights start from distinct hand cards, including backs");
        for(const [i,n] of moving.entries()){
          const target=slots[i].getBoundingClientRect(),m=n.animationFrames.at(-1).transform.match(/^translate\(([-+\deE.]+)px,([-+\deE.]+)px\) scale\(([-+\deE.]+)\)$/);
          check(m,"Flight has a translation and scale");
          const [,dx,dy,scale]=m.map(Number);
          check(dx>0&&Math.abs(dy)<1e-6,"Secret and Trade-off travel horizontally to the right on both sides");
          check(Math.abs(parseFloat(n.style.left)+parseFloat(n.style.width)/2+dx-target.left-target.width/2)<1e-6,"Each flight lands at its own pile-card center");
          check(Math.abs(scale-.75)<1e-6,"Flight shrinks to exactly the smaller pile-card size");
          check(!hidden||n.className==="card back"&&n.dataset.cardId===undefined,"Hidden opposing flights stay face down");
        }
        await tick();
        check($(pile).querySelectorAll(".arrival-slot").length===0,"Anonymous slots disappear on landing");
        const ids=(action===1?after.secret:after.discard)[p];
        check(hidden?cardIds(pile).length===0&&$(pile).children.filter(n=>n.className==="card mini back").length===action:eq(cardIds(pile),sorted(ids)),"Landed pile preserves its visibility and exact contents");
        await remaining();
      }
    }finally{FakeElement.prototype.getBoundingClientRect=originalRect;}
  }
  // Exercise left, middle and right insertion positions in both visible hands
  // with reproducible legal deals, rather than relying on a random shuffle.
  for(const starter of [0,1]){
    const receiver=1-starter,box=receiver===0?"hand":"spectator-hand";
    for(const desired of [0,3,6]){
      let s,drawn,rank;
      for(let seed=1;seed<10000;seed++){
        s=E.newGame(S.rng(seed),starter);drawn=s.deck.at(-1);
        rank=sorted(s.hands[receiver].concat(drawn)).indexOf(drawn);
        if(rank===desired)break;
      }
      check(rank===desired,"Found deterministic draw-position fixture");
      paste(I.exportGame(["0.1","0.2"],s,[],[],17));
      await oneStep();const after=current().state;
      await tick();checkArrival(box,after.hands[receiver],drawn);
      await tick();checkArrival(box,after.hands[receiver],drawn);
      await tick();check(eq(handOrder(box),sorted(after.hands[receiver]))&&Number($(box).children[desired].dataset.cardId)===drawn,"Draw reveals in the exact reserved slot");
      await remaining();
    }
  }
  for(const players of [["local","local"],["0.1","0.5"],["0.5","0.5"],["local","0.3"]]){
    const s=E.newGame(S.rng(8),1),selected=players[1]==="local"?s.hands[1].slice(0,2):[],x=I.exportGame(players,s,[],selected,9),back=I.restore(x);
    check(x.startsWith("2.")&&eq(back.players,players)&&eq(back.state,s)&&eq(back.selected,selected),"Independent controller code round trip");
  }
  // Test actual final-choice transitions rather than imported final results.
  function beforeWin(winner){
    for(let seed=1;seed<500;seed++){
      const s=E.newGame(S.rng(seed),0);
      while(s.phase==="act"||s.phase==="choose"){
        const before=JSON.parse(JSON.stringify(s));
        if(s.phase==="act"){const p=s.turn,m=E.legalMoves(E.view(s,p))[0];E.play(s,p,m.action,m.cards);}
        else E.choose(s,1-s.pending.actor,0);
        if(s.phase==="gameOver"&&s.winner===winner&&before.phase==="choose"&&before.pending.actor===1)return before;
      }
    }
    throw Error("No matching deterministic final-choice fixture");
  }
  const wins=[beforeWin(0),beforeWin(1)],fireworks=()=>document.body.children.find(n=>n.className==="victory-fireworks");
  function chooseLast(){const button=$("choice-panel").children[2].children[0];check(!button.disabled,"Human final choice available");button.fire("click");}
  async function settleToFireworks(expected){
    let guard=0;
    while(timers.size&&!fireworks()&&guard++<20)await tick();
    check(!!fireworks()===expected,"Celebration eligibility");
    if(expected){
      const f=fireworks();
      check(!$("result-panel").hidden&&current().state.phase==="gameOver","Fireworks follow displayed match result");
      check(f.getAttribute("aria-hidden")==="true"&&f.tag==="canvas"&&f.children.length===0&&frames.size===1,"One decorative canvas with one scheduled animation frame");
      check(timers.size===0,"Loop has no independent expiration timer");
      runFrame(100);runFrame(850);
      check(f.width*f.height<=1000000,"Canvas backing-store resolution is capped at one million pixels");
      const strokes=f.context.strokes;
      check(strokes.length===6&&strokes.every(s=>s.segments===140)&&new Set(strokes.map(s=>s.color)).size===3,"Three 140-spark bursts rendered in six batched strokes");
      runFrame(1250);const bright=f.context.strokes[1].alpha;
      runFrame(1500);check(f.context.strokes[1].alpha<bright&&f.context.strokes[1].alpha>0,"Elapsed-time fade decreases smoothly");
      check(frames.size===1,"Only one animation frame pending");
    }
  }
  paste(I.exportGame(["0.1","0.2"],wins[1],[],[],17));
  await oneStep();check(!fireworks()&&$("review-analysis").hidden,"No celebration or Analysis during scoring");
  await settleToFireworks(true);
  check(!$("review-analysis").hidden&&!$("replay-analysis").open,"Analysis appears collapsed at game end");
  check(!$("playback-toggle").disabled&&$("playback-step").disabled&&$("playback-toggle").getAttribute("aria-label")==="Play again","Completed match offers continuous rematch but not a single step");
  check($("result-panel").children[0].title==="Play again (N)","Spectator rematch has compact N tooltip");
  check(!$("spectator-hand").hidden&&!$("unused").hidden,"Final spectator result retains both player areas and reveals unused card");
  const loopingCanvas=fireworks();
  const burstColors=()=>loopingCanvas.context.strokes.filter((_,i)=>i%2===1).map(s=>s.color);
  const priorColors=burstColors();
  runFrame(1501);check(eq(burstColors(),priorColors),"Colors stay stable within a cycle");
  runFrame(2900);check(fireworks()===loopingCanvas&&loopingCanvas.context.strokes.length===6&&frames.size===1,"Fireworks repeat on the same canvas");
  const nextColors=burstColors();
  check(new Set(nextColors).size===3&&nextColors.every(c=>!priorColors.includes(c)),"Each cycle uses three different colors from its predecessor");
  const origins=loopingCanvas.context.strokes.filter((_,i)=>i%2===1).map(s=>s.firstOrigin);
  check(new Set(origins.map(p=>p.join(","))).size===3&&origins.every(([x,y])=>x>0&&x<window.innerWidth&&y>0&&y<window.innerHeight),"Three separate in-viewport bursts");
  runFrame(2050*10+850);check(fireworks()===loopingCanvas&&frames.size===1&&timers.size===0,"Repeated cycles never accumulate frames or timers");
  const click={preventDefault(){throw Error("Celebration intercepted click");},stopPropagation(){throw Error("Celebration stopped click");}};
  for(const f of [...(docCaptureEvents.click??[]),...(docEvents.click??[])])f(click);
  check(!fireworks()&&timers.size===0&&frames.size===0,"Next click dismisses fireworks without consuming interaction");
  document.body.focus();
  check(press("Home").defaultPrevented&&positionIs(1,0)&&!$("review-analysis").hidden,"Home starts review from the live game-end screen");
  check(press("End").defaultPrevented&&$("replay-live").hidden&&$("board-panel").dataset.phase==="gameOver","End restores the compact final result");
  clicks("replay-prev");
  const finishedBeforeSpace=JSON.stringify(current().state);
  press(" ");check(JSON.stringify(current().state)===finishedBeforeSpace&&timers.size===1,"Space plays history instead of rematching during review");
  const historicalAwards=markerOrder.length;
  await tick();check($("unused").hidden&&document.body.children.length>0,"Historical scoring flies the secrets before revealing the unused card");
  const scoringCaption=$("status").textContent;
  check(scoringCaption==="Reveal · Scoring","Replay announces scoring without the result at the start of the reveal");
  let scoringGuard=0;
  while(timers.size&&scoringGuard++<30){await tick();if(timers.size)check($("status").textContent===scoringCaption,"Scoring status stays stable until the result");}
  check(JSON.stringify(current().state)===finishedBeforeSpace&&timers.size===0&&$("replay-live").hidden,"Historical playback stops at completed match instead of rematching");
  check(eq(markerOrder.slice(historicalAwards),[0,1,2,3,4,5,6]),"Historical scoring animates all seven awards");
  clicks("replay-live");check(!fireworks(),"Repainting a final result does not celebrate again");
  clicks("rules-toggle");press("n");check(JSON.stringify(current().state)===finishedBeforeSpace&&timers.size===0,"N does not rematch with a dialog open");$("rules").close();
  press(" ");check(JSON.stringify(current().state)===finishedBeforeSpace&&timers.size===0,"Space does not rematch at game end");
  check(press(" ",{target:$("playback-toggle")}).defaultPrevented&&press(" ",{target:$("result-panel").children[0]}).defaultPrevented,"Space cannot activate a focused rematch button");
  check(press("n").defaultPrevented&&current().state.round===1&&current().state.events.length===0&&timers.size===1,"N starts a fresh spectator match and resumes autoplay");
  press(" ");check(timers.size===0,"Space pauses autoplay in the new match");
  paste(I.exportGame(["local","0.1"],wins[0],[],[],17));chooseLast();await settleToFireworks(true);
  press("a");check(!fireworks()&&timers.size===0&&frames.size===0,"Disabling animations removes celebration and cancels frame");
  press("a");paste(I.exportGame(["local","0.1"],wins[0],[],[],17));chooseLast();await settleToFireworks(true);
  press("Escape");check(!fireworks()&&frames.size===0,"Escape dismisses fireworks");
  paste(I.exportGame(["local","0.1"],wins[0],[],[],17));chooseLast();await settleToFireworks(true);
  document.hidden=true;for(const f of docEvents.visibilitychange??[])f();
  check(!fireworks()&&frames.size===0,"Hiding tab cancels animation even if no more frames run");
  document.hidden=false;runFrame(5000);check(!fireworks(),"Returning to tab does not restart celebration");
  paste(I.exportGame(["local","0.1"],wins[1],[],[],17));chooseLast();await settleToFireworks(false);
  paste(I.exportGame(["local","local"],wins[0],[],[],17));clicks("handover-continue");chooseLast();await settleToFireworks(false);
  press("a");paste(I.exportGame(["local","0.1"],wins[0],[],[],17));chooseLast();check(!fireworks()&&timers.size===0,"Animations off suppress celebration");
  check(window.HanamikojiFireworks.preview(3)===false&&!fireworks(),"Preview respects disabled animations");
  press("a");window.matchMedia=()=>({matches:true});
  paste(I.exportGame(["local","0.1"],wins[0],[],[],17));chooseLast();check(!fireworks()&&timers.size===0,"Reduced motion suppresses celebration");
  {
    const reduced={matches:false};window.matchMedia=()=>reduced;
    check(window.HanamikojiFireworks.preview()===true,"Preview starts with motion enabled");
    runFrame(100);reduced.matches=true;runFrame(200);
    check(!fireworks()&&frames.size===0,"Cached media query still responds to changes");
  }
  window.matchMedia=()=>({matches:false});
  const importedWin=JSON.parse(JSON.stringify(wins[0]));E.choose(importedWin,0,0);
  paste(I.exportGame(["local","0.1"],importedWin,[],[],17));check(!fireworks()&&timers.size===0,"Completed imports never celebrate");
  check($("position-judge").value==="0.5","Variations use the Analysis judge by default");
  clicks("replay-live");
  // Integrated timeline: every stored frame uses the shared board.
  const review=I.restore("2.9rdOXawUKttBMfJ3e1wQsAoBAgiGhgmEaOUymr5VMzgARxRR4AQgwgCpQg");
  paste(I.exportGame(review.players,review.state,review.archive,[],review.decisionSeed));
  const locations=review.replay.locations(),snapshot=JSON.stringify(current().state);
  const offerAt=locations.find(l=>review.replay.get(l.round,l.step,0).human.phase==="choose"),finalAt=locations.find(l=>l.step===12);
  for(const at of locations){
    selectFrame(at.round,at.step);
    const f=review.replay.get(at.round,at.step,0),v=f.human,last=at===locations.at(-1);
    check(positionIs(at.round,at.step),"Displayed timeline position selected");
    check($("board-panel").dataset.phase===v.phase,"Player area height follows displayed replay phase");
    check($("history").querySelectorAll("[data-step]").filter(n=>n.getAttribute("aria-current")==="step").length===1,"Exactly one selected item");
    check(Number($("round").textContent)===at.round&&Number($("deck").textContent)===v.deckSize+1,"Historical round and deck");
    check(eq(tableCounts(),[E.counts(v.table[0]),E.counts(v.table[1])]),"Historical played cards");
    if(v.phase==="act"||v.phase==="choose"||v.phase==="scoring"){
      check(eq(cardIds("hand"),sorted(v.hand))&&$("hand").children.every(n=>(n.tag==="button")===(v.phase==="act"&&v.turn===0)),"Only the acting historical hand is interactive in a finished match");
      check(eq(cardIds("spectator-hand"),sorted(f.bot.hand)),"Completed historical opposing hand revealed");
    }
    check($("unused").hidden===(v.revealedUnused===null)&&$("deck").hidden===(v.revealedUnused!==null),"Replay swaps deck count for bottom card only at reveal");
    if(v.pending){
      check(!$("choice-panel").hidden&&eq(offerIds(),sorted(v.pending.groups.flat()))&&$(v.pending.actor===1?"upper-offer":"lower-offer").children[0]===$("choice-panel"),"Historical offer visible on offering side");
      check($("choice-panel").children[2].children.every(n=>n.tag==="button"&&!n.disabled),"Completed historical offers can be explored");
      check($("choice-panel").children[2].dataset.action===String(v.pending.action),"Offer layout distinguishes Gift from Competition");
    }
    check($("replay-live").hidden===last,"Latest position restores live");
    check(!$("review-analysis").hidden,"Analysis stays available at every frame of a completed match");
    if(!last)check($("result-panel").hidden&&$("result-panel").children.length===0,"Historical results do not expose continuation controls");
    check(JSON.stringify(current().state)===snapshot,"Replay does not mutate live game");
  }
  selectFrame(offerAt.round,offerAt.step-1);
  check($("choice-panel").hidden,"Before offer");
  clicks("replay-next");check(!$("choice-panel").hidden,"Next shows offer");
  clicks("replay-next");check($("choice-panel").hidden&&$("status").textContent.includes("Response"),"Response shares offer number");
  clicks("replay-prev");check(!$("choice-panel").hidden,"Previous restores offer");
  $("history").focus();
  check(press("Home").defaultPrevented&&positionIs(locations[0].round,0),"Home goes to start");
  check(press("ArrowRight").defaultPrevented&&positionIs(locations[1].round,locations[1].step),"Right advances");
  check(press("ArrowUp").defaultPrevented&&positionIs(locations[0].round,0),"Up moves backward");
  check(press("ArrowDown").defaultPrevented&&positionIs(locations[1].round,locations[1].step),"Down moves forward");
  check(press("PageUp").defaultPrevented&&positionIs(locations[0].round,0),"PageUp jumps to current round start");
  const firstEnd=locations.findLast(p=>p.round===locations[0].round);
  check(press("PageDown").defaultPrevented&&positionIs(firstEnd.round,firstEnd.step),"PageDown jumps to current round end");
  const secondEnd=locations.findLast(p=>p.round===firstEnd.round+1);
  if(secondEnd){
    check(press("PageDown").defaultPrevented&&positionIs(secondEnd.round,secondEnd.step),"Repeated PageDown jumps to next round end");
    check(press("PageUp").defaultPrevented&&positionIs(secondEnd.round,0),"PageUp from round end jumps to same round start");
    check(press("PageUp").defaultPrevented&&positionIs(firstEnd.round,0),"Repeated PageUp jumps to previous round start");
  }
  $("history").focus();
  check(press("End").defaultPrevented&&$("replay-live").hidden,"End restores live");
  // Replay controls work for historical positions regardless of controller.
  const replaySave=storage.get(S.key),observedBeforeReplay=observed.length,workersBeforeReplay=workers.length;
  // Animated replay and immediate arrow navigation use the same snapshots.
  const replayWasAnimated=$("animation-toggle").getAttribute("aria-pressed")==="true";
  if(!replayWasAnimated)press("a");
  selectFrame(offerAt.round,offerAt.step-1);
  const priorCaption=$("status").textContent;
  clicks("playback-step");check(timers.size===1&&document.body.children.length>0&&offerIds().length===0,"Animated replay offer flies before cards appear");
  const offerCaption=$("status").textContent;
  check(offerCaption!==priorCaption&&/ · (Gift|Competition)$/.test(offerCaption)&&positionIs(offerAt.round,offerAt.step),"Replay identifies and highlights the incoming offer at the start of its flight");
  check($("playback-step").disabled,"Replay Step disabled during flight");
  press("ArrowRight");check(positionIs(offerAt.round,offerAt.step)&&timers.size===0&&document.body.children.length===0&&offerIds().length>0,"Right skips animation and settles next snapshot");
  check($("status").textContent===offerCaption,"Offer caption unchanged when settling");
  clicks("playback-step");check(timers.size===1&&document.body.children.length>0,"Animated replay response flies to table");
  const responseCaption=$("status").textContent;
  check(responseCaption.includes("Response")&&responseCaption.endsWith(" chose")&&responseCaption!==offerCaption&&positionIs(offerAt.round,offerAt.step+1),"Replay identifies and highlights the response before allocating cards");
  let responseGuard=0;
  while(timers.size&&responseGuard++<30){await tick();check($("status").textContent===responseCaption,"Replay response caption stays stable through allocation, draw and settling");}
  check(timers.size===0&&positionIs(offerAt.round,offerAt.step+1)&&document.body.children.length===0,"Replay response settles without changing match");
  selectFrame(offerAt.round,offerAt.step-1);clicks("playback-toggle");await tick();check(document.body.children.length>0,"Autoplay uses card flights when enabled");
  press(" ");check(timers.size===0&&positionIs(offerAt.round,offerAt.step)&&document.body.children.length===0,"Pause settles active replay animation");
  selectFrame(offerAt.round,offerAt.step-1);clicks("playback-toggle");await tick();
  press("a");check(positionIs(offerAt.round,offerAt.step)&&document.body.children.length===0&&timers.size===1,"Disabling animation settles the current flight and continues autoplay");
  press(" ");check(timers.size===0,"Pause after disabling animation cancels replay clock");
  press("a");
  const normalMatchMedia=window.matchMedia;window.matchMedia=()=>({matches:true});
  selectFrame(offerAt.round,offerAt.step-1);clicks("playback-step");
  check(positionIs(offerAt.round,offerAt.step)&&timers.size===0&&document.body.children.length===0,"Reduced motion disables replay flights");
  window.matchMedia=normalMatchMedia;
  press("a");
  selectFrame(locations[0].round,locations[0].step);
  check(!$("spectator-controls").hidden&&$("playback-toggle").getAttribute("aria-label")==="Play replay"&&$("playback-toggle").title==="Autoplay (Space)"&&$("playback-step").title==="Step forward one position"&&!$("playback-step").disabled,"Replay exposes Play and Step");
  clicks("playback-step");check(positionIs(locations[1].round,locations[1].step)&&timers.size===0,"Replay Step immediately advances one stored position");
  check(!press("n").defaultPrevented&&positionIs(locations[1].round,locations[1].step)&&timers.size===0,"N does not step during Replay");
  clicks("playback-step");check(positionIs(locations[2].round,locations[2].step)&&timers.size===0,"Step advances one stored position with animations off");
  $("analysis-title").tag="summary";$("analysis-title").focus();
  check(!press(" ").defaultPrevented&&timers.size===0,"Keyboard-focused report disclosure keeps Space");
  $("analysis-table-wrap").focus();check(!press("ArrowRight").defaultPrevented&&positionIs(locations[2].round,locations[2].step),"Report scrollport keeps native arrows");
  $("board-panel").focus();
  check(press(" ").defaultPrevented&&timers.size===1&&$("playback-step").disabled&&$("playback-label").textContent==="Pause","Space starts replay autoplay");
  await tick();check(positionIs(locations[3].round,locations[3].step)&&timers.size===1,"Autoplay advances one position and schedules another");
  press(" ");check(timers.size===0&&positionIs(locations[3].round,locations[3].step)&&!$("playback-step").disabled,"Replay pauses without changing position");
  clicks("playback-toggle");clicks("replay-prev");check(timers.size===0&&positionIs(locations[2].round,locations[2].step),"Manual navigation pauses replay");
  clicks("playback-toggle");$("rules-toggle").tag="button";pointerClick($("rules-toggle"));check(timers.size===0&&$("rules").open,"Opening Rules pauses replay");
  $("rules").focus();$("rules").close();check(boardFocused(),"Closing Rules restores board focus");
  check(press(" ").defaultPrevented&&timers.size===1,"Space resumes replay after closing Rules");press(" ");
  clicks("playback-toggle");document.hidden=true;for(const f of docEvents.visibilitychange??[])f();document.hidden=false;
  check(timers.size===0&&$("playback-label").textContent==="Play","Hidden tab pauses replay");
  clicks("playback-toggle");clicks("new-game");check(timers.size===0&&$("new-game-dialog").open,"Opening New game pauses replay");$("new-game-dialog").close();check(boardFocused(),"Closing New game restores board focus");
  clicks("import-toggle");check(document.activeElement===$("import-text"),"Import keeps text field focus inside dialog");$("import-dialog").close();check(boardFocused(),"Canceling Import restores board focus");
  clicks("online-toggle");check(lobbies.length===1&&$("online-rooms").children[0].textContent.includes("123"),"First lobby opening shows the cached room list without reconnecting");$("online-host").focus();$("online-dialog").close();check(boardFocused(),"Closing online controls restores board focus");
  pointerClick(historyButton(locations[1].round,locations[1].step));check(boardFocused(),"Pointer timeline navigation restores board focus");
  $("animation-toggle").tag="button";const motionBeforeFocus=$("animation-toggle").getAttribute("aria-pressed");pointerClick($("animation-toggle"));check(boardFocused(),"Pointer status toggle restores board focus");pointerClick($("animation-toggle"));check($("animation-toggle").getAttribute("aria-pressed")===motionBeforeFocus,"Animation setting restored");
  $("analysis-title").tag="summary";pointerClick($("analysis-title"));check(boardFocused(),"Pointer disclosure returns focus to board");
  $("analysis-filter").tag="select";$("analysis-filter").fire("pointerdown");pointerClick($("analysis-filter"));check(document.activeElement===$("analysis-filter"),"Form controls retain native focus while picking");
  $("analysis-filter").fire("change");check(boardFocused(),"Pointer-committed filter returns focus to board");
  $("analysis-filter").focus();$("analysis-filter").fire("keydown",{key:"ArrowDown"});$("analysis-filter").fire("change");check(document.activeElement===$("analysis-filter"),"Keyboard select changes retain native focus");
  // A native picker may close without ever dispatching change.
  const judgePicker=$("position-judge");judgePicker.tag="select";
  let pickerVisible=true;
  judgePicker.matches=s=>s===":open"&&pickerVisible;
  judgePicker.fire("pointerdown");pointerClick(judgePicker);runFrame(0);
  check(document.activeElement===judgePicker,"Pointer-opened judge picker retains focus while open");
  const openJudge=judgePicker.value;
  pickerVisible=false;runFrame(16);
  check(boardFocused()&&judgePicker.value===openJudge,"Closing an unchanged picker restores board focus");
  // Dismiss and press an arrow before the next animation frame.
  pickerVisible=true;judgePicker.fire("pointerdown");pointerClick(judgePicker);runFrame(32);
  pickerVisible=false;
  check(press("ArrowLeft",{target:judgePicker}).defaultPrevented&&boardFocused()&&judgePicker.value===openJudge&&positionIs(locations[0].round,locations[0].step),"First arrow immediately after dismissal navigates the board");
  selectFrame(locations[1].round,locations[1].step);
  judgePicker.matches=()=>{throw Error("Unsupported :open");};
  judgePicker.fire("pointerdown");pointerClick(judgePicker);
  check(press("ArrowLeft",{target:judgePicker}).defaultPrevented&&boardFocused()&&judgePicker.value===openJudge&&positionIs(locations[0].round,locations[0].step),"Older browser fallback redirects first game key");
  judgePicker.focus();
  check(!press("ArrowUp",{target:judgePicker}).defaultPrevented,"A keyboard-focused judge select keeps native arrow navigation");
  delete judgePicker.matches;
  $("board-panel").focus();
  $("test-keyboard-button").tag="button";$("test-keyboard-button").focus();for(const f of docEvents.click??[])f({target:$("test-keyboard-button"),detail:0});check(document.activeElement===$("test-keyboard-button"),"Keyboard activation retains focus on ordinary commands");
  selectFrame(locations[0].round,locations[0].step);
  clicks("playback-toggle");
  for(const at of locations.slice(1)){
    if(at.step===0){check(timers.size===0,"Replay pauses between rounds");clicks("playback-toggle");check(timers.size===1,"Play resumes the next recorded round");}
    else{check(timers.size===1,"Exactly one replay timer");await tick();}
    check(positionIs(at.round,at.step),"Replay visits every stored position in order");
  }
  check(timers.size===0&&$("replay-live").hidden&&storage.get(S.key)===replaySave&&observed.length===observedBeforeReplay&&workers.length===workersBeforeReplay,"Replay reaches live without mutating save, making bot decisions or starting rematch");
  if(replayWasAnimated)press("a");
  const strip=$("history"),timeline=$("timeline"),selectedBeforeScroll=strip.querySelectorAll("[data-step]").find(n=>n.getAttribute("aria-current")==="step");
  const selectedRound=strip.querySelectorAll(".timeline-round").find(n=>n.contains(selectedBeforeScroll));
  check(selectedRound.children[0].getAttribute("aria-expanded")==="true","Selected round is expanded");
  selectedRound.children[0].fire("click");
  check(selectedRound.children[0].getAttribute("aria-expanded")==="false"&&selectedRound.children.slice(1).every(n=>n.hidden),"Round header collapses its move rows");
  check(selectedBeforeScroll.getAttribute("aria-current")==="step","Collapsing history never changes the selected move");
  selectFrame(finalAt.round,finalAt.step);
  const reopenedRound=strip.querySelectorAll(".timeline-round").find(n=>Number(n.dataset.round)===finalAt.round);
  const reopenedMove=reopenedRound.querySelectorAll("[data-step]").find(n=>n.getAttribute("aria-current")==="step");
  check(reopenedRound.children[0].getAttribute("aria-expanded")==="true"&&reopenedMove,"Navigation reopens the selected round");
  strip.scrollTop=100;strip.fire("scroll");
  check(strip.scrollTop===100&&reopenedMove.getAttribute("aria-current")==="step","Native vertical scrolling leaves selection unchanged");
  check(!timeline.hidden&&fitShell.classList.contains("history-docked"),"Desktop history docks by default");
  clicks("history-toggle");check(timeline.hidden&&!fitShell.classList.contains("history-docked"),"History collapses without clearing selection");
  clicks("history-toggle");check(!timeline.hidden&&fitShell.classList.contains("history-docked"),"History reopens in desktop sidebar");
  const historyWidth=window.innerWidth;
  window.innerWidth=800;windowEvents.resize();
  check(timeline.hidden&&!fitShell.classList.contains("history-docked"),"Narrow view defaults to a closed drawer");
  clicks("history-toggle");check(!timeline.hidden&&fitShell.classList.contains("history-drawer"),"Narrow view opens overlay history");
  selectFrame(finalAt.round,finalAt.step);check(timeline.hidden,"Selecting a position closes narrow drawer");
  window.innerWidth=historyWidth;windowEvents.resize();
  check(!timeline.hidden&&fitShell.classList.contains("history-docked"),"Returning to desktop restores docked history");
  selectFrame(finalAt.round,finalAt.step);
  const analysis=$("replay-analysis"),table=$("analysis-table-wrap");
  const originalMinimax=globalThis.HanamikojiMinimax;
  globalThis.HanamikojiMinimax={...originalMinimax,createClient:()=>({solve:async()=>({status:"unresolved",reason:"UI fixture"}),close(){}})};
  $("position-judge").value="0.5";$("position-judge").fire("change");
  analysis.open=true;analysis.fire("toggle");
  check($("analysis-run").hidden&&!$("analysis-cancel").hidden,"Expanding Match report starts analysis automatically");
  analysis.open=false;analysis.fire("toggle");
  for(let i=0;i<300&&$("analysis-export").disabled;i++){if(timers.size)await tick();else await Promise.resolve();}
  check(!$("analysis-export").disabled&&!$("analysis-results").hidden,"Report completes while Match report is collapsed");
  analysis.open=true;
  const rows=$("analysis-rows").children.slice(),list=$("history").children.slice();
  check(rows.length>0,"Match report rendered");
  check($("analysis-judge-heading").textContent==="Judge recommendation (v0.5)","Report judge version is in the column heading");
  const judgeRows=$("analysis-rows").querySelectorAll(".analysis-judge");
  check(judgeRows.length>0&&judgeRows.every(r=>r.children[0].className.includes("analysis-badge")&&r.children[0].title&&!r.querySelector(".analysis-judge-name")),"Judge rows begin with colored badges and retain the judge name in their tooltip");
  check($("analysis-rows").querySelectorAll(".forced").length>0,"Forced-move badges retained");
  selectFrame(offerAt.round,offerAt.step);
  check(rows.every((n,i)=>$("analysis-rows").children[i]===n)&&list.every((n,i)=>$("history").children[i]===n),"Stepping preserves report and timeline DOM");
  check(analysis.open,"Report disclosure remains open");
  // Portrait uses the same review nodes but exposes both independently
  // scrolling panes; the saved desktop tab preference is unchanged.
  const desktopViewport=[window.innerWidth,window.innerHeight];
  window.innerWidth=390;window.innerHeight=844;windowEvents.resize();
  check(fitShell.classList.contains("history-bottom")&&!fitShell.classList.contains("history-drawer")&&!timeline.hidden,"Portrait review docks below the board by default");
  check(!$("history-pane").hidden&&!$("position-pane").hidden&&$("review-tabs").hidden&&!$("review-split-headings").hidden&&!$("analysis-pane-heading").hidden,"Portrait shows History and Analysis simultaneously");
  check($("history-pane").getAttribute("role")==="region"&&$("position-pane").getAttribute("aria-labelledby")==="analysis-pane-heading","Split panes have independent accessible labels");
  check($("position-results").querySelector(".position-candidates")&&$("position-status").textContent==="","Portrait uses the cached report without requesting another analysis");
  selectFrame(finalAt.round,finalAt.step);
  check(!timeline.hidden&&!$("history-pane").hidden&&!$("position-pane").hidden,"Selecting a move keeps both portrait panes open");
  selectFrame(offerAt.round,offerAt.step);
  check($("position-results").querySelector(".position-candidates"),"Selecting a move updates the adjacent analysis");
  clicks("history-toggle");check(timeline.hidden&&!fitShell.classList.contains("history-bottom")&&$("position-results").children.length===0,"Hiding portrait review stops analysis");
  clicks("history-toggle");check(!timeline.hidden&&$("position-results").querySelector(".position-candidates"),"Reopening portrait restores both panes");
  window.innerWidth=800;window.innerHeight=390;windowEvents.resize();
  check(!timeline.hidden&&fitShell.classList.contains("history-docked")&&!fitShell.classList.contains("history-drawer")&&!fitShell.classList.contains("history-bottom"),"Short landscape docks by default instead of overlaying the board");
  check(!$("review-tabs").hidden&&!$("history-pane").hidden&&$("position-pane").hidden,"Landscape retains the tabbed sidebar");
  selectFrame(finalAt.round,finalAt.step);
  check(!timeline.hidden&&fitShell.classList.contains("history-docked"),"Selecting a history row does not dismiss landscape review");
  selectFrame(offerAt.round,offerAt.step);clicks("analysis-tab");
  check(!$("position-pane").hidden&&$("history-pane").hidden&&$("position-results").querySelector(".position-candidates"),"Landscape Analysis displays alongside the board");
  clicks("history-tab");clicks("history-toggle");
  check(timeline.hidden&&!fitShell.classList.contains("history-docked")&&!fitShell.classList.contains("history-drawer"),"Landscape review can be collapsed without an overlay");
  window.innerWidth=390;window.innerHeight=844;windowEvents.resize();
  check(!timeline.hidden&&fitShell.classList.contains("history-bottom"),"Portrait keeps its independent open preference");
  window.innerWidth=800;window.innerHeight=390;windowEvents.resize();
  check(timeline.hidden&&!fitShell.classList.contains("history-drawer"),"Landscape remembers its own closed preference");
  clicks("history-toggle");
  check(!timeline.hidden&&fitShell.classList.contains("history-docked"),"Landscape review reopens docked");
  window.innerWidth=667;window.innerHeight=375;windowEvents.resize();
  check(!timeline.hidden&&fitShell.classList.contains("history-docked")&&!fitShell.classList.contains("history-drawer"),"Smaller landscape viewport still docks review");
  [window.innerWidth,window.innerHeight]=desktopViewport;windowEvents.resize();
  check(!timeline.hidden&&fitShell.classList.contains("history-docked")&&!$("review-tabs").hidden&&$("position-pane").hidden&&$("review-split-headings").hidden,"Desktop restores the selected History tab after rotation");
  const help=$("analysis-report-help");help.tag="button";
  pointerClick(help);
  check(boardFocused()&&analysis.open&&!$("analysis-report-help-text").hidden,"Pointer help remains visible without taking board focus");
  help.focus();check(!press(" ").defaultPrevented,"Keyboard-focused report help retains native Space activation");
  help.fire("click");check(analysis.open,"Report help activation leaves report expanded");
  const tip=$("analysis-report-help-text"),savedGeometry=[window.innerWidth,window.innerHeight];
  const box=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  let anchor=box(365,806,17,17);
  help.getBoundingClientRect=()=>anchor;
  tip.getBoundingClientRect=()=>box(parseFloat(tip.style.left)||0,parseFloat(tip.style.top)||0,parseFloat(tip.style.width)||0,Math.min(370,parseFloat(tip.style.maxHeight)||370));
  window.innerWidth=390;window.innerHeight=844;windowEvents.resize();
  help.fire("click");
  const contained=()=>{const r=tip.getBoundingClientRect();return !tip.hidden&&r.left>=8&&r.top>=8&&r.right<=window.innerWidth-8&&r.bottom<=window.innerHeight-8;};
  check(contained()&&tip.getBoundingClientRect().bottom<=anchor.top,"Help opens above a lower-right anchor and stays onscreen");
  anchor=box(4,4,17,17);help.fire("click");
  check(contained()&&tip.getBoundingClientRect().top>=anchor.bottom,"Help opens below an upper-left anchor");
  window.innerWidth=667;window.innerHeight=300;anchor=box(620,141,17,17);windowEvents.resize();
  check(contained()&&parseFloat(tip.style.maxHeight)<370,"Short landscape help has a bounded scrolling height");
  anchor=box(10,-50,17,17);
  for(const f of docCaptureEvents.scroll??[])f({target:document});
  check(tip.hidden,"Scrolling the help anchor offscreen dismisses the tooltip");
  anchor=box(10,20,17,17);help.fire("click");
  check(!tip.hidden,"Help can reopen after scrolling");
  press("Escape");check(tip.hidden&&analysis.open&&boardFocused(),"Escape closes only the report help and restores board focus");
  delete help.getBoundingClientRect;delete tip.getBoundingClientRect;
  [window.innerWidth,window.innerHeight]=savedGeometry;windowEvents.resize();
  table.scrollLeft=30;table.fire("scroll");analysis.open=false;table.scrollLeft=0;analysis.open=true;analysis.fire("toggle");
  check(table.scrollLeft===30,"Report table restores scroll");
  check(["ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","h"].every(key=>!press(key,{target:{closest:()=>true}}).defaultPrevented),"Editing controls keep native arrows, page keys and text entry");
  clicks("replay-live");check(!$("analysis-export").disabled,"Returning live retains report");
  globalThis.HanamikojiMinimax=originalMinimax;
  start("0.1","0.2");
  check($("replay-live").hidden&&$("review-analysis").hidden&&!analysis.open&&$("analysis-results").hidden&&$("analysis-rows").children.length===0,"New game hides and clears review and report");
  window.innerWidth=390;window.innerHeight=844;windowEvents.resize();
  check(!timeline.hidden&&fitShell.classList.contains("history-bottom")&&!$("history-pane").hidden&&$("position-pane").hidden&&$("analysis-pane-heading").hidden,"Unfinished games show only History across the portrait panel");
  [window.innerWidth,window.innerHeight]=desktopViewport;windowEvents.resize();
  start("local","0.1");play(1);selectFrame(1,0);const oldHand=cardIds("hand");
  check($("status").textContent==="Start · You start","First-person replay start agrees with subject");
  await tick();await remaining();
  check(current().state.events.length===2&&positionIs(1,0)&&eq(cardIds("hand"),oldHand),"Bot advances without displacing historical board");
  check($("history").querySelectorAll("[data-step]").length===3,"Incoming move updates timeline");
  const hiddenReplayWasAnimated=$("animation-toggle").getAttribute("aria-pressed")==="true";
  if(!hiddenReplayWasAnimated)press("a");
  selectFrame(1,1);
  const hiddenReplaySave=storage.get(S.key);
  clicks("playback-step");check(timers.size===1&&document.body.children.length===1&&document.body.children[0].className==="card back"&&document.body.children[0].dataset.cardId===undefined,"Unrevealed opponent's historical Secret flies without exposing its identity");
  await remainingReplay();
  check(positionIs(1,2)&&$("replay-live").hidden&&cardIds("bot-secret").length===0&&cardIds("spectator-hand").length===0&&storage.get(S.key)===hiddenReplaySave,"Replay animation preserves hidden opponent cards and autosave");
  if(!hiddenReplayWasAnimated)press("a");
  clicks("replay-live");check(positionIs(1,2)&&$("replay-live").hidden,"Latest restores current game");
  // v0.6 requires a genuine readiness response before replacing the match.
  const flushNeural=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  location.protocol="https:";
  const preflightSave=storage.get(S.key);
  start("0.6","0.6");
  const neuralWorker=workers.at(-1);
  check(neuralWorker.msg.check===true&&$("new-game-dialog").open&&$("start-game").disabled&&storage.get(S.key)===preflightSave,"HTTP preflight checks model before committing new game");
  neuralWorker.reply();await flushNeural();
  check(!$("new-game-dialog").open&&current().state.events.length===0&&eq(current().players,["0.6","0.6"]),"Acknowledged preflight starts neural match");
  clicks("playback-step");const canceled=runTimer(),canceledId=neuralWorker.msg.id;
  clicks("playback-toggle");clicks("playback-toggle");await canceled;
  check(!neuralWorker.terminated&&current().state.events.length===0&&timers.size===0,"Pause cancels neural decision logically without destroying initialized worker");
  clicks("playback-step");const nextWorker=runTimer();
  check(workers.at(-1)===neuralWorker&&!neuralWorker.msg.check,"Next decision reuses checked worker");
  neuralWorker.onmessage({data:{id:canceledId,move:{action:1,cards:[999]}}});
  neuralWorker.reply();await nextWorker;await remaining();
  check(eq(current().neuralMoves,[[1,1,"0.6"]])&&current().state.events.length===1,"Stale worker response ignored; only genuine neural move recorded");
  const workerSave=storage.get(S.key);
  clicks("playback-step");const failedWorker=runTimer();
  neuralWorker.onerror();await failedWorker;
  check(storage.get(S.key)===workerSave&&$("status").textContent.includes("v0.6 unavailable")&&!$("neural-retry").hidden&&neuralWorker.terminated&&!timers.size,"Midgame worker failure pauses at exact saved position, without fallback");
  // file: initialization failure keeps the old match and permits retry.
  location.protocol="file:";
  let release,decisions=0,checks=0,resets=0,failMove=false;
  const localBot={decide(v){if(failMove)throw Error("inference failed");decisions++;return v.phase==="act"?E.legalMoves(v)[0]:0;}};
  const localAPI={loadBrowser:async()=>{throw Error("missing local model");},checkReady(bot){check(bot===localBot,"Check uses real prepared bot");checks++;},resetBrowser(){resets++;}};
  globalThis.HanamikojiNeural=localAPI;
  start("0.6","0.6");await flushNeural();
  check($("new-game-dialog").open&&!$("start-game").disabled&&$("new-game-neural-status").textContent.includes("missing local model")&&storage.get(S.key)===workerSave,"Failed file preflight keeps prior match and presents explicit error");
  localAPI.loadBrowser=()=>new Promise(resolve=>{release=resolve;});
  clicks("start-game");await flushNeural();
  check(typeof release==="function"&&$("start-game").disabled,"Preflight can retry initialization");
  $("new-game-dialog").close();release(localBot);await flushNeural();
  check(storage.get(S.key)===workerSave&&checks===1&&decisions===0,"Canceled readiness check warms engine but cannot replace the previous match");
  localAPI.loadBrowser=async()=>localBot;
  const beforeWorkers=workers.length;
  start("0.6","0.6");
  check(!$("new-game-dialog").open&&current().state.events.length===0&&checks===1,"Previously checked main-thread engine can start a new match immediately");
  await oneStep();await remaining();
  check(decisions===1&&current().state.events.length===1&&workers.length===beforeWorkers,"file: plays checked neural engine directly");
  check($("top-name").textContent==="v0.6"&&$("bottom-name").textContent==="v0.6"&&$("status").textContent.includes("v0.6 (P2)")&&eq(current().neuralMoves,[[1,1,"0.6"]]),"Equal bot versions and actual provenance remain correct");
  failMove=true;const beforeFailure=storage.get(S.key);await oneStep();
  check(storage.get(S.key)===beforeFailure&&$("status").textContent==="v0.6 unavailable"&&$("status").title==="inference failed"&&!$("neural-retry").hidden&&resets>=2&&timers.size===0,"Inference failure does not substitute v0.5");
  failMove=false;clicks("neural-retry");await flushNeural();
  check(checks===2&&$("neural-retry").hidden&&storage.get(S.key)===beforeFailure&&timers.size===0,"Retry checks v0.6 again without advancing paused spectator");
  await oneStep();await remaining();
  check(eq(current().neuralMoves,[[1,1,"0.6"],[1,2,"0.6"]]),"Resumed game records only v0.6 decisions");
  // Legacy records with genuine historical fallback remain readable.
  const provenanceSave=current(),legacyMoves=[[1,1,"0.6"],[1,2,"0.5"]],provenanceCode=I.exportGame(provenanceSave.players,provenanceSave.state,provenanceSave.archive,provenanceSave.selected,provenanceSave.decisionSeed,null,legacyMoves);
  check(provenanceCode.startsWith("3.")&&eq(I.restore(provenanceCode).neuralMoves,legacyMoves),"Legacy fallback provenance remains portable");
  paste(provenanceCode);check(eq(current().neuralMoves,legacyMoves)&&$("top-name").textContent.includes("fallback")&&$("top-name").title.includes("fallback move"),"Import still labels historic fallback");
  check(historyButton(1,2).title.includes("v0.5 (fallback)")&&!historyButton(1,1).title.includes("fallback"),"Timeline identifies exact historic fallback decision");
  selectFrame(1,2);check($("replay-event").textContent.includes("v0.5 (fallback)"),"Historical caption identifies fallback");
  clicks("replay-live");
  start("0.6","0.6");check(current().neuralMoves.length===0&&!$("top-name").textContent.includes("fallback"),"New neural match clears old provenance");
  await oneStep();await remaining();check(eq(current().neuralMoves,[[1,1,"0.6"]]),"New game cannot generate fallback provenance");

  // Actual equivalent offers: human/local, spectator and neural forced
  // responses have the same legal move without a handoff or inference.
  function equivalentOpening(action,starter){
    for(let seed=1;seed<2000;seed++){
      const s=E.newGame(S.rng(seed),starter);
      const m=E.legalMoves(E.view(s,starter)).find(m=>{
        if(m.action!==action)return false;
        const suits=m.cards.map(E.suitOf);
        return action===3?suits.every(x=>x===suits[0]):eq(suits.slice(0,2).sort(),suits.slice(2).sort());
      });
      if(m){E.play(s,starter,action,m.cards);return s;}
    }
    throw Error("No equivalent offer fixture");
  }
  for(const action of [3,4]){
    const s=equivalentOpening(action,1),expected=JSON.parse(JSON.stringify(s));E.choose(expected,0,0);
    paste(I.exportGame(["local","local"],s,[],[],17));
    check(!$("handover-dialog").open&&timers.size===1&&$("choice-panel").children[2].children.every(b=>b.disabled),"Equivalent incoming offers need no handoff or selectable response");
    await tick();await remaining();
    check(eq(current().state,expected),"Forced equivalent response allocates the first physical group");
    const outgoing=equivalentOpening(action,0),outExpected=JSON.parse(JSON.stringify(outgoing));E.choose(outExpected,1,0);
    const calls=decisions,workerTotal=workers.length;
    paste(I.exportGame(["0.6","0.6"],outgoing,[],[],17));await oneStep();await remaining();
    const auto=current();
    check(eq(auto.state,outExpected)&&decisions===calls&&workers.length===workerTotal&&auto.neuralMoves.length===0,"Forced neural response skips inference and respects single-step playback");
    check(S.actualController("0.6",auto.neuralMoves,1,2,auto.replay,1)==="forced"&&S.neuralSummary(auto.players,[auto.state],auto.neuralMoves,auto.replay)[1].forced===1,"Forced neural response remains identifiable after save/reload");
    check($("top-name").textContent==="v0.6"&&!historyButton(1,2).title.includes("unverified"),"No false unverified label for forced response");
  }
  // Exact worker output for the recorded unique winning Competition. The
  // actual WASM is exercised separately in minimax-test.cjs.
  require("./variation-tree.js");
  const M=require("./minimax.js"),variationCode="3.HTkzMcRg5BiMola-A1wIEDoChYJM5VVa_w",variationRows=[[0,5,90461270,0,1,1,0,0,0,1,4,266760,520,266240,0,0,0,520,0,0,0,0,4,270344,4104,266240,0,1,0,4104,0,0,0],[0,5,90461300,0,1,8,0,0,0,1,4,266760,520,266240,0,0,0,520,0,0,0,0,4,270337,4097,266240,0,1,0,4097,0,0,0],[0,5,90592340,0,1,4096,0,0,0,1,4,266760,520,266240,0,0,0,520,0,0,0,0,4,266249,9,266240,0,1,0,9,0,0,0],[1,5,124269620,0,4,8201,9,8192,0,1,0,9,0,0,0,1,4,266760,520,266240,0,0,0,266240,0,0,0,0,1,262144,0,0,0],[0,5,90584180,0,4,8201,4097,4104,0,1,0,4097,0,0,0,1,4,266760,4104,262656,0,0,0,4104,0,0,0,0,1,262144,0,0,0]];
  let closed=0;
  globalThis.HanamikojiMinimax={...M,createClient:()=>({solve:async(pos,key)=>pos.state.events.length===7?M.decode(pos,{status:"checked",rows:variationRows,nodes:0},key):{status:"unresolved",reason:"UI fixture"},close(){closed++;}})};
  paste(variationCode);const recorded=JSON.stringify(current().state),recordedMode=$("game-mode").textContent;
  selectFrame(1,7);$("position-judge").value="none";$("position-judge").fire("change");
  $("replay-analysis").open=true;$("replay-analysis").fire("toggle");
  for(let i=0;i<300&&$("analysis-export").disabled;i++){if(timers.size)await tick();else await Promise.resolve();}
  check(!$("analysis-export").disabled&&closed===1,"Minimax report completes without a judge and closes worker");
  check($("analysis-rows").textContent.includes("Unique winning move"),"Unique winning Competition displayed in report");
  $("analysis-filter").value="minimax";$("analysis-filter").fire("change");
  check($("analysis-rows").children.length===1&&$("analysis-rows").children[0].children.length===3&&$("analysis-rows").textContent.includes("Unique winning move"),"Minimax findings filter selects the detailed unique-win entry");
  check($("analysis-judge-heading").hidden,"Exact-only report hides the judge heading");
  const reportRow=$("analysis-rows").children[0],reportJump=reportRow.children[0].children[0];
  reportRow.fire("click",{target:reportRow.children[2]});
  check(positionIs(1,8)&&reportJump.getAttribute("aria-current")==="step","Clicking exact-analysis cell selects the recorded move");
  selectFrame(1,7);
  reportRow.fire("click",{target:reportJump});
  check(positionIs(1,7),"Bubbled button event does not navigate twice");
  reportRow.fire("click",{target:new FakeElement("summary")});
  check(positionIs(1,7),"Certificate disclosure does not select the row");
  reportJump.fire("click");
  check(positionIs(1,8),"Native report jump button selects the recorded move");
  selectFrame(1,7);
  $("position-judge").value="none";$("position-judge").fire("change");clicks("analysis-tab");
  check($("history-pane").hidden&&!$("position-pane").hidden&&$("analysis-tab").getAttribute("aria-selected")==="true","Actual tab switch keeps position analysis in sidebar");
  check($("position-status").textContent===""&&$("position-results").textContent.includes("Unique winning move")&&closed===1,"Position reuses report's pre-decision exact analysis");
  const rank=()=>$("position-results").querySelector(".position-candidates"),candidateRows=()=>rank().children[1].children;
  check(rank().children[0].children[0].children.length===2&&candidateRows().length===5,"Compact two-column candidates");
  const stableCandidates=rank(),stableCaption=$("replay-event").children.slice(),positionPane=$("position-pane");
  stableCandidates.children[0].children[0].children[1].children[0].fire("click");
  const stableOrder=candidateRows().slice();positionPane.scrollTop=72;
  clicks("history-tab");clicks("analysis-tab");
  check(rank()===stableCandidates&&candidateRows().every((r,i)=>r===stableOrder[i])&&positionPane.scrollTop===72&&closed===1,"Sidebar tab changes preserve candidates, sort and scroll without recalculation");
  document.hidden=true;for(const f of docEvents.visibilitychange??[])f();
  document.hidden=false;for(const f of docEvents.visibilitychange??[])f();
  check(rank()===stableCandidates&&candidateRows().every((r,i)=>r===stableOrder[i])&&positionPane.scrollTop===72&&closed===1&&stableCaption.every((n,i)=>$("replay-event").children[i]===n),"Browser tab changes preserve rendered analysis and previous move caption");
  // Restore the default outcome ordering for the remaining scenarios.
  stableCandidates.children[0].children[0].children[1].children[0].fire("click");
  const expectedCandidateTitle=row=>row.classList.contains("position-recorded")?"Original move":row.classList.contains("position-explored")?"Reviewed variation":"Review variation";
  check(candidateRows().every(row=>row.title===expectedCandidateTitle(row)&&row.children[1].title.startsWith("Perfect info minimax:")&&row.querySelectorAll(".counter").every(n=>!n.title&&n.getAttribute("aria-label"))),"Candidate rows retain row and outcome tooltips and accessible suit names without circle tooltips");
  const reviewButton=candidateRows()[0].querySelector(".candidate-review"),branch=()=>$("history").querySelectorAll(".timeline-variation-step");
  function allHistoryRows(visible=false){
    const out=[];function walk(n,hidden=false){hidden=hidden||n.hidden;if((!visible||!hidden)&&(n.dataset?.step!==undefined||n.dataset?.variationId!==undefined))out.push(n);for(const c of n.children??[])walk(c,hidden);}
    walk($("history"));return out;
  }
  const line=()=>allHistoryRows().filter(b=>b.dataset.lineIndex!==undefined).sort((a,b)=>Number(a.dataset.lineIndex)-Number(b.dataset.lineIndex));
  const selectedHistory=()=>allHistoryRows().find(b=>b.getAttribute("aria-current")==="step");
  check(reviewButton&&reviewButton.querySelectorAll(".timeline-item").length===0&&reviewButton.querySelectorAll(".counter").length>0,"Candidate shows only the move, not the full line");
  const savedBeforeExport=storage.get(S.key),source=current(),record=A=>globalThis.HanamikojiAnalysis.completed(A).records[0];
  const sourceReport=record(source),expectedPrefix=source.state.events.slice(0,7);
  const exact=M.decode(M.capture(source,sourceReport,7),{status:"checked",rows:variationRows,nodes:0},null);
  const ordered=exact.candidates.slice().sort((a,b)=>b.value-a.value||b.scores[0].points-a.scores[0].points||a.scores[1].points-b.scores[1].points);
  const candidateLabel=c=>c.display.label+" "+c.display.groups.map(g=>g.map(i=>E.suits[i].label).join(" ")).join(" / ");
  const chooseCandidate=c=>{if($("position-pane").hidden)clicks("analysis-tab");const b=$("position-results").querySelectorAll(".candidate-review").find(b=>b.getAttribute("aria-label").endsWith(": "+candidateLabel(c)));check(b,"Candidate available "+candidateLabel(c));b.fire("click");check(!$("position-pane").hidden,"Candidate keeps Analysis selected");clicks("history-tab");};
  const exportLine=c=>M.exportContinuation(source,{round:1,step:7},c??ordered[0]);
  const branchCode=exportLine(),exported=I.restore(branchCode);
  check(branch().length===0&&positionIs(1,7),"Export API does not open a branch");
  const playedCandidates=candidateRows().filter(r=>r.classList.contains("position-recorded"));
  check(playedCandidates.length===1&&playedCandidates[0].children[0].textContent.includes("Played")&&$("position-results").querySelectorAll(".candidate-export").length===0,"Recorded move retains its highlight class and Played label; no per-row export links");
  // Exercise the real portrait-fit handler with deterministic desktop geometry.
  // Full-height player rows at every phase; a longer history branch must not change the portrait-height budget.
  const oldViewport=[window.innerWidth,window.innerHeight],oldStyle=globalThis.getComputedStyle;
  const rect=(width,height)=>({left:10,top:20,width,height,right:10+width,bottom:20+height});
  const portraitWidth=()=>parseFloat(fitShell.style.getPropertyValue("--fit-portrait-w"))||100;
  const fakePortraitHeight=()=>portraitWidth()*154/108;
  const testPortrait=$("board").children[0].children[1],testBoard=$("board-panel"),testTimeline=$("timeline"),testHistory=$("history");
  testPortrait.getBoundingClientRect=()=>rect(portraitWidth(),fakePortraitHeight());
  testBoard.getBoundingClientRect=()=>rect(756,400+fakePortraitHeight());
  testTimeline.getBoundingClientRect=()=>rect(756,40+(branch().length?72:0));
  $("test-topbar").getBoundingClientRect=$("test-statusbar").getBoundingClientRect=()=>rect(756,40);
  testHistory.clientWidth=700;testHistory.offsetHeight=testHistory.clientHeight=40;
  globalThis.getComputedStyle=n=>n===fitShell?{paddingTop:"10px",paddingBottom:"10px",rowGap:"6px"}:n===testHistory?{rowGap:"2px"}:n===$("board")?{columnGap:"2px"}:{};
  fitMedia.matches=true;window.innerWidth=991;window.innerHeight=644;windowEvents.resize();
  const originalPortraitWidth=portraitWidth();
  reviewButton.focus();check(!press(" ").defaultPrevented,"Space can activate a variation button reached by Tab");
  reviewButton.fire("click");check(boardFocused()&&!$("position-pane").hidden&&$("history-pane").hidden,"Opening variation keeps Analysis and returns keyboard focus to board");clicks("history-tab");
  check(press(" ").defaultPrevented&&timers.size===1,"Space immediately starts variation autoplay");press(" ");check(timers.size===0,"Space immediately pauses variation autoplay");
  check(portraitWidth()===originalPortraitWidth,"Opening a variation preserves portrait width");
  check($("position-pane").hidden&&!$("history-pane").hidden&&$("board-panel").dataset.phase==="choose","Candidate advances to the next decision and History can be opened manually");
  press("PageUp");chooseCandidate(ordered[1]);
  check(portraitWidth()===originalPortraitWidth,"Changing variation keeps card size");
  press("PageUp");chooseCandidate(ordered[0]);
  window.innerHeight+=40;windowEvents.resize();check(portraitWidth()!==originalPortraitWidth,"Resizing the browser still refits an active variation");
  window.innerHeight-=40;windowEvents.resize();check(portraitWidth()===originalPortraitWidth,"The expanded sidebar does not consume the refitted portrait budget");
  check($("status").textContent.includes("Competition")&&!/^\d+\s*\/\s*\d+/.test($("status").textContent)&&$("board-panel").dataset.phase==="choose"&&recordedMode!=="Variation"&&$("game-mode").textContent==="Variation"&&document.title==="Hanamikoji · Variation","Branch shows candidate offer in Variation mode");
  check($("status").title==="Potential perfect info continuation; recorded game unchanged."&&$("game-mode").title===$("status").title,"Continuation tooltip uses perfect info terminology");
  check($("replay-live").textContent==="Original →"&&$("replay-live").title==="Return to original move","Original control names actual move");
  check(line().length===6&&line()[1]===historyButton(1,8)&&line()[2]===historyButton(1,9)&&selectedHistory()===line()[1],"Candidate reuses the first two recorded moves rather than duplicating them");
  check(branch().length===8&&eq(reviewButton.querySelectorAll(".history-cards").map(g=>g.children.map(n=>n.style.getPropertyValue("--art-position"))),line()[1].querySelectorAll(".history-cards").map(g=>g.children.map(n=>n.style.getPropertyValue("--art-position")))),"Both candidate branches persist and the compact candidate retains the first move");
  const winningIds=line().slice(3).map(b=>b.dataset.variationId);
  const winningBranchRow=i=>branch().find(b=>b.dataset.variationId===winningIds[i]);
  check(allHistoryRows().indexOf(winningBranchRow(0))===allHistoryRows().indexOf(historyButton(1,10))+1,"Shared-prefix variation is inserted directly after the first differing recorded move");
  const continuationTitles=branch().map(b=>b.title);
  check(reviewButton.getAttribute("aria-label").startsWith("Review variation: ")&&!reviewButton.title,"Candidate uses the concise row tooltip and keeps its accessible action label");
  check(continuationTitles.every(t=>t.startsWith("Variation · "))&&$("history").querySelector(".timeline-variation").getAttribute("aria-label")==="Variation"&&$("history").querySelectorAll(".history-branch-hook").length===2,"Only actual branch starts have hook controls");
  // Exercise both grammatical persons independently of this fixture's seats.
  {
    const prose=(e,names,present)=>{let s="";I.describe(e,{},w=>s+=w,()=>s+="2A",names,null,null,present);return s;};
    const choice={kind:"choice",player:0,taken:[0],given:[1]};
    check(prose(choice,["You","Opponent"],true)==="You take 2A; Opponent receives 2A.","Present choice agrees with You and Opponent");
    check(prose(choice,["Opponent","You"],true)==="Opponent takes 2A; You receive 2A.","Present choice agrees with reversed seats");
    check(prose(choice,["Player 1","Player 2"],true)==="Player 1 takes 2A; Player 2 receives 2A.","Present choice agrees with named players");
    check(prose(choice,["You","Opponent"],false)==="You took 2A; Opponent received 2A.","Original move descriptions remain past tense");
    const offer={kind:"offer",player:0,action:3,groups:[[0],[1],[2]]};
    check(prose(offer,["You","Opponent"],true)==="You play Gift 2A."&&prose(offer,["Opponent","You"],true)==="Opponent plays Gift 2A.","Present action agrees with both subjects");
  }
  check(continuationTitles.some(t=>/plays? Competition \[[^\]]+\] \/ \[[^\]]+\]$/.test(t)),"Continuation Competition tooltip keeps both bracketed pairs");
  check(continuationTitles.some(t=>/ takes? .*; .* receives? /.test(t)),"Continuation response tooltip describes both allocations");
  check(continuationTitles.every(t=>!/\b(?:played|took|received)\b/.test(t)),"Continuation move tooltips use present tense");
  check(branch().every(b=>b.title===b.getAttribute("aria-label")&&!b.title.endsWith(".")&&!I.itemNames.some(name=>b.title.includes(name))&&!b.title.includes("fallback")),"Continuation tooltips and accessible names use suit labels and no actual-controller provenance");
  check(exportLine()===branchCode,"Candidate export is unchanged while reviewing");
  check(press("PageDown").defaultPrevented&&line().at(-1).getAttribute("aria-current")==="step"&&$("replay-live").textContent==="Original →"&&$("board-panel").dataset.phase==="gameOver","PageDown reaches the final continuation position without leaving the variation");
  check(portraitWidth()===originalPortraitWidth&&$("position-results").children.length===0,"A scored variation endpoint preserves portrait width and has no decision");
  check(press("End").defaultPrevented&&$("replay-live").hidden&&$("board-panel").dataset.phase===source.state.phase&&selectedHistory()===historyButton(source.state.round,source.state.events.length)&&branch().length===8,"End leaves the variation for the absolute recorded match endpoint");
  selectFrame(1,7);chooseCandidate(ordered[0]);
  check(press("Home").defaultPrevented&&positionIs(1,0)&&$("game-mode").textContent==="Replay"&&branch().length===8,"Home leaves the variation for the absolute match start");
  selectFrame(1,7);chooseCandidate(ordered[0]);
  press("PageUp");check(selectedHistory()===line()[0],"PageUp reaches the continuation root when there is no earlier hook");
  check(press("PageDown").defaultPrevented&&line().at(-1).getAttribute("aria-current")==="step","PageDown reaches variation end without leaving it");
  check(press("PageUp").defaultPrevented&&selectedHistory()===winningBranchRow(0)&&selectedHistory().dataset.branchHead==="true","PageUp reaches the first divergent hook, not the recorded prefix");
  check(press("PageUp").defaultPrevented&&selectedHistory()===line()[0],"Repeated PageUp at the earliest hook reaches the line origin");
  press("ArrowRight");
  check(eq(exported.players,["local","local"])&&!exported.online&&exported.neuralMoves.length===0,"Exported branch is an independent local match without bot provenance");
  check(eq(record(exported).initialHands,sourceReport.initialHands)&&eq(record(exported).draws,sourceReport.draws)&&exported.state.removed===source.state.removed,"Export preserves exact deal");
  check(eq(exported.state.events.slice(0,7),expectedPrefix)&&exported.state.phase==="gameOver"&&exported.state.winner===0,"Export from first branch step includes recorded prefix and complete winning line");
  check(storage.get(S.key)===savedBeforeExport,"Export does not modify original autosave");
  clicks("replay-prev");check(selectedHistory()===line()[0]&&!/^\d+\s*\/\s*\d+/.test($("status").textContent)&&$("board-panel").dataset.phase==="act","Previous shows branch root");
  check(line().length===6,"All continuation decisions selectable on the timeline");
  check(!$("spectator-controls").hidden&&$("playback-toggle").getAttribute("aria-label")==="Play replay","Continuation exposes playback controls");
  const branchWasAnimated=$("animation-toggle").getAttribute("aria-pressed")==="true";
  if(!branchWasAnimated)press("a");
  clicks("playback-step");check(timers.size===1&&document.body.children.length>0&&selectedHistory()===line()[1],"Continuation Step highlights the incoming move during animation");
  await remainingReplay();check(selectedHistory()===line()[1]&&$("status").textContent.includes("Competition"),"Continuation Step advances one decision");
  clicks("playback-toggle");
  for(let i=2;i<=5;i++){
    check(timers.size===1,"Continuation schedules one replay tick");await tick();
    const label=globalThis.HanamikojiReplay.turnInfo(exported.state.events,i===5?exported.state.events.length:7+i).label;
    check($("status").textContent.startsWith(label+" · ")&&selectedHistory()===line()[i],"Continuation caption and highlight update at animation start");
    // The highlight is no longer a settlement signal. The independent
    // autoplay timer has an 80ms delay, distinct from every flight stage.
    for(let j=0;j<20&&timers.size&&[...timers.values()][0].delay!==80;j++)await tick();
    check(line()[i].getAttribute("aria-current")==="step"&&$("status").textContent.startsWith(label+" · "),"Continuation autoplay advances one decision");
  }
  if(!branchWasAnimated)press("a");
  check(timers.size===0&&$("playback-toggle").disabled&&$("playback-step").disabled,"Continuation playback stops at its end");
  winningBranchRow(2).fire("click");
  check(/\bwon\b|\bwins\b/.test($("status").textContent)&&$("board-panel").dataset.phase==="gameOver"&&$("playback-step").disabled,"Branch reaches terminal result");
  check(JSON.stringify(current().state)===recorded,"Variation cannot change autosaved game");
  clicks("replay-live");check(positionIs(1,8)&&$("game-mode").textContent==="Replay"&&document.title==="Hanamikoji · Replay"&&branch().length===8,"Original restores historical decision and retains both branches");
  check(JSON.stringify(current().state)===recorded,"Exiting variation leaves match unchanged");
  check(boardFocused(),"Original returns keyboard focus to board");
  check(portraitWidth()===originalPortraitWidth,"Returning to the original does not resize portraits");
  selectFrame(1,7);chooseCandidate(ordered[0]);
  selectFrame(1,9);check(positionIs(1,9)&&branch().length===8,"Selecting another recorded move retains both variations");
  check(portraitWidth()===originalPortraitWidth,"A retained variation row does not shrink the original board");
  clicks("export-toggle");check($("export-title").textContent==="Export game"&&eq(I.restore($("export-text").value).players,source.players)&&eq(I.restore($("export-text").value).state.events,source.state.events),"Main Export still exports the actual match");$("export-dialog").close();
  winningBranchRow(2).fire("click");check(/\bwon\b|\bwins\b/.test($("status").textContent)&&selectedHistory()===winningBranchRow(2),"Timeline branch resumes independently");
  winningBranchRow(1).fire("click");check(selectedHistory()===winningBranchRow(1)&&$("status").textContent.includes("chose"),"Timeline can jump directly to a branch response");
  clicks("replay-next");check(selectedHistory()===winningBranchRow(2),"Arrow navigation marks branch step");
  const winningGroup=()=>$("history").querySelectorAll(".timeline-variation").find(g=>g.contains(winningBranchRow(0)));
  winningGroup().querySelector(".history-branch-hook").fire("click");
  check(winningGroup().querySelector(".history-branch-hook").textContent==="↳"&&winningGroup().querySelector(".history-branch-hook").getAttribute("aria-expanded")==="false"&&selectedHistory()===winningBranchRow(0)&&!allHistoryRows(true).includes(winningBranchRow(2)),"Hook collapses descendants, retaining the branch head and a visible selection");
  const nextVisible=allHistoryRows(true)[allHistoryRows(true).indexOf(winningBranchRow(0))+1];
  press("ArrowDown");check(selectedHistory()===nextVisible,"Down follows the next visible row, not the active line");
  press("ArrowUp");check(selectedHistory()===winningBranchRow(0),"Up can re-enter the collapsed branch");
  press("ArrowRight");check(selectedHistory()===winningBranchRow(1)&&winningGroup().querySelector(".history-branch-hook").getAttribute("aria-expanded")==="true","Right follows the active line and expands its collapsed ancestor");
  press("PageUp");press("PageUp");press("ArrowLeft");check(positionIs(1,6),"Left can leave the branch origin through its recorded prefix");
  press("ArrowRight");press("ArrowRight");check(positionIs(1,8)&&$("game-mode").textContent==="Variation","Right remembers the previously explored continuation");
  clicks("replay-live");check(branch().length===8&&positionIs(1,8),"Original retains the variation tree and restores recorded decision");
  check(JSON.stringify(current().state)===recorded,"Hiding continuation never changes the match");
  // A different candidate leads to another round; export must end there.
  selectFrame(1,7);clicks("analysis-tab");check(candidateRows().length===5,"Candidates return instantly at cached position");chooseCandidate(ordered[1]);
  const continuing=I.restore(exportLine(ordered[1]));
  check(continuing.state.phase==="roundEnd"&&continuing.state.winner===null&&continuing.state.events.length===13,"Continuing branch exports the scored nonterminal round");
  check(press("PageDown").defaultPrevented&&line().at(-1).getAttribute("aria-current")==="step"&&$("board-panel").dataset.phase==="roundEnd"&&$("replay-live").textContent==="Original →","PageDown respects a nonterminal continuation endpoint");
  check(storage.get(S.key)===savedBeforeExport,"Exporting multiple alternatives never changes saved game");
  check($("result-panel").hidden&&!$("status").textContent.includes("No further recorded deal"),"A draw beyond the recorded match stops quietly without inventing another deal");
  check(press("End").defaultPrevented&&$("replay-live").hidden&&selectedHistory()===historyButton(source.state.round,source.state.events.length),"End from a nonterminal variation returns to the actual completed match");
  clicks("history-tab");$("replay-analysis").open=false;$("replay-analysis").fire("toggle");
  // Direct board play: create a new manual branch, then nested alternatives.
  const interactiveWasAnimated=$("animation-toggle").getAttribute("aria-pressed")==="true";
  if(interactiveWasAnimated)press("a");
  const analysisAPI=globalThis.HanamikojiAnalysis,playActor=s=>s.phase==="act"?s.turn:1-s.pending.actor;
  function playOnBoard(s,m){
    const p=playActor(s);
    if(typeof m==="number"){$("choice-panel").children[2].children[m].fire("click");return;}
    const hand=$(p===0?"hand":"spectator-hand"),actions=$(p===0?"actions":"bot-actions");
    for(const id of m.cards){const n=hand.children.find(c=>Number(c.dataset.cardId)===id);check(n?.tag==="button"&&!n.disabled,"Historical acting hand accepts direct selection");n.fire("click");}
    const button=actions.children[m.action-1];check(button.tag==="button","Selected legal variation action is enabled");button.fire("click");
  }
  const manualStart=M.capture(source,sourceReport,7).state;
  const manualMove=analysisAPI.legal(E.view(manualStart,0)).find(m=>m.action===1&&E.suitOf(m.cards[0])===1);
  const afterManual=JSON.parse(JSON.stringify(manualStart));E.play(afterManual,0,manualMove.action,manualMove.cards);
  $("position-judge").value="none";$("position-judge").fire("change");selectFrame(1,7);
  const countBeforeManual=branch().length;playOnBoard(manualStart,manualMove);
  check($("game-mode").textContent==="Variation"&&branch().length===countBeforeManual+1&&$("board-panel").dataset.phase===afterManual.phase,"Direct play creates a hypothetical position");
  const manualId=selectedHistory().dataset.variationId,manualRow=()=>branch().find(b=>b.dataset.variationId===manualId);
  const [manualChild1,manualChild2]=analysisAPI.legal(E.view(afterManual,playActor(afterManual)));
  playOnBoard(afterManual,manualChild1);const child1Id=selectedHistory().dataset.variationId;
  press("ArrowLeft");check(selectedHistory()===manualRow(),"Left returns to the manual parent");
  playOnBoard(afterManual,manualChild2);
  check(branch().length===countBeforeManual+3&&$("history").querySelectorAll(".timeline-variation").some(g=>g.querySelector(".timeline-variation")),"Playing another move creates a nested sibling branch");
  const nestedId=selectedHistory().dataset.variationId;
  check(selectedHistory().dataset.branchHead==="true","Nested alternative has its own hook");
  check(press("Home").defaultPrevented&&positionIs(1,0)&&$("game-mode").textContent==="Replay","Home from a nested hook reaches the absolute match start");
  branch().find(b=>b.dataset.variationId===nestedId).fire("click");
  check(press("End").defaultPrevented&&$("replay-live").hidden&&selectedHistory()===historyButton(source.state.round,source.state.events.length),"End from a nested hook reaches the absolute match end");
  branch().find(b=>b.dataset.variationId===nestedId).fire("click");
  check(press("PageUp").defaultPrevented&&selectedHistory()===manualRow(),"PageUp from a nested hook reaches the enclosing hook");
  check(press("PageUp").defaultPrevented&&selectedHistory()===line()[0],"PageUp from the enclosing hook reaches the line origin");
  check(press("PageUp").defaultPrevented&&selectedHistory()===line()[0],"PageUp at the line origin stays on the current line");
  branch().find(b=>b.dataset.variationId===nestedId).fire("click");
  press("ArrowLeft");playOnBoard(afterManual,manualChild1);
  check(branch().length===countBeforeManual+3&&selectedHistory().dataset.variationId===child1Id,"Playing an explored move reuses the same node");
  check(storage.get(S.key)===savedBeforeExport&&JSON.stringify(current().state)===recorded,"Manual alternatives leave the original match and autosave untouched");
  const deleteMove=id=>$("history").querySelectorAll(".history-delete-move").find(b=>b.dataset.deleteVariationId===id);
  const siblingId=branch().find(b=>b.dataset.variationId!==child1Id&&b.dataset.variationId!==manualId&&!line().includes(b)&&b.title.includes("Variation")&&Number(b.dataset.variationId)>Number(manualId))?.dataset.variationId;
  check($("history").querySelectorAll(".history-delete-move").length===branch().length,"Each hypothetical move has an independent delete control");
  check(!historyButton(1,8).querySelector(".history-delete-move"),"Recorded moves cannot be deleted");
  const selectedBeforeDelete=selectedHistory().dataset.variationId;
  check(siblingId!==undefined,"A nested sibling exists");
  deleteMove(siblingId).fire("click");
  check(!branch().some(b=>b.dataset.variationId===siblingId)&&selectedHistory().dataset.variationId===selectedBeforeDelete,"Deleting a sibling leaves the active variation intact");
  // Preserve the manual branch for the later explicit replay tests, but
  // exercise removal of its active continuation from the preferred line.
  deleteMove(child1Id).fire("click");
  check(selectedHistory().dataset.variationId===manualId&&!branch().some(b=>b.dataset.variationId===child1Id),"Deleting an active move returns to its parent");
  press("ArrowRight");check(selectedHistory().dataset.variationId===manualId,"Forward navigation cannot revisit a deleted move");
  playOnBoard(afterManual,manualChild1);check(selectedHistory().dataset.variationId!==child1Id,"Replaying a deleted move creates a new node");
  const replacementChild=selectedHistory().dataset.variationId;
  check(storage.get(S.key)===savedBeforeExport,"Subtree deletion leaves the original save unchanged");
  // A selected judge replies only to newly committed moves and sees just
  // its own observation. Reviewing stored replies never invokes the bot.
  selectFrame(1,7);$("position-judge").value="0.1";$("position-judge").fire("change");
  const judgeMove=analysisAPI.legal(E.view(manualStart,0)).find(m=>m.action===1&&E.suitOf(m.cards[0])===4);
  const beforeJudge=observed.length,beforeJudgeBranches=branch().length;
  playOnBoard(manualStart,judgeMove);
  for(let i=0;i<30;i++)await Promise.resolve();
  check(observed.length>beforeJudge&&branch().length>beforeJudgeBranches+1,"Selected judge plays its responses in the new branch");
  check(observed.slice(beforeJudge).every(v=>v.player===1&&v.revealedSecrets===null&&v.revealedDiscards===null&&v.revealedDeal===null&&v.revealedUnused===null),"Branch judge receives only its own observation");
  const afterJudge=observed.length;press("ArrowLeft");press("ArrowRight");check(observed.length===afterJudge,"Navigating an explored branch never regenerates a judge reply");
  check(storage.get(S.key)===savedBeforeExport&&JSON.stringify(current().state)===recorded,"Judge variations do not mutate the authoritative match");
  // A previously explored leaf can receive a reply on explicit replay,
  // using the same judge as position and match analysis.
  $("position-judge").value="0.5";$("position-judge").fire("change");selectFrame(1,7);
  const autoBefore=observed.length,autoBranches=branch().length;
  playOnBoard(manualStart,manualMove);
  for(let i=0;i<30;i++)await Promise.resolve();
  check($("position-judge").value==="0.5","Explicit variation uses the shared judge");
  check(selectedHistory().dataset.variationId!==manualId,"Explicit replay follows an existing opponent reply or generates a missing one");
  check(branch().length>=autoBranches&&storage.get(S.key)===savedBeforeExport,"Explicit replay preserves earlier branches and original match");
  // New leaf, HTTP worker: simulate startup failure and require a response
  // from the same v0.5 bot on the main thread.
  selectFrame(1,7);const extraMove=analysisAPI.legal(E.view(manualStart,0)).find(m=>m.action===4&&analysisAPI.key(E.view(manualStart,0),m)!==analysisAPI.key(E.view(manualStart,0),{action:4,cards:source.state.events[7].groups.flat()}));
  const oldProtocol=location.protocol,workerCount=workers.length,workerBefore=observed.length,branchCount=branch().length;
  location.protocol="https:";playOnBoard(manualStart,extraMove);
  check(workers.length===workerCount+1&&workers.at(-1).msg.version==="0.5"&&$("status").textContent.includes("v0.5 thinking"),"Shared v0.5 judge dispatches to the worker");
  workers.at(-1).onerror();
  for(let i=0;i<40;i++)await Promise.resolve();
  check(observed.length>workerBefore&&branch().length>branchCount+1&&workers.at(-1).terminated,"A failed worker still produces a same-version bot reply");
  check(storage.get(S.key)===savedBeforeExport&&!$("status").textContent.includes("thinking"),"Worker fallback settles without changing the original match");
  location.protocol=oldProtocol;
  // Delete the manual root while a descendant is selected.
  selectFrame(1,7);$("position-judge").value="none";$("position-judge").fire("change");playOnBoard(manualStart,manualMove);
  press("ArrowRight");check(selectedHistory().dataset.variationId===replacementChild,"The retained manual continuation is reachable");
  deleteMove(manualId).fire("click");
  check(positionIs(1,7)&&!branch().some(b=>[manualId,replacementChild].includes(b.dataset.variationId)),"Deleting a root removes its entire selected subtree and returns to the original parent");
  check(storage.get(S.key)===savedBeforeExport,"Deleting the subtree does not mutate the game");
  $("position-judge").value="none";$("position-judge").fire("change");selectFrame(1,8);
  if(interactiveWasAnimated)press("a");
  // Add a rich neural judge with values in a different order from minimax.
  // Return the recorded legal set in reverse enumeration order, with both tied and distinct scores.
  const neuralScore=(i,n)=>1-Math.floor(i/2)/Math.max(1,Math.floor((n-1)/2));
  clicks("replay-live");
  selectFrame(source.state.round,source.state.events.length);
  check($("board-panel").dataset.phase==="gameOver"&&portraitWidth()===originalPortraitWidth,"Recorded scoring preserves portrait width with full-height player rows");
  selectFrame(1,8);
  check(portraitWidth()===originalPortraitWidth,"Returning from recorded scoring preserves portrait width");
  fitMedia.matches=false;[window.innerWidth,window.innerHeight]=oldViewport;windowEvents.resize();
  if(oldStyle===undefined)delete globalThis.getComputedStyle;else globalThis.getComputedStyle=oldStyle;
  for(const n of [testPortrait,testBoard,testTimeline,$("test-topbar"),$("test-statusbar")])delete n.getBoundingClientRect;
  const actualNeural=globalThis.HanamikojiNeural,combinedAnalysis=globalThis.HanamikojiAnalysis;
  globalThis.HanamikojiNeural={loadBrowser:async()=>({decide:v=>combinedAnalysis.legal(v).at(-1),analyze(v){
    const ms=combinedAnalysis.legal(v).slice().reverse(),rank=ms.map((m,i)=>({m,score:neuralScore(i,ms.length)}));
    return {move:rank[0].m,mode:"greedy",scoreKind:"neural-value",rank};
  }})};
  $("position-judge").value="0.6";$("position-judge").fire("change");
  $("replay-analysis").open=true;$("replay-analysis").fire("toggle");
  for(let i=0;i<300&&$("analysis-export").disabled;i++){if(timers.size)await tick();else await Promise.resolve();}
  check(!$("analysis-export").disabled,"Combined report completes");
  check($("analysis-judge-heading").textContent==="Judge recommendation (v0.6)","Changing judge updates report column heading");
  const disagreementMarkers=$("history").querySelectorAll("[data-step]").filter(b=>b.dataset.finding==="disagree");
  check(disagreementMarkers.length>0&&disagreementMarkers.every(b=>b.title.includes("Judge disagreement")&&!b.title.includes(". · ")&&b.getAttribute("aria-label")===b.title),"Judge-only timeline disagreements have accessible descriptions");
  selectFrame(1,7);$("position-judge").value="0.6";$("position-judge").fire("change");clicks("analysis-tab");
  const combined=rank(),v=current().replay.get(1,7,0,true).human;
  const rr=combinedAnalysis.legal(v).slice().reverse(),position=M.capture(current(),combinedAnalysis.completed(current()).records[0],7);
  const mm=M.decode(position,{status:"checked",rows:variationRows,nodes:0},null);
  check(combined.children[0].children[0].children.length===2&&combined.children[1].children.every(r=>r.children.length===2),"Combined candidates keep exactly two columns");
  const defaultOrder=mm.candidates.slice().sort((a,b)=>b.value-a.value||b.scores[0].points-a.scores[0].points||a.scores[1].points-b.scores[1].points);
  const renderedValue=row=>row.children[1].children.find(c=>c.className.includes("position-value"))?.textContent;
  check(combined.children[1].children.every(row=>{
    const name=row.querySelector(".candidate-review").getAttribute("aria-label"),c=defaultOrder.find(c=>name.endsWith(": "+candidateLabel(c))),r=rr.findIndex(m=>eq(combinedAnalysis.moveDisplay(v,m),c.display));
    return row.children[1].children[1].textContent===c.outcome&&row.children[1].children[0].textContent===c.scores[0].points+"–"+c.scores[1].points&&renderedValue(row)===(2*neuralScore(r,rr.length)-1).toFixed(3);
  }),"Neural values beneath outcome match canonical minimax move identity");
  const header=combined.children[0].children[0].children,body=combined.children[1],originalRows=body.children.slice(),winningRow=originalRows[0];
  check(["1.000","0.000","-1.000"].every(value=>body.children.some(row=>renderedValue(row)===value)),"Neural values span the centered display scale");
  check(header[1].children.length===1,"Outcome header has no redundant value control");
  header[1].children[0].fire("click");
  check(body.children.at(-1)===winningRow,"Ascending outcome places unique win last");
  header[1].children[0].fire("click");
  check(body.children[0]===winningRow,"Descending outcome restores winning move first");
  check(winningRow.title===expectedCandidateTitle(winningRow)&&winningRow.children[1].title.includes("Perfect info minimax:")&&winningRow.children[1].children.find(c=>c.className.includes("position-value")).title.includes("rank ")&&winningRow.querySelector(".candidate-review").getAttribute("aria-description").includes("rank "),"Row review tooltip coexists with detailed neural and minimax tooltips");
  winningRow.fire("click",{target:winningRow.children[1]});
  check(!$("position-pane").hidden,"Clicking the outcome cell opens the variation and keeps Analysis open");clicks("history-tab");
  press("ArrowRight");press("ArrowRight");
  const beforeHypotheticalAnalysis=closed,originalReportRows=$("analysis-rows").children.slice(),positionStatus=$("position-status");
  const actualMinimax=globalThis.HanamikojiMinimax;
  let staleResolve,staleClosed=0;
  globalThis.HanamikojiMinimax={...actualMinimax,createClient:()=>({solve:()=>new Promise(resolve=>{staleResolve=resolve;}),close(){staleClosed++;}})};
  clicks("analysis-tab");
  check(positionStatus.textContent==="Analyzing…"&&selectedHistory().dataset.variationId!==undefined,"Opening Analysis automatically starts the uncached position");
  await tick();for(let i=0;i<20&&!staleResolve;i++)await Promise.resolve();
  check(typeof staleResolve==="function","Automatic analysis reaches the solver");
  $("position-pane").scrollTop=90;
  press("ArrowLeft");
  const cachedRowsBeforeStale=rank();
  check(staleClosed===1&&positionStatus.textContent===""&&cachedRowsBeforeStale&&$("position-pane").scrollTop===0,"Navigating to a cached position cancels the obsolete solver and resets scroll");
  staleResolve({status:"unresolved",reason:"Canceled test result"});
  for(let i=0;i<30;i++)await Promise.resolve();
  check(rank()===cachedRowsBeforeStale&&staleClosed===1,"Late results cannot replace the current position or close the solver twice");
  globalThis.HanamikojiMinimax=actualMinimax;
  press("ArrowRight");
  check(positionStatus.textContent==="Analyzing…"&&timers.size===1,"Navigating to an uncached position automatically schedules analysis");
  clicks("history-tab");
  check(positionStatus.textContent===""&&timers.size===0&&closed===beforeHypotheticalAnalysis,"Leaving Analysis cancels queued work before creating a solver");
  clicks("analysis-tab");
  check(positionStatus.textContent==="Analyzing…","Reopening Analysis resumes automatic evaluation");
  for(let i=0;i<300&&positionStatus.textContent==="Analyzing…";i++){if(timers.size)await tick();else await Promise.resolve();}
  check(positionStatus.textContent===""&&closed===beforeHypotheticalAnalysis+1&&rank(),"Automatic hypothetical analysis resolves");
  const markedContinuation=()=>candidateRows().filter(r=>r.classList.contains("position-explored"));
  const originalMarker=()=>candidateRows().filter(r=>r.classList.contains("position-recorded"));
  const nextInLine=line().find(n=>Number(n.dataset.lineIndex)===Number(selectedHistory().dataset.lineIndex)+1);
  check(!originalMarker().length&&(!nextInLine||markedContinuation().length>=1)&&markedContinuation().every(r=>!r.children[0].textContent.includes("Played")),"Existing hypothetical continuations are explored, not played");
  check(originalReportRows.every((r,i)=>r===$("analysis-rows").children[i]),"Position analysis does not rebuild the match report");
  const analyzedId=selectedHistory().dataset.variationId;
  const priorLine=line().filter(n=>Number(n.dataset.lineIndex)<=Number(selectedHistory().dataset.lineIndex)).map(n=>n.title);
  rank().querySelector(".candidate-review").fire("click");
  check(selectedHistory().dataset.variationId!==analyzedId&&!$("position-pane").hidden&&priorLine.every((title,i)=>line()[i].title===title),"Exploring a hypothetical candidate extends the existing line and keeps Analysis open");
  press("ArrowLeft");clicks("analysis-tab");check(selectedHistory().dataset.variationId===analyzedId&&positionStatus.textContent===""&&rank()&&closed===beforeHypotheticalAnalysis+1,"Returning to hypothetical node reuses its analysis");
  check(markedContinuation().length>=1&&!originalMarker().length&&markedContinuation().every(r=>!r.children[0].textContent.includes("Played")),"Cached hypothetical analysis highlights the explored continuation without the Played label");
  press(" ");check(positionStatus.textContent.includes("paused during playback")&&timers.size===1,"Autoplay defers analysis and schedules only the playback timer");
  press(" ");check(positionStatus.textContent===""&&rank()&&timers.size===0&&closed===beforeHypotheticalAnalysis+1,"Pausing autoplay restores cached analysis immediately");
  $("replay-analysis").open=true;$("replay-analysis").fire("toggle");
  const reviewKeys=[S.key,"hanamikoji.review.v1","hanamikoji.analysis.v1"],savedReview=()=>Object.fromEntries(reviewKeys.filter(k=>storage.has(k)).map(k=>[k,storage.get(k)]));
  const cachedReview=savedReview(),cachedPosition=selectedHistory().dataset.variationId,cachedRows=branch().map(n=>n.title);
  check(cachedReview[reviewKeys[1]]&&cachedReview[reviewKeys[2]]&&JSON.parse(cachedReview[reviewKeys[2]]).data.entries.length===2,"Both selected and inactive judge reports saved immediately");
  check(cachedPosition!==undefined&&JSON.parse(cachedReview[reviewKeys[2]]).position.entries.length>0,"Save the analyzed hypothetical position");
  globalThis.HanamikojiNeural=actualNeural;

  // A genuine multi-round variation, including automatically forced actions.
  // Generate a deterministic legal alternative that draws with different
  // victory markers; the original deal and recorded moves are untouched.
  const multiCode=I.exportGame(["local","0.1"],finished.state,finished.archive,[],17);
  const multi=I.restore(multiCode),multiRecords=analysisAPI.completed(multi).records;
  const cloneBranch=s=>JSON.parse(JSON.stringify(s)),initial=M.capture(multi,multiRecords[0],0).state;
  const originalEvent=multiRecords[0].events[0],originalMove={action:originalEvent.action,cards:originalEvent.kind==="hidden"?(originalEvent.action===1?multiRecords[0].secret:multiRecords[0].discard)[originalEvent.player]:originalEvent.groups.flat()};
  const originalKey=analysisAPI.key(E.view(initial,initial.turn),originalMove),rng=SaveRng();
  function SaveRng(){return S.rng(7483);}
  function forcedBranch(s){return globalThis.HanamikojiForcedAction(E.view(s,playActor(s)));}
  function applyBranch(s,m){const p=playActor(s);if(typeof m==="number")E.choose(s,p,m);else E.play(s,p,m.action,m.cards);}
  let branchPlan=null;
  for(let attempt=0;attempt<800&&!branchPlan;attempt++){
    const s=cloneBranch(initial),moves=[];
    while(s.phase==="act"||s.phase==="choose"){
      const forced=forcedBranch(s),v=E.view(s,playActor(s));
      const options=analysisAPI.legal(v).filter(m=>moves.length||analysisAPI.key(v,m)!==originalKey);
      if(!options.length)break;
      const move=forced??options[Math.floor(rng()*options.length)];
      moves.push({before:cloneBranch(s),move,forced:forced!==null});applyBranch(s,move);
    }
    if(s.phase==="roundEnd"&&moves.some(x=>x.forced)&&!eq(s.owners,multi.archive[0].owners))branchPlan={moves,end:s};
  }
  check(branchPlan,"Fixture has a nonterminal alternative with forced actions and different ownership");
  paste(multiCode);const multiSave=storage.get(S.key);
  $("position-judge").value="none";$("position-judge").fire("change");selectFrame(1,0);
  const multiWasAnimated=$("animation-toggle").getAttribute("aria-pressed")==="true";
  if(!multiWasAnimated)press("a");
  const animationStart=motionTrace.length,firstAlternative=branchPlan.moves[0];
  playOnBoard(firstAlternative.before,firstAlternative.move);
  check(timers.size>0&&document.body.children.length>0&&motionTrace.length>animationStart&&$("position-judge").disabled&&Number(selectedHistory()?.dataset.variationRound)===1&&!positionIs(1,0),"Interactive move appears and is selected in History during animation, with input locked");
  const incomingId=selectedHistory().dataset.variationId;
  selectFrame(1,0);
  check(timers.size===0&&document.body.children.length===0&&positionIs(1,0)&&!$("position-judge").disabled&&branch().some(b=>b.dataset.variationId===incomingId),"Navigating away cancels interactive animation safely but retains the explored move");
  playOnBoard(firstAlternative.before,firstAlternative.move);
  await remainingReplay();
  check(Number(selectedHistory().dataset.variationRound)===1&&$("game-mode").textContent==="Variation"&&document.body.children.length===0,"Interactive animation settles at its own tree node");
  const multiRootId=selectedHistory().dataset.variationId;
  press("a");
  let forcedCount=0;
  for(const x of branchPlan.moves.slice(1)){
    if(x.forced){forcedCount++;continue;}
    playOnBoard(x.before,x.move);
  }
  check(forcedCount>0&&branch().length===branchPlan.moves.length,"Forced actions are inserted automatically exactly once in manual play");
  check($("board-panel").dataset.phase==="roundEnd"&&eq(tableCounts(),E.view(branchPlan.end,0).table.map(E.counts)),"Automatic final actions reach the expected scored result");
  const endId=selectedHistory().dataset.variationId;
  check(!$("result-panel").hidden&&$("result-panel").children[0].textContent==="Next round","Nonterminal variation offers the next recorded deal");
  const nextDeal=M.capture(multi,multiRecords[1],0).state;
  nextDeal.owners=branchPlan.end.owners.slice();
  $("result-panel").children[0].fire("click");
  check($("round").textContent==="2"&&$("board-panel").dataset.phase==="act"&&selectedHistory().textContent==="R2 start","Next round inserts a selectable variation round-start node");
  check(eq(cardIds("hand"),sorted(nextDeal.hands[0]))&&eq(cardIds("spectator-hand"),sorted(nextDeal.hands[1]))&&Number($("deck").textContent)===nextDeal.deck.length+1,"Continuation preserves recorded initial hands and deck");
  check($("board").children.every((col,i)=>col.children[1].children[0].className==="favor"+(nextDeal.owners[i]===0?" you":nextDeal.owners[i]===1?" bot":"")),"Next deal inherits hypothetical rather than recorded victory markers");
  const nextStartId=selectedHistory().dataset.variationId;
  const nextMove=analysisAPI.legal(E.view(nextDeal,nextDeal.turn)).find(m=>m.action===1),nextAfter=cloneBranch(nextDeal);
  applyBranch(nextAfter,nextMove);playOnBoard(nextDeal,nextMove);
  check(eq(cardIds("hand"),sorted(nextAfter.hands[0]))&&eq(cardIds("spectator-hand"),sorted(nextAfter.hands[1])),"Next round draws the actual next card of the recorded deal");
  const nextMoveId=selectedHistory().dataset.variationId;
  press("PageUp");check(selectedHistory().dataset.variationId===multiRootId,"PgUp follows the branch hook across hypothetical round boundaries");
  press("PageUp");check(positionIs(1,0),"Repeated PgUp reaches the original branch position");
  press("PageDown");check(selectedHistory().dataset.variationId===endId,"PgDn reaches the first hypothetical round result");
  press("PageDown");check(selectedHistory().dataset.variationId===nextMoveId,"Repeated PgDn reaches the next round's explored endpoint");
  press("ArrowLeft");check(selectedHistory().dataset.variationId===nextStartId,"Left revisits the hypothetical next round start");
  press("ArrowLeft");check(selectedHistory().dataset.variationId===endId,"Left crosses to the previous hypothetical result");
  const savedNodeCount=branch().length;press("ArrowRight");check(selectedHistory().dataset.variationId===nextStartId&&branch().length===savedNodeCount,"Right reuses the same next deal");
  const savedMultiReview=savedReview();
  check(JSON.parse(savedMultiReview[reviewKeys[1]]).trees[0].branches.some(n=>n.source==="deal"),"Cross-round deal persisted before reload");
  // Deleting the first divergent move also removes its later-round children.
  $("history").querySelectorAll(".history-delete-move").find(b=>b.dataset.deleteVariationId===multiRootId&&Number(b.dataset.deleteVariationTree)===1).fire("click");
  check(positionIs(1,0)&&branch().length===0&&storage.get(S.key)===multiSave,"Subtree deletion crosses round boundaries without modifying the original match");
  if(multiWasAnimated)press("a");
  paste(branchCode);check(eq(current().state.events,exported.state.events)&&current().state.winner===exported.state.winner,"Exported continuation can be imported through the normal UI");
  check($("position-judge").value==="none","Shared manual judge choice carries over within the session");
  const winsShown=()=>["human-match-score","bot-match-score"].map(id=>Number($(id).textContent.slice(1,-1)));
  const completedFixture=current(),initialStarter=completedFixture.state.starter^((completedFixture.state.round-1)%2),nextStarter=1-initialStarter;
  const seriesCode=I.exportGame(["0.1","0.2"],completedFixture.state,completedFixture.archive,[],0,null,[],[2,4]);
  paste(seriesCode);check(eq(winsShown(),[3,4]),"Finished imported series counts its current win exactly once");
  clicks("replay-next");check(eq(winsShown(),[3,4]),"Replay leaves series score unchanged");
  clicks("replay-live");check(eq(winsShown(),[3,4]),"Returning to the result does not count another win");
  $("result-panel").children[0].fire("click");
  check(eq(current().series,[3,4])&&eq(winsShown(),[3,4])&&current().state.events.length===0&&current().state.starter===nextStarter&&timers.size===0,"Play again alternates the first starter, preserves scores and remains paused");
  paste(seriesCode);clicks("replay-live");check(press("n").defaultPrevented&&eq(current().series,[3,4])&&eq(winsShown(),[3,4])&&current().state.events.length===0&&current().state.starter===nextStarter&&timers.size===1,"N alternates the starter and preserves spectator series while resuming autoplay");
  press(" ");check(timers.size===0,"Rematch playback can be paused");
  paste(seriesCode);clicks("replay-live");clicks("playback-toggle");check(eq(current().series,[3,4])&&current().state.events.length===0&&current().state.starter===nextStarter&&timers.size===1,"Play control alternates starter and resumes autoplay in the rematch");press(" ");
  clicks("export-toggle");const savedSeries=I.restore($("export-text").value);$("export-dialog").close();
  check(eq(savedSeries.series,[3,4]),"Main Export preserves series score");
  start("0.1","0.2",true);
  check(eq(current().players,["0.2","0.1"])&&eq(current().series,[4,3])&&eq(winsShown(),[4,3]),"Swapping distinct opponents follows the controllers, not their seats");
  start("0.2","0.1");check(eq(current().series,[4,3])&&eq(winsShown(),[4,3]),"Restarting an unfinished game adds no win");
  start("0.2","0.3");check(eq(winsShown(),[0,0])&&!current().series,"Different opponent starts a fresh series");
  paste(I.exportGame(["local","local"],completedFixture.state,completedFixture.archive,[],0,null,[],[2,4]));
  clicks("replay-live");check(press("n").defaultPrevented,"N starts local two-player rematch");
  check(eq(current().series,[3,4])&&current().state.starter===nextStarter&&$("handover-title").textContent.startsWith("Player "+(nextStarter+1)+" —"),"Local two-player rematch alternates starter with stable player identity and series");
  if($("handover-dialog").open)clicks("handover-continue");
  const p=current().state.turn;check(eq(winsShown(),p===0?[3,4]:[4,3])&&$("bottom-name").textContent==="Player "+(p+1),"Local handoff maps scores and stable identity to the viewer");
  paste(I.exportGame(["local","0.1"],completedFixture.state,completedFixture.archive,[],0,null,[],[2,4]));clicks("replay-live");$("result-panel").children[0].fire("click");
  check(eq(current().series,[3,4])&&current().state.starter===nextStarter,"Human versus bot rematch alternates first starter with scores intact");
  // Two-round fixture ends with the opposite starter from its first round.
  paste(I.exportGame(["0.1","0.1"],finished.state,finished.archive,[],0,null,[],[2,4]));clicks("replay-live");$("result-panel").children[0].fire("click");
  const evenStarter=1^(finished.state.starter^((finished.state.round-1)%2));
  check(finished.state.round===2&&current().state.starter===evenStarter&&eq(current().series,[3,4])&&$("status").textContent.includes("v0.1 (P"+(evenStarter+1)+")"),"Even-round rematch flips the first-round starter, not the last-round starter, and identical bots keep their numbers");
  // Independent example for online tests.
  paste(branchCode);
  // The host owns the fresh shuffle; the guest sends a request on the same
  // channel. Exercise real app handlers with a controllable transport double.
  const O=globalThis.HanamikojiOnline,room="c".repeat(32),host={room,seat:0,mode:"live"},guest={room,seat:1,mode:"live"};
  const original=current(),originalRounds=O.canonical(host,original.state,original.archive),starter=original.state.starter^((original.state.round-1)%2),connections=[];
  globalThis.HanamikojiPeer={create(meta,callbacks){
    const channel={meta,callbacks,requests:0,published:[],stopped:false,start(){callbacks.status("Connected",true,"connected");},stop(){this.stopped=true;},publish(){this.published.push({rounds:callbacks.snapshot(),generation:callbacks.generation(),series:callbacks.series()});},requestRematch(){this.requests++;}};
    connections.push(channel);return channel;
  }};
  const playAgain=()=>$("result-panel").children[0],onlineCode=(meta,r=original)=>I.exportGame("human",r.state,r.archive,[],0,meta);
  paste(onlineCode(host));clicks("replay-live");
  check(playAgain().textContent==="Play again"&&!playAgain().disabled,"Finished imported host can reconnect to rematch");
  playAgain().fire("click");
  let onlineMatch=current(),channel=connections.at(-1);
  check(connections.length===1&&!channel.stopped&&onlineMatch.state.phase==="gameOver"&&channel.requests===1&&channel.callbacks.rematchRequested()&&playAgain().disabled&&playAgain().textContent==="Waiting for opponent…","Host request waits for guest consent");
  clicks("replay-prev");check(!($("replay-live").hidden)&&current().state.phase==="gameOver","Initiator can review while waiting");
  clicks("replay-live");
  channel.callbacks.rematch(0,true);
  onlineMatch=current();
  check(eq(onlineMatch.online,{...host,generation:1,series:[1,0]})&&!channel.callbacks.rematchRequested(),"Host rematch retains room and seat and clears consent");
  check(onlineMatch.state.round===1&&onlineMatch.state.starter===1-starter&&onlineMatch.state.events.length===0&&onlineMatch.archive.length===0&&onlineMatch.state.owners.every(x=>x===null),"Host resets match with opposite first starter");
  check($("review-analysis").hidden&&$("history").querySelectorAll("[data-step]").length===1&&channel.published.length===1&&channel.published[0].generation===1&&eq(channel.published[0].series,[1,0])&&eq(winsShown(),[1,0]),"Rematch clears analysis/history and publishes fresh generation");
  const freshRounds=O.canonical(onlineMatch.online,onlineMatch.state,onlineMatch.archive),freshSaved=storage.get(S.key);
  channel.callbacks.rematch(0);channel.callbacks.receive(originalRounds,0);
  check(storage.get(S.key)===freshSaved&&channel.published.length===2&&channel.published.at(-1).generation===1,"Stale request and snapshot cannot replace rematch");
  paste(branchCode); // Separate browser/session fixture.
  paste(onlineCode({...host,generation:1,series:[1,0]}));clicks("replay-live");reconnectRoom();
  channel=connections.at(-1);const count=connections.length;
  channel.callbacks.rematch(1,true);channel.callbacks.rematch(1,true);
  check(current().state.phase==="gameOver"&&playAgain().textContent==="Accept rematch"&&!playAgain().disabled&&channel.published.length===0,"Guest invitation waits for host consent");
  channel.callbacks.status("Disconnected",false,"reconnecting");
  check(playAgain().textContent==="Play again","Disconnected invitation does not retain stale consent");
  channel.callbacks.status("Connected",true,"connected");channel.callbacks.rematch(1,true);
  check(press("n").defaultPrevented,"N accepts guest invitation");
  channel.callbacks.rematch(1,true);
  check(connections.length===count&&!channel.stopped&&current().online.generation===2&&eq(current().online.series,[2,0])&&channel.published.length===1,"Both consents create exactly one new host deal without reconnecting");
  const guestOriginal=O.fromCanonical(guest,originalRounds);
  paste(branchCode); // Separate browser/session fixture.
  paste(onlineCode(guest,guestOriginal));clicks("replay-live");reconnectRoom();
  channel=connections.at(-1);
  check(press("n").defaultPrevented,"N requests online rematch");
  press("n");
  check(channel.requests===1&&current().state.phase==="gameOver"&&playAgain().disabled&&playAgain().textContent==="Waiting for opponent…","Guest requests rematch once and awaits host consent");
  channel.callbacks.status("Disconnected",false,"reconnecting");channel.callbacks.status("Connected",true,"connected");
  check(channel.requests===2&&channel.callbacks.rematchRequested(),"Local consent is resent on reconnect");
  channel.callbacks.rematch(0,true);
  check(playAgain().textContent==="Starting rematch…","Guest knows host also agreed");
  channel.callbacks.receive(freshRounds,1,[1,0]);
  onlineMatch=current();
  check(!channel.stopped&&eq(onlineMatch.online,{...guest,generation:1,series:[1,0]})&&eq(winsShown(),[0,1])&&onlineMatch.state.starter===starter&&eq(O.canonical(onlineMatch.online,onlineMatch.state,onlineMatch.archive),freshRounds),"Guest installs host's rematch in its own perspective without reconnecting");
  check($("review-analysis").hidden&&$("history").querySelectorAll("[data-step]").length===1,"Guest clears old history");
  const staleCode=onlineCode(guest,guestOriginal);
  clicks("import-toggle");$("import-text").value=staleCode;clicks("import-submit");
  check($("import-dialog").open&&$("import-status").textContent.includes("older")&&current().online.generation===1,"Old same-room game code rejected");$("import-dialog").close();
  paste(branchCode); // Separate browser/session fixture.
  paste(onlineCode({...host,mode:"links",generation:2,series:[1,1]}));clicks("replay-live");playAgain().fire("click");
  onlineMatch=current();
  check(eq(onlineMatch.online,{...host,mode:"links",generation:3,series:[2,1]})&&eq(winsShown(),[2,1])&&onlineMatch.state.round===1&&onlineMatch.state.starter===1-starter,"Manual host rematch retains room, advances generation and alternates starter");
  const link=O.turn(onlineMatch.online,onlineMatch.state,onlineMatch.archive);
  check(link.startsWith("#turn=4.")&&I.restore(link).online.generation===3&&eq(I.restore(link).online.series,[2,1]),"Manual rematch can be sent with normal turn link");
  // Host and guest use local-player-zero perspective; test each possible
  // winner and both local and remote final decisions on the actual handlers.
  if($("animation-toggle").getAttribute("aria-pressed")==="false")press("a");
  for(const meta of [host,guest])for(const winner of [0,1]){
    paste(branchCode);paste(onlineCode(meta,{state:wins[winner],archive:[]}));
    const localChannel=connections.at(-1);
    chooseLast();check(!fireworks(),"Online celebration waits for scoring");
    await settleToFireworks(winner===0);
    check(current().state.winner===winner,"Local online final-choice winner");
    const finalRounds=O.canonical(meta,current().state,[]);
    localChannel.callbacks.receive(finalRounds);check(!!fireworks()===(winner===0),"Echoed result does not interrupt celebration");
    press("Escape");localChannel.callbacks.receive(finalRounds);check(!fireworks(),"Duplicate result does not restart celebration");

    // The other browser makes the final choice; its local winner is flipped.
    const sender={...meta,seat:1-meta.seat},before=wins[1-winner];
    const remoteBefore=O.fromCanonical(meta,O.canonical(sender,before,[]));
    const end=JSON.parse(JSON.stringify(before));E.choose(end,0,0);
    const remoteResult=O.canonical(sender,end,[]);
    paste(branchCode);paste(onlineCode(meta,remoteBefore));
    const remoteChannel=connections.at(-1);
    remoteChannel.callbacks.receive(remoteResult);
    check(!fireworks(),"Received result waits for scoring");
    await settleToFireworks(winner===0);
    check(current().state.winner===winner,"Remote online final-choice winner");
    press("Escape");remoteChannel.callbacks.receive(remoteResult);check(!fireworks(),"Repeated remote result stays dismissed");

    // A fresh final turn link is also a live result; reopening it as an
    // already-completed import must not celebrate a second time.
    const linkMeta={...meta,mode:"links"},linkSender={...sender,mode:"links"};
    paste(branchCode);paste(onlineCode(linkMeta,remoteBefore));
    const resultLink=O.turn(linkSender,end,[]);
    paste(resultLink);
    check(current().state.winner===winner&&!!fireworks()===(winner===0)&&!$("result-panel").hidden&&$("replay-live").hidden,"Fresh final turn link shows live result and celebrates only the winner");
    press("Escape");paste(resultLink);check(!fireworks()&&!$("replay-live").hidden,"Reimported finished turn link opens review quietly");
  }
  // A rematch invitation never starts another game without local consent,
  // including when the winner is still scoring or celebrating.
  for(const meta of [host,guest])for(const settled of [true,false]){
    paste(branchCode);paste(onlineCode(meta,{state:wins[0],archive:[]}));
    const winningChannel=connections.at(-1);
    chooseLast();
    if(settled){await settleToFireworks(true);check(!!fireworks()&&frames.size===1,"Winner has active fireworks before remote rematch");}
    else check(!fireworks()&&timers.size>0,"Winner still animating scoring before remote rematch");
    const previousRounds=O.canonical(meta,current().state,[]);
    winningChannel.callbacks.rematch(0,true);
    check(current().state.phase==="gameOver"&&O.generation(current().online)===0,"Losing opponent's invitation preserves the completed game");
    if(!settled)await settleToFireworks(true);
    check(!!fireworks()&&playAgain().textContent==="Accept rematch"&&!playAgain().disabled,"Invitation does not interrupt winner's celebration");
    check(press("n").defaultPrevented,"Winner accepts the invitation using N");
    if(meta.seat===1){
      check(current().state.phase==="gameOver"&&winningChannel.callbacks.rematchRequested(),"Guest consent awaits host's new deal");
      const next=E.newGame(S.rng(42),1^(current().state.starter^meta.seat));
      winningChannel.callbacks.receive(O.canonical(host,next,[]),1,[0,1]);
    }
    check(current().state.phase==="act"&&current().online.generation===1,"Both consents advance to the next game");
    check(!fireworks()&&frames.size===0&&timers.size===0,"Accepted rematch cancels fireworks and animation");
    runFrame(5000);winningChannel.callbacks.receive(previousRounds,0);
    check(!fireworks()&&frames.size===0&&timers.size===0,"Stale result or frame cannot revive celebration after rematch");
    auditActions(current().state,0);
  }
  stablePortraits();
  paste(branchCode);
  start("0.1","0.2");
  const staticRegions=["board","hand","spectator-hand","actions","bot-actions","human-score","bot-score","secret","discards","bot-secret","bot-discards","choice-panel","result-panel","history"];
  const beforeDialog=staticRegions.map(id=>$(id).children);
  clicks("rules-toggle");check($("rules").open,"Rules opens while spectator is paused");
  $("rules").close();
  check(staticRegions.every((id,i)=>$(id).children===beforeDialog[i]),"Idle spectator dialog does not rebuild board or controls");
  clicks("playback-toggle");check(timers.size===1,"Playback resumes");
  clicks("rules-toggle");check(timers.size===0&&$("status").textContent.includes("Paused"),"Dialog pauses playback and updates status");
  $("rules").close();
  check(staticRegions.every((id,i)=>$(id).children===beforeDialog[i]),"Playback toggles and dialogs preserve unchanged regions");
  stablePortraits();
  // Lobby presence outlives its dialog; paired rooms are watchable.
  const available="d".repeat(32),codeHosts=[],lookups=[],watchConnections=[],probes=[];
  globalThis.HanamikojiRoomCode={
    host(room,hint,callback){
      const h={room,callback,started:false,stopped:false,start(){this.started=true;},stop(){this.stopped=true;}};
      codeHosts.push(h);return h;
    },
    lookup(code,callback){
      const l={code,callback,started:false,stopped:false,start(){this.started=true;},stop(){this.stopped=true;}};
      lookups.push(l);return l;
    }
  };
  globalThis.HanamikojiPeer={create(meta,callbacks){
    const c={meta,callbacks,stopped:false,count:0,watchPublishes:0,start(){callbacks.status(meta.seat===0?"Waiting for opponent…":"Connecting to host…",false,meta.seat===0?"waiting":"connecting");},stop(){this.stopped=true;},leave(){this.left=this.stopped=true;},resume(){this.resumes=(this.resumes??0)+1;},publish(){this.publishes=(this.publishes??0)+1;},publishSpectators(){this.watchPublishes++;},updateSpectating(){this.spectatingUpdates=(this.spectatingUpdates??0)+1;if(!callbacks.allowSpectating()){this.count=0;callbacks.watchers(0);}},watcherCount(){return this.count;},requestRematch(){}};
    connections.push(c);return c;
  },probe(room,callback){
    const p={room,callback,started:false,stopped:false,start(){this.started=true;},stop(){this.stopped=true;}};probes.push(p);return p;
  },watch(room,callbacks){
    const c={room,callbacks,started:false,stopped:false,start(){this.started=true;callbacks.status("Connecting to room…",false,"connecting");},resume(){this.resumes=(this.resumes??0)+1;},stop(){this.stopped=true;}};
    watchConnections.push(c);return c;
  }};
  check(!$("online-toggle").hidden,"Online lobby accessible from bot and spectator boards");
  clicks("online-toggle");let lobby=lobbies.at(-1);
  check(lobby.started&&!lobby.stopped&&lobby.room===null,"Browsing connects without advertising a room");
  lobby.callback({ready:true,rooms:[],participants:1});
  check($("online-lobby-status").textContent==="1 player in lobby"&&$("online-rooms").children.length===0&&!$("online-rooms-empty").hidden&&$("online-rooms-empty").textContent==="No rooms (use “Host game” to create one)","Ready empty lobby separates the count and empty-list message");
  lobby.callback({ready:false,rooms:[],participants:0,status:"Connecting to lobby…"});
  check($("online-lobby-status").textContent===""&&!$("online-rooms-empty").hidden&&$("online-rooms-empty").textContent==="Connecting to lobby…","Connecting lobby does not falsely report an empty registry or a player count");
  const nameField=$("online-player-name");nameField.value="  Sakura   ";nameField.fire("change");
  check(nameField.value==="Sakura"&&storage.get("hanamikoji.playerName")==="Sakura","Optional player name is normalized and saved");
  lobby.callback({ready:true,rooms:[available],participants:2,codes:{[available]:"007"}});
  check($("online-rooms").children.length===1&&$("online-rooms").children[0].textContent.includes("007")&&$("online-lobby-status").textContent==="2 players in lobby"&&$("online-rooms-empty").hidden,"Public room shown with short code and separate participant count");
  lobby.callback({ready:true,rooms:[available],participants:2,codes:{[available]:"007"},names:{[available]:["Hana",""]}});
  check($("online-rooms").children[0].textContent.includes("Hana")&&$("online-rooms").children[0].children[0].title.includes("Hana"),"Named host appears in room list with full label tooltip");
  const roomNoWatch="c".repeat(32);
  lobby.callback({ready:true,rooms:[roomNoWatch],participants:3,codes:{[roomNoWatch]:"006"},playing:{[roomNoWatch]:true},spectating:{[roomNoWatch]:false}});
  check($("online-rooms").children.length===1&&$("online-rooms").children[0].children.length===1&&$("online-rooms").children[0].textContent.includes("No spectating"),"Occupied non-spectatable room has no Watch button");
  lobby.callback({ready:true,rooms:[available],participants:2,codes:{[available]:"007"},spectating:{[available]:false}});
  check($("online-rooms").children[0].children[1].textContent==="Join","Waiting non-spectatable room remains joinable");
  lobby.callback({ready:true,rooms:[available],participants:2,codes:{[available]:"007"}});
  const row=$("online-rooms").children[0],beforeJoin=storage.get(S.key);
  lobby.callback({ready:true,rooms:[available],participants:3,codes:{[available]:"007"}});
  check($("online-rooms").children[0]===row,"Presence updates preserve focused room buttons");
  row.children[1].click();
  check(probes.at(-1).room===available&&probes.at(-1).started&&$("online-host").disabled,"Room selection first checks the actual host");
  probes.at(-1).callback({availability:"join",code:"007"},null);
  let guestChannel=connections.at(-1);
  check(guestChannel.meta.room===available&&guestChannel.meta.seat===1&&storage.get(S.key)===beforeJoin,"Lobby join uses the existing guest transport without discarding the current game");
  $("online-dialog").close();
  check(guestChannel.stopped&&!lobby.stopped&&storage.get(S.key)===beforeJoin,"Canceling join retains presence and the match");
  clicks("online-toggle");$("online-rooms").children[0].children[1].click();
  const canceledProbe=probes.at(-1),beforeCanceledProbe=connections.length;
  $("online-dialog").close();canceledProbe.callback({availability:"join",code:"007"},null);
  check(canceledProbe.stopped&&connections.length===beforeCanceledProbe&&storage.get(S.key)===beforeJoin,"Closing dialog cancels host probe and ignores late result");
  clicks("online-toggle");$("online-rooms").children[0].children[1].click();
  probes.at(-1).callback({availability:"join",code:"007"},null);
  const failedJoin=connections.at(-1);failedJoin.callbacks.status("Room unavailable",false,"error");
  check(failedJoin.stopped&&!$("online-host").disabled&&storage.get(S.key)===beforeJoin&&$("online-message").textContent==="Room unavailable","Failed initial connection restores prior game and unblocks dialog");
  $("online-dialog").close();clicks("online-toggle");lobby=lobbies.at(-1);
  clicks("online-host");let publicChannel=connections.at(-1),publicId=current().online.room;
  check(lobby.room===publicId&&!lobby.stopped&&lobby.allowSpectating===true&&publicChannel.callbacks.allowSpectating(),"Default host allows spectating and advertises when waiting");
  check(nameField.value==="Sakura"&&lobby.names[0]==="Sakura"&&publicChannel.callbacks.playerName()==="Sakura"&&$("bottom-name").textContent==="Sakura","Saved local name is used for live board and host advertisement");
  lobby.callback({ready:true,rooms:[available,publicId],participants:3});
  check($("online-rooms").children.length===2,"Hosting keeps current room and all lobby listings together");
  const ownRow=$("online-rooms").children[0];
  check(ownRow.className.includes("own-room")&&ownRow.children[1].textContent==="Host"&&ownRow.textContent.includes("Waiting for opponent")&&ownRow.querySelector(".online-room-reconnect")&&ownRow.querySelector(".online-room-leave")&&ownRow.children.every(n=>n.textContent!=="Join"),"Waiting host has reconnect and leave, not join");
  const eye=()=>$("online-rooms").children[0].querySelector(".online-room-spectating");
  check(eye().getAttribute("aria-pressed")==="true"&&eye().title==="Disable spectating","Host row exposes enabled eye control");
  eye().click();
  check(eye().getAttribute("aria-pressed")==="false"&&eye().title==="Enable spectating"&&lobby.allowSpectating===false&&lobby.room===publicId&&!publicChannel.stopped&&publicChannel.spectatingUpdates===1,"Waiting host can disable spectating without canceling");
  eye().click();
  check(eye().getAttribute("aria-pressed")==="true"&&lobby.allowSpectating===true&&publicChannel.spectatingUpdates===2,"Waiting host can re-enable spectating");
  check($("online-rooms").children[1].children[1].tag==="button"&&!publicChannel.stopped,"Other room remains joinable without canceling host");
  $("online-dialog").close();check(!lobby.stopped&&lobby.room===publicId,"Public room stays advertised with dialog closed");
  const publicCode=codeHosts.at(-1);
  check($("status").textContent==="Waiting for opponent…","Waiting status does not invent an unreserved code");
  publicCode.callback("007");check($("status").textContent==="Room 007 · Waiting for opponent…"&&$("game-mode").textContent==="Online","Late code updates waiting board and live mode even with lobby closed");
  publicCode.callback(null);check($("status").textContent==="Waiting for opponent…","Released code is removed from waiting status");
  publicCode.callback("008");check($("status").textContent==="Room 008 · Waiting for opponent…","Reacquired code updates waiting status");
  const prePairEye=eye();
  publicChannel.callbacks.status("Synchronizing…",false,"synchronizing");check(lobby.room===null&&$("status").textContent==="Synchronizing…"&&!eye(),"Initial handshake withdraws listing and freezes spectating control");
  prePairEye.click();check(publicChannel.callbacks.allowSpectating()&&publicChannel.spectatingUpdates===2,"Stale eye cannot change permission during handshake");
  publicChannel.callbacks.status("Waiting for opponent…",false,"waiting");check(lobby.room===publicId&&$("status").textContent==="Room 008 · Waiting for opponent…"&&eye(),"Failed initial handshake relists waiting room and restores eye");
  clicks("online-toggle");
  const lastWaitingEye=eye();
  publicChannel.callbacks.status("Connected",true,"connected");check(!$("online-dialog").open&&!lobby.stopped&&lobby.room===publicId&&lobby.occupied&&!eye() ,"Pairing closes host dialog, changes listing to Watch and locks spectating");
  lastWaitingEye.click();check(publicChannel.callbacks.allowSpectating()&&publicChannel.spectatingUpdates===2,"Stale eye cannot change paired room permission");
  publicChannel.count=2;publicChannel.callbacks.watchers(2);check(lobby.count===2,"Lobby gets updated spectator count");
  const namedHost=current(),namedHostSave=storage.get(S.key);
  publicChannel.callbacks.receive(O.canonical(namedHost.online,namedHost.state,namedHost.archive),0,[0,0],undefined,"Ren");
  check($("top-name").textContent==="Ren"&&eq(lobby.names,["Sakura","Ren"])&&eq(publicChannel.callbacks.playerNames(),["Sakura","Ren"])&&storage.get(S.key)===namedHostSave,"Peer name propagates to host and lobby without altering the match");
  const namedStart=historyButton(1,0).title;check(namedStart.includes("Sakura started"),"Host history uses local name");
  check($("online-rooms").children[0].querySelector(".online-room-reconnect")&&$("online-rooms").children[0].querySelector(".online-room-leave"),"Paired host retains Reconnect and Leave");
  clicks("online-toggle");
  const previousPublishes=publicChannel.publishes??0;
  nameField.value="Yuki";nameField.fire("change");
  check(publicChannel.publishes===previousPublishes+1&&lobby.names[0]==="Yuki"&&$("bottom-name").textContent==="Yuki"&&historyButton(1,0).title.includes("Yuki started")&&storage.get(S.key)===namedHostSave,"Renaming refreshes history and publishes metadata without a move");
  nameField.value="";nameField.fire("change");check($("bottom-name").textContent==="You"&&lobby.names[0]==="","Clearing name restores default label");
  nameField.value="Sakura";nameField.fire("change");
  publicChannel.callbacks.status("Waiting for opponent…",false,"waiting");check(lobbies.at(-1)===lobby&&!lobby.stopped&&lobby.room===null&&$("status").textContent==="Waiting for reconnection…"&&!eye(),"Paired room never relisted or unlocked on disconnect");
  publicChannel.callbacks.status("Connected",true,"connected");check($("online-dialog").open&&lobby.occupied&&!eye()&&publicChannel.callbacks.allowSpectating(),"Reconnection restores watch listing without unlocking permission");
  lobby.callback({ready:true,rooms:[available,publicId],participants:3});
  check($("online-rooms").children.length===2&&$("online-rooms").children[0].children[1].textContent==="Host"&&$("online-rooms").children[1].textContent.includes("Room (no code)")&&!$("online-rooms").children[1].textContent.includes(available.slice(0,6)),"Paired room controls and code-less lobby listing coexist without internal IDs");
  clicks("online-host");check(!lobby.stopped&&lobby.room===current().online.room&&current().online.room!==publicId,"New hosted room is discoverable");
  const privateChannel=connections.at(-1),privateCode=codeHosts.at(-1);
  check(privateCode.started&&privateCode.room===current().online.room&&codeHosts[0].stopped,"Host code reservation follows room changes");
  check($("status").textContent==="Waiting for opponent…","New room does not inherit previous code");
  privateCode.callback("042");
  check($("online-rooms").children[0].textContent.includes("042")&&privateChannel.callbacks.roomCode()==="042"&&$("status").textContent==="Room 042 · Waiting for opponent…","Host shows and publishes three digits including leading zero");
  const copiedLinks=[];
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{onLine:true,clipboard:{writeText:async url=>{copiedLinks.push(url);}}}});
  const hostLink=()=>$("online-rooms").children[0].querySelector(".online-room-link");
  check(!hostLink().disabled&&hostLink().getAttribute("aria-label")==="Copy invitation link","Host can copy an assigned three-digit code");
  hostLink().click();await Promise.resolve();
  check(copiedLinks[0]==="https://jchen419.github.io/hanamikoji/#room=042"&&$("online-message").textContent==="Link copied.","Host copies only short invitation link");
  navigator.clipboard.writeText=async()=>{throw Error("Clipboard denied");};
  hostLink().click();await Promise.resolve();await Promise.resolve();
  check($("export-dialog").open&&!$("online-dialog").open&&$("export-label").textContent==="INVITATION LINK"&&$("export-text").value===copiedLinks[0],"Manual copy fallback uses only short invitation");
  $("export-dialog").close();clicks("online-toggle");
  navigator.clipboard.writeText=async url=>{copiedLinks.push(url);};
  privateCode.callback(null);
  check(hostLink().disabled,"Unassigned host code cannot be copied");
  privateCode.callback("042");
  lobby.callback({ready:true,rooms:[available],participants:2});
  check($("online-rooms").children.length===2&&!privateChannel.stopped,"Host can still see other rooms");
  $("online-dialog").close();check(!lobby.stopped&&!privateChannel.stopped,"Closing private host dialog keeps presence and transport");
  clicks("online-toggle");lobby=lobbies.at(-1);check(lobby.started&&!lobby.stopped&&!privateChannel.stopped,"Reopening active session retains discovery and game");
  privateChannel.callbacks.status("Connected",true,"connected");check(!$("online-dialog").open&&lobby.occupied,"First pairing closes host dialog");
  clicks("online-toggle");
  const invite="https://example.test/#room="+available;
  location.hash="#room="+available;location.href=invite;$("online-dialog").close();windowEvents.hashchange();
  check($("import-dialog").open&&$("import-text").value===invite&&!$("online-dialog").open,"Incoming invitation opens Import for confirmation");
  $("import-dialog").close();
  clicks("online-toggle");check(codeHosts.at(-1)===privateCode&&!privateCode.stopped,"Host reservation survives dialog reopening");
  const oldSave=storage.get(S.key);
  const importRoom=text=>{if($("online-dialog").open)$("online-dialog").close();clicks("import-toggle");$("import-text").value=text;clicks("import-submit");};
  importRoom("042");check(!lookups.length&&$("online-dialog").open,"Own code cannot be joined");
  importRoom("007");let lookup=lookups.at(-1);
  check(lookup.code==="007"&&lookup.started&&!privateChannel.stopped&&$("online-host").disabled,"Code lookup does not interrupt current transport");
  lookup.callback(null,"No host found for code 007.");
  check($("online-message").textContent.includes("No host")&&!$("online-host").disabled&&storage.get(S.key)===oldSave,"Missing code preserves match and enables retry");
  importRoom("007");lookup=lookups.at(-1);$("online-dialog").close();
  check(lookup.stopped&&!privateChannel.stopped&&!privateCode.stopped,"Closing during lookup cancels only lookup");
  lookup.callback(available,null);check(storage.get(S.key)===oldSave,"Late canceled result ignored");
  importRoom("https://example.test/#room=007");lookup=lookups.at(-1);
  lookup.callback(available,null);
  check(probes.at(-1).room===available&&!privateChannel.stopped,"Short code resolution checks occupancy before disturbing current room");
  probes.at(-1).callback({availability:"join",code:"007"},null);
  const resolvedChannel=connections.at(-1);
  check(resolvedChannel.meta.room===available&&resolvedChannel.meta.seat===1&&privateCode.stopped&&storage.get(S.key)===oldSave,"Short invitation resolves to full game identity; match preserved until handshake");
  const guestRounds=O.canonical(host,E.newGame(S.rng(9),0),[]);
  resolvedChannel.callbacks.receive(guestRounds,0,[0,0],"007","Hana");
  check(storage.get(S.key)===oldSave&&$("online-dialog").open&&eq(resolvedChannel.callbacks.snapshot(),guestRounds),"Validated provisional snapshot is acknowledged without overwriting prior match");
  resolvedChannel.callbacks.status("Connected",true,"connected");
  check(current().online.room===available&&current().online.seat===1&&!$("online-dialog").open&&!lobby.stopped,"Only completed synchronization commits a joined game");
  check($("top-name").textContent==="Hana"&&$("bottom-name").textContent==="Sakura"&&$("status").textContent.includes("Hana’s turn"),"Guest sees host and local names in the correct orientation and status");
  check($("hand-name").textContent==="Your hand"&&$("bot-secret-label").title==="Opponent · Secret","Generic instructions and pile tooltips retain role labels");
  check(historyButton(1,0).title.includes("Hana started"),"Recorded timeline attributes actions to named players");
  clicks("online-toggle");
  check($("online-rooms").children[0].textContent.includes("007")&&$("online-rooms").children[0].children[1].textContent==="Guest","Guest displays host's short code");
  const guestLink=()=>$("online-rooms").children[0].querySelector(".online-room-link");
  check(!guestLink().disabled,"Connected guest can copy short invitation");
  guestLink().click();await Promise.resolve();
  check(copiedLinks.at(-1).endsWith("#room=007"),"Guest copies same three-digit code as host");
  const pausedSave=storage.get(S.key);
  resolvedChannel.callbacks.status("Reconnection paused",false,"paused");
  check($("status").textContent==="Reconnection paused"&&storage.get(S.key)===pausedSave&&$("online-rooms").querySelector(".online-room-reconnect")&&guestLink().disabled,"Paused player retains match and reconnect control but cannot copy a stale code");
  document.hidden=true;for(const f of docEvents.visibilitychange??[])f();document.hidden=false;for(const f of docEvents.visibilitychange??[])f();
  check(resolvedChannel.resumes===1,"Foregrounding resumes the same saved room");
  resolvedChannel.callbacks.status("Connected",true,"connected");
  lobby.callback({ready:true,rooms:[available],participants:3,codes:{[available]:"007"},playing:{[available]:true},spectators:{[available]:1}});
  let currentRoomRow=$("online-rooms").children[0];
  check($("online-rooms").children.length===1&&currentRoomRow.className.includes("own-room")&&currentRoomRow.children[1].textContent==="Guest"&&currentRoomRow.textContent.includes("007")&&currentRoomRow.textContent.includes("1 spectator")&&currentRoomRow.querySelector(".online-room-reconnect")&&currentRoomRow.querySelector(".online-room-leave")&&!currentRoomRow.querySelector(".online-room-spectating"),"Guest has a single highlighted row with reconnect and leave");
  lobby.callback({ready:true,rooms:[],participants:2});
  check($("online-rooms").children.length===1&&$("online-rooms").children[0].children[1].textContent==="Guest"&&$("online-rooms-empty").hidden,"Guest's current room remains visible during registry gaps");
  resolvedChannel.callbacks.receive(guestRounds,0,[0,0],"008");
  check($("online-rooms").children[0].textContent.includes("008"),"Guest updates displayed code without a move");
  resolvedChannel.callbacks.receive(guestRounds,0,[0,0],null);
  check(!$("online-rooms").children[0].textContent.includes(available)&&$("online-rooms").children[0].children[1].textContent==="Guest"&&guestLink().disabled,"Missing code does not expose internal ID or share stale aliases");
  $("online-dialog").close();check(!lobby.stopped,"Guest remains in lobby with dialog closed");
  windowEvents.pagehide();check(lobby.stopped,"Page exit releases discovery");windowEvents.pageshow();
  check(lobbies.at(-1)!==lobby&&lobbies.at(-1).started,"Cached-page restore rejoins lobby");
  const beforeOffline=lobbies.at(-1);navigator.onLine=false;windowEvents.offline();
  check(beforeOffline.stopped,"Offline event releases discovery");
  clicks("online-toggle");check(lobbies.at(-1)===beforeOffline&&$("online-lobby-status").textContent.includes("Lobby unavailable"),"Offline lobby opens without restarting signaling");
  $("online-dialog").close();navigator.onLine=true;windowEvents.online();
  check(lobbies.at(-1)!==beforeOffline&&lobbies.at(-1).started,"Online event restores background discovery");
  // Watch a third room without overwriting the current guest match.
  lobby=lobbies.at(-1);
  const watchedRoom="e".repeat(32),watchMeta={room:watchedRoom,seat:0,mode:"live"};
  const savedBeforeWatch=storage.get(S.key),originalGuest=connections.at(-1);
  const watchState=E.newGame(S.rng(304),0),watchRounds=()=>O.canonical(watchMeta,watchState,[]);
  clicks("online-toggle");
  lobby.callback({ready:true,rooms:[watchedRoom],participants:4,codes:{[watchedRoom]:"123"},playing:{[watchedRoom]:true},spectators:{[watchedRoom]:1}});
  let watchRow=$("online-rooms").children[1];
  check(watchRow.children[1].textContent==="Spectate"&&watchRow.textContent.includes("1 spectator"),"Occupied room offers Watch, not Join");
  watchRow.children[1].click();probes.at(-1).callback({availability:"watch",code:"123"},null);let watcher=watchConnections.at(-1);
  check(watcher.started&&!originalGuest.stopped&&storage.get(S.key)===savedBeforeWatch,"Pending watch does not interrupt the current game");
  $("online-dialog").close();check(watcher.stopped&&!originalGuest.stopped,"Canceling watch preserves gameplay");
  watcher.callbacks.receive(watchRounds(),0,[0,0],"123");
  check(storage.get(S.key)===savedBeforeWatch,"Canceled watch cannot install late snapshot");
  // Full invitation before discovery finishes must not try to claim seat 1.
  lobby.callback({ready:false,rooms:[],participants:0});
  const beforeWatchProbe=connections.length;
  importRoom("https://example.test/#room="+watchedRoom);
  check(probes.at(-1).room===watchedRoom&&connections.length===beforeWatchProbe,"Occupied invitation checks host even before lobby discovery");
  probes.at(-1).callback({availability:"occupied",code:"123"},null);
  check($("online-message").textContent.includes("does not allow spectating")&&connections.length===beforeWatchProbe&&!$("online-host").disabled,"Authoritative occupancy blocks prohibited spectating even before lobby discovery");
  importRoom("https://example.test/#room="+watchedRoom);
  probes.at(-1).callback({availability:"watch",code:"123"},null);watcher=watchConnections.at(-1);
  check(watcher.started&&connections.length===beforeWatchProbe,"Authoritative occupancy opens spectator without claiming seat");
  lobby.callback({ready:true,rooms:[watchedRoom],participants:4,codes:{[watchedRoom]:"123"},playing:{[watchedRoom]:true},spectators:{[watchedRoom]:1}});
  watcher.callbacks.receive(watchRounds(),0,[0,0],"123",["Aki","Mika"]);watcher.callbacks.status("Spectating",true,"watching");
  check($("bottom-name").textContent==="Aki"&&$("top-name").textContent==="Mika","Spectator displays host/guest names in seat order");
  watcher.callbacks.receive(watchRounds(),0,[0,0],"123",["Aki","Miki"]);
  check($("top-name").textContent==="Miki"&&$("status").textContent.includes("Aki to play"),"Spectator names update headings and live turn status");
  check(!$("online-dialog").open&&originalGuest.stopped&&document.title==="Hanamikoji · Spectating","Watching starts only after a valid snapshot");
  check(eq(cardIds("hand"),watchState.hands[0].slice().sort((a,b)=>a-b))&&eq(cardIds("spectator-hand"),watchState.hands[1].slice().sort((a,b)=>a-b)),"Both hands visible to spectator");
  check($("hand").children.every(n=>n.tag!=="button")&&$("spectator-controls").hidden&&storage.get(S.key)===savedBeforeWatch,"Live watch is read-only and does not autosave watched game");
  if($("animation-toggle").getAttribute("aria-pressed")==="true")clicks("animation-toggle");
  const watchedMove=E.legalMoves(E.view(watchState,0)).find(m=>m.action===1);
  E.play(watchState,0,watchedMove.action,watchedMove.cards);watcher.callbacks.receive(watchRounds(),0,[0,0],"123");
  check(eq(cardIds("secret"),watchedMove.cards)&&$("game-mode").textContent==="Spectating"&&$("status").textContent.includes("to play"),"Spectator receives hidden move and keeps mode in real time");
  clicks("replay-prev");check(!$("replay-live").hidden&&$("status").textContent==="Start · Aki starts"&&$("game-mode").textContent==="Replay"&&document.title==="Hanamikoji · Replay","Spectator can review named players in Replay mode");
  const watchedNext=E.legalMoves(E.view(watchState,1)).find(m=>m.action===1);
  E.play(watchState,1,watchedNext.action,watchedNext.cards);watcher.callbacks.receive(watchRounds(),0,[0,0],"123");
  check(!$("replay-live").hidden&&$("game-mode").textContent==="Replay","Incoming move preserves historical selection");
  clicks("replay-live");check(eq(cardIds("bot-secret"),watchedNext.cards)&&$("game-mode").textContent==="Spectating"&&document.title==="Hanamikoji · Spectating","Return to latest reveals opponent secret and restores Spectating");
  watcher.callbacks.status("Reconnecting…",false,"reconnecting");check($("game-mode").textContent==="Spectating"&&$("status").textContent==="Reconnecting…","Spectator mode survives connection loss");
  watcher.callbacks.status("Reconnection paused",false,"paused");clicks("online-toggle");
  check($("status").textContent==="Reconnection paused"&&$("online-rooms").querySelector(".online-room-reconnect"),"Paused spectator retains a reconnect control");
  $("online-rooms").querySelector(".online-room-reconnect").click();check(watcher.resumes===1,"Manual spectator reconnect restarts attempts");$("online-dialog").close();
  watcher.callbacks.status("Spectating",true,"watching");check($("game-mode").textContent==="Spectating"&&$("status").textContent.includes("to play"),"Reconnected spectator returns to move caption");
  const watchedRematch=E.newGame(S.rng(305),1);
  watcher.callbacks.receive(O.canonical({...watchMeta,generation:1},watchedRematch,[]),1,[1,0],"123");
  check($("human-match-score").textContent==="(1)"&&eq(cardIds("hand"),watchedRematch.hands[0].slice().sort((a,b)=>a-b)),"Watcher follows rematch generation and series");
  clicks("online-toggle");check($("online-rooms").children[0].querySelector(".online-room-leave"),"Leave is available for spectators");
  check($("online-rooms").children.length===1&&$("online-rooms").children[0].className.includes("own-room")&&$("online-rooms").children[0].children[1].textContent==="Spectating"&&!$("online-rooms").children[0].textContent.includes("2/2 players"),"Watched room is highlighted without a redundant player count");
  $("online-rooms").children[0].querySelector(".online-room-leave").click();check(watcher.stopped&&current().online.room===available&&current().online.seat===1&&storage.get(S.key)===savedBeforeWatch,"Leaving watch restores prior match");
  check(document.title==="Hanamikoji · Online"&&$("game-mode").textContent==="Online"&&connections.at(-1).meta.room===available,"Prior live match reconnects after watching");
  const leavingGuest=connections.at(-1),beforeGuestLeave=storage.get(S.key),beforeGuestConnections=connections.length;
  leavingGuest.callbacks.receive(guestRounds,0,[0,0],"007");
  $("online-rooms").children[0].querySelector(".online-room-leave").click();
  check(leavingGuest.left&&leavingGuest.stopped&&storage.get(S.key)===beforeGuestLeave&&storage.get("hanamikoji.leftRoom")===available+":1"&&!$("online-rooms").querySelector(".own-room")&&document.title==="Hanamikoji · Replay"&&$("game-mode").textContent==="Replay"&&$("status").textContent.includes("Left room 007")&&storage.get("hanamikoji.leftRoomCode")==="007","Guest leaves without losing the saved position or short code");
  leavingGuest.callbacks.status("Connected",true,"connected");leavingGuest.callbacks.receive(guestRounds,0,[0,0],"007");
  check(connections.length===beforeGuestConnections&&document.title==="Hanamikoji · Replay","Late packets cannot revive a left room");
  $("online-dialog").close();clicks("online-toggle");check(!$("online-rooms").querySelector(".own-room"),"Reopening lobby does not rejoin room");$("online-dialog").close();
  importRoom("https://example.test/#room="+available);
  check(connections.length===beforeGuestConnections&&storage.get("hanamikoji.leftRoom")===available+":1"&&$("online-message").textContent.includes("closed"),"Explicit invitation cannot reopen a closed room");
  $("online-dialog").close();
  // Turn-link play starts directly from New game, not the lobby.
  const beforeLinkConnections=connections.length;
  start("remote","local");
  let manual=current();
  check(manual.online.mode==="links"&&manual.online.seat===0&&manual.state.starter===1&&connections.length===beforeLinkConnections&&!$("new-game-dialog").open&&!$("online-dialog").open,"Remote-first turn-link game starts without a live peer or lobby");
  check(!$("turn-link-send").hidden&&$("game-mode").textContent==="Turn-link"&&document.title==="Hanamikoji · Turn-link","Initial remote turn can be sent immediately and mode is displayed");
  clicks("turn-link-send");
  const initialTurn=$("export-text").value,received=I.restore(initialTurn);
  check($("export-dialog").open&&$("export-label").textContent==="TURN LINK"&&received.online.seat===1&&received.online.room===manual.online.room&&received.state.starter===0,"Send turn link uses standard copy dialog and recipient perspective");
  $("export-dialog").close();
  start("local","remote");manual=current();
  check(manual.online.mode==="links"&&manual.state.starter===0&&$("turn-link-send").hidden,"Local-first turn-link game waits until a link is due");
  play(1);check(!$("turn-link-send").hidden,"Send turn link appears when the opponent acts");
  clicks("turn-link-send");check(I.restore($("export-text").value).state.events.length===1,"Outgoing link contains actual move");$("export-dialog").close();
  const savedManual=storage.get(S.key);
  clicks("new-game");check($("online-mode").hidden&&$("online-mode").textContent==="Continue current match live","Mode switch remains implemented but hidden");
  clicks("online-mode");check(current().online.mode==="live"&&current().online.room===manual.online.room&&$("online-dialog").open&&$("game-mode").textContent==="Online","Continue live preserves match identity and updates mode");
  $("online-dialog").close();clicks("new-game");clicks("online-mode");
  check(current().online.mode==="links"&&current().online.room===manual.online.room&&eq(current().state,I.restore(savedManual).state)&&$("game-mode").textContent==="Turn-link","Switching back preserves current position and updates mode");
  clicks("online-toggle");check(!$("online-rooms").querySelector(".own-room"),"Turn-link match does not populate live rooms");$("online-dialog").close();
  const sessionData=new Map();
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{getItem:k=>sessionData.get(k)??null,setItem:(k,v)=>sessionData.set(k,v),removeItem:k=>sessionData.delete(k)}});
  const beforeHost=storage.get(S.key),beforeStarter=connections.length;
  clicks("online-toggle");$("online-starter").value="1";clicks("online-host");
  check(connections.length===beforeStarter+1&&current().online.mode==="live"&&current().state.starter===1,"Lobby host can select the opponent to start");
  const cancelledId=current().online.room,firstHost=connections.at(-1),cancelledCode=codeHosts.at(-1);
  cancelledCode.callback("099");
  const pendingSave=storage.get(S.key);
  check(JSON.parse(sessionData.get("hanamikoji.hostBackup")).room===cancelledId,"Waiting host keeps previous match backup for refresh");
  check($("online-rooms").children[0].querySelector(".online-room-reconnect").getAttribute("aria-label")==="Reconnect","Reconnect is accessible in lobby");
  reconnectRoom();
  const reconnectedHost=connections.at(-1);
  check(firstHost.stopped&&!reconnectedHost.stopped&&reconnectedHost.meta.room===cancelledId&&storage.get(S.key)===pendingSave&&!cancelledCode.stopped,"Reconnect keeps the pending deal and alias");
  lobby=lobbies.at(-1);lobby.callback({ready:true,rooms:[cancelledId],participants:1,codes:{[cancelledId]:"099"}});
  $("online-rooms").children[0].querySelector(".online-room-leave").click();
  check(reconnectedHost.stopped&&cancelledCode.stopped&&lobby.room===null&&!sessionData.has("hanamikoji.hostBackup")&&!sessionData.has("hanamikoji.awaitingHost"),"Leaving a waiting room releases game and code peers, listing and backup");
  check(storage.get(S.key)===beforeHost&&current().online.mode==="links"&&$("online-dialog").open&&$("online-rooms").children.length===0&&!$("online-rooms-empty").hidden&&$("online-rooms-empty").textContent==="No rooms (use “Host game” to create one)","Leaving a waiting room restores previous match and immediately removes stale own row");
  reconnectedHost.callbacks.status("Connected",true,"connected");check(storage.get(S.key)===beforeHost,"Late status from canceled host ignored");
  clicks("online-host");
  check(eye().getAttribute("aria-pressed")==="true","New room defaults to allowing spectating");
  eye().click();const disabledWaitingEye=eye();
  let pairedHost=connections.at(-1);const pairedRoom=current().online.room,pairedCode=codeHosts.at(-1);
  pairedCode.callback("098");pairedHost.callbacks.status("Connected",true,"connected");
  check(lobby.occupied&&lobby.allowSpectating===false&&!pairedHost.callbacks.allowSpectating()&&JSON.parse(storage.get("hanamikoji.noSpectatingRooms")).includes(pairedRoom),"Host setting applies to occupied room and is persisted by ID");
  clicks("online-toggle");
  check(!eye()&&$("online-rooms").children[0].textContent.includes("No spectating"),"Locked host row shows the no-spectating status instead of eye");
  disabledWaitingEye.click();check(lobby.occupied&&!lobby.allowSpectating&&!pairedHost.callbacks.allowSpectating(),"Stale control cannot enable spectating after pairing");
  reconnectRoom();pairedHost=connections.at(-1);
  check(pairedHost.meta.room===pairedRoom&&!eye()&&!pairedHost.callbacks.allowSpectating()&&$("online-rooms").children[0].textContent.includes("No spectating"),"Manual reconnect keeps locked restriction");
  pairedHost.callbacks.status("Connected",true,"connected");
  check(lobby.occupied&&!lobby.allowSpectating&&!eye()&&!pairedHost.callbacks.allowSpectating(),"Paired reconnect leaves restriction in force");
  $("online-dialog").close();
  const pairedSave=storage.get(S.key),beforeManualReconnect=connections.length;
  pairedHost.callbacks.status("Opponent left",false,"left");
  check(lobby.room===null&&storage.get("hanamikoji.opponentLeft")===pairedRoom+":0"&&storage.get("hanamikoji.leftRoom")===pairedRoom+":0"&&document.title==="Hanamikoji · Replay"&&$("status").textContent.includes("Opponent left")&&$("status").textContent.includes("Room 098 closed")&&pairedCode.stopped&&storage.get(S.key)===pairedSave,"Remote leave closes room, releases code and keeps saved game");
  check($("result-panel").hidden,"Closed room has no rematch button");
  pairedHost.callbacks.status("Connected",true,"connected");
  clicks("online-toggle");check(!$("online-rooms").querySelector(".own-room")&&connections.length===beforeManualReconnect,"Closed room cannot be reconnected from lobby");
  $("online-dialog").close();
  clicks("export-toggle");check(I.restore($("export-text").value).online.room===pairedRoom,"Offline match remains exportable");$("export-dialog").close();
  // Fresh application initialization with the same browser storage, but
  // no surviving DOM, timers, app closure, worker or analysis report.
  function reloadApp(saved,savedSession=[]){
    windowEvents.pagehide?.();
    timers.clear();frames.clear();nodes.clear();storage.clear();sessionData.clear();
    for(const [k,v] of Object.entries(saved))storage.set(k,v);
    for(const [k,v] of savedSession)sessionData.set(k,v);
    storage.set("hanamikoji.animations","off");
    for(const listeners of [docEvents,docCaptureEvents,windowEvents])for(const key of Object.keys(listeners))delete listeners[key];
    wireSidebar();
    $("test-topbar").className="topbar";$("test-statusbar").className="statusbar";
    fitShell.replaceChildren($("test-topbar"),$("test-statusbar"));
    document.body=new FakeElement("body");document.documentElement=$("test-root");document.activeElement=null;document.hidden=false;
    location.hash="";location.href="file:///hanamikoji/index.html";location.protocol="file:";
    fitMedia.matches=false;
    delete require.cache[require.resolve("./app.js")];require("./app.js");
  }
  const beforeReloadCalls=observed.length,beforeReloadWorkers=workers.length,beforeReloadClosed=closed;
  reloadApp(cachedReview);
  check($("game-mode").textContent==="Variation"&&Number(selectedHistory().dataset.variationId)===Number(cachedPosition),"Reload selects the saved variation position");
  check(eq(branch().map(n=>n.title),cachedRows)&&$("replay-analysis").open&&!$("position-pane").hidden,"Reload retains all variation branches and selected tab");
  check(!$("analysis-export").disabled&&$("position-judge").value==="0.6"&&$("position-status").textContent===""&&rank(),"Cached exact and judge analysis restored without recomputation");
  check(markedContinuation().length>=1&&!originalMarker().length&&markedContinuation().every(r=>!r.children[0].textContent.includes("Played")),"Restored variation and cached analysis retain explored highlights, not Played labels");
  check(observed.length===beforeReloadCalls&&workers.length===beforeReloadWorkers&&closed===beforeReloadClosed&&timers.size===0,"Reload never starts a bot, solver or autoplay");
  $("position-judge").value="none";$("position-judge").fire("change");
  check(!$("analysis-export").disabled&&$("analysis-rows").textContent.includes("Unique winning move")&&closed===beforeReloadClosed,"Inactive cached report survives reload");
  for(let i=0;i<300&&$("position-status").textContent==="Analyzing…";i++){if(timers.size)await tick();else await Promise.resolve();}
  check(rank()&&$("position-status").textContent==="","Changing the shared judge automatically refreshes the hypothetical position");
  const reviewedBeforeWatch=savedReview(),reviewedBranch=selectedHistory().dataset.variationId;
  // LRU access times may advance during the final pre-watch save. Compare
  // review and analysis content, not its transient eviction order.
  function stableReview(saved){
    const raw=JSON.parse(saved[reviewKeys[2]]),data=globalThis.HanamikojiReviewCache.unpack(raw);
    if(data){
      data.data.entries=data.data.entries.map(([k,r])=>[k,r]).sort((a,b)=>a[0].localeCompare(b[0]));
      data.position.entries=data.position.entries.map(({used,...e})=>e).sort((a,b)=>(a.treeRound-b.treeRound)||(a.id-b.id)||a.judge.localeCompare(b.judge));
    }
    // Unpacking may change property insertion order. Canonicalize objects
    // before comparing their content.
    const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
    return canonical({...saved,[reviewKeys[2]]:data});
  }
  importRoom("https://example.test/#room="+watchedRoom);
  probes.at(-1).callback({availability:"watch",code:"123"},null);
  const reviewWatcher=watchConnections.at(-1);
  reviewWatcher.callbacks.receive(watchRounds(),0,[0,0],"123");
  reviewWatcher.callbacks.status("Spectating",true,"watching");
  check($("game-mode").textContent==="Spectating"&&eq(stableReview(savedReview()),stableReview(reviewedBeforeWatch)),"Spectating does not replace the completed game's saved review");
  clicks("online-toggle");
  $("online-rooms").querySelector(".online-room-leave").click();
  check($("game-mode").textContent==="Variation"&&Number(selectedHistory().dataset.variationId)===Number(reviewedBranch)&&branch().length===cachedRows.length&&!$("analysis-export").disabled,"Leaving a temporary watch restores variations and cached report");
  $("online-dialog").close();
  clicks("online-toggle");clicks("online-host");
  const reviewHostRoom=current().online.room;
  codeHosts.at(-1).callback("096");
  check(storage.get(reviewKeys[1])&&storage.get(reviewKeys[2])&&JSON.parse(storage.get(reviewKeys[1])).match===reviewedBeforeWatch[S.key],"Waiting host preserves the prior match review");
  reloadApp(Object.fromEntries(storage),[...sessionData]);
  check(current().online.room===reviewHostRoom&&JSON.parse(storage.get(reviewKeys[1])).match===reviewedBeforeWatch[S.key],"Reloading waiting room retains original review keys");
  clicks("online-toggle");codeHosts.at(-1).callback("096");
  lobbies.at(-1).callback({ready:true,rooms:[reviewHostRoom],participants:1,codes:{[reviewHostRoom]:"096"}});
  $("online-rooms").querySelector(".online-room-leave").click();
  check($("game-mode").textContent==="Variation"&&Number(selectedHistory().dataset.variationId)===Number(reviewedBranch)&&branch().length===cachedRows.length&&!$("analysis-export").disabled,"Canceling an unpaired room restores variations and cached analysis");
  $("online-dialog").close();
  reloadApp(savedMultiReview);
  check($("game-mode").textContent==="Variation"&&Number(selectedHistory().dataset.variationId)===Number(nextStartId)&&$("round").textContent==="2","Reload restores the hypothetical next round");
  check(eq(cardIds("hand"),sorted(nextDeal.hands[0]))&&eq(cardIds("spectator-hand"),sorted(nextDeal.hands[1]))&&$("board").children.every((col,i)=>col.children[1].children[0].className==="favor"+(nextDeal.owners[i]===0?" you":nextDeal.owners[i]===1?" bot":"")),"Reload reconstructs exact deal and inherited victory markers");
  check(branch().length===savedNodeCount&&$("position-judge").value==="none","Reload restores entire tree and shared judge choice");
  press("ArrowRight");check(Number(selectedHistory().dataset.variationId)===Number(nextMoveId),"Reload restores preferred continuation");
  $("history").querySelectorAll(".history-delete-move").find(b=>Number(b.dataset.deleteVariationId)===Number(multiRootId)&&Number(b.dataset.deleteVariationTree)===1).fire("click");
  const afterDelete=savedReview();reloadApp(afterDelete);
  check(positionIs(1,0)&&branch().length===0&&storage.get(S.key)===multiSave,"Deleted multi-round subtree stays deleted after reload");
  reloadApp({...cachedReview,[S.key]:multiSave});
  check(branch().length===0&&$("analysis-export").disabled&&!$("replay-analysis").open,"Mismatched saved review cannot attach to another match");
  // Presentation-only guarantee fixture: both independent evaluators
  // identify the same winning candidate. Preserve the stronger guarantee
  // without displaying a second, redundant Win label.
  {
    const pos=M.capture(source,sourceReport,7),win=exact.candidates.find(c=>c.outcome==="Win");
    const node={id:9000,treeRound:1,round:1,step:7,recorded:true,state:pos.state,children:[{recorded:true,key:win.key}]};
    const result={round:1,step:7,seat:pos.state.phase==="choose"?1-pos.state.pending.actor:pos.state.turn,legalChoices:exact.candidates.length,judges:[],minimax:exact,proof:{status:"checked",candidates:[{key:win.key,guaranteedWin:true,guaranteedSurvival:true}]}};
    const D=globalThis.HanamikojiMoveDisplay.create((i,tooltips=true)=>{const n=document.createElement("span");n.className="counter";if(tooltips)n.title=E.suits[i].label;return n;});
    $("position-judge").value="none";
    let fixtureResult=result;
    const panel=globalThis.HanamikojiPositionPanel.create({moveDisplay:D,reportResult:()=>fixtureResult});
    panel.update({node,caption:"Guarantee fixture"});
    const row=candidateRows().find(r=>r.classList.contains("position-recorded")),outcomes=row.children[1].children.filter(n=>n.className.includes("position-outcome")||n.className.includes("position-proof"));
    check(outcomes.length===1&&outcomes[0].textContent==="Win"&&outcomes[0].title.includes("Perfect info minimax: Win")&&outcomes[0].title.includes("every possible opponent Secret"),"A guaranteed minimax win has one compact Win label and preserves both explanations");
    // Tree changes must update highlights even with the same node, judge
    // and cached result. Distinguish all existing branches from the real move.
    const others=exact.candidates.filter(c=>c.key!==win.key).slice(0,2);
    node.children.push(...others.map(c=>({recorded:false,key:c.key})));
    node.preferred=node.children[2];
    panel.update({node,caption:"Guarantee fixture"});
    check(originalMarker().length===1&&originalMarker()[0].querySelector(".candidate-review").getAttribute("aria-label").endsWith(": "+candidateLabel(win))&&originalMarker()[0].children[0].textContent.includes("Played")&&originalMarker()[0].title==="Original move","Actual played move remains marked when an alternative is preferred");
    check(markedContinuation().length===2&&markedContinuation().every(r=>r.title==="Reviewed variation"&&!r.children[0].textContent.includes("Played")&&others.some(c=>r.querySelector(".candidate-review").getAttribute("aria-label").endsWith(": "+candidateLabel(c)))),"Every explored alternative has its own highlight and no Played label");
    node.children.splice(1,1);
    panel.update({node,caption:"Guarantee fixture"});
    check(originalMarker().length===1&&markedContinuation().length===1,"Deleting a branch removes only its explored highlight");
    node.children.splice(1);
    panel.update({node,caption:"Guarantee fixture"});
    check(originalMarker().length===1&&!markedContinuation().length&&candidateRows().every(r=>r.title===expectedCandidateTitle(r)),"Deleted variations return to the unexplored tooltip and highlight state");
    fixtureResult={...result,minimax:{status:"unresolved"}};
    panel.update({node:{...node,id:9001},caption:"Proof-only fixture"});
    const proofWin=candidateRows().find(r=>r.classList.contains("position-recorded")).querySelector(".position-proof");
    check(proofWin?.textContent==="Win"&&proofWin.title.includes("every possible opponent Secret"),"A proof-only win has the same compact label and retains its guarantee tooltip");
    panel.reset();
    // Unavailable exact analysis is visit-local, while an unresolved
    // computational result remains a valid result and can be cached.
    let attempts=0;
    const retryPanel=globalThis.HanamikojiPositionPanel.create({moveDisplay:D,findNode:()=>node,yieldControl:async()=>{},minimaxFactory:()=>({solve:async()=>++attempts===1?{status:"unavailable",reason:"Temporary fixture"}:{status:"unresolved",reason:"Budget fixture"},close(){}})});
    retryPanel.update({node,caption:"Temporary failure fixture"});
    for(let i=0;i<60&&$("position-status").textContent==="Analyzing…";i++)await Promise.resolve();
    check(attempts===1&&$("position-results").textContent.includes("Unavailable")&&retryPanel.snapshotState().entries.length===0,"Unavailable position remains visible without persisting the failure");
    retryPanel.refresh();
    check(attempts===1&&$("position-results").textContent.includes("Unavailable"),"Refresh does not create an automatic retry loop");
    retryPanel.update(null);
    retryPanel.update({node,caption:"Temporary failure fixture"});
    for(let i=0;i<60&&$("position-status").textContent==="Analyzing…";i++)await Promise.resolve();
    check(attempts===2&&$("position-results").textContent.includes("Unresolved")&&retryPanel.snapshotState().entries.length===1,"Revisiting retries temporary failure and caches legitimate unresolved output");
    retryPanel.reset();
    let reportAttempts=0;
    const retryReport=globalThis.HanamikojiAnalysisPanel.create({moveDisplay:D,yieldControl:async()=>{},minimaxFactory:()=>{const attempt=++reportAttempts;return {solve:async(p,k)=>p.state.events.length===7?(attempt===1?{status:"unavailable",reason:"Temporary fixture"}:M.decode(p,{status:"checked",rows:variationRows,nodes:0},k)):{status:"unresolved",reason:"Budget fixture"},close(){}};}});
    retryReport.update(source,{round:1,step:7},true);
    await retryReport.run();
    check(reportAttempts===1&&!$("analysis-export").disabled&&retryReport.snapshotState().entries.length===0&&!retryReport.positionResult(1,7,"none"),"Incomplete report stays visible but failed result is not persisted or reused by Candidates");
    await retryReport.run();
    check(reportAttempts===2&&retryReport.snapshotState().entries.length===1&&retryReport.positionResult(1,7,"none")?.minimax.status==="checked","Reopening incomplete report retries and caches the recovered result");
    await retryReport.run();
    check(reportAttempts===2,"Completed report uses its cache");
    retryReport.reset();
  }
  console.log("Passed player configuration, privacy, playback, animation, victory celebration, local neural, migration, minimax variation/export, online lobby/rematch/series/watch, turn links, stable rendering and review reload tests.");
})();
