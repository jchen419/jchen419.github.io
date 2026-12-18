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
    setAttribute(k,v){attrs[k]=v;},removeAttribute(k){delete attrs[k];},
    addEventListener(k,f){(listeners[k]??=[]).push(f);},fire(k){for(const f of listeners[k]??[])f({target:this,currentTarget:this});},
    showModal(){this.tag="dialog";this.open=true;},close(){if(this.open){this.open=false;this.fire("close");}},focus(){document.activeElement=this;},
    contains(){return false;},querySelector(){return null;},querySelectorAll(){return [];},
    get children(){return this.childNodes;}};
}
function $(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);}
globalThis.document={getElementById:$,createElement:node,createTextNode:text=>({textContent:text}),activeElement:null,
  addEventListener(){},querySelectorAll(){return [];},querySelector(sel){return sel==="dialog[open]"?[...nodes.values()].find(x=>x.tag==="dialog"&&x.open)??null:null;}};
globalThis.location={hash:"",href:"file:///hanamikoji/index.html",protocol:"file:"};
globalThis.window={addEventListener(k,f){windowEvents[k]=f;},history:{replaceState(){location.hash="";location.href=location.href.split("#")[0];}}};
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}});
globalThis.setTimeout=()=>1;globalThis.clearTimeout=()=>{};
globalThis.HanamikojiPeer={create(){throw Error("Completed game must not reconnect");}};
require("./game-analysis.js");require("./move-display.js");require("./analysis-panel.js");require("./app.js");
check(document.title==="Hanamikoji · Bot v0.5","Default bot title");
check(E.actions[2].name==="Trade-off","Trade-off action name");
check(I.scoreText({scores:[{favors:1,points:3}]},0)==="3 pts, 1 suit"&&I.scoreText({scores:[{favors:2,points:4}]},0)==="4 pts, 2 suits","Suit terminology");
check($("board").childNodes.every(c=>c.childNodes[1].childNodes[0].title==="Victory marker: neutral"),"Victory marker tooltip");
const fixture=require("./recorded-games.json").find(f=>f.rounds.length>1),finished=I.restore(fixture.fragment);
const panel=$("replay-panel"),history=$("history-dialog"),importDialog=$("import-dialog"),unused=$("replay-unused");
const visible=()=>history.open&&!panel.hidden&&history.classList.contains("history-expanded");
function paste(code){$("import-toggle").fire("click");$("import-text").value=code;$("import-submit").fire("click");check(!importDialog.open,"Successful import closes dialog");}
function closeHistory(){
  const expanded=!panel.hidden;
  $("history-close").fire("click");
  check(!history.open&&panel.hidden===!expanded,"Close History retains replay expansion");
}
function checkUnused(id){const c=unused.childNodes[0];check(unused.childNodes.length===1&&c.className==="card"&&c.title===E.suits[E.suitOf(id)].value+" · "+I.itemNames[E.suitOf(id)],"Correct unused card in real replay renderer");}
function checkStart(m){check(visible()&&$("replay-position").textContent.startsWith("Round 1 · Start")&&document.activeElement===panel,"Completed import opens focused replay at first position");checkUnused(m.archive[0]?.revealedUnused??m.state.removed);}
paste(fixture.fragment);checkStart(finished);check(document.title==="Hanamikoji · Bot v"+finished.level,"Imported bot version in title");
$("replay-next").fire("click");check(visible()&&$("replay-position").textContent.startsWith("Round 1 · Move 1"),"Replay advances after import");checkUnused(finished.archive[0].revealedUnused);closeHistory();
const initial=E.newGame(S.rng(81234),0),activeCode=I.exportGame("0.5",initial,[],[],314);
paste(activeCode);check(!history.open&&panel.hidden,"Unfinished import returns to play");
check(document.title==="Hanamikoji · Bot v0.5","Resumed bot title");
$("new-game").fire("click");$("player-1").value="local";$("player-2").value="0.1";$("start-game").fire("click");check(document.title==="Hanamikoji · Bot v0.1","New opponent updates title");
$("history-toggle").fire("click");$("history-replay").fire("click");check(visible()&&unused.childNodes[0].className==="card back","Active replay keeps unused face down");closeHistory();
const archived=finished.archive[0],roundEnd=S.restore(JSON.stringify({schema:2,players:["local","0.5"],decisionSeed:0,selectedAction:null,selected:[],rounds:[JSON.parse(S.encode(finished.level,finished.state,finished.archive,null,[],0)).rounds[0]]}));
check(roundEnd.state.phase==="roundEnd","Nonterminal round fixture");
paste(I.exportGame("0.5",roundEnd.state,[],[],0));check(!history.open&&panel.hidden,"Round-end import remains resumable");
$("history-toggle").fire("click");$("history-replay").fire("click");checkUnused(archived.revealedUnused);closeHistory();
location.hash="#"+fixture.fragment;location.href="file:///hanamikoji/index.html"+location.hash;windowEvents.hashchange();
check(importDialog.open&&!history.open,"Game URL asks for confirmation");$("import-submit").fire("click");checkStart(finished);closeHistory();
const meta={room:"a".repeat(32),seat:0,mode:"live"},humanCode=I.exportGame("human",finished.state,finished.archive,[],0,meta);
paste(humanCode);checkStart(finished);check(document.title==="Hanamikoji · Online (live)","Live match title");closeHistory();
$("online-mode").fire("click");check(document.title==="Hanamikoji · Online (turn links)","Mode switch updates title");
const link=O.turn({room:"b".repeat(32),seat:0,mode:"links"},finished.state,finished.archive);
location.hash=link;location.href="file:///hanamikoji/index.html"+link;windowEvents.hashchange();
check($("online-dialog").open,"Turn URL opens join dialog");
$("online-join").fire("click");check(!$("online-dialog").open&&visible()&&$("replay-position").textContent.startsWith("Round 1 · Start"),"Completed turn link opens replay");check(document.title==="Hanamikoji · Online (turn links)","Turn-link match title");closeHistory();
$("import-toggle").fire("click");$("import-text").value="invalid";$("import-submit").fire("click");check(importDialog.open&&!history.open&&$("import-status").textContent,"Invalid import stays open");
console.log("Passed import UI handler tests.");
