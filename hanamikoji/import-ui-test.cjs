"use strict";
// Exercise real app import handlers in a minimal DOM; no layout engine required.
require("./engine.js");require("./replay.js");require("./match-save.js");require("./match-io.js");require("./turn-codec.js");require("./online-game.js");require("./forced-action.js");require("./selection.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO,O=globalThis.HanamikojiOnline;
const check=(ok,m)=>{if(!ok)throw Error(m);};
for(const v of ["01","02","03","04","05"])globalThis["HanamikojiBotV"+v]={name:"Bot"};
const nodes=new Map(),windowEvents={},storage=new Map();
function node(tag="div"){
  const classes=new Set(),listeners={},attrs={};
  return {tag,open:false,hidden:false,value:"",textContent:"",className:"",dataset:{},childNodes:[],scrollTop:0,scrollHeight:0,clientHeight:0,
    style:{setProperty(){}},classList:{add(x){classes.add(x);},remove(x){classes.delete(x);},contains(x){return classes.has(x);},toggle(x,on){on?classes.add(x):classes.delete(x);}},
    append(...xs){this.childNodes.push(...xs);},replaceChildren(...xs){this.childNodes=xs;},
    setAttribute(k,v){attrs[k]=v;},removeAttribute(k){delete attrs[k];},getAttribute(k){return attrs[k]??null;},
    addEventListener(k,f){(listeners[k]??=[]).push(f);},fire(k){for(const f of listeners[k]??[])f({target:this,currentTarget:this});},
    showModal(){this.tag="dialog";this.open=true;},close(){if(this.open){this.open=false;this.fire("close");}},focus(){document.activeElement=this;},
    contains(n){return n===this||this.children.some(c=>c===n||c.contains?.(n));},
    querySelector(sel){return this.querySelectorAll(sel)[0]??null;},
    querySelectorAll(sel){const all=n=>n.childNodes?.flatMap(c=>[c,...all(c)])??[];return all(this).filter(n=>sel==="[data-step]"&&n.dataset?.step!==undefined);},
    getBoundingClientRect(){return {left:0,top:0,right:100,bottom:50,width:100,height:50};},
    get children(){return this.childNodes;}};
}
function $(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);}
globalThis.document={getElementById:$,createElement:node,createTextNode:text=>({textContent:text}),activeElement:null,
  addEventListener(){},querySelectorAll(){return [];},querySelector(sel){return sel==="dialog[open]"?[...nodes.values()].find(x=>x.tag==="dialog"&&x.open)??null:null;}};
