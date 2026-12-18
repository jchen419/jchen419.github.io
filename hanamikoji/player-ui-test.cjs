"use strict";
// Real application handlers, deterministic bot doubles, timers and minimal DOM.
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");require("./forced-action.js");require("./selection.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO;
const check=(ok,m)=>{if(!ok)throw Error(m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const observed=[];
for(const version of ["01","02","03","04","05"])globalThis["HanamikojiBotV"+version]={
  name:"Bot "+version,
  move(v){observed.push(v);return E.legalMoves(v)[0];},
  choose(v){observed.push(v);return 0;}
};
const nodes=new Map(),storage=new Map(),timers=new Map(),workers=[];
let timerId=0,frameId=0,handoffCount=0;const docEvents={},docCaptureEvents={},markerOrder=[],frames=new Map();
const runFrame=now=>{const pending=[...frames.values()];frames.clear();for(const f of pending)f(now);};
globalThis.setTimeout=(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id;};
globalThis.clearTimeout=id=>timers.delete(id);
function runTimer(){const next=timers.entries().next().value;check(next,"Expected a scheduled task");const [id,{fn}]=next;timers.delete(id);return fn();}
async function tick(){await runTimer();}
class FakeElement{
  constructor(tag="div"){
    this.tag=tag;this.open=false;this.hidden=false;this.value="";this.textContent="";this.className="";this.dataset={};this.childNodes=[];this.style={setProperty(){}};this.scrollTop=0;this.scrollLeft=0;this.scrollHeight=0;this.clientHeight=0;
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
  focus(){document.activeElement=this;}
  contains(){return false;}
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
    if(this.className.split(" ").includes("favor")){
      const i=$("board").children.findIndex(c=>c.children[1].children[0]===this);
      check(i>=0&&opts.duration===500,"Victory marker animates for half a second");markerOrder.push(i);
    }
    return {cancel(){}};
  }
  remove(){document.body.childNodes=document.body.childNodes.filter(n=>n!==this);}
}
class FakeContext{
  setTransform(...m){check(m.every(Number.isFinite),"Finite canvas scale");}
  clearRect(){this.strokes=[];}
  beginPath(){this.segments=0;this.firstOrigin=null;}
  moveTo(x,y){check(Number.isFinite(x)&&Number.isFinite(y),"Finite spark origin");if(!this.firstOrigin)this.firstOrigin=[x,y];}
  lineTo(x,y){check(Number.isFinite(x)&&Number.isFinite(y),"Finite spark endpoint");this.segments++;}
  stroke(){this.strokes.push({segments:this.segments,alpha:this.globalAlpha,color:this.strokeStyle,width:this.lineWidth,firstOrigin:this.firstOrigin});}
}
globalThis.Element=FakeElement;
function $(id){if(!nodes.has(id))nodes.set(id,new FakeElement());return nodes.get(id);}
globalThis.document={body:new FakeElement("body"),getElementById:$,createElement:tag=>new FakeElement(tag),createTextNode:text=>({textContent:text}),activeElement:null,
  addEventListener(k,f,options){(options===true||options?.capture?docCaptureEvents:docEvents)[k]??=[];(options===true||options?.capture?docCaptureEvents:docEvents)[k].push(f);},querySelectorAll(){return [];},querySelector(sel){return sel==="dialog[open]"?[...nodes.values()].find(x=>x.tag==="dialog"&&x.open)??null:null;}};
globalThis.window={innerWidth:1920,innerHeight:1080,devicePixelRatio:3,requestAnimationFrame:f=>{const id=++frameId;frames.set(id,f);return id;},cancelAnimationFrame:id=>frames.delete(id),addEventListener(){},matchMedia:()=>({matches:false}),history:{replaceState(){location.hash="";}}};
globalThis.location={hash:"",href:"file:///hanamikoji/index.html",protocol:"file:"};
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
globalThis.Worker=class{
  constructor(){workers.push(this);this.terminated=false;}
  postMessage(msg){this.msg=msg;}
  terminate(){this.terminated=true;}
  reply(){const {id,view}=this.msg;this.onmessage({data:{id,move:view.phase==="act"?E.legalMoves(view)[0]:0}});}
};
const old=JSON.parse(S.encode("0.1",E.newGame(S.rng(18),0),[],null,[],6));old.schema=1;old.level="0.1";delete old.players;storage.set(S.legacyKey,JSON.stringify(old));
require("./game-analysis.js");require("./move-display.js");require("./analysis-panel.js");
require("./app.js");
const current=()=>I.restore(storage.get(S.key));
const clicks=id=>$(id).fire("click"),cardIds=id=>$(id).children.filter(n=>n.dataset?.cardId!==undefined).map(n=>Number(n.dataset.cardId)).sort((a,b)=>a-b);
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
const offerIds=()=>descendants($("choice-panel")).filter(n=>n.dataset?.cardId!==undefined).map(n=>Number(n.dataset.cardId)).sort((a,b)=>a-b);
const tableCounts=()=>[2,0].map(row=>$("board").children.map(col=>col.children[row].children.length));
const remaining=async()=>{let n=0;while(timers.size&&n++<15)await tick();check(timers.size===0,"Animation settles");};
function start(a,b,swap=false){clicks("new-game");$("player-1").value=a;$("player-2").value=b;$("player-1").fire("change");if(swap)clicks("swap-players");clicks("start-game");}
function paste(code){clicks("import-toggle");$("import-text").value=code;clicks("import-submit");check(!$("import-dialog").open,"Import closes");}
function play(action){const ids=current().state.hands[current().state.turn].slice(0,action);for(const id of ids){const n=$("hand").children.find(n=>Number(n.dataset?.cardId)===id);check(n&&!n.disabled,"Local card selectable");n.fire("click");}const button=$("actions").children[action-1];check(!button.disabled,"Selected action enabled");button.fire("click");}
function oneStep(){clicks("playback-step");check(timers.size===1,"Exactly one pending decision");return tick();}
module.exports=(async()=>{
  check(!storage.has(S.legacyKey)&&eq(current().players,["local","0.1"]),"One-time autosave migration");
  check($("status").title==="","Successful autosave has no redundant status tooltip");
  check(current().state.starter===0,"Migrated starter preserved");
  check(I.scoreText({scores:[{points:11,favors:4},{points:5,favors:1}]},0)==="11 pts, 4 suits"&&I.scoreText({scores:[{points:11,favors:4},{points:5,favors:1}]},1)==="5 pts, 1 suit","Points-first score format and singular suit");
  press("A");check($("animation-toggle").getAttribute("aria-pressed")==="false","A toggles animations");
  press("a",{target:{closest:()=>true}});check($("animation-toggle").getAttribute("aria-pressed")==="false","Shortcut leaves text editing alone");
  let musicClicks=0;$("music-toggle").addEventListener("click",()=>musicClicks++);press("m");check(musicClicks===1,"M toggles music");
  start("local","0.1",true);
  check(eq(current().players,["local","0.1"])&&current().state.starter===1,"Swap makes bot Player 1 while human remains below");
  await tick();check(observed.at(-1).player===1&&current().state.turn===0,"Upper bot acts first");
  start("local","local");
  check(eq(current().players,["local","local"])&&$("handover-dialog").open&&cardIds("hand").length===0,"First local hand hidden");
  check($("handover-title").textContent==="Player 1 — play an action"&&$("handover-instructions").textContent==="Player 2: pass the device to Player 1."&&$("handover-continue").textContent.includes("Player 1"),"Handoff identifies recipient, task and privacy instructions");
  check($("handover-position").textContent==="Round 1 · Move 1"&&$("handover-detail").hidden,"Initial handoff shows next move without redundant turn text");
  clicks("handover-continue");let r=current();
  check($("bottom-name").textContent==="Player 1"&&eq(cardIds("hand"),sorted(r.state.hands[0])),"First player sees only own hand");
  play(1);r=current();
  check($("handover-dialog").open&&cardIds("hand").length===0&&cardIds("secret").length===0&&$("history").children.length===0,"Handover scrubs old private DOM");
  clicks("handover-continue");r=current();
  check($("bottom-name").textContent==="Player 2"&&eq(cardIds("hand"),sorted(r.state.hands[1]))&&cardIds("bot-secret").length===0,"Second player sees only own hand");
  clicks("history-toggle");clicks("history-replay");
  check(eq(cardIds("replay-human-hand"),sorted(r.state.hands[1]))&&cardIds("replay-bot-hand").length===0&&cardIds("replay-bot-secret").length===0,"Active replay respects second player's perspective");
  check($("analysis-run").disabled&&$("analysis-selected").textContent.includes("after scoring"),"Analysis unavailable for an unscored first round");
  $("replay-panel").scrollTop=27;clicks("history-close");play(3);
  check($("handover-dialog").open&&current().state.phase==="choose","Offer requires handover to chooser");
  check($("replay-panel").hidden&&$("replay-panel").scrollTop===0&&$("analysis-selected").children.length===0,"Private handoff resets retained review state");
  check($("handover-title").textContent==="Player 1 — choose a card"&&$("handover-detail").textContent.includes("Player 2 played Gift"),"Gift handoff identifies the offer and choice");
  clicks("handover-continue");const offer=$("choice-panel").children[2].children[0];check(!offer.disabled,"Local opponent may choose");offer.fire("click");
  check(!$("handover-dialog").open&&current().state.turn===0,"Same player choosing then acting needs no second handover");
  const seat1=E.newGame(S.rng(22),1),code=I.exportGame(["local","local"],seat1,[],[seat1.hands[1][0]],12);
  paste(code);check($("handover-dialog").open&&cardIds("hand").length===0&&eq(current().selected,[seat1.hands[1][0]]),"Local import hides private hand and preserves active selection");
  clicks("handover-continue");check(eq(cardIds("hand"),sorted(seat1.hands[1])),"Imported active hand belongs to correct seat");
  // Test each combination of final actions, both starting seats, and
  // count actual modal openings against the minimum for manual decisions.
  const forcedAction=s=>s.phase==="act"&&s.used[s.turn].length===3?[1,2,3,4].find(k=>!s.used[s.turn].includes(k)):null;
  let automaticOtherSeat=0,automaticGiftChoice=0,sameSeatNextRound=0,otherSeatNextRound=0,forcedImport=null;
  const auditedHidden=new Set(),auditedOffers=new Set();
  const suitNames=ids=>ids.slice().sort((a,b)=>a-b).map(id=>{const i=E.suitOf(id);return E.suits[i].value+" · "+I.itemNames[i];});
  const plainNames=ids=>ids.slice().sort((a,b)=>a-b).map(id=>{const i=E.suitOf(id);return E.suits[i].label+" ("+I.itemNames[i]+")";}).join(", ");
  function auditHistory(s,p){
    const label=seat=>"Player "+(seat===(s.starter^((s.round-1)%2))?1:2);
    const block=$("history").children.at(-1),rows=block.children[2].children;
    check(block.children.length===3&&block.children[1].textContent===label(s.starter)+" started","Unscored rounds show starter only and no result footer");
    check(s.events.length===0||rows.length===s.events.length,"History event count matches engine");
    clicks("history-toggle");check($("history-dialog").open,"Current player may open history");
    const snapshots=current().replay;
    function assertFrame(step){
      const expected=snapshots.get(s.round,step,p).human;
      check(eq(cardIds("replay-human-hand"),sorted(expected.hand))&&eq(cardIds("replay-secret"),sorted(expected.secret))&&eq(cardIds("replay-discards"),sorted(expected.discard)),"Replay shows only current viewer's exact historical private cards");
      for(const [id,count] of [["replay-bot-hand",expected.handSizes[1-p]],["replay-bot-secret",expected.secretSizes[1-p]],["replay-bot-discards",expected.discardSizes[1-p]],["replay-unused",1]]){
        check(cardIds(id).length===0&&$(id).children.filter(n=>n.className==="card back").length===count,"Active replay hides opposing hand, hidden piles and unused card");
      }
    }
    $("history").children.at(-1).children[0].children[1].fire("click");assertFrame(0);
    s.events.forEach((e,i)=>{
      const b=rows[i].children.find(n=>n.className==="history-event");
      check(!!b,"History row contains replay button");
      if(e.kind==="hidden"){
        const ids=e.player===p?(e.action===1?s.secret[p]:s.discard[p]):[];
        const text=label(e.player)+" played "+E.actions[e.action].name+(ids.length?": "+plainNames(ids):"")+".";
        check(eq(b.querySelectorAll(".counter").map(n=>n.title),suitNames(ids)),"History hidden-action counters respect viewer");
        check(b.getAttribute("aria-label")==="Replay round "+s.round+", move "+(i+1)+": "+text,"History accessibility label respects viewer");
        auditedHidden.add(p+":"+e.player+":"+e.action);
      }
      b.fire("click");assertFrame(i+1);
      if(e.kind==="offer"){
        const groups=e.action===3?[e.groups.flat()]:e.groups.map(g=>g.slice().sort((a,b)=>a-b)).sort((a,b)=>E.suitOf(a[0])-E.suitOf(b[0])||E.suitOf(a[1])-E.suitOf(b[1]));
        for(const box of [b,$("replay-event")]){
          const rendered=box.querySelectorAll(".history-offer-move")[0];
          check(rendered&&rendered.classList.contains("move-display"),"History and Replay use the shared offer renderer");
          const suitGroups=rendered.querySelectorAll(".history-cards");
          check(eq(suitGroups.map(g=>g.children.map(c=>c.title)),groups.map(suitNames)),"Offer circles use canonical suit order without breaking pairs");
          check(suitGroups.every(g=>g.classList.contains("move-group")),"Both Gift and Competition use move boxes");
          check(suitGroups.every(g=>g.classList.contains("move-pair")===(e.action===4)),"Only Competition marks two separate pairs");
          check(rendered.querySelectorAll(".move-pair-divider").length===(e.action===4?1:0),"Only Competition has a pair divider");
        }
        const text=label(e.player)+" played "+E.actions[e.action].name+" "+(e.action===3?plainNames(groups[0]):groups.map(g=>"["+plainNames(g)+"]").join(" / "))+".";
        check(b.getAttribute("aria-label")==="Replay round "+s.round+", move "+(i+1)+": "+text,"Accessible offer text preserves action and pair groups");
        auditedOffers.add(e.action);
      }
      if(e.kind==="choice"){
        for(const box of [b,$("replay-event")]){
          const groups=box.querySelectorAll(".history-cards");
          check(eq(groups.map(g=>g.children.map(c=>c.title)),[suitNames(e.taken),suitNames(e.given)])&&groups.every(g=>g.classList.contains("move-group")),"Response's taken and given cards have separate boxes");
        }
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
    $("history-dialog").close();
  }
  for(const starter of [0,1])for(const last0 of [1,2,3,4])for(const last1 of [1,2,3,4]){
    const initial=E.newGame(S.rng(400+starter*100+last0*10+last1),starter);
    const orders=[last0,last1].map(last=>[...[1,2,3,4].filter(k=>k!==last),last]);
    const baseline=handoffCount;
    paste(I.exportGame(["local","local"],initial,[],[],1));
    let lastViewer=null,expectedHandoffs=0,guard=0;
    while(["act","choose"].includes(current().state.phase)&&guard++<20){
      const s=current().state,p=s.phase==="act"?s.turn:1-s.pending.actor,k=forcedAction(s);
      const forced=k!==null&&k<4;
      if(forced){
        check(!$("handover-dialog").open&&timers.size===1,"No handoff before any forced final action");
        check(lastViewer!==null&&$("bottom-name").textContent==="Player "+(lastViewer===starter?1:2),"Forced action keeps last confirmed perspective");
        if(p!==lastViewer){
          automaticOtherSeat++;
          check(cardIds("bot-secret").length===0&&cardIds("bot-discards").length===0,"Opposing forced action keeps private piles hidden");
          if(!forcedImport)forcedImport=JSON.parse(JSON.stringify(s));
        }
        const expected=JSON.parse(JSON.stringify(s));E.play(expected,p,k,expected.hands[p]);
        await tick();check(eq(current().state,expected),"Automatic action uses exactly the forced cards");
        if(k===3){automaticGiftChoice++;check(current().state.phase==="choose","Forced Gift still creates a choice");}
        continue;
      }
      const needed=lastViewer!==p;
      check($("handover-dialog").open===needed,"Handoff iff the next manual decision belongs to a different or unconfirmed viewer");
      if(needed){
        check($("handover-position").textContent==="Round "+s.round+" · Move "+(s.events.length+1),"Handoff number matches next History event");
        check($("history").children.length===0&&cardIds("replay-human-hand").length===0&&cardIds("replay-secret").length===0&&cardIds("replay-discards").length===0,"Handoff scrubs prior viewer's private history and replay");
        expectedHandoffs++;clicks("handover-continue");lastViewer=p;
      }
      check(eq(cardIds("hand"),sorted(s.hands[p])),"Manual decision sees only the acting seat's hand");
      if(last0===4&&last1===4)auditHistory(s,p);
      if(s.phase==="act")play(orders[p][s.used[p].length]);
      else $("choice-panel").children[2].children[0].fire("click");
    }
    check(guard<20&&["roundEnd","gameOver"].includes(current().state.phase)&&!$("handover-dialog").open,"Round completes without extra handoff");
    check(handoffCount-baseline===expectedHandoffs,"Actual handoff count equals the minimum for manual decisions");
    const end=current().state,block=$("history").children.at(-1),footer=block.children.at(-1);
    check(block.children.length===4&&block.children[2].children.length===13&&footer.className.includes("history-round-result"),"Round score follows all 13 history events");
    const result=E.view(end,lastViewer),other=1-lastViewer;
    check(block.children[1].textContent==="Player "+(end.starter===starter?1:2)+" started"&&
      footer.textContent==="Player "+(lastViewer===starter?1:2)+": "+I.scoreText(result,lastViewer)+" · Player "+(other===starter?1:2)+": "+I.scoreText(result,other),"Round footer uses the current viewer's player names and correct scores");
    if(last0===4&&last1===4){
      const scoreButton=block.children[2].children.at(-1).children.find(n=>n.className==="history-event");
      const revealed=[result.revealedSecrets[lastViewer],result.revealedSecrets[other],result.revealedDiscards[lastViewer],result.revealedDiscards[other],[result.revealedUnused]];
      clicks("history-toggle");scoreButton.fire("click");
      for(const box of [scoreButton,$("replay-event")]){
        const groups=box.querySelectorAll(".history-cards");
        check(eq(groups.map(g=>g.children.map(c=>c.title)),revealed.map(suitNames))&&groups.every(g=>g.classList.contains("move-group")),"Move 13 boxes all five revealed card groups in History and Replay");
      }
      $("history-dialog").close();
    }
    if(end.phase==="roundEnd"){
      const nextStarter=1-end.starter,same=lastViewer===nextStarter;
      if(same){sameSeatNextRound++;check($("result-panel").children.at(-1).textContent.includes("Player "+(lastViewer===starter?1:2)),"Same player gets a named next-round button");}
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
  clicks("history-toggle");check(!$("history-dialog").open,"Unconfirmed viewer cannot open private history");
  await tick();
  if($("handover-dialog").open)clicks("handover-continue");
  while(timers.size)await tick();
  if($("handover-dialog").open)clicks("handover-continue");
  start("0.1","0.2");r=current();
  check(eq(r.players,["0.1","0.2"])&&r.state.starter===0&&timers.size===0,"Spectator starts paused");
  check(eq(cardIds("hand"),sorted(r.state.hands[0]))&&eq(cardIds("spectator-hand"),sorted(r.state.hands[1]))&&eq(cardIds("unused"),[r.state.removed]),"Both spectator hands and unused card visible");
  check(!$("spectator-hand").hidden&&$("board-panel").classList.contains("spectating"),"Active spectator hand row is expanded");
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
  window.HanamikojiFireworks.stop();
  check(frames.size===0&&!document.body.children.some(n=>n.className==="victory-fireworks")&&JSON.stringify(current().state)===previewBefore&&timers.size===0,"Stopping preview leaves match and scheduler unchanged");
  for(const bad of [0,-1,Infinity,NaN,13,"3"]){let rejected=false;try{window.HanamikojiFireworks.preview(bad);}catch(e){rejected=e instanceof RangeError;}check(rejected,"Invalid preview width rejected");}
  if(restoreAnimationSetting)press("a");
  clicks("history-toggle");clicks("history-replay");check(eq(cardIds("replay-unused"),[r.state.removed])&&eq(cardIds("replay-bot-hand"),sorted(r.state.hands[1])),"Active spectator replay reveals both hands and unused card");$("history-dialog").close();
  check(document.title==="Hanamikoji · v0.1 vs. v0.2"&&!$("spectator-controls").hidden,"Spectator title and controls");
  await oneStep();check(current().state.events.length===1&&timers.size===0,"Single step commits one action");
  check(cardIds("secret").length===1&&cardIds("bot-secret").length===0,"Spectator sees first secret");
  await oneStep();check(current().state.events.length===2&&timers.size===0&&cardIds("bot-secret").length===1,"Single step includes upper bot");
  check(observed.every(v=>v.revealedDeal===null&&v.revealedSecrets===null&&v.revealedDiscards===null&&v.hand.length===v.handSizes[v.player]),"Bots get legal observations, not spectator views");
  press(" ");check(timers.size===1,"Space schedules playback");press(" ");check(timers.size===0,"Space pauses playback");press(" ");check(timers.size===1,"Space resumes playback");clicks("history-toggle");check(timers.size===0&&$("history-dialog").open,"History pauses playback");$("history-dialog").close();check(timers.size===0,"Closing history does not resume");
  press("a");
  const beforeTrade=current().state;press("n");check(timers.size===1,"N schedules one step");await tick();
  const afterTrade=current().state,newCard=afterTrade.draws[1].at(-1);
  check(document.body.children.length>0&&$("playback-step").disabled,"Animated step holds playback through flight");
  check(cardIds("discards").length===0&&eq(cardIds("spectator-hand"),sorted(beforeTrade.hands[1]))&&Number($("deck").textContent)===beforeTrade.deck.length,"Trade-off and draw remain hidden during outgoing flight");
  await tick();check(eq(cardIds("discards"),sorted(afterTrade.discard[0]))&&!cardIds("spectator-hand").includes(newCard)&&Number($("deck").textContent)===beforeTrade.deck.length,"Discard lands before next draw is revealed");
  check($("spectator-hand").querySelectorAll(".arrival-slot").length===1&&document.body.children.length===0,"Empty draw slot appears before flight");
  checkArrival("spectator-hand",afterTrade.hands[1],newCard);
  await tick();check($("spectator-hand").querySelectorAll(".arrival-slot").length===1&&document.body.children.length===1&&!cardIds("spectator-hand").includes(newCard),"Dashed draw destination persists during flight");
  await tick();check(eq(cardIds("spectator-hand"),sorted(afterTrade.hands[1]))&&Number($("deck").textContent)===afterTrade.deck.length&&$("spectator-hand").querySelectorAll(".arrival-slot").length===0,"Draw only appears on landing");
  await remaining();check(document.body.children.length===0&&!$("playback-step").disabled,"Animation completes without another decision");
  await oneStep();const lowerDraw=current().state;
  await tick();checkArrival("hand",lowerDraw.hands[0],lowerDraw.draws[0].at(-1));
  await remaining(); // Other player's Trade-off.
  const beforeOffer=current().state;await oneStep();
  const pendingOffer=current().state;check(pendingOffer.phase==="choose"&&offerIds().length===0&&$("choice-panel").querySelectorAll(".arrival-slot").length===pendingOffer.pending.groups.flat().length,"Offer has one empty destination per card");
  check(eq(tableCounts(),beforeOffer.table.map(E.counts)),"No table changes while offer flies");
  await tick();check(eq(offerIds(),sorted(pendingOffer.pending.groups.flat()))&&$("choice-panel").querySelectorAll(".arrival-slot").length===0,"Filled offer has no arrival outlines");await remaining();
  await oneStep();const chosen=current().state;
  check(offerIds().length===0&&eq(tableCounts(),pendingOffer.table.map(E.counts)),"Choice flies from empty offer slots before table counters change");
  check($("choice-panel").querySelectorAll(".arrival-slot").length===0&&$("choice-panel").querySelectorAll(".departure-slot").length===pendingOffer.pending.groups.flat().length,"Allocation retains invisible departure slots without arrival outlines");
  await tick();check(eq(tableCounts(),chosen.table.map(E.counts)),"Choice allocation appears at landing");
  await remaining();
  clicks("playback-toggle");let guard=0,scoring=false,previousOwners=null,checkedAwards=0;
  const displayedOwners=()=>$("board").children.map(c=>{const cls=c.children[1].children[0].className;return cls.includes(" you")?0:cls.includes(" bot")?1:null;});
  while(timers.size&&guard++<100){
    const prior=current().state;await tick();const after=current().state;
    if(!scoring&&["roundEnd","gameOver"].includes(after.phase)){
      scoring=true;previousOwners=prior.owners.slice();check($("result-panel").hidden,"Round result not shown at start of scoring flight");
      check(eq(tableCounts(),prior.table.map(E.counts))||eq(tableCounts(),after.table.map(E.counts)),"Secret counters withheld before reveal");
    }
    if(markerOrder.length>checkedAwards){
      check(markerOrder.length===checkedAwards+1&&markerOrder.at(-1)===checkedAwards,"One marker at a time, left to right");
      const partial=previousOwners.map((o,i)=>i<checkedAwards?after.owners[i]:o);
      check(eq(displayedOwners(),partial),"Later markers keep previous owners until their turn");
      for(const p of [0,1])check($(p===0?"human-score":"bot-score").getAttribute("aria-label")===I.scoreText({scores:E.score(partial)},p),"Scores follow each completed award");
      check($("result-panel").hidden,"Result waits for final award");
      check(!$("spectator-hand").hidden&&$("board-panel").classList.contains("spectating"),"Upper hand row remains stable during scoring");checkedAwards++;
    }
  }
  check(checkedAwards===7&&eq(displayedOwners(),current().state.owners),"All seven suits settle in board order");
  check(scoring&&["roundEnd","gameOver"].includes(current().state.phase)&&timers.size===0&&!$("result-panel").hidden,"Continuous playback settles then stops at scoring");
  check($("spectator-hand").hidden&&!$("board-panel").classList.contains("spectating")&&$("spectator-hand").children.length===0,"Completed scoring collapses upper hand row");
  press("a");
  const fixture=require("./recorded-games.json").find(f=>f.rounds.length>1),finished=I.restore(fixture.fragment);
  const firstRecord=JSON.parse(S.encode(finished.players,finished.state,finished.archive,null,[],0)).rounds[0];
  const first=S.restore(JSON.stringify({schema:2,players:["0.1","0.2"],decisionSeed:0,selectedAction:null,selected:[],rounds:[firstRecord]}));
  paste(I.exportGame(first.players,first.state,[],[],0));check(current().state.phase==="roundEnd","Spectator round-end import");
  check($("spectator-hand").hidden&&!$("board-panel").classList.contains("spectating"),"Imported round result has no empty upper hand row");
  const roundCode=I.exportGame(first.players,first.state,[],[],0);
  check(!$("playback-toggle").disabled&&!$("playback-step").disabled,"Both playback controls available at round end");
  press("n");let next=current();
  check(next.state.round===2&&next.state.starter===1-first.state.starter&&next.state.events.length===0&&next.archive.length===1&&timers.size===0,"Step deals next round and remains paused");
  check(!$("spectator-hand").hidden&&$("board-panel").classList.contains("spectating")&&eq(cardIds("spectator-hand"),sorted(next.state.hands[1])),"Next deal restores upper hand row");
  paste(roundCode);press(" ");next=current();
  check(next.state.round===2&&next.state.events.length===0&&next.archive.length===1&&timers.size===1,"Play deals next round and schedules first decision");
  await tick();check(current().state.events.length===1&&timers.size===1,"Play continues automatically in next round");
  press(" ");check(timers.size===0,"Pause stops next-round playback");
  paste(roundCode);$("result-panel").children.at(-1).fire("click");check(current().state.round===2&&current().state.starter===1-first.state.starter&&timers.size===0,"Next round button still advances and pauses");
  start("0.5","0.5");clicks("playback-step");const pending=runTimer();check(workers.length&&workers.at(-1).msg.view.player===0,"Worker receives acting seat's view");
  const w=workers.at(-1);clicks("playback-toggle");clicks("playback-toggle");await pending;
  check(w.terminated&&current().state.events.length===0&&timers.size===0,"Pause cancels pending search without committing a move");
  start("local","0.1",true);clicks("animation-toggle");await tick();
  check(document.body.children.some(n=>n.className==="card back"&&n.dataset.cardId===undefined),"Hidden opponent move animates face down");
  clicks("animation-toggle");check(document.body.children.length===0,"Animation toggle cancels existing flights");
  // Exercise left, middle and right insertion positions in both visible hands
  // with reproducible legal deals, rather than relying on a random shuffle.
  clicks("animation-toggle");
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
      check(f.width*f.height<=1802000,"Canvas backing-store resolution is capped");
      const strokes=f.context.strokes;
      check(strokes.length===6&&strokes.every(s=>s.segments===140)&&new Set(strokes.map(s=>s.color)).size===3,"Three 140-spark bursts rendered in six batched strokes");
      runFrame(1250);const bright=f.context.strokes[1].alpha;
      runFrame(1500);check(f.context.strokes[1].alpha<bright&&f.context.strokes[1].alpha>0,"Elapsed-time fade decreases smoothly");
      check(frames.size===1,"Only one animation frame pending");
    }
  }
  paste(I.exportGame(["0.1","0.2"],wins[1],[],[],17));
  await oneStep();check(!fireworks(),"No celebration during scoring");
  await settleToFireworks(true);
  check($("playback-toggle").disabled&&$("playback-step").disabled,"Completed match stops spectator controls");
  check($("spectator-hand").hidden&&!$("board-panel").classList.contains("spectating"),"Final spectator result uses compact board");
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
  clicks("history-toggle");$("history-dialog").close();check(!fireworks(),"Repainting a final result does not celebrate again");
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
  window.matchMedia=()=>({matches:false});
  const importedWin=JSON.parse(JSON.stringify(wins[0]));E.choose(importedWin,0,0);
  paste(I.exportGame(["local","0.1"],importedWin,[],[],17));check(!fireworks()&&timers.size===0,"Completed imports never celebrate");
  $("history-dialog").close();
  // Exercise the real replay stepping handlers with representative geometry.
  // In a browser the pending offer adds its intrinsic height to everything
  // below it; the simulated rectangles model that same vertical displacement.
  const review=I.restore("2.9rdOXawUKttBMfJ3e1wQsAoBAgiGhgmEaOUymr5VMzgARxRR4AQgwgCpQg");
  paste(I.exportGame(review.players,review.state,review.archive,[],review.decisionSeed));
  const startOffer=review.replay.locations().find(l=>review.replay.get(l.round,l.step,0).human.phase==="choose");
  const roundStart=review.replay.locations().find(l=>l.round===startOffer.round&&l.step===startOffer.step-1);
  check(roundStart,"Fixture has an offer transition");
  const panel=$("replay-panel"),analysis=$("replay-analysis"),result=$("analysis-selected"),nav=$("replay-nav");
  const box=(top,bottom)=>({top,bottom,left:0,right:600,width:600,height:bottom-top});
  panel.clientHeight=460;panel.scrollHeight=1100;panel.getBoundingClientRect=()=>box(50,510);
  nav.getBoundingClientRect=()=>box(50,84);
  result.getBoundingClientRect=()=>{const top=50+520+($("replay-offer").hidden?0:90)-panel.scrollTop;return box(top,top+70);};
  // Navigate through the actual history buttons, preserving the selected
  // round/step semantics and then simulate a user scrolling into analysis.
  const historyBlock=$("history").children[startOffer.round-1];
  if(roundStart.step)historyBlock.children[2].children[roundStart.step-1].children.find(n=>n.className==="history-event").fire("click");
  else historyBlock.children[0].children[1].fire("click");
  analysis.open=true;panel.scrollTop=400;
  const beforeAnchor=result.getBoundingClientRect().top;
  check($("replay-offer").hidden,"Before offer");
  clicks("replay-next");
  check(!$("replay-offer").hidden&&panel.scrollTop===490&&result.getBoundingClientRect().top===beforeAnchor,"Next preserves analysis position when an offer appears");
  clicks("replay-next");
  check($("replay-offer").hidden&&panel.scrollTop===400&&result.getBoundingClientRect().top===beforeAnchor,"Next preserves analysis position when an offer disappears");
  clicks("replay-prev");
  check(!$("replay-offer").hidden&&panel.scrollTop===490,"Previous also preserves analysis position");
  // At the top of the board or with Analysis closed, do not scroll to it.
  panel.scrollTop=0;clicks("replay-prev");clicks("replay-next");
  check(panel.scrollTop===0,"Board-first navigation stays at top");
  panel.scrollTop=400;analysis.open=false;clicks("replay-next");
  check(panel.scrollTop===400,"Collapsed analysis doesn't anchor");
  for(const node of [panel,nav,result])delete node.getBoundingClientRect;
  panel.clientHeight=0;panel.scrollHeight=0;panel.scrollTop=0;
  // Completed-game review: exercise actual Analyze handler, then close
  // through the close button and Escape, simulating a browser that drops
  // every scroll offset when the native dialog becomes display:none.
  const historyDialog=$("history-dialog"),historyList=$("history"),table=$("analysis-table-wrap"),layout=$("history-layout");
  const finalPosition=review.replay.locations().find(l=>l.step===12);
  // Reproduce the first-open sequence, not just a direct click on a move.
  clicks("history-replay"); // Explicitly return to the History-only pane.
  const firstStart=historyList.children[0].children[0].children[1];
  const originalContains=historyList.contains;
  historyList.contains=n=>n===firstStart;
  firstStart.closest=sel=>sel==="button[data-step]"?firstStart:null;
  firstStart.focus();
  historyDialog.fire("keydown",{key:"ArrowRight",target:firstStart});
  check(!panel.hidden&&$("replay-position").textContent.startsWith("Round 1 · Start"),"Right opens Replay from first History entry");
  historyList.contains=originalContains;delete firstStart.closest;
  analysis.open=true;$("analysis-judge1").value="0.5";$("analysis-judge1").fire("change");
  const settings=$("analysis-settings"),run=$("analysis-run"),settingsContains=settings.contains;
  settings.contains=n=>n===run||n===$("analysis-settings-title");
  run.focus();clicks("analysis-run");
  check(document.activeElement===$("analysis-settings-title"),"Move focus before disabling Analyze button");
  settings.contains=settingsContains;
  clicks("history-close");
  check(!historyDialog.open&&!$("analysis-cancel").hidden,"Running analysis continues after dismissal");
  for(let i=0;i<120&&$("analysis-export").disabled;i++){
    if(timers.size)await tick();else await Promise.resolve();
  }
  check(!historyDialog.open&&!$("analysis-export").disabled,"Report completed while History hidden");
  clicks("history-toggle");
  check(!$("analysis-results").hidden&&analysis.open,"Reopening shows analysis completed while hidden");

  // Horizontal arrows must work even when the last click was in Analysis.
  const locations=review.replay.locations();
  const historyButton=at=>historyList.querySelectorAll("[data-step]").find(n=>Number(n.dataset.round)===at.round&&Number(n.dataset.step)===at.step);
  function selectFrame(at){historyButton(at).fire("click");}
  function keyFrom(target,key,extra={}){
    target.focus();
    const e=press(key,{target,...extra});
    // Body focus bypasses the dialog in a real browser. Other targets may
    // bubble/capture there; a handled document shortcut must not step twice.
    return target!==document.body?historyDialog.fire("keydown",e):e;
  }
  const from=locations.findIndex(l=>l.round===finalPosition.round&&l.step===finalPosition.step);
  // Native focus can escape to BODY when a focused control is disabled,
  // hidden or replaced. Do not deliver these events to the dialog handler.
  check($("replay-position").textContent.startsWith("Round 1 · Start"),"Initial keyboard-opened frame remains selected after analysis");
  check(keyFrom(document.body,"ArrowRight").defaultPrevented&&document.activeElement===historyButton(locations[1]),"Arrow from body after Analyze steps and restores History focus");
  check(keyFrom(document.body,"ArrowLeft").defaultPrevented&&document.activeElement===historyButton(locations[0]),"Body focus can step back too");
  for(const target of [$("analysis-judge1"),$("analysis-judge2"),$("analysis-filter"),$("analysis-settings-title"),$("analysis-export"),table]){
    target.closest=()=>true; // Models an Analysis control, including a select.
    selectFrame(locations[from]);
    const beforeScroll=panel.scrollTop;
    const forward=keyFrom(target,"ArrowRight");
    check(forward.defaultPrevented&&document.activeElement===historyButton(locations[from+1])&&$("replay-position").textContent.startsWith("Round "+locations[from+1].round+" · Move "+locations[from+1].step),"Right arrow from Analysis steps and focuses the next History entry");
    check(panel.scrollTop===beforeScroll,"Keyboard focus does not scroll Replay");
    const back=keyFrom(target,"ArrowLeft");
    check(back.defaultPrevented&&document.activeElement===historyButton(locations[from]),"Left arrow from Analysis steps back and focuses History");
    const up=keyFrom(target,"ArrowUp");
    check(!up.defaultPrevented&&document.activeElement===target,"Up arrow remains available to Analysis controls");
    const modified=keyFrom(target,"ArrowRight",{ctrlKey:true});
    check(!modified.defaultPrevented&&document.activeElement===target,"Modified arrow retains normal browser behavior");
    delete target.closest;
  }

  // Alternate horizontal and vertical arrows without clicking another
  // control. The focused row must always be the selected row, otherwise
  // the previous row shows a second keyboard-focus outline.
  selectFrame(locations[4]);
  function checkArrowFocus(target,key,at){
    const event=keyFrom(target,key);
    const button=historyButton(at);
    check(event.defaultPrevented&&document.activeElement===button&&button.classList.contains("replay-selected"),"Arrow "+key+" follows replay selection with focus");
    check(historyList.querySelectorAll("[data-step]").filter(n=>n.classList.contains("replay-selected")).length===1,"Only one replay selection");
  }
  checkArrowFocus(table,"ArrowLeft",locations[3]);
  checkArrowFocus(document.activeElement,"ArrowUp",locations[2]);
  checkArrowFocus(document.activeElement,"ArrowRight",locations[3]);
  checkArrowFocus(document.activeElement,"ArrowDown",locations[4]);
  selectFrame(locations[0]);
  check(keyFrom($("analysis-filter"),"ArrowLeft").defaultPrevented&&document.activeElement===historyButton(locations[0]),"First-frame boundary restores History focus");
  checkArrowFocus(document.activeElement,"ArrowUp",locations[0]);
  selectFrame(locations.at(-1));
  check(keyFrom(table,"ArrowRight").defaultPrevented&&document.activeElement===historyButton(locations.at(-1)),"Last-frame boundary restores History focus");
  checkArrowFocus(document.activeElement,"ArrowDown",locations.at(-1));
  selectFrame(locations[from]);
  window.matchMedia=q=>({matches:q==="(max-width:759px)"});
  check(keyFrom($("analysis-filter"),"ArrowLeft").defaultPrevented&&document.activeElement===panel&&$("replay-position").textContent.startsWith("Round "+locations[from-1].round+" · Move "+locations[from-1].step),"Narrow Replay steps and focuses visible pane");
  window.matchMedia=()=>({matches:false});
  selectFrame(locations[from]);
  $("analysis-settings").open=true;$("analysis-results").open=true;
  const rows=$("analysis-rows").children.slice(),selectedNodes=result.children.slice(),listNodes=historyList.children.slice();
  const cert=rows.flatMap(descendants).find(n=>n.tag==="details");
  check(cert,"Report has an outcome certificate");cert.open=true;
  const selectedCert=descendants(result).find(n=>n.tag==="details");
  check(selectedCert,"Selected final decision has an outcome certificate");selectedCert.open=true;
  const retainedPosition=$("replay-position").textContent;
  const scrollNodes=[historyDialog,layout,historyList,panel,table];
  const offsets=scrollNodes.map((n,i)=>({top:13+i*19,left:7+i*11}));
  function setOffsets(){scrollNodes.forEach((n,i)=>{n.scrollTop=offsets[i].top;n.scrollLeft=offsets[i].left;n.fire("scroll");});}
  const originalClose=historyDialog.close.bind(historyDialog);
  historyDialog.close=()=>{scrollNodes.forEach(n=>{n.scrollTop=0;n.scrollLeft=0;});originalClose();};
  function verifyRetained(){
    check(historyDialog.open&&!panel.hidden&&$("replay-position").textContent===retainedPosition,"Reopen retains expanded replay and selected frame");
    check(analysis.open&&$("analysis-settings").open&&$("analysis-results").open&&cert.open&&selectedCert.open,"All analysis disclosures remain open");
    check(rows.every((n,i)=>$("analysis-rows").children[i]===n)&&selectedNodes.every((n,i)=>result.children[i]===n)&&listNodes.every((n,i)=>historyList.children[i]===n),"Unchanged review DOM not rebuilt");
    check(scrollNodes.every((n,i)=>n.scrollTop===offsets[i].top&&n.scrollLeft===offsets[i].left),"Reopen restores both scroll axes for all panes");
  }
  setOffsets();clicks("history-close");
  check(!historyDialog.open&&!panel.hidden&&!$("analysis-results").hidden,"Close dismisses without unloading analysis");
  clicks("history-toggle");verifyRetained();
  setOffsets();historyDialog.fire("cancel");check(!historyDialog.open,"Escape dismisses History");
  clicks("history-toggle");verifyRetained();
  // Preserve table position if the report is closed on outer dismissal.
  setOffsets();$("analysis-results").open=false;
  clicks("history-close");clicks("history-toggle");
  check(!$("analysis-results").open,"Closed disclosure remains closed");
  $("analysis-results").open=true;$("analysis-results").fire("toggle");
  check(table.scrollLeft===offsets.at(-1).left,"Nested table offset restored when disclosure reopens");
  historyDialog.close=originalClose;
  clicks("history-close");
  check(!keyFrom(document.body,"ArrowRight").defaultPrevented&&$("replay-position").textContent===retainedPosition,"Hidden retained Replay does not capture page arrows");
  start("0.1","0.2");
  check(panel.hidden&&!analysis.open&&!$("analysis-results").open&&$("analysis-results").hidden&&$("analysis-rows").children.length===0,"New game clears old review and report");
  clicks("history-toggle");
  check(panel.hidden&&historyList.scrollTop===0&&historyList.scrollLeft===0,"New game opens fresh history");
  clicks("history-close");
  // Closing while a normal bot is thinking must not freeze the move list.
  start("local","0.1");play(1);
  clicks("history-toggle");clicks("history-replay");
  const livePosition=$("replay-position").textContent;
  historyList.scrollTop=21;panel.scrollTop=37;clicks("history-close");
  await tick();await remaining();
  check(current().state.events.length===2,"Bot advanced while review hidden");
  clicks("history-toggle");
  check($("replay-position").textContent.split(" (")[0]===livePosition.split(" (")[0]&&$("history").children[0].children[2].children.length===2,"Reopen refreshes live history without moving selected frame");
  check(historyList.scrollTop===21&&panel.scrollTop===37,"Live refresh restores review offsets");
  clicks("history-close");
  // file: neural decisions must not construct a worker or commit a stale async result.
  let release,decisions=0;
  const localBot={decide(v){decisions++;return v.phase==="act"?E.legalMoves(v)[0]:0;}};
  globalThis.HanamikojiNeural={loadBrowser:()=>new Promise(resolve=>{release=resolve;})};
  start("0.6","0.6");
  const beforeWorkers=workers.length;
  clicks("playback-step");const pendingLocal=runTimer();
  await Promise.resolve();check(typeof release==="function","Local neural loading began");
  clicks("playback-toggle");clicks("playback-toggle");
  await pendingLocal;release(localBot);await Promise.resolve();await Promise.resolve();
  check(current().state.events.length===0&&decisions===0&&workers.length===beforeWorkers&&timers.size===0&&current().neuralMoves.length===0,"Local neural cancellation ignores late initialization and records no provenance");
  globalThis.HanamikojiNeural={loadBrowser:async()=>localBot};
  await oneStep();await remaining();
  check(decisions===1&&current().state.events.length===1&&workers.length===beforeWorkers,"file: plays neural WASM directly");
  check(!$("bot-version").textContent.includes("fallback")&&!$("human-version").textContent.includes("fallback")&&eq(current().neuralMoves,[[1,1,"0.6"]]),"Neural success is labeled and recorded correctly");
  globalThis.HanamikojiNeural={loadBrowser:async()=>{throw Error("missing local model");}};
  await oneStep();await remaining();
  check($("bot-version").textContent.includes("fallback")&&!$("human-version").textContent.includes("fallback")&&eq(current().neuralMoves,[[1,1,"0.6"],[1,2,"0.5"]]),"Local failure labels only the actual fallback seat");
  const provenanceSave=current(),provenanceCode=I.exportGame(provenanceSave.players,provenanceSave.state,provenanceSave.archive,provenanceSave.selected,provenanceSave.decisionSeed,null,provenanceSave.neuralMoves);
  check(provenanceCode.startsWith("3.")&&eq(I.restore(provenanceCode).neuralMoves,provenanceSave.neuralMoves),"Export preserves both neural and fallback decisions");
  paste(provenanceCode);check(eq(current().neuralMoves,provenanceSave.neuralMoves)&&$("bot-version").textContent.includes("fallback"),"Import restores provenance and fallback labels");
  clicks("history-toggle");
  const historyRows=$("history").children[0].children[2].children;
  check(historyRows[1].textContent.includes("v0.5 (fallback)")&&!historyRows[0].textContent.includes("fallback"),"History identifies the exact fallback decision");
  historyRows[1].children.find(n=>n.className==="history-event").fire("click");
  check($("replay-event").textContent.includes("v0.5 (fallback)"),"Replay caption identifies actual fallback");
  $("history-dialog").close();
  start("0.6","0.6");check(current().neuralMoves.length===0&&!$("bot-version").textContent.includes("fallback"),"A new match clears old provenance");
  await oneStep();await remaining();
  check(eq(current().neuralMoves,[[1,1,"0.5"]]),"Subsequent fallback is recorded for the new match only");
  console.log("Passed player configuration, privacy, playback, animation, victory celebration, local neural and migration tests.");
})();
