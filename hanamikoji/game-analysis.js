"use strict";
// Shared analysis core: replay observations, independent judges, exact final-decision checks.
// No judge sees revealed cards or the opponent's private observation.
(function(root){
  const E=()=>root.Hanamikoji, S=()=>root.HanamikojiSave;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const check=(ok,m)=>{if(!ok)throw Error(m);};
  const types=cards=>cards.map(id=>E().suitOf(id)).sort((a,b)=>a-b).join(",");
  // Canonical display order is the board's suit order, not physical deal
  // order. Never sort the move's original arrays in place. The same offer
  // group order is used for its outcome rows so the i-th value still
  // describes the opponent taking the i-th displayed card/pair.
  function compareLists(a,b){
    for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i];
    return a.length-b.length;
  }
  const orderedCards=cards=>cards.slice().sort((a,b)=>E().suitOf(a)-E().suitOf(b));
  function groups(m){
    const raw=m.action===4?[m.cards.slice(0,2),m.cards.slice(2)]:m.cards.map(id=>[id]);
    return raw.map(orderedCards).sort((a,b)=>compareLists(a.map(E().suitOf),b.map(E().suitOf)));
  }
  function compareDisplays(a,b){
    const action=d=>d.label==="Take"?0:E().actions.findIndex(x=>x?.name===d.label);
    const diff=action(a)-action(b);
    if(diff)return diff;
    for(let i=0;i<Math.min(a.groups.length,b.groups.length);i++){
      const diff=compareLists(a.groups[i],b.groups[i]);if(diff)return diff;
    }
    return a.groups.length-b.groups.length;
  }
  function key(v,m){
    if(typeof m==="number"){
      check(v.pending&&v.pending.groups[m],"Invalid response index");
      return "take:"+types(v.pending.groups[m]);
    }
    check(m&&m.action>=1&&m.action<=4&&Array.isArray(m.cards),"Invalid action");
    return m.action+":"+(m.action===4?groups(m).map(types).sort().join("|"):types(m.cards));
  }
  // Structured suit groups for the browser, alongside the existing text
  // representation for CLI reports and JSON consumers. No physical IDs needed.
  function moveDisplay(v,m){
    const cards=typeof m==="number"?[orderedCards(v.pending.groups[m])]:m.action===4?groups(m):[orderedCards(m.cards)];
    return {label:typeof m==="number"?"Take":E().actions[m.action].name,groups:cards.map(g=>g.map(E().suitOf))};
  }
  function describe(v,m){
    const d=moveDisplay(v,m);
    return d.label+" "+d.groups.map(g=>g.map(i=>E().suits[i].label).join(" ")).join(" | ");
  }
  function legal(v){return E().decisionMoves(v);}
  function playedMove(v,r,e){
    if(e.kind==="choice"){
      const i=v.pending.groups.findIndex(g=>g.length===e.taken.length&&g.every((id,j)=>id===e.taken[j]));
      check(i>=0,"Recorded response not in offer");return i;
    }
    if(e.kind==="hidden")return {action:e.action,cards:(e.action===1?r.secret:r.discard)[e.player].slice()};
    check(e.kind==="offer","Unexpected event: "+e.kind);
    return {action:e.action,cards:e.groups.flat()};
  }
  function isFinal(v){
    const n=v.used[0].length+v.used[1].length;
    return v.phase==="choose"?n===8:v.phase==="act"&&n===7;
  }
  // Final decision only. Enumerate a conservative superset of opponent Secret
  // suits consistent with currently known card counts, and all immediate replies.
  // The actual revealed Secret is a feasible counterexample, never a basis for
  // certifying the guarantee or part of the judge's observation.
  function finalProof(v,ms,played,actualSecret){
    if(!isFinal(v))return {status:"not-checked",reason:"earlier decision"};
    const p=v.player,q=1-p,engine=E(),known=[...v.hand,...v.table.flat(),...v.secret,...v.discard,...(v.pending?v.pending.groups.flat():[])];
    const k=engine.counts(known),pool=engine.suits.map((s,i)=>s.value-k[i]);
    check(pool.every(n=>n>=0),"Invalid unseen-card multiset");
    check(v.secretSizes[q]===1||v.secretSizes[q]===0,"Invalid Secret count");
    const secrets=v.secretSizes[q]===1?pool.flatMap((n,i)=>n>0?[i]:[]):[null];
    check(secrets.length>0,"No possible hidden Secret");
    check(secrets.includes(actualSecret),"Recorded Secret not in observation-consistent superset");
    const mine=engine.counts(v.table[p].concat(v.secret)),theirs=engine.counts(v.table[q]);
    function outcomes(m,secret){
      const branches=[];
      if(typeof m==="number"){
        branches.push([v.pending.groups[m],v.pending.groups.filter((_,i)=>i!==m).flat()]);
      }else if(m.action===1)branches.push([m.cards,[]]);
      else if(m.action===2)branches.push([[],[]]);
      else{
        const g=groups(m);
        for(let j=0;j<g.length;j++)branches.push([g.filter((_,i)=>i!==j).flat(),g[j]]);
      }
      return branches.map(([a,b])=>{
        const aa=engine.counts(a),bb=engine.counts(b);
        const owners=v.owners.map((old,i)=>{
          const d=mine[i]+aa[i]-theirs[i]-bb[i]-(secret===i?1:0);
          return d>0?p:d<0?q:old;
        });
        const winner=engine.winnerOf(engine.score(owners));
        return winner===null?0:winner===p?1:-1;
      });
    }
    const candidates=ms.map(m=>{
      const rows=secrets.map(s=>({secret:s===null?null:engine.suits[s].label,outcomes:outcomes(m,s)}));
      const values=rows.flatMap(r=>r.outcomes);
      return {move:describe(v,m),display:moveDisplay(v,m),key:key(v,m),guaranteedWin:values.every(x=>x===1),guaranteedSurvival:values.every(x=>x>=0),possibleOutcomes:[...new Set(values)].sort(),rows};
    });
    if(played==null){
      candidates.sort((a,b)=>compareDisplays(a.display,b.display));
      return {status:"checked",possibleSecrets:secrets.map(s=>s===null?null:engine.suits[s].label),candidates};
    }
    const chosen=candidates.find(c=>c.key===key(v,played));check(chosen,"Actual move missing from proof candidates");
    const witness=outcomes(played,actualSecret),canLose=witness.includes(-1),canContinue=witness.includes(0);
    const win=candidates.find(c=>c.key!==chosen.key&&c.guaranteedWin);
    const safe=candidates.find(c=>c.key!==chosen.key&&c.guaranteedSurvival);
    let classification="no-proof-found",alternative=null,alternativeDisplay=null;
    if(win&&canLose){classification="missed-guaranteed-win";alternative=win.move;alternativeDisplay=win.display;}
    else if(win&&canContinue){classification="missed-immediate-win";alternative=win.move;alternativeDisplay=win.display;}
    else if(safe&&canLose){classification="risked-immediate-loss";alternative=safe.move;alternativeDisplay=safe.display;}
    // Sort the unranked certificate only after choosing the alternative.
    // Keep the original legal move order and all evaluator tie-breaking.
    candidates.sort((a,b)=>compareDisplays(a.display,b.display));
    return {status:"checked",classification,alternative,alternativeDisplay,playedKey:chosen.key,possibleSecrets:secrets.map(s=>s===null?null:engine.suits[s].label),
      actualWorldWitness:{secret:actualSecret===null?null:engine.suits[actualSecret].label,playedOutcomes:witness},candidates};
  }
  function decisionSeed(seed,round,step,player){
    return (seed^Math.imul(round,0x9e3779b9)^Math.imul(step+1,0x85ebca6b)^player)>>>0;
  }
  async function judgeDecision(v,ms,played,judge,seed){
    const observation=clone(v),rng=S().rng(seed);
    let a,m;
    if(typeof judge.analyze==="function"){a=await judge.analyze(observation,rng);m=a.move;}
    else if(typeof judge.decide==="function")m=await judge.decide(observation,rng);
    else m=await (v.phase==="choose"?judge.choose(observation,rng):judge.move(observation,rng));
    const mk=key(v,m),pk=played==null?null:key(v,played);check(ms.some(x=>key(v,x)===mk),"Judge returned an illegal move: "+judge.name);
    const result={name:judge.name,recommended:describe(v,m),recommendedDisplay:moveDisplay(v,m),...(pk!==null?{agrees:mk===pk}:{}),mode:a?.mode??judge.mode??"recommendation only"};
    if(Array.isArray(a?.rank)){
      const r=a.rank.find(x=>key(v,x.m)===mk),p=a.rank.find(x=>key(v,x.m)===pk);
      // Scores are judge-specific utility units, not necessarily win probabilities.
      if(Number.isFinite(r?.score)){
        if(pk===null)result.recommendedScore=r.score;
        else if(Number.isFinite(p?.score)){result.recommendedScore=r.score;result.playedScore=p.score;result.rawScoreDifference=r.score-p.score;}
      }
      if(["neural-value","expected-value"].includes(a.scoreKind)){
        // Neural rankings are exhaustive at the suit-equivalent move level.
        // Retain full precision and distinguish modeled final outcomes from
        // the independent adversarial proof certificates.
        const keys=a.rank.map(x=>key(v,x.m)),legalKeys=new Set(ms.map(x=>key(v,x)));
        check(keys.length===legalKeys.size&&new Set(keys).size===keys.length&&keys.every(k=>legalKeys.has(k))&&keys[0]===mk&&(pk===null||p)&&r,"Incomplete neural ranking");
        result.scoreKind=a.scoreKind;
        if(pk!==null)result.playedRank=keys.indexOf(pk)+1;
        result.rank=a.rank.map(x=>({move:describe(v,x.m),display:moveDisplay(v,x.m),score:x.score,...(x.outcome?{outcome:{...x.outcome}}:{})}));
        if(r.outcome&&(pk===null||p?.outcome)){result.recommendedOutcome={...r.outcome};if(p?.outcome)result.playedOutcome={...p.outcome};}
      }
    }
    return result;
  }
  function completed(match){
    // Only completed rounds enter an analysis snapshot. Never consult private
    // cards or events from the live, unscored round.
    const views=match.archive.slice();
    const done=match.state.phase==="roundEnd"||match.state.phase==="gameOver";
    if(done)views.push(E().view(match.state,0));
    const neuralMoves=(match.neuralMoves??[]).filter(m=>views.some(v=>v.round===m[0])).map(m=>m.slice());
    const firstStarter=views[0]?.starter??(match.state.starter^((match.state.round-1)%2));
    const numberFirst=match.playerNumber?Number(match.playerNumber(0)!==1):match.players[0]===match.players[1]?0:firstStarter;
    return {players:match.players.slice(),neuralMoves,firstStarter,numberFirst,winner:match.state.winner,skippedRounds:done?[]:[match.state.round],
      records:views.map(v=>{
        check(v.revealedDeal&&v.events.at(-1)?.kind==="score","Expected completed round");
        return {round:v.round,starter:v.starter,initialHands:clone(v.revealedDeal.initialHands),draws:clone(v.revealedDeal.draws),
          secret:clone(v.revealedSecrets),discard:clone(v.revealedDiscards),removed:v.revealedUnused,events:clone(v.events)};
      })};
  }
  function snapshotKey(match){return JSON.stringify(completed(match));}
  async function analyzeMatch(match,{judges=[],seed=20261217,onDecision=null,cancelled=()=>false,minimax=null}={}){
    const engine=E(),snapshot=completed(match),inputs=[],decisions=[];
    for(const r of snapshot.records){
      for(let step=0;step<r.events.length;step++){
        const event=r.events[step];if(event.kind==="score")continue;
        const p=event.player,frame=match.replay.get(r.round,step,p,false),v=frame?.human;
        check(frame?.canReveal&&v&&(v.phase==="act"||v.phase==="choose")&&v.player===p,"Missing completed pre-decision observation");
        check(v.revealedSecrets===null&&v.revealedDiscards===null&&v.revealedDeal===null&&v.revealedUnused===null,"Unexpected revealed information");
        const ms=legal(v),played=playedMove(v,r,event),pk=key(v,played);
        check(ms.some(m=>key(v,m)===pk),"Recorded move is not legal");
        const oppSecret=r.secret[1-p],actualSecret=oppSecret.length?engine.suitOf(oppSecret[0]):null;
        inputs.push({v:clone(v),ms,played,actualSecret,round:r.round,step,p,position:minimax?root.HanamikojiMinimax.capture(match,r,step):null});
      }
    }
    // All inputs captured before awaiting a judge. Live play cannot change them.
    for(const {v,ms,played,actualSecret,round,step,p,position} of inputs){
      if(cancelled())return null;
      const d={round,step,seat:p,controller:snapshot.players[p],actualController:S().actualController(snapshot.players[p],snapshot.neuralMoves,round,step+1,match.replay,p),playerNumber:p===snapshot.numberFirst?1:2,played:describe(v,played),playedDisplay:moveDisplay(v,played),legalChoices:ms.length,proof:finalProof(v,ms,played,actualSecret),judges:[]};
      if(minimax){
        d.minimax=await minimax(position,key(v,played));
        if(cancelled())return null;
      }
      for(const judge of judges){
        if(cancelled())return null;
        if(ms.length===1)d.judges.push({name:judge.name,recommended:describe(v,ms[0]),recommendedDisplay:moveDisplay(v,ms[0]),agrees:true,mode:"forced"});
        else d.judges.push(await judgeDecision(v,ms,played,judge,decisionSeed(seed,round,step,p)));
      }
      if(cancelled())return null;
      decisions.push(d);if(onDecision)await onDecision(d,decisions.length,inputs.length);
    }
    if(cancelled())return null;
    const checked=decisions.filter(d=>d.proof.status==="checked");
    return {players:snapshot.players,firstStarter:snapshot.firstStarter,neuralProvenance:S().neuralSummary(snapshot.players,snapshot.records,snapshot.neuralMoves,match.replay),winner:snapshot.winner,seed,skippedRounds:snapshot.skippedRounds,summary:{decisions:decisions.length,nonForced:decisions.filter(d=>d.legalChoices>1).length,
      ...(minimax?{minimaxChecked:decisions.filter(d=>d.minimax?.status==="checked").length,minimaxMistakes:decisions.filter(d=>d.minimax?.status==="checked"&&d.minimax.played<d.minimax.best).length}:{}),
      finalProofsChecked:checked.length,missedGuaranteedWins:checked.filter(d=>d.proof.classification==="missed-guaranteed-win").length,
      missedImmediateWins:checked.filter(d=>d.proof.classification==="missed-immediate-win").length,
      riskedImmediateLoss:checked.filter(d=>d.proof.classification==="risked-immediate-loss").length,
      judges:judges.map((judge,i)=>({name:judge.name,agreements:decisions.filter(d=>d.legalChoices>1&&d.judges[i].agrees).length,disagreements:decisions.filter(d=>d.legalChoices>1&&!d.judges[i].agrees).length}))},decisions};
  }
  // Single-position analysis deliberately has no played move. The exact
  // solver receives the known hypothetical deal; judges see only E.view.
  async function analyzePosition(state,{judges=[],seed=20261217,cancelled=()=>false,minimax=null}={}){
    const s=clone(state),p=s.phase==="act"?s.turn:s.phase==="choose"?1-s.pending.actor:null;
    check(p!==null,"No decision at this position");
    const v=E().view(s,p),ms=legal(v),secret=s.secret[1-p];
    check(v.revealedSecrets===null&&v.revealedDiscards===null&&v.revealedDeal===null&&v.revealedUnused===null,"Unexpected revealed information");
    const result={round:s.round,step:s.events.length,seat:p,legalChoices:ms.length,moves:ms.map(m=>({key:key(v,m),display:moveDisplay(v,m)})),proof:finalProof(v,ms,null,secret.length?E().suitOf(secret[0]):null),judges:[]};
    if(minimax){
      result.minimax=await minimax(root.HanamikojiMinimax.fromState(s),null);
      if(cancelled())return null;
    }
    for(const judge of judges){
      if(cancelled())return null;
      result.judges.push(ms.length===1?{name:judge.name,recommended:describe(v,ms[0]),recommendedDisplay:moveDisplay(v,ms[0]),mode:"forced"}:await judgeDecision(v,ms,null,judge,decisionSeed(seed,s.round,s.events.length,p)));
    }
    return cancelled()?null:result;
  }
  function analyzeGame(code,options){return analyzeMatch(root.HanamikojiIO.restore(code),options);}
  function neuralJudge(bot){
    return {name:"Neural v0.6",decide:bot.decide,...(typeof bot.analyze==="function"?{analyze:bot.analyze}:{mode:"recommendation only (older solver)"})};
  }
  async function browserJudge(version){
    if(version==="0.6"){
      // Never substitute another bot for the neural judge.
      const b=await root.HanamikojiNeural.loadBrowser();
      return neuralJudge(b);
    }
    const b=root["HanamikojiBotV"+version.replace(".","")];
    check(b,"Unknown judge: "+version);return b;
  }
  const api=Object.freeze({analyzeGame,analyzeMatch,analyzePosition,completed,snapshotKey,browserJudge,neuralJudge,finalProof,legal,key,describe,moveDisplay});
  root.HanamikojiAnalysis=api;
  if(typeof module==="object"&&module.exports)module.exports=api;
})(globalThis);

