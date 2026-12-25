"use strict";
// Analysis core and Replay panel regression tests (no compiled WASM required).
require("./engine.js");require("./replay.js");require("./match-save.js");require("./turn-codec.js");require("./online-game.js");require("./match-io.js");
require("./bot-v0.1.js");require("./bot-v0.2.js");require("./bot-v0.3.js");require("./bot.js");require("./bot-v0.5.js");
const A=require("./game-analysis.js"),D=require("./move-display.js"),P=require("./analysis-panel.js");
const E=globalThis.Hanamikoji,S=globalThis.HanamikojiSave,I=globalThis.HanamikojiIO;
const check=(ok,m)=>{if(!ok)throw Error(m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sample="2.9rdOXawUKttBMfJ3e1wQsAoBAgiGhgmEaOUymr5VMzgARxRR4AQgwgCpQg";
const fixture=I.restore(sample);
const frames=fixture.replay.locations();
function mockJudge(v){
  check(v.revealedSecrets===null&&v.revealedDiscards===null&&v.revealedDeal===null&&v.revealedUnused===null,"Judge must not receive hindsight");
  check(v.player===(v.phase==="act"?v.turn:1-v.pending.actor),"Acting player's observation");
  const options=A.legal(v);
  const m=options[0];
  // Give equal scores to all moves: disagreement is not proof of inferiority.
  return {move:m,mode:"test judge",rank:options.map(m=>({m,score:.1}))};
}
const judge={name:"Test judge",analyze:mockJudge};
function ongoing(){const s=E.newGame(S.rng(13),0),r=globalThis.HanamikojiReplay.create();r.record(s);return {players:["local","0.6"],state:s,archive:[],replay:r,decisionSeed:5};}
class Element{
  constructor(tag){this.tag=tag;this.children=[];this.hidden=false;this.disabled=false;this.value="";this.listeners={};this.attrs={};const set=new Set();this.classList={add:s=>set.add(s),toggle:(s,on)=>on?set.add(s):set.delete(s),contains:s=>set.has(s)};}
  append(...xs){this.children.push(...xs);}
  replaceChildren(...xs){this.children=xs;this._text="";}
  set textContent(s){this._text=String(s);this.children=[];}
  get textContent(){return (this._text||"")+this.children.map(c=>c.textContent||"").join("");}
  addEventListener(k,f){this.listeners[k]=f;}
  fire(k){return this.listeners[k]?.({target:this});}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];}
}
async function main(){
  const codes=require("./recorded-games.json");
  let total=0,exact=0;
  for(const game of codes){const r=await A.analyzeGame(game.fragment);total+=r.summary.decisions;exact+=r.summary.finalProofsChecked;}
  check(total===180&&exact===22,"Archived game regression");
  const before=JSON.stringify(fixture.state),base=await A.analyzeMatch(fixture);
  const plain=d=>d.label+" "+d.groups.map(g=>g.map(i=>E.suits[i].label).join(" ")).join(" | ");
  // Independent numerical ordering check for each display and certificate.
  const cmp=(a,b)=>{for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i];return a.length-b.length;};
  const canonical=d=>d.groups.every(g=>g.every((s,i)=>!i||g[i-1]<=s))&&d.groups.every((g,i)=>!i||cmp(d.groups[i-1],g)<=0);
  const cmpDisplay=(a,b)=>{for(let i=0;i<Math.min(a.groups.length,b.groups.length);i++){const d=cmp(a.groups[i],b.groups[i]);if(d)return d;}return a.groups.length-b.groups.length;};
  for(const [m,v,expected] of [
    [{action:2,cards:[20,0]}, {}, [[0,6]]],
    [{action:3,cards:[20,6,2]}, {}, [[1,3,6]]],
    [{action:4,cards:[20,2,6,0]}, {}, [[0,3],[1,6]]],
    [0,{pending:{groups:[[20,0]]}},[[0,6]]],
    [{action:4,cards:[20,19,0,1]}, {}, [[0,0],[6,6]]]
  ]){
    const original=JSON.stringify({m,v});
    check(eq(A.moveDisplay(v,m).groups,expected),"Canonical suit order, preserving pair membership");
    check(JSON.stringify({m,v})===original,"Display sorting is nonmutating");
  }
  check(base.decisions.every(d=>plain(d.playedDisplay)===d.played),"Structured move preserves CLI text and groups");
  const judged=await A.analyzeGame(sample,{judges:[judge,globalThis.HanamikojiBotV05]});
  check(eq(judged.players,["0.6","0.5"])&&judged.summary.decisions===24&&judged.summary.nonForced===22,"v0.6-v0.5 code");
  check(eq(base.decisions.map(d=>d.proof),judged.decisions.map(d=>d.proof)),"Proofs independent of selected judges");
  check(JSON.stringify(fixture.state)===before,"Analysis never changes game state");
  check(judged.decisions.every(d=>canonical(d.playedDisplay)&&d.judges.length===2&&d.judges.every(j=>plain(j.recommendedDisplay)===j.recommended&&canonical(j.recommendedDisplay))),"Played and recommended moves use canonical suit order");
  check(base.decisions.some(d=>d.playedDisplay.groups.length===2),"Fixture includes Competition pair grouping");
  check(judged.decisions.filter(d=>d.legalChoices===1).every(d=>d.judges.every(j=>j.agrees&&j.mode==="forced")),"Suit-equivalent forced actions agree");
  const partial=ongoing(),none=await A.analyzeMatch(partial,{judges:[{name:"Must not run",decide(){throw Error("Unscored round leaked");}}]});
  check(none.summary.decisions===0&&eq(none.skippedRounds,[1]),"Unscored round is excluded");
  let count=0;
  check(await A.analyzeMatch(fixture,{onDecision(){count++;},cancelled:()=>count>=2})===null&&count===2,"Cancelable after a decision");
  // Search deterministic legal random games for actual certificate cases, and
  // independently verify each final-decision outcome in the game engine.
  const rng=S.rng(71203);let certificates=0,proven=0,risks=0,checkedWorlds=0,reorderedOffers=0,reorderedMixedOutcomes=0;
  for(let g=0;g<160&&(!proven||!risks);g++){
    let s=E.newGame(rng,g%2),replay=globalThis.HanamikojiReplay.create(),archive=[],finals=[];
    replay.record(s);
    while(s.round<=8){
      if(s.phase==="gameOver")break;
      if(s.phase==="roundEnd"){archive.push(E.view(s,0));s=E.nextRound(s,rng);replay.record(s);continue;}
      const p=s.phase==="choose"?1-s.pending.actor:s.turn,v=E.view(s,p),opts=A.legal(v),chosen=opts[Math.floor(rng()*opts.length)];
      const n=s.used[0].length+s.used[1].length;
      if(s.phase==="choose"?n===8:n===7)finals.push({state:JSON.parse(JSON.stringify(s)),v,opts,chosen});
      if(typeof chosen==="number")E.choose(s,p,chosen);else E.play(s,p,chosen.action,chosen.cards);
      replay.record(s);
    }
    for(const {state,v,opts,chosen} of finals){
      const p=v.player,q=1-p,sec=state.secret[q],secret=sec.length?E.suitOf(sec[0]):null,proof=A.finalProof(v,opts,chosen,secret);
      check(proof.candidates.every(c=>plain(c.display)===c.move&&canonical(c.display)),"Proof candidates have canonical suit groups");
      check(proof.candidates.every((c,i)=>!i||cmpDisplay(proof.candidates[i-1].display,c.display)<=0),"Unranked certificate candidates ordered by suit groups");
      if(proof.alternative)check(plain(proof.alternativeDisplay)===proof.alternative,"Proof alternative includes structured display");
      certificates++;
      if(proof.classification==="missed-guaranteed-win")proven++;
      if(proof.classification==="risked-immediate-loss")risks++;
      // Compare the certificate's witness outcomes with actual engine scoring
      // after each possible immediate response, on the same recorded world.
      for(const m of opts){
        const t=JSON.parse(JSON.stringify(state));
        if(typeof m==="number")E.choose(t,p,m);else E.play(t,p,m.action,m.cards);
        // Independently apply the engine's actual response indices in the
        // order of the displayed offer. A pair must remain intact.
        const order=t.phase==="choose"?t.pending.groups.map((g,i)=>({i,suits:g.map(E.suitOf).sort((a,b)=>a-b)})).sort((a,b)=>cmp(a.suits,b.suits)).map(g=>g.i):[];
        const ends=t.phase==="choose"?order.map(i=>{const u=JSON.parse(JSON.stringify(t));E.choose(u,1-u.pending.actor,i);return u;}):[t];
        const results=ends.map(x=>x.winner===null?0:x.winner===p?1:-1);
        if(order.some((j,i)=>i!==j)){
          reorderedOffers++;
          if(new Set(results).size>1)reorderedMixedOutcomes++;
        }
        check(ends.every(x=>x.phase==="gameOver"||x.phase==="roundEnd"),"Final check finishes round");
        const label=secret===null?null:E.suits[secret].label,row=proof.candidates.find(c=>c.key===A.key(v,m)).rows.find(r=>r.secret===label);
        check(eq(results,row.outcomes),"Every outcome corresponds to its displayed opponent choice in the authoritative engine");
        if(A.key(v,m)===proof.playedKey)check(eq(results,proof.actualWorldWitness.playedOutcomes),"Witness values match displayed played move");
        if(typeof m!=="number"&&m.action>=3){
          const rev={...m,cards:m.cards.slice().reverse()};
          const other=A.finalProof(v,[rev],rev,secret);
          const candidate=proof.candidates.find(c=>c.key===A.key(v,m));
          check(eq(other.candidates[0],candidate),"Reversing a Gift or Competition offer leaves canonical certificate rows unchanged");
        }
        checkedWorlds++;
      }
    }
  }
  check(proven>0&&risks>0,"Random regression covers missed wins and risk findings");
  check(reorderedOffers>0&&reorderedMixedOutcomes>0,"Regression covers reordered offers whose opponent choices have different outcomes");
  const elements=new Map(),$=id=>{if(!elements.has(id))elements.set(id,new Element("div"));return elements.get(id);};
  globalThis.document={getElementById:$,createElement:t=>new Element(t)};
  const jumps=[],loaded=[];
  const suitCounter=i=>{const node=new Element("span");node.className="counter";node.setAttribute("suit",i);return node;};
  const moveDisplay=D.create(suitCounter);
  const descendants=n=>[n,...n.children.flatMap(descendants)];
  const renderedGroups=node=>descendants(node).filter(n=>n.className==="history-cards"||n.classList.contains("move-pair")).map(n=>n.children.map(c=>c.attrs.suit));
  for(const [label,groups] of [["Secret",[[0]]],["Trade-off",[[0,3]]],["Gift",[[0,3,6]]],["Competition",[[0,2],[4,5]]],["Take",[[4,5]]]]){
    const m=moveDisplay.move({label,groups},"test-move");
    check(eq(renderedGroups(m),groups)&&m.classList.contains("move-display"),"Shared offer renderer retains suit order");
    const boxes=descendants(m).filter(n=>n.classList.contains("move-group"));
    check(boxes.length===groups.length,"Every move's suit groups have boxes");
    const pairs=descendants(m).filter(n=>n.classList.contains("move-pair"));
    check(pairs.length===(label==="Competition"?2:0),"Only Competition marks two separate pairs");
    check(descendants(m).filter(n=>n.className==="move-pair-divider").length===(label==="Competition"?1:0),"Only Competition uses pair separator");
  }
  const panel=P.create({moveDisplay,select:(r,s)=>jumps.push([r,s]),judgeLoader:async v=>{loaded.push(v);return judge;},yieldControl:()=>Promise.resolve()});
  panel.update(partial,{round:1,step:0},false);
  check($("analysis-run").disabled&&$("analysis-selected").textContent.includes("after scoring"),"Incomplete match disabled");
  panel.update(fixture,{round:1,step:1},true);
  check(!$("analysis-run").disabled&&$("analysis-settings").open,"Complete match enabled with expanded settings");
  check($("analysis-judge2-label").hidden&&$("analysis-add-judge").textContent==="Add judge","Only one judge shown initially");
  const report=await panel.run();check(report.summary.decisions===24&&loaded.length===1,"Embedded report");
  check($("analysis-stats").children.every(c=>c.children[0].textContent!=="0"),"Zero-valued match report cards omitted");
  check(!$("analysis-settings").open&&$("analysis-settings-title").textContent==="Judge: v0.5"&&$("analysis-run").hidden&&$("analysis-run").disabled,"Successful analysis collapses settings and hides redundant run");
  check(!$("analysis-results").hidden&&!$("analysis-export").disabled&&!$("analysis-selected").textContent.includes("Played:")&&$("analysis-selected").children.length===1,"Selected analysis omits repeated played caption");
  const earlyGrid=$("analysis-selected").children[0];
  check(earlyGrid.children.length===1&&!earlyGrid.classList.contains("has-proof")&&earlyGrid.children[0].className==="analysis-judges"&&earlyGrid.textContent.includes(judge.name),"Earlier moves show only judge results at full width");
  const finalDecision=report.decisions.find(d=>d.proof.status==="checked");
  panel.update(fixture,{round:finalDecision.round,step:finalDecision.step+1},true);
  const finalGrid=$("analysis-selected").children[0];
  check(finalGrid.classList.contains("has-proof")&&finalGrid.children.length===2&&finalGrid.children[0].className==="analysis-judges"&&finalGrid.children[1].className==="analysis-proof","Final decisions show judge results before exact proof");
  const exactRow=$("analysis-rows").children[report.decisions.indexOf(finalDecision)];
  const certificate=exactRow.children[3].children[0].children.find(e=>e.tag==="details");
  certificate.open=true;
  check(!certificate.textContent.includes("Opponent's Secret:")&&!certificate.textContent.includes("Outcomes of the played move with this Secret:"),"Certificate omits redundant actual-Secret and played-outcome summaries");
  check(!certificate.textContent.includes("Feasible recorded")&&!certificate.textContent.includes("in witness"),"Certificate avoids internal proof terminology");
  panel.update(fixture,{round:1,step:1},true);
  check($("analysis-rows").children.length===24&&$("analysis-rows").children[report.decisions.indexOf(finalDecision)]===exactRow&&certificate.open,"Replay preserves report rows and expanded certificates");
  // Judge recommendations are only shown when they differ from the played
  // move. Equal raw scores remain available without a redundant arrow.
  let agreements=0,disagreements=0;
  for(let i=0;i<report.decisions.length;i++){
    const d=report.decisions[i],judgeRow=$("analysis-rows").children[i].children[2].children[0].children[0],j=d.judges[0];
    const row=$("analysis-rows").children[i],actual=row.children[1].children[1];
    check(eq(renderedGroups(actual),d.playedDisplay.groups),"Report actual move uses suit circles");
    check(row.children[1].children[0].textContent==="Player "+d.playerNumber+" · "+I.controllerLabel(d.controller,d.actualController),"Report labels match actual player numbers and configured/actual controllers");
    check(row.children[2].children[0].className==="analysis-judges"&&row.children[3].children.length===(d.proof.status==="checked"?1:0),"Report shows judge column before exact checks, which appear only for checked decisions");
    if(d.legalChoices===1){check(judgeRow.textContent==="Forced move"&&judgeRow.className.includes("forced"),"Forced move shown instead of judge agreement");continue;}
    const recommendation=judgeRow.children.find(e=>e.className==="analysis-recommendation");
    const score=judgeRow.children.find(e=>e.className?.includes("analysis-judge-score"));
    if(j.agrees){agreements++;check(!recommendation,"Agreement omits repeated move");if(score)check(!score.textContent.includes("→"),"Agreement shows raw score once");}
    else{disagreements++;check(recommendation&&eq(renderedGroups(recommendation),j.recommendedDisplay.groups),"Disagreement highlights recommended suit circles and preserves pairs");if(score)check(score.textContent.includes("→"),"Disagreement retains both raw scores");}
  }
  check(agreements>0&&disagreements>0,"Both agreement and disagreement formatting exercised");
  $("analysis-rows").children[1].children[0].children[0].fire("click");
  check(eq(jumps,[[1,2]]),"Report link navigates to correct post-decision frame");
  panel.update(fixture,{round:1,step:2},true);
  check($("analysis-rows").children[1].classList.contains("analysis-current"),"Replay follows selected decision");
  check(!$("analysis-selected").textContent.includes("Played:"),"Selected move caption stays nonredundant");
  check(!$("analysis-settings").open,"Stepping keeps successful settings collapsed");
  $("analysis-settings").open=true;
  panel.update(fixture,{round:1,step:3},true);
  check($("analysis-settings").open,"Stepping respects manually expanded settings");
  $("analysis-settings").open=false;
  $("analysis-filter").value="minimax";$("analysis-filter").fire("change");
  check($("analysis-rows").textContent.includes("No matching decisions"),"Minimax filter without minimax results");
  $("analysis-filter").value="all";$("analysis-filter").fire("change");
  panel.hide();
  check($("analysis-results").hidden&&$("analysis-rows").children.length===0&&$("analysis-selected").children.length===0,"Close scrubs panel");
  panel.update(fixture,{round:1,step:1},true);
  check(!$("analysis-results").hidden&&loaded.length===1&&!$("analysis-settings").open,"Report reused after reopening with compact settings");
  panel.reset();
  check($("analysis-results").hidden&&!$("analysis-results").open&&$("analysis-settings").open&&$("analysis-filter").value==="all","Hard reset clears review disclosures and filter");
  panel.update(fixture,{round:1,step:1},true);
  check($("analysis-results").hidden&&!$("analysis-run").disabled,"Hard reset discards cached report even for the same snapshot");
  await panel.run();check(loaded.length===2,"Hard reset requires a new analysis");

  $("analysis-add-judge").fire("click");
  check(!$("analysis-judge2-label").hidden&&$("analysis-judge2").value==="0.6"&&$("analysis-add-judge").textContent==="Remove judge"&&$("analysis-add-judge").attrs["aria-expanded"]==="true","Add judge reveals complementary second judge");
  $("analysis-judge2").value="0.2";$("analysis-judge2").fire("change");
  check($("analysis-results").hidden&&$("analysis-settings").open,"Changed judges invalidate visible report and show settings");
  await panel.run();check(loaded.length===4&&!$("analysis-settings").open&&$("analysis-settings-title").textContent==="Judges: v0.5, v0.2","Two-judge selection collapses with both names");
  $("analysis-add-judge").fire("click");
  check(!$("analysis-results").hidden&&$("analysis-judge2-label").hidden,"Removing judge restores previous cached report");
  $("analysis-judge1").value="none";$("analysis-judge1").fire("change");
  check($("analysis-add-judge").disabled&&$("analysis-judge2-label").hidden,"Proofs only doesn't show another judge");
  const proofsOnly=await panel.run();check(proofsOnly.summary.judges.length===0&&loaded.length===4&&$("analysis-settings-title").textContent==="Judge: None","Proofs-only report runs no judges");
  check($("analysis-judge-heading").hidden&&$("analysis-disagree-option").hidden&&$("analysis-disagree-option").disabled&&$("analysis-rows").children.every(r=>r.children.length===3),"Proofs-only report omits judge column and disagreement filter");
  const finalLabels=proofsOnly.decisions.map((d,i)=>({d,i})).filter(x=>x.d.proof.status==="checked"&&x.d.proof.classification==="no-proof-found").map(({d,i})=>({d,label:$("analysis-rows").children[i].children[2].children[0].children[0]}));
  check(finalLabels.length>0,"Fixture covers no proven mistake");
  for(const {d,label} of finalLabels){
    const c=d.proof.candidates.find(c=>c.key===d.proof.playedKey);
    check(label.textContent===(c.guaranteedWin?"Guaranteed win":c.guaranteedSurvival?"No immediate loss possible":"No proven mistake")&&label.title.length>0,"Exact label explains what played move guarantees");
  }
  $("analysis-judge1").value="0.5";$("analysis-judge1").fire("change");
  check(!$("analysis-judge-heading").hidden&&!$("analysis-disagree-option").hidden&&$("analysis-rows").children.every(r=>r.children.length===4),"Judge report restores columns");
  panel.update(partial,{round:1,step:0},false);
  check($("analysis-results").hidden&&$("analysis-run").disabled,"Different match drops prior report");
  // Incomplete second round may still review the already completed first round.
  const firstRound=fixture.archive[0];
  const other=I.restore(sample),unfinished=E.newGame(S.rng(8),1);
  unfinished.round=2;unfinished.owners=firstRound.owners.slice();
  const active={...other,state:unfinished,archive:[firstRound]};
  panel.update(active,{round:2,step:0},false);
  check(!$("analysis-run").disabled&&$("analysis-selected").textContent.includes("after scoring"),"Completed rounds available during later round");
  const oldReport=await panel.run();check(oldReport.summary.decisions===12&&eq(oldReport.skippedRounds,[2]),"Only earlier completed round analyzed");
  let release;
  const slow=P.create({moveDisplay,judgeLoader:()=>new Promise(resolve=>{release=resolve;}),yieldControl:()=>Promise.resolve()});
  slow.update(fixture,{round:1,step:1},true);
  const pending=slow.run();await Promise.resolve();check(typeof release==="function","Asynchronous judge loading");
  slow.hide();release(judge);await pending;
  check($("analysis-results").hidden&&$("analysis-selected").children.length===0,"Late result after close ignored");
  const unavailable=P.create({moveDisplay,judgeLoader:async()=>{throw Error("WASM unavailable");},yieldControl:()=>Promise.resolve()});
  $("analysis-judge1").value="0.6";unavailable.update(fixture,{round:1,step:1},true);
  await unavailable.run();
  check($("analysis-status").textContent.includes("WASM unavailable")&&$("analysis-results").hidden&&$("analysis-settings").open,"Unavailable judge never silently replaced and error stays visible");
  // Real reverse-starter and mixed provenance fixture.
  const reverse=E.newGame(S.rng(919),1);
  while(reverse.phase==="act"||reverse.phase==="choose"){
    if(reverse.phase==="act"){const m=E.legalMoves(E.view(reverse,reverse.turn))[0];E.play(reverse,reverse.turn,m.action,m.cards);}
    else E.choose(reverse,1-reverse.pending.actor,0);
  }
  const moves=reverse.events.flatMap((e,i)=>e.player===1?[[1,i+1,i%2?"0.5":"0.6"]]:[]);
  const reversed=I.restore(I.exportGame(["local","0.6"],reverse,[],[],123,null,moves));
  const review=P.create({moveDisplay,judgeLoader:async()=>judge,yieldControl:()=>Promise.resolve()});
  $("analysis-judge1").value="0.5";$("analysis-judge2").value="none";
  review.update({...reversed,seatName:p=>p===1?"Opponent":"You"},{round:1,step:1},true);
  const rr=await review.run();
  check(rr.firstStarter===1&&rr.decisions[0].playerNumber===1&&rr.decisions[0].seat===1,"Reversed starter maps actual player number");
  check($("analysis-rows").children[0].children[1].children[0].textContent==="Opponent · v0.6","Report uses board's name instead of storage seat");
  check(rr.decisions.every(d=>d.actualController===(d.controller==="0.6"?moves.find(m=>m[1]===d.step+1)[2]:"local")),"Report identifies actual evaluator per move");
  check(rr.neuralProvenance[0].fallback>0&&rr.neuralProvenance[0].neural>0&&rr.neuralProvenance[0].unverified===0&&$("analysis-summary-note").textContent.includes("fallback"),"Mixed games explicitly identified in report");
  check(base.decisions.filter(d=>d.controller==="0.6").every(d=>d.actualController===null),"Older neural decisions unverified rather than falsely certified");
  // Neural detailed ranking: same observation-only bridge for browser/CLI.
  const richBot={decide(v){return Glegal(v)[0];},analyze(v){
    check(v.revealedSecrets===null&&v.revealedDiscards===null&&v.revealedDeal===null,"Detailed judge receives no revealed information");
    const ms=Glegal(v),exact=v.used[0].length+v.used[1].length===(v.phase==="choose"?8:7);
    const rank=ms.map((m,i)=>({m,score:1-i/(ms.length+1),...(exact?{outcome:{win:0,continuation:1,loss:0,worlds:4}}:{})}));
    return {move:rank[0].m,mode:exact?"exact-final":"greedy",scoreKind:exact?"expected-value":"neural-value",rank};
  }};
  function Glegal(v){return A.legal(v);}
  const oldNeural=A.neuralJudge({decide:richBot.decide});
  const oldNeuralReport=await A.analyzeMatch(fixture,{judges:[oldNeural]});
  check(oldNeuralReport.decisions.filter(d=>d.legalChoices>1).every(d=>d.judges[0].mode==="recommendation only (older solver)"&&!d.judges[0].rank),"Legacy solver keeps honest recommendation-only mode");
  const richJudge=A.neuralJudge(richBot),richReport=await A.analyzeMatch(fixture,{judges:[richJudge]});
  for(const d of richReport.decisions.filter(d=>d.legalChoices>1)){
    const j=d.judges[0];check(j.rank.length===d.legalChoices&&j.rank[0].score===j.recommendedScore&&j.rank[j.playedRank-1].score===j.playedScore,"Complete neural ranking and played/recommended scores");
    check(j.rank.every((r,i)=>canonical(r.display)&&(!i||j.rank[i-1].score>=r.score)),"Rankings keep score order and sort each displayed move");
    check(!!j.playedOutcome===(j.mode==="exact-final"),"Modeled outcomes only for final decisions");
  }
  globalThis.HanamikojiNeural={loadBrowser:async()=>richBot};
  check((await A.browserJudge("0.6")).analyze===richBot.analyze,"Browser judge exposes native ranking capability");
  require("./minimax.js");
  const richPanel=P.create({moveDisplay,judgeLoader:async()=>richJudge,yieldControl:()=>Promise.resolve(),minimaxFactory:()=>({solve:async()=>({status:"unresolved",reason:"UI fixture"}),close(){}})});
  $("analysis-judge1").value="0.6";$("analysis-judge2").value="none";$("analysis-filter").value="all";
  const richFinal=richReport.decisions.find(d=>d.legalChoices>1&&d.judges[0].mode==="exact-final");
  richPanel.update(fixture,{round:richFinal.round,step:richFinal.step+1},true);
  await richPanel.run();
  const richSelected=$("analysis-selected"),ranking=descendants(richSelected).find(n=>n.className==="analysis-ranking");
  check(ranking&&richSelected.textContent.includes("Expected value:")&&richSelected.textContent.includes("Win / next round / loss:"),"Selected neural result exposes value, mode and exact outcome frequencies");
  check(!descendants($("analysis-rows")).some(n=>n.className==="analysis-ranking"),"Match report stays compact");
  check(ranking.open===true,"Neural-only candidates are expanded by default");
  ranking.fire("toggle");
  const table=descendants(ranking).find(n=>n.className==="analysis-ranking-table");
  check(table&&table.children[1].children.length===richFinal.legalChoices,"Expanded ranking shows every candidate");
  check(table.children[1].children[richFinal.judges[0].playedRank-1].classList.contains("analysis-current"),"Played candidate highlighted");
  check(table.children[1].children.every(row=>row.children.length===4),"Final ranked candidates include modeled outcomes");
  check(ranking.children[0].textContent==="Candidates ("+richFinal.legalChoices+")"&&richSelected.textContent.includes("Perfect info minimax: unresolved"),"Neural candidate table survives unresolved minimax");
  check(eq(table.children[0].children[0].children.map(n=>n.textContent),["Move","v0.6 Rank","v0.6 Value","v0.6 Win / continue / loss"]),"Unresolved minimax does not invent outcomes or lines");
  const neuralHeaders=table.children[0].children[0].children,neuralRows=table.children[1],originalNeural=neuralRows.children.slice();
  check(neuralHeaders[1].attrs["aria-sort"]==="ascending","Neural-only table defaults to rank order");
  neuralHeaders[1].children[0].fire("click");
  check(neuralRows.children.every((row,i)=>row===originalNeural[originalNeural.length-1-i])&&neuralHeaders[1].attrs["aria-sort"]==="descending","Rank click reverses neural-only rows");
  neuralHeaders[2].children[0].fire("click");
  check(neuralRows.children.every((row,i)=>row===originalNeural[i])&&neuralHeaders[2].attrs["aria-sort"]==="descending"&&!neuralHeaders[1].attrs["aria-sort"],"Value sorts numerically and transfers sort state");
  // Combine exact-final frequencies with independently ordered minimax
  // candidates; the recorded move's marker and all values must follow identity.
  const combinedPanel=P.create({moveDisplay,judgeLoader:async()=>richJudge,yieldControl:()=>Promise.resolve(),minimaxFactory:()=>({
    close(){},
    async solve(pos,playedKey){
      const s=pos.state,p=s.phase==="choose"?1-s.pending.actor:s.turn,v=E.view(s,p),ms=A.legal(v);
      const candidates=ms.slice().reverse().map(m=>({key:A.key(v,m),display:A.moveDisplay(v,m),value:0,outcome:"Continue",scores:[{points:6},{points:8}],line:[]}));
      return {status:"checked",classification:"optimal",played:0,best:0,playedKey,counts:{win:0,continue:ms.length,loss:0},candidates};
    }
  })});
  combinedPanel.update(fixture,{round:richFinal.round,step:richFinal.step+1},true);
  const combinedReport=await combinedPanel.run(),combinedDecision=combinedReport.decisions.find(d=>d.round===richFinal.round&&d.step===richFinal.step);
  const lists=descendants($("analysis-selected")).filter(n=>n.className==="analysis-ranking");
  check(lists.length===1,"Only one combined list for exact-final neural and minimax results");
  check(lists[0].open===true,"Combined candidates are expanded by default");
  lists[0].fire("toggle");
  const merged=descendants(lists[0]).find(n=>n.className==="analysis-ranking-table");
  check(eq(merged.children[0].children[0].children.map(n=>n.textContent),["Move","Outcome","Final points","v0.6 Rank","v0.6 Value","v0.6 Win / continue / loss","Line"]),"Combined exact-final table distinguishes minimax and modeled outcomes");
  check(merged.children[1].children.every((row,i)=>{
    const c=combinedDecision.minimax.candidates[i],j=combinedDecision.judges[0],r=j.rank.findIndex(x=>eq(x.display,c.display));
    return row.children[1].textContent==="Continue"&&row.children[3].textContent===String(r+1)&&row.children[4].textContent===(2*j.rank[r].score-1).toFixed(3)&&row.children[5].textContent==="0% / 100% / 0%"&&row.classList.contains("analysis-current")===(c.key===combinedDecision.minimax.playedKey);
  }),"Merged modeled values and played marker match canonical candidate identity");
  const heads=merged.children[0].children[0].children,rows=merged.children[1],original=rows.children.slice();
  lists[0].open=false;lists[0].fire("toggle");
  lists[0].open=true;lists[0].fire("toggle");
  check(descendants(lists[0]).filter(n=>n.className==="analysis-ranking-table").length===1&&rows.children.every((row,i)=>row===original[i]),"Collapsing and reopening retains the same candidate rows");
  check(heads[1].attrs["aria-sort"]==="descending"&&heads.at(-1).children.length===0,"Minimax defaults to descending outcome; Line is not sortable");
  check(heads.slice(0,-1).every(h=>h.children[0].title==="Sort by "+h.textContent+". Click again to reverse."),"All sortable headers use uniform tooltips");
  check(!$("analysis-summary-note").textContent.includes("JSON exports retain"),"Report omits redundant JSON export sentence");
  const ranks=()=>rows.children.map(row=>Number(row.children[3].textContent));
  heads[3].children[0].fire("click");
  check(eq(ranks(),Array.from({length:original.length},(_,i)=>i+1))&&heads[3].attrs["aria-sort"]==="ascending","Combined ranks sorted numerically");
  heads[4].children[0].fire("click");
  check(eq(ranks(),Array.from({length:original.length},(_,i)=>i+1))&&heads[4].attrs["aria-sort"]==="descending","Higher neural values first");
  heads[4].children[0].fire("click");
  check(eq(ranks(),Array.from({length:original.length},(_,i)=>original.length-i)),"Reverse neural values");
  heads[5].children[0].fire("click");
  check(rows.children.every((row,i)=>row===original[i]),"Tied modeled frequencies retain original order");
  heads[0].children[0].fire("click");
  const displays=rows.children.map(row=>renderedGroups(row.children[0]));
  check(displays.every((g,i)=>!i||cmpDisplay({groups:displays[i-1]},{groups:g})<=0),"Move sorting uses numeric suit order");
  check(rows.children.filter(row=>row.classList.contains("analysis-current"))[0]===original.find(row=>row.classList.contains("analysis-current")),"Sorting preserves the played row identity");
  // A missed-win presentation retains the played outcome and candidate
  // counts, without redundantly restating the best outcome.
  require("./minimax.js");
  let coverage="partial";
  const mmPanel=P.create({moveDisplay,yieldControl:()=>Promise.resolve(),minimaxFactory:()=>({
    close(){},
    async solve(pos,playedKey){
      if(coverage==="none")return {status:"unavailable",reason:"UI fixture"};
      if(pos.state.round!==1||pos.state.events.length!==0){
        if(coverage!=="full")return {status:"unresolved",reason:"UI fixture"};
        const p=pos.state.phase==="choose"?1-pos.state.pending.actor:pos.state.turn;
        const ms=A.legal(E.view(pos.state,p));
        const lose=ms.length>1&&pos.state.events.length%2===0;
        return {status:"checked",classification:lose?"all-lose":"optimal",played:lose?-1:0,best:lose?-1:0,counts:{win:0,continue:lose?0:ms.length,loss:lose?ms.length:0},candidates:[]};
      }
      const p=pos.state.turn,v=E.view(pos.state,p),ms=A.legal(v);
      const other=ms.find(m=>A.key(v,m)!==playedKey);
      check(other,"Minimax presentation fixture has an alternative");
      return {status:"checked",classification:"missed-win",played:0,best:1,counts:{win:1,continue:1,loss:ms.length-2},
        candidates:[{key:A.key(v,other),display:A.moveDisplay(v,other),value:1}]};
    }
  })});
  $("analysis-judge1").value="none";$("analysis-judge2").value="none";
  mmPanel.update(fixture,{round:1,step:1},true);
  const mmReport=await mmPanel.run();
  const statValue=label=>$("analysis-stats").children.find(c=>c.children[1].textContent===label)?.children[0].textContent;
  check(statValue("Perfect info minimax")==="1 / "+mmReport.summary.decisions,"Incomplete minimax coverage remains visible");
  check(statValue("Minimax mistakes")==="1","Minimax mistakes displayed independently");
  const mmText=$("analysis-selected").textContent;
  check(mmText.includes("Played: Continue")&&mmText.includes("1 win · 1 continue")&&!mmText.includes("Best:"),"Minimax keeps played result and counts without redundant best label");
  $("analysis-filter").value="minimax";$("analysis-filter").fire("change");
  check($("analysis-rows").children.length===1,"Minimax findings still filter outcome-changing mistakes");
  coverage="full";mmPanel.reset();mmPanel.update(fixture,{round:1,step:1},true);
  const fullReport=await mmPanel.run();
  check(fullReport.summary.minimaxChecked===fullReport.summary.decisions&&statValue("Perfect info minimax")===undefined,"Complete minimax coverage card omitted without changing report data");
  check(statValue("Minimax mistakes")==="1","Minimax mistakes stay visible with complete coverage");
  check(fullReport.decisions.some(d=>d.minimax.classification==="all-lose"&&d.legalChoices>1)&&fullReport.decisions.some(d=>d.minimax.classification==="optimal"&&d.legalChoices>1),"Full coverage fixture includes both excluded non-forced classifications");
  check($("analysis-rows").textContent.includes("All moves lose"),"Lost positions remain visible in the unfiltered report");
  $("analysis-filter").value="minimax";$("analysis-filter").fire("change");
  check($("analysis-rows").children.length===1&&$("analysis-rows").textContent.includes("Missed forced win"),"Minimax findings exclude all-lose and ordinary optimal decisions");
  coverage="none";mmPanel.reset();mmPanel.update(fixture,{round:1,step:1},true);
  const unavailableReport=await mmPanel.run();
  check(statValue("Perfect info minimax")==="0 / "+unavailableReport.summary.decisions,"Zero minimax coverage remains visible");
  console.log("PASS: archived/code/observation checks; "+certificates+" final certificates, "+checkedWorlds+" engine comparisons, "+proven+" missed wins, "+risks+" risk findings; Replay panel navigation, filtering, caching, privacy and cancellation.");
}
module.exports=main().catch(e=>{console.error(e);if(typeof process!=="undefined")process.exitCode=1;throw e;});
