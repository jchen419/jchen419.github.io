"use strict";
// Completed-round perfect-information analysis. No gameplay callers.
(function(root){
  const E=()=>root.Hanamikoji,A=()=>root.HanamikojiAnalysis;
  const check=(x,m)=>{if(!x)throw Error(m);};
  const clone=x=>JSON.parse(JSON.stringify(x));
  const pack=ids=>ids.reduce((a,id)=>a+(1<<(3*E().suitOf(id))),0);
  const margin=s=>0x5555555+s.table[0].concat(s.secret[0]).reduce((a,id)=>a+(1<<(4*E().suitOf(id))),0)-s.table[1].concat(s.secret[1]).reduce((a,id)=>a+(1<<(4*E().suitOf(id))),0);
  const mask=used=>used.reduce((m,a)=>m^(1<<(a-1)),15);
  const actor=s=>s.phase==="choose"?1-s.pending.actor:s.turn;
  const types=x=>Array.from({length:7},(_,i)=>Array((x>>>(3*i))&7).fill(i)).flat();
  const outcome=v=>v===1?"Win":v===0?"Continue":"Loss";
  function capture(match,r,step){
    const f=match.replay.get(r.round,step,0,false),v=f?.human,o=f?.bot;
    check(f?.canReveal&&o&&(v.phase==="act"||v.phase==="choose"),"Minimax requires a completed round and a decision");
    const chronological=Array.from({length:8},(_,i)=>r.draws[(r.starter+i)%2][Math.floor(i/2)]);
    const seen=8-v.deckSize;
    const s={round:r.round,starter:r.starter,turn:v.turn,owners:v.owners,hands:[v.hand,o.hand],
      deck:chronological.slice(seen).reverse(),removed:r.removed,used:v.used,table:v.table,
      secret:[v.secret,o.secret],discard:[v.discard,o.discard],pending:v.pending,phase:v.phase,winner:null,
      events:r.events.slice(0,step),initialHands:r.initialHands,
      draws:[0,1].map(p=>r.draws[p].slice(0,chronological.slice(0,seen).filter((_,i)=>(r.starter+i)%2===p).length))};
    return {state:clone(s),draws:r.draws.map(d=>d.map(E().suitOf))};
  }
  // Hypothetical nodes already contain the complete physical state. Derive
  // the four draws per seat from draws already made and the retained deck.
  function fromState(state){
    const s=clone(state);
    check(s.phase==="act"||s.phase==="choose","Expected a decision position");
    const draws=s.draws.map(d=>d.map(E().suitOf));
    let seen=draws[0].length+draws[1].length;
    check(seen+s.deck.length===8,"Inconsistent remaining draw order");
    for(const id of s.deck.slice().reverse())draws[(s.starter+seen++)%2].push(E().suitOf(id));
    check(draws.every(d=>d.length===4),"Incomplete round draw sequence");
    return {state:s,draws};
  }
  function input({state:s,draws}){
    const gs=s.pending?.groups??[];
    return [pack(s.hands[0]),pack(s.hands[1]),margin(s),mask(s.used[0]),mask(s.used[1]),s.turn,gs.length,
      ...Array.from({length:3},(_,i)=>gs[i]?pack(gs[i]):0),...s.owners.map(o=>o??-1),...draws.flat()];
  }
  // Materialize a suit-level decision against the exact physical hand.
  function materialize(s,action,groups){
    const p=actor(s);
    if(action===0){
      check(s.phase==="choose","Expected pending offer");
      const wanted=groups[0].join(",");
      const i=s.pending.groups.findIndex(g=>g.map(E().suitOf).sort((a,b)=>a-b).join(",")===wanted);
      check(i>=0,"Variation response unavailable");return i;
    }
    check(s.phase==="act","Expected action");
    const h=s.hands[p].slice(),cards=groups.flat().map(suit=>{
      const i=h.findIndex(id=>E().suitOf(id)===suit);check(i>=0,"Variation card unavailable");return h.splice(i,1)[0];
    });
    return {action,cards};
  }
  function apply(s,m){
    const p=actor(s);
    if(typeof m==="number")E().choose(s,p,m);else E().play(s,p,m.action,m.cards);
  }
  const ended=s=>s.phase==="gameOver"||s.phase==="roundEnd";
  const seat0Value=s=>s.winner===null?0:s.winner===0?1:-1;
  function terminalRank(s){
    const [a,b]=E().score(s.owners);
    return [seat0Value(s),a.points-b.points,a.favors-b.favors];
  }
  function compareRank(a,b){return a[0]-b[0]||a[1]-b[1]||a[2]-b[2];}
  // The solver supplies the exact outcome and a legal principal variation.
  // Refine only the final two decisions, keeping the candidate and earlier
  // prefix fixed. This tiny perfect-information subtree needs no WASM search.
  function refineTail(s,remaining,preferred){
    if(ended(s)){check(remaining===0,"Short variation tail");return {state:s,line:[],rank:terminalRank(s)};}
    check(remaining>0&&remaining<=2,"Invalid variation tail depth");
    const p=actor(s),v=E().view(s,p),sign=p===0?1:-1;
    let best=null;
    for(const option of A().legal(v)){
      const action=typeof option==="number"?0:option.action,display=A().moveDisplay(v,option);
      const matches=preferred.length>0&&action===preferred[0].action&&compareDisplay(display,preferred[0].display)===0;
      const next=clone(s),deckSize=s.deck.length,draw=s.deck.at(-1);
      apply(next,materialize(next,action,display.groups));
      const result=refineTail(next,remaining-1,matches?preferred.slice(1):[]);
      const order=best?sign*compareRank(result.rank,best.rank):1;
      // Keep the original choice on a complete tie, so equal lines do not
      // change merely because the JS and C++ move orders differ.
      if(order>0||order===0&&matches){
        const move={seat:p,action,display,draw:next.deck.length<deckSize?{seat:next.turn,suit:E().suitOf(draw)}:null};
        best={state:result.state,rank:result.rank,line:[move,...result.line]};
      }
    }
    check(best,"No legal variation tail");
    return best;
  }
  function decode(position,raw,playedKey){
    if(raw.status!=="checked")return raw;
    const rootState=position.state,seat=actor(rootState),v=E().view(rootState,seat),legal=new Set(A().legal(v).map(m=>A().key(v,m)));
    const candidates=[];
    for(const row of raw.rows){
      const [value,len,finalMargin]=row;
      check([-1,0,1].includes(value)&&Number.isInteger(len)&&len>=1&&len<=12&&row.length===3+6*len,"Invalid minimax row");
      let s=clone(rootState),line=[],k,tailStart=null;
      const tailIndex=Math.max(1,len-2);
      for(let i=0;i<len;i++){
        if(i===tailIndex)tailStart=clone(s);
        const [p,action,spent,g0,g1]=row.slice(3+i*6,9+i*6);
        check(p===actor(s)&&action>=0&&action<=4,"Invalid variation actor/action");
        const groups=action===4?[types(g0),types(g1)]:[types(spent)];
        if(action===4)check(g0+g1===spent&&groups.every(g=>g.length===2),"Invalid variation pairing");
        const m=materialize(s,action,groups),view=E().view(s,p),display=A().moveDisplay(view,m);
        if(i===0){k=A().key(view,m);check(legal.delete(k),"Duplicate or illegal minimax candidate");}
        const deckSize=s.deck.length,draw=s.deck.at(-1);
        apply(s,m);
        line.push({seat:p,action,display,draw:s.deck.length<deckSize?{seat:s.turn,suit:E().suitOf(draw)}:null});
      }
      check((s.phase==="gameOver"||s.phase==="roundEnd")&&margin(s)===finalMargin,"Incomplete or inconsistent variation");
      check(seat0Value(s)===value,"Variation result mismatch");
      if(tailStart){
        const tail=refineTail(tailStart,len-tailIndex,line.slice(tailIndex));
        check(tail.rank[0]===value,"Refined variation result mismatch");
        s=tail.state;line=line.slice(0,tailIndex).concat(tail.line);
      }
      const z=seat===0?value:-value;
      candidates.push({key:k,display:line[0].display,value:z,outcome:outcome(z),line,scores:E().score(s.owners),owners:s.owners.slice(),winner:s.winner});
    }
    check(!legal.size&&candidates.length>0,"Incomplete minimax candidates");
    const played=playedKey==null?null:candidates.find(c=>c.key===playedKey);
    check(playedKey==null||played,"Recorded candidate missing");
    const best=Math.max(...candidates.map(c=>c.value)),counts={win:0,continue:0,loss:0};
    for(const c of candidates)counts[c.outcome.toLowerCase()]++;
    candidates.sort((a,b)=>b.value-a.value||compareDisplay(a.display,b.display));
    const classification=played&&played.value<best?(best===1?"missed-win":"avoidable-loss"):best===1&&counts.win===1?"unique-win":best===0&&counts.continue===1?"unique-survival":best===-1?"all-lose":played?"optimal":"position";
    // A hypothetical position has no played move or missed-move finding.
    return {status:"checked",...(played?{playedKey,played:played.value}:{}),best,counts,candidates,nodes:raw.nodes,classification};
  }
  function compareDisplay(a,b){
    const order=x=>x.label==="Take"?0:E().actions.findIndex(z=>z?.name===x.label);
    const d=order(a)-order(b);if(d)return d;
    const x=a.groups.flatMap(g=>g.concat(-1)),y=b.groups.flatMap(g=>g.concat(-1));
    for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];
    return x.length-y.length;
  }
  function frames(match,d,c){
    const r=A().completed(match).records.find(r=>r.round===d.round);
    check(r,"Variation round unavailable");
    const s=capture(match,r,d.step).state,states=[clone(s)];
    for(const l of c.line){
      check(actor(s)===l.seat,"Variation actor changed");
      apply(s,materialize(s,l.action,l.display.groups));states.push(clone(s));
    }
    check(s.phase==="roundEnd"||s.phase==="gameOver","Variation must reach scoring");
    return states;
  }
  // Export a standalone match ending at the selected continuation's scoring.
  // Preserve earlier rounds and the exact prefix/deal; hypothetical moves
  // must not inherit bot provenance or an active online room.
  function exportContinuation(match,d,c){
    const end=frames(match,d,c).at(-1);
    const prior=match.archive.filter(r=>r.round<end.round);
    return root.HanamikojiIO.exportGame(["local","local"],end,prior,[],match.decisionSeed);
  }
  // Both the worker and Node regression test use the same ABI reader.
  function run(exports,values,limit=100000000){
    const mem=new Int32Array(exports.memory.buffer),ip=exports.solver_input()/4,op=exports.solver_output()/4,sp=exports.solver_stats()/4;
    check(values.length===25,"Invalid minimax input");
    mem.set(values,ip);const n=exports.solver_run(limit);
    if(n===-1)return {status:"unresolved",reason:"Search budget reached",nodes:mem[sp]};
    check(n>0&&n<=168,"Minimax solver error "+n);
    const rows=Array.from({length:n},(_,i)=>{const p=op+i*75,len=mem[p+1];check(len>=1&&len<=12,"Invalid minimax line");return Array.from(mem.subarray(p,p+3+len*6));});
    return {status:"checked",rows,nodes:mem[sp]};
  }
  // file: origins generally cannot fetch a sibling WASM file or start a
  // sibling Worker. Classic scripts can load the same embedded bytes.
  let localModule=null;
  function loadLocalModule(){
    if(!localModule){
      localModule=(async()=>{
        if(typeof root.WebAssembly==="undefined")throw Error("WebAssembly unavailable");
        if(!root.HanamikojiMinimaxWasmBase64){
          await new Promise((resolve,reject)=>{
            const script=root.document.createElement("script");
            script.src="minimax/solver-bytes.js";
            script.onload=()=>{script.remove();resolve();};
            script.onerror=()=>{script.remove();reject(Error("Cannot load local minimax WASM bytes"));};
            root.document.head.appendChild(script);
          });
        }
        const encoded=root.HanamikojiMinimaxWasmBase64;
        check(typeof encoded==="string"&&encoded.length>0,"Missing local minimax WASM bytes");
        const bytes=Uint8Array.from(root.atob(encoded),c=>c.charCodeAt(0));
        return (await root.WebAssembly.instantiate(bytes)).instance.exports;
      })().catch(e=>{localModule=null;throw e;});
    }
    return localModule;
  }
  function createClient(){
    const local=root.location?.protocol==="file:";
    let worker=null,job=null,serial=0,failed=null;
    function close(){
      if(worker)worker.terminate();worker=null;
      if(job){const j=job;job=null;j.resolve({status:"unresolved",reason:"Canceled"});}
    }
    function fail(e){
      failed=e?.message||"Minimax worker unavailable";
      if(worker)worker.terminate();worker=null;
      if(job){const j=job;job=null;j.resolve({status:"unavailable",reason:failed});}
    }
    function solve(position,playedKey){
      if(failed)return Promise.resolve({status:"unavailable",reason:failed});
      if(job)return Promise.resolve({status:"unavailable",reason:"Concurrent minimax request"});
      if(local){
        return new Promise(resolve=>{
          const j={id:++serial,resolve,position,playedKey};job=j;
          loadLocalModule().then(exports=>{
            // A canceled job must not run after lazy initialization finishes.
            if(job!==j)return;
            try{j.resolve(decode(position,run(exports,input(position)),playedKey));}
            catch(e){j.resolve({status:"unavailable",reason:e.message||String(e)});}
            finally{if(job===j)job=null;}
          },e=>{
            if(job!==j)return;
            job=null;failed=e.message||String(e);j.resolve({status:"unavailable",reason:failed});
          });
        });
      }
      return new Promise(resolve=>{
        try{
          if(!worker){
            worker=new Worker("minimax-worker.js?v=2");
            worker.onerror=fail;worker.onmessageerror=fail;
            worker.onmessage=e=>{
              if(!job||e.data.id!==job.id)return;
              const j=job;job=null;
              if(e.data.error){failed=e.data.error;j.resolve({status:"unavailable",reason:failed});}
              else{try{j.resolve(decode(j.position,e.data.result,j.playedKey));}catch(err){j.resolve({status:"unavailable",reason:err.message});}}
            };
          }
          check(!job,"Concurrent minimax request");
          job={id:++serial,resolve,position,playedKey};worker.postMessage({id:job.id,input:input(position)});
        }catch(e){fail(e);resolve({status:"unavailable",reason:failed});}
      });
    }
    return {solve,close};
  }
  const api=Object.freeze({capture,fromState,input,decode,frames,exportContinuation,run,createClient,outcome});
  root.HanamikojiMinimax=api;
  if(typeof module==="object"&&module.exports)module.exports=api;
})(globalThis);