// The same core remains usable from a game-code CLI.
if(typeof require==="function"&&typeof module==="object"&&require.main===module){
  (async()=>{
    const fs=require("node:fs"),path=require("node:path");
    const args=process.argv.slice(2);let input,versions="0.5",seed=20261217;
    for(let i=0;i<args.length;i++){
      if(args[i]==="--judge")versions=args[++i];
      else if(args[i]==="--seed")seed=Number(args[++i]);
      else if(input===undefined)input=args[i];else throw Error("Unexpected argument: "+args[i]);
    }
    if(!input||input==="--help"){
      console.log("node game-analysis.js CODE_OR_FILE [--judge none|0.1,0.2,0.3,0.4,0.5,0.6] [--seed N]\nUse - to read a game code from stdin. JSON report goes to stdout.");return;
    }
    if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error("Invalid seed");
    if(typeof versions!=="string")throw Error("Missing judge version");
    require("./engine.js");require("./replay.js");require("./match-save.js");require("./turn-codec.js");require("./online-game.js");require("./match-io.js");
    const judges=[];
    if(versions!=="none"){
      require("./bot-v0.1.js");require("./bot-v0.2.js");require("./bot-v0.3.js");require("./bot-v0.4.js");require("./bot-v0.5.js");
      for(const version of [...new Set(versions.split(","))]){
        if(version==="0.6"){
          const A=require("./neural/adapter.js"),factory=require("./neural/solver.js");
          const weights=A.readWeightsScript(fs.readFileSync(path.join(__dirname,"neural/net3-weights.js"),"utf8"));
          const bot=await A.create(factory,weights);judges.push(module.exports.neuralJudge(bot));
        }else judges.push(await module.exports.browserJudge(version));
      }
    }
    const code=input==="-"?fs.readFileSync(0,"utf8"):fs.existsSync(input)?fs.readFileSync(input,"utf8"):input;
    const result=await module.exports.analyzeGame(code,{judges,seed});
    console.log(JSON.stringify(result,null,2));
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
