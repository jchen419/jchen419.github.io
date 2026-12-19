"use strict";
// Round-local sure-win/sure-survival certificates, not a playing bot.
// Follow one policy over indistinguishable worlds; allow every legal
// adversarial continuation. No probabilities or expected utilities.
(function(root){
  const check=(x,m)=>{if(!x)throw Error(m);};
  const E=()=>root.Hanamikoji,A=()=>root.HanamikojiAnalysis;
  const actor=s=>s.phase==="choose"?1-s.pending.actor:s.turn;
  const ended=s=>s.phase==="roundEnd"||s.phase==="gameOver";
  const types=ids=>ids.map(E().suitOf).sort((a,b)=>a-b).join("");
  const cmp=(a,b)=>a.localeCompare(b);
  const groups=m=>m.action===4?[m.cards.slice(0,2),m.cards.slice(2)]:[m.cards];
  function canonical(v,m){
    const raw=typeof m==="number"?[v.pending.groups[m]]:groups(m);
    return {action:typeof m==="number"?0:m.action,groups:raw.map(types).sort(cmp)};
  }
  const key=m=>m.action+":"+m.groups.join("|");
  const publicMove=m=>m.action===1||m.action===2?String(m.action):key(m);
  const display=m=>({label:m.action===0?"Take":E().actions[m.action].name,groups:m.groups.map(g=>[...g].map(Number))});
  const describe=m=>{const d=display(m);return d.label+" "+d.groups.map(g=>g.map(i=>E().suits[i].label).join(" ")).join(" | ");};
  function unique(v){
    const ms=new Map(),opts=v.phase==="choose"?v.pending.groups.map((_,i)=>i):E().legalMoves(v);
    for(const m of opts){const c=canonical(v,m);ms.set(key(c),c);}
    return [...ms.values()].sort((a,b)=>a.action-b.action||cmp(key(a),key(b)));
  }
  const used=s=>s.used.map(a=>a.slice().sort().join("")).join("/");
  const pending=s=>s.pending?s.pending.groups.map(types).sort(cmp).join("/"):"";
  function observation(s,p){
    return [s.phase,s.turn,used(s),s.table.map(types).join("/"),s.hands.map(h=>h.length).join("/"),
      s.deck.length,types(s.hands[p]),types(s.secret[p]),pending(s)].join("|");
  }
  // Owners are constant until scoring. Discards/unused cards are inert.
  // Distinct past observation paths are never merged; the set of current
  // possible states is sufficient for future one-sided guarantees.
  function worldKey(s){
    return [s.phase,s.turn,used(s),s.table.map(types).join("/"),s.hands.map(types).join("/"),
      s.secret.map(types).join("/"),s.deck.map(E().suitOf).join(""),pending(s),ended(s)?String(s.winner):""].join("|");
  }
  function moves(s){
    const p=actor(s);return unique({phase:s.phase,player:p,turn:s.turn,hand:s.hands[p],used:s.used,pending:s.pending});
  }
  function advance(s,m){
    const p=actor(s),t={...s,hands:s.hands.map(a=>a.slice()),table:s.table.map(a=>a.slice()),
      secret:s.secret.map(a=>a.slice()),discard:s.discard.map(a=>a.slice()),used:s.used.map(a=>a.slice()),
      deck:s.deck.slice(),draws:[[],[]],events:[]};
    if(m.action===0){
      const i=s.pending.groups.findIndex(g=>types(g)===m.groups[0]);
      check(i>=0,"Illegal response");E().choose(t,p,i);
    }else{
      const h=s.hands[p].slice(),cards=m.groups.join("").split("").map(Number).map(suit=>{
        const i=h.findIndex(id=>E().suitOf(id)===suit);check(i>=0,"Illegal information-set action");return h.splice(i,1)[0];
      });
      E().play(t,p,m.action,cards);
    }
    return t;
  }
  const model={actor,moves,advance,key:worldKey,observation,publicMove,
    terminal:(s,p,target)=>ended(s)?(target==="win"?s.winner===p:s.winner!==1-p):null};

  // Enumerate current suit-level completions, as in v0.4 without behavioral
  // inference. All earlier public cards remain on the table/pending. Past
  // private opponent draws can be scheduled to realize any legal current
  // allocation: order spent cards by past action, then remaining hand, and
  // allocate initial six and draws in order. Every action's prefix cost fits.
  // Discarded cards and unused card are inert; collapse their assignments.
  function stateFrom(v,hand,secret,deck,dead){
    const p=v.player,q=1-p,hands=[],secrets=[],discard=[];
    hands[p]=v.hand.slice();hands[q]=hand.slice();
    secrets[p]=v.secret.slice();secrets[q]=secret.slice();
    discard[p]=v.discard.slice();discard[q]=dead.slice(0,v.discardSizes[q]);
    return {round:v.round,starter:v.starter,turn:v.turn,owners:v.owners.slice(),
      hands,secret:secrets,discard,deck:deck.slice(),removed:dead.at(-1),
      used:v.used.map(a=>a.slice()),table:v.table.map(a=>a.slice()),
      pending:v.pending?{...v.pending,groups:v.pending.groups.map(g=>g.slice())}:null,
      phase:v.phase,winner:null,events:[],draws:[[],[]]};
  }
  function enumerate(v,maxWorlds){
    const p=v.player,q=1-p,known=[...v.hand,...v.secret,...v.discard,...v.table.flat(),...(v.pending?v.pending.groups.flat():[])];
    const set=new Set(known),pool=Array.from({length:21},(_,i)=>i).filter(i=>!set.has(i));
    check(set.size===known.length,"Invalid observation: duplicate cards");
    const nh=v.handSizes[q],ns=v.secretSizes[q],nd=v.deckSize,dead=v.discardSizes[q]+1;
    check(pool.length===nh+ns+nd+dead,"Invalid observation: card conservation");
    const worlds=[];let complete=true;
    function walk(left,path){
      if(!complete)return;
      const j=path.length;
      if(j===nh+ns+nd){
        if(worlds.length===maxWorlds){complete=false;return;}
        worlds.push(stateFrom(v,path.slice(0,nh),path.slice(nh,nh+ns),path.slice(nh+ns),left));return;
      }
      const seen=new Set();
      for(let i=0;i<left.length;i++){
        const id=left[i],s=E().suitOf(id);
        if(seen.has(s)||(j>0&&j<nh&&s<E().suitOf(path[j-1])))continue;
        seen.add(s);walk(left.slice(0,i).concat(left.slice(i+1)),path.concat(id));
        if(!complete)return;
      }
    }
    walk(pool,[]);check(worlds.length>0,"No feasible worlds");return {worlds,complete};
  }
  const exhausted=Symbol("search budget");
  function budget(limit){return {limit,nodes:0,tick(){if(this.nodes>=this.limit)throw exhausted;this.nodes++;}};}
  function bounded(f,b){try{return {value:f(),nodes:b.nodes};}catch(e){if(e!==exhausted)throw e;return {value:null,nodes:b.nodes};}}

  // At adversary nodes, union ALL transitions producing the same observed
  // event and next observation, notably different Secrets or Trade-offs.
  // At own nodes choose ONE move for the entire information set.
  // Universal adversary branching is exact for sure guarantees: a failing
  // path can be realized by an observation-based opponent policy in that
  // world, so no equilibrium computation is necessary.
  function beliefSearch(M,worlds,me,target,first,limit){
    const b=budget(limit),memo=new Map();
    function after(ws,forced){
      const partitions=new Map();
      for(const s of ws){
        const ms=forced===null?M.moves(s):[forced];
        for(const m of ms){
          b.tick();const t=M.advance(s,m),end=M.terminal(t,me,target);
          if(end===false)return false;if(end===true)continue;
          const o=M.publicMove(m)+"#"+M.observation(t,me),k=M.key(t);
          if(!partitions.has(o))partitions.set(o,new Map());
          partitions.get(o).set(k,t);
        }
      }
      for(const part of partitions.values())if(!solve([...part.values()]))return false;
      return true;
    }
    function solve(ws){
      const k=JSON.stringify(ws.map(M.key).sort());if(memo.has(k))return memo.get(k);
      const p=M.actor(ws[0]);check(ws.every(s=>M.actor(s)===p),"Inconsistent observation partition");
      let value;
      if(p!==me)value=after(ws,null);
      else{value=false;for(const m of M.moves(ws[0]))if(after(ws,m)){value=true;break;}}
      memo.set(k,value);return value;
    }
    return bounded(()=>after(worlds,first),b);
  }
  // Fixed-world perfect-information minimax, a separate bounded oracle.
  // An oracle failure refutes a guarantee; its success cannot prove one.
  function perfectSearch(M,s,me,target,first,limit,memo){
    const b=budget(limit);
    function solve(t){
      const end=M.terminal(t,me,target);if(end!==null)return end;
      const k=M.key(t);if(memo.has(k))return memo.get(k);
      const desired=M.actor(t)===me;let value=!desired;
      for(const m of M.moves(t)){b.tick();if(solve(M.advance(t,m))===desired){value=desired;break;}}
      memo.set(k,value);return value;
    }
    return bounded(()=>{b.tick();return solve(M.advance(s,first));},b);
  }
  function analyze(v,{maxWorlds=256,maxNodes=5000,oracleNodes=1500}={},actualWorld=null){
    check(Number.isSafeInteger(maxWorlds)&&maxWorlds>=1,"maxWorlds must be a positive integer");
    check(Number.isSafeInteger(maxNodes)&&maxNodes>=1,"maxNodes must be a positive integer");
    check(Number.isSafeInteger(oracleNodes)&&oracleNodes>=0,"oracleNodes must be a nonnegative integer");
    check(v&&(v.phase==="act"||v.phase==="choose")&&v.player===(v.phase==="act"?v.turn:1-v.pending.actor),"Expected acting player's observation");
    check(v.revealedDeal==null&&v.revealedSecrets==null&&v.revealedDiscards==null&&v.revealedUnused==null,"Expected unrevealed observation");
    const {worlds,complete}=enumerate(v,maxWorlds),me=v.player,enumerated=worlds.length;
    if(actualWorld){
      check(observation(actualWorld,me)===observation(worlds[0],me),"Actual world inconsistent with observation");
      const found=worlds.some(w=>worldKey(w)===worldKey(actualWorld));
      check(!complete||found,"Actual world absent from exhaustive enumeration");
      if(!found)worlds.push(actualWorld);
    }
    const oracleMemo={win:new Map(),survival:new Map()},oracleWorld=actualWorld??worlds[0];
    function prove(m,target){
      let on=0;
      if(oracleNodes){
        const r=perfectSearch(model,oracleWorld,me,target,m,oracleNodes,oracleMemo[target]);on=r.nodes;
        if(r.value===false)return {status:"disproven",reason:actualWorld?"actual-world-perfect-information-counterexample":"feasible-world-perfect-information-counterexample",nodes:0,oracleNodes:on};
      }
      const r=beliefSearch(model,worlds,me,target,m,maxNodes);
      const status=r.value===false?"disproven":r.value===true&&complete?"proven":"unresolved";
      return {status,reason:r.value===false?"adversarial-information-set-search":r.value===null?"node-limit":complete?"exhaustive-information-set-search":"world-limit",nodes:r.nodes,oracleNodes:on};
    }
    const candidates=unique(v).map(m=>{
      const survival=prove(m,"survival");
      const win=survival.status==="disproven"?{status:"disproven",reason:"survival-disproven",nodes:0,oracleNodes:0}:prove(m,"win");
      const safe=win.status==="proven"&&survival.status!=="proven"?{...survival,status:"proven",reason:"win-proven"}:survival;
      return {key:key(m),move:describe(m),display:display(m),win,survival:safe};
    });
    return {method:"adversarial information-set sure outcomes",worldsEnumerated:enumerated,worldsUsed:worlds.length,enumerationComplete:complete,candidates};
  }
  function analyzeObservation(v,limits={}){return analyze(v,limits);}
  function actualState(match,r,step,v){
    const f=match.replay.get(r.round,step,v.player,false),o=f.bot;
    check(f.canReveal&&o,"Actual-world witness requires a completed round");
    const chronological=Array.from({length:8},(_,i)=>r.draws[(r.starter+i)%2][Math.floor(i/2)]);
    const deck=chronological.slice(8-v.deckSize).reverse();
    return stateFrom(v,o.hand,o.secret,deck,[...o.discard,r.removed]);
  }
  function played(v,r,e){
    if(e.kind==="choice"){const i=v.pending.groups.findIndex(g=>types(g)===types(e.taken));check(i>=0,"Recorded choice absent");return canonical(v,i);}
    return canonical(v,{action:e.action,cards:e.kind==="hidden"?(e.action===1?r.secret:r.discard)[e.player]:e.groups.flat()});
  }
  function analyzeMatch(match,options={}){
    check(A()&&root.HanamikojiSave,"Load game-analysis.js and match-save.js");
    const {round=null,step=null,onDecision=null,...limits}=options;
    check(round===null||Number.isInteger(round)&&round>0,"Invalid round");
    check(step===null||Number.isInteger(step)&&step>0,"Invalid step");
    const snapshot=A().completed(match),decisions=[];
    for(const r of snapshot.records){
      if(round!==null&&round!==r.round)continue;
      r.events.forEach((e,i)=>{
        if(e.kind==="score"||(step!==null&&step!==i+1))return;
        const v=match.replay.get(r.round,i,e.player,false).human;
        const result=analyze(v,limits,actualState(match,r,i,v));
        const selected=result.candidates.find(c=>c.key===key(played(v,r,e)));
        check(selected,"Recorded move not found");
        const winning=result.candidates.filter(c=>c.win.status==="proven").map(c=>c.move);
        const surviving=result.candidates.filter(c=>c.survival.status==="proven").map(c=>c.move);
        const classification=winning.length&&selected.win.status==="disproven"?"missed-guaranteed-win":
          surviving.length&&selected.survival.status==="disproven"?"missed-guaranteed-survival":"no-proven-missed-guarantee";
        const d={round:r.round,step:i+1,seat:e.player,played:selected.move,classification,winning,surviving,...result};
        decisions.push(d);if(onDecision)onDecision(d);
      });
    }
    return {method:"round-local sure-outcome certificates",players:snapshot.players,skippedRounds:snapshot.skippedRounds,decisions};
  }
  const api=Object.freeze({analyzeObservation,analyzeMatch,enumerate,beliefSearch,perfectSearch,model});
  root.HanamikojiGuarantees=api;
  if(typeof module==="object"&&module.exports)module.exports=api;
})(globalThis);