globalThis.location={hash:"",href:"file:///hanamikoji/index.html",protocol:"file:"};
globalThis.window={addEventListener(k,f){windowEvents[k]=f;},history:{replaceState(){location.hash="";location.href=location.href.split("#")[0];}}};
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
globalThis.setTimeout=()=>1;globalThis.clearTimeout=()=>{};
globalThis.HanamikojiPeer={create(){throw Error("Completed game must not reconnect");}};
const leftMeta={room:"e".repeat(32),seat:0,mode:"live"};
storage.set(S.key,I.exportGame("human",E.newGame(S.rng(17),0),[],[],0,leftMeta));
storage.set("hanamikoji.leftRoom",leftMeta.room+":0");
storage.set("hanamikoji.leftRoomCode","009");
storage.set("hanamikoji.playerName","Hana");storage.set("hanamikoji.opponentNames",JSON.stringify([[leftMeta.room+":0","Ren"]]));
require("./game-analysis.js");require("./move-display.js");require("./review-cache.js");require("./analysis-panel.js");require("./position-panel.js");require("./app.js");
check(document.title==="Hanamikoji · Replay"&&$("status").textContent.includes("Left room 009"),"Reloading a left room does not reconnect or discard the match");
check($("bottom-name").textContent==="Hana"&&$("top-name").textContent==="Ren","Names restored in offline review");
$("online-toggle").fire("click");check(!$("online-rooms").children.length&&$("online-player-name").value==="Hana","Saved name restores in Lobby");$("online-dialog").close();
$("new-game").fire("click");$("player-1").value="local";$("player-2").value="0.5";$("start-game").fire("click");
check(document.title==="Hanamikoji · VS bot","Default VS bot title");
check(E.actions[2].name==="Trade-off","Trade-off action name");
check(I.scoreText({scores:[{favors:1,points:3}]},0)==="3 pts, 1 suit"&&I.scoreText({scores:[{favors:2,points:4}]},0)==="4 pts, 2 suits","Suit terminology");
check($("board").childNodes.every(c=>c.childNodes[1].childNodes[0].title==="Victory marker: neutral"),"Victory marker tooltip");
const fixture=require("./recorded-games.json").find(f=>f.rounds.length>1),finished=I.restore(fixture.fragment);
const history=$("history"),importDialog=$("import-dialog"),unused=$("unused"),deck=$("deck");
const visible=()=>!$("replay-live").hidden;
const selected=(round,step)=>history.querySelectorAll("[data-step]").some(b=>Number(b.dataset.round)===round&&Number(b.dataset.step)===step&&b.getAttribute("aria-current")==="step");
function paste(code){$("import-toggle").fire("click");$("import-text").value=code;$("import-submit").fire("click");check(!importDialog.open,"Successful import closes dialog");}
function live(){$("replay-live").fire("click");check(!visible(),"Return to live exits historical position");}
function checkUnused(id){
  const c=unused.childNodes[0];
  check(!unused.hidden&&deck.hidden&&unused.childNodes.length===1&&c.className==="counter"&&c.title==="Unused card: "+E.suits[E.suitOf(id)].value+" · "+I.itemNames[E.suitOf(id)],"Scoring replaces deck number with the correct suit counter");
}
function checkUnrevealed(n){check(unused.hidden&&unused.childNodes.length===0&&!deck.hidden&&Number(deck.textContent)===n,"Deck bottom is undisclosed before scoring");}
function checkStart(m){
  check(visible()&&selected(1,0)&&$("status").textContent.startsWith("Start · ")&&!$("review-analysis").hidden,"Completed import opens inline replay at the first position with Analysis available");
  const frame=m.replay.get(1,0);
  checkUnrevealed(frame.human.deckSize+1);
}
paste(fixture.fragment);checkStart(finished);check(document.title==="Hanamikoji · Replay","Imported completed match enters Replay");
history.querySelectorAll("[data-step]").find(n=>Number(n.dataset.round)===1&&Number(n.dataset.step)===1).fire("click");check(visible()&&selected(1,1)&&$("status").textContent.startsWith("Move 1 · "),"Replay advances after import");
checkUnrevealed(finished.replay.get(1,1).human.deckSize+1);live();checkUnused(finished.state.removed);
const initial=E.newGame(S.rng(81234),0),activeCode=I.exportGame("0.5",initial,[],[],314);
paste(activeCode);check(!visible()&&$("review-analysis").hidden&&selected(1,0),"Unfinished import returns to play");checkUnrevealed(8);
check(document.title==="Hanamikoji · VS bot","Resumed VS bot title");
$("new-game").fire("click");$("player-1").value="local";$("player-2").value="0.1";$("start-game").fire("click");check(document.title==="Hanamikoji · VS bot","New opponent updates title");checkUnrevealed(8);
const archived=finished.archive[0],roundEnd=S.restore(JSON.stringify({schema:2,players:["local","0.5"],decisionSeed:0,selectedAction:null,selected:[],rounds:[JSON.parse(S.encode(finished.level,finished.state,finished.archive,null,[],0)).rounds[0]]}));
check(roundEnd.state.phase==="roundEnd","Nonterminal round fixture");
paste(I.exportGame("0.5",roundEnd.state,[],[],0));check(!visible()&&$("review-analysis").hidden,"Round-end import remains resumable");checkUnused(archived.revealedUnused);
history.querySelectorAll("[data-step]").find(n=>Number(n.dataset.round)===1&&Number(n.dataset.step)===12).fire("click");check(visible()&&selected(1,12),"Pre-score frame remains reviewable");checkUnrevealed(1);live();checkUnused(archived.revealedUnused);
location.hash="#"+fixture.fragment;location.href="file:///hanamikoji/index.html"+location.hash;windowEvents.hashchange();
check(importDialog.open&&!visible(),"Game URL asks for confirmation");$("import-submit").fire("click");checkStart(finished);live();
const meta={room:"a".repeat(32),seat:0,mode:"live"},humanCode=I.exportGame("human",finished.state,finished.archive,[],0,meta);
paste(humanCode);checkStart(finished);check(document.title==="Hanamikoji · Replay","Imported live match review title");live();check(document.title==="Hanamikoji · Online","Live match title");
$("new-game").fire("click");check($("online-mode").hidden,"Mode switch hidden");$("online-mode").fire("click");check(document.title==="Hanamikoji · Turn-link"&&!$("new-game-dialog").open,"Retained mode switch updates title");
const link=O.turn({room:"b".repeat(32),seat:0,mode:"links"},finished.state,finished.archive);
location.hash=link;location.href="file:///hanamikoji/index.html"+link;windowEvents.hashchange();
check(importDialog.open&&$("import-text").value===location.href,"Turn URL opens standard Import dialog");
$("import-submit").fire("click");check(!importDialog.open&&visible()&&selected(1,0),"Completed turn link opens inline replay");check(document.title==="Hanamikoji · Replay","Imported turn-link review title");live();check(document.title==="Hanamikoji · Turn-link","Turn-link match title");
$("import-toggle").fire("click");$("import-text").value="invalid";$("import-submit").fire("click");check(importDialog.open&&!visible()&&$("import-status").textContent,"Invalid import stays open");
console.log("Passed import UI handler tests.");