if(typeof require==="function"&&typeof module==="object"&&require.main===module){
  try{
    const fs=require("node:fs"),args=process.argv.slice(2);
    if(!args.length||args.includes("--help"))console.log("node outcome-certificates.js CODE_OR_FILE [--round N] [--step N] [--worlds N] [--nodes N] [--oracle-nodes N]\nUse - for stdin; step is the 1-based decision/event index. Only completed rounds are analyzed.");
    else{
      const input=args.shift(),options={};
      while(args.length){
        const flag=args.shift(),k={"--round":"round","--step":"step","--worlds":"maxWorlds","--nodes":"maxNodes","--oracle-nodes":"oracleNodes"}[flag];
        if(!k||!args.length)throw Error("Unknown or missing option: "+flag);options[k]=Number(args.shift());
      }
      require("./engine.js");require("./replay.js");require("./match-save.js");require("./turn-codec.js");require("./game-analysis.js");
      const code=input==="-"?fs.readFileSync(0,"utf8"):fs.existsSync(input)?fs.readFileSync(input,"utf8"):input;
      const match=globalThis.HanamikojiTurnCodec.readGame(code);
      if(!match)throw Error("Expected a valid v2 or v3 game code");
      console.log(JSON.stringify(module.exports.analyzeMatch(match,options),null,2));
    }
  }catch(e){console.error(e.message);process.exitCode=1;}
}
