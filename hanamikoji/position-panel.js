"use strict";
// Continuous position analysis while the Analysis tab is active. Its cache belongs to the current saved
// variation tree; it never edits the original match report.
(function(root){
  const A=()=>root.HanamikojiAnalysis,E=()=>root.Hanamikoji;
  const versions=["none","0.1","0.2","0.3","0.4","0.5","0.6"];
  const keyOf=d=>JSON.stringify([d.label,d.groups]);
  const actor=s=>s?.phase==="act"?s.turn:s?.phase==="choose"?1-s.pending.actor:null;
  function create({moveDisplay,onChoose=()=>{},onChange=()=>{},findNode=()=>null,reportResult=()=>null,
    judgeLoader=v=>A().browserJudge(v),minimaxFactory=()=>root.HanamikojiMinimax?.createClient(),yieldControl=null}={}){
    const $=id=>document.getElementById("position-"+id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    const judge=$("judge"),pane=$("pane"),caption=$("caption"),status=$("status"),body=$("results");
    if(!versions.includes(judge.value))judge.value="0.5";
    let current=null,job=null,error="",lastRender=null,judgeLocked=false,selectedVersion=judge.value,temporary=null,suspended=false;
    const cache=root.HanamikojiReviewCache.lru({weight:e=>root.HanamikojiReviewCache.bytes(JSON.stringify(e.result))}),id=(node,version=judge.value)=>node.treeRound+":"+node.id+":"+version;
    const legal=node=>{const v=E().view(node.state,actor(node.state));return A().legal(v).map(m=>({key:A().key(v,m),display:A().moveDisplay(v,m)}));};
    function valid(node,result){
      if(!node?.state||actor(node.state)===null||!result||!Array.isArray(result.judges)||result.round!==node.round||result.step!==node.step||result.seat!==actor(node.state))return false;
      const moves=legal(node),keys=new Map(moves.map(m=>[m.key,keyOf(m.display)]));
      if(result.legalChoices!==moves.length)return false;
      if(result.minimax?.status==="checked"){
        const cs=result.minimax.candidates;
        if(!Array.isArray(cs)||cs.length!==keys.size||new Set(cs.map(c=>c.key)).size!==keys.size||
          !cs.every(c=>keys.get(c.key)===keyOf(c.display)&&[-1,0,1].includes(c.value)&&Array.isArray(c.scores)&&c.scores.length===2&&c.scores.every(s=>Number.isFinite(s.points))&&Array.isArray(c.line)&&c.line.length>0))return false;
      }
      return true;
    }
    function lookup(node){
      const k=id(node),saved=cache.get(k);
      if(saved)return saved.result;
      if(node.recorded){
        const result=reportResult(node.round,node.step,judge.value);
        if(valid(node,result)&&result.minimax?.status!=="unavailable"){cache.set(k,{node,version:judge.value,result,derived:true});return result;}
      }
      // Keep partial output visible for this visit, not as a durable hit.
      return temporary?.key===k?temporary.result:null;
    }
    function closeClient(token){
      const client=token?.client;
      if(client){token.client=null;client.close();}
    }
    function cancel(refresh=true){
      const old=job;job=null;
      old?.wake?.();closeClient(old);
      if(refresh)render();
    }
    // A navigation or tab change can cancel even the pending UI yield,
    // before the judge loads or a minimax worker is created.
    function yieldToUI(token){
      if(yieldControl)return yieldControl();
      return new Promise(resolve=>{
        const timer=setTimeout(()=>{token.wake=null;resolve();},0);
        token.wake=()=>{clearTimeout(timer);token.wake=null;resolve();};
      });
    }
    const valueText=(j,n)=>{const v=(j.scoreKind==="neural-value"||j.scoreKind==="expected-value"?2*n-1:n).toFixed(3);return v==="-0.000"?"0.000":v;};
    function compare(a,b){for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i];return a.length-b.length;}
    const order=d=>[d.label==="Take"?0:E().actions.findIndex(a=>a?.name===d.label),...d.groups.flatMap(g=>g.concat(-1))];
    function notation(d,tooltips=true){return moveDisplay.move(d,"position-move","",{tooltips});}
    function candidates(node,result,recorded,explored){
      const mm=result.minimax?.status==="checked"?result.minimax:null,j=result.judges.find(x=>x.rank),p=result.seat,
        exact=new Map((mm?.candidates??[]).map(c=>[c.key,c])),
        rank=new Map((j?.rank??[]).map((c,i)=>[keyOf(c.display),{...c,rank:i+1}])),
        proofs=new Map((result.proof?.candidates??[]).map(c=>[c.key,c]));
      const moves=legal(node).map((m,i)=>({m,c:exact.get(m.key),r:rank.get(keyOf(m.display)),proof:proofs.get(m.key),i}));
      const table=el("table",undefined,"position-candidates"),head=el("thead"),hr=el("tr"),tb=el("tbody"),rows=[];
      const moveHead=el("th"),outcomeHead=el("th"),headers=[];
      let sort=mm?"outcome":j?"value":"move",direction=sort==="move"?1:-1;
      function sortRows(){
        const key=x=>sort==="move"?order(x.m.display):sort==="value"?x.r?[x.r.score,-x.r.rank]:null:x.c?[x.c.value,x.c.scores[p].points,-x.c.scores[1-p].points]:null;
        tb.replaceChildren(...rows.slice().sort((a,b)=>{
          const x=key(a),y=key(b);return x===null?(y===null?a.i-b.i:1):y===null?-1:direction*compare(x,y)||a.i-b.i;
        }).map(x=>x.tr));
        for(const [name,button] of headers)button.setAttribute("aria-pressed",String(sort===name));
        for(const th of [moveHead,outcomeHead])th.removeAttribute("aria-sort");
        (sort==="move"?moveHead:outcomeHead).setAttribute("aria-sort",direction===1?"ascending":"descending");
      }
      function sortable(th,name,label){
        const b=el("button",label,"position-sort");b.type="button";b.title="Sort by "+label+". Click again to reverse.";
        b.addEventListener("click",()=>{direction=sort===name?-direction:name==="move"?1:-1;sort=name;sortRows();});th.append(b);headers.push([name,b]);
      }
      sortable(moveHead,"move","Move");
      if(mm)sortable(outcomeHead,"outcome","Outcome");
      else if(j)sortable(outcomeHead,"value","Value");
      else outcomeHead.textContent="Outcome";
      hr.append(moveHead,outcomeHead);head.append(hr);table.append(head,tb);
      for(const row of moves){
        const {m,c,r,proof}=row,tr=el("tr",undefined,"candidate-interactive"),td=el("td"),value=el("td"),b=el("button",undefined,"candidate-review");
        const label=m.display.label+" "+m.display.groups.map(g=>g.map(i=>E().suits[i].label).join(" ")).join(" / ");
        b.type="button";tr.title=m.key===recorded?"Original move":explored.has(m.key)?"Reviewed variation":"Review variation";
        b.setAttribute("aria-label","Review variation: "+label);b.append(notation(m.display,false));
        // Specific evaluator tooltips take precedence over the generic
        // row tooltip. Retain their descriptions for keyboard users too.
        const descriptions=[];
        const choose=()=>{if(current?.node===node&&!job)onChoose(node,c??m);};
        b.addEventListener("click",choose);tr.addEventListener("click",e=>{if(!e.target?.closest?.("button"))choose();});
        td.append(b);
        if(m.key===recorded){
          td.append(el("span","Played","candidate-sub"));tr.classList.add("position-recorded");
          descriptions.push("Played in the original game");
        }else if(explored.has(m.key)){
          tr.classList.add("position-explored");
          descriptions.push("Existing variation");
        }
        const guaranteed=!!proof?.guaranteedWin, safe=guaranteed||!!proof?.guaranteedSurvival;
        const proofTitle=safe?(guaranteed?"Wins":"Cannot lose")+" at this scoring for every possible opponent Secret and immediate response checked.":"";
        const combinedWin=guaranteed&&c?.outcome==="Win";
        if(c){
          const outcome=el("span",c.outcome,"position-outcome "+c.outcome.toLowerCase());
          value.append(el("span",c.scores[p].points+"–"+c.scores[1-p].points,"candidate-number"),outcome);
          value.title="Perfect info minimax: "+c.outcome+" in the recorded deal, through this round only";
          if(combinedWin)outcome.title=value.title+". "+proofTitle;
          descriptions.push(value.title);
        }else if(!j)value.append(el("span","—","candidate-sub"));
        if(r){
          const score=el("span",valueText(j,r.score),"candidate-sub position-value");
          score.title=j.name+" · rank "+r.rank+"/"+j.rank.length+(r.outcome?" · modeled win / continue / loss: "+[r.outcome.win,r.outcome.continuation,r.outcome.loss].map(x=>Math.round(1000*x)/10+"%").join(" / "):"")+" · judge-specific value";
          descriptions.push(score.title);
          value.append(score);
        }
        if(safe){
          descriptions.push(proofTitle);
          if(!combinedWin){
            const badge=el("span",guaranteed?"Win":"Safe","position-proof candidate-sub");badge.title=proofTitle;
            value.append(badge);
          }
        }
        if(descriptions.length)b.setAttribute("aria-description",descriptions.join(". "));
        tr.append(td,value);rows.push({...row,tr});
      }
      sortRows();
      const display=result.judges[0]?.recommendedDisplay;
      const recommendedRow=display?rows.find(row=>keyOf(row.m.display)===keyOf(display))?.tr:null;
      return {table,recommendedRow};
    }
    function render(){
      const node=current?.node??null,version=judge.value,result=node?lookup(node):null;
      // Derive highlights from the tree, independent of which line is
      // selected and whether the evaluation came from the cache.
      const recorded=node?.recorded?node.children.find(c=>c.recorded)?.key:null,
        explored=new Set((node?.children??[]).filter(c=>!c.recorded&&c.key).map(c=>c.key));
      const stamp=[node,version,result,current?.caption,current?.blocked,recorded,JSON.stringify([...explored]),job,error];
      if(lastRender&&stamp.every((x,i)=>x===lastRender[i]))return;lastRender=stamp;
      caption.textContent=current?.caption??"Select a position.";
      body.replaceChildren();
      const blocked=!!current?.blocked,ready=!!node&&!blocked;
      judge.disabled=judgeLocked;
      status.textContent=error||(job?"Analyzing…":blocked?current.blocked:"");
      status.classList.toggle("analysis-error",!!error);
      if(!ready||!result||job)return;
      const mm=result.minimax,j=result.judges[0],{table,recommendedRow}=candidates(node,result,recorded,explored);
      if(result.legalChoices===1)body.append(el("span","Forced move","analysis-badge forced"));
      else if(j?.recommendedDisplay){
        const recommendation=el("div",undefined,"position-recommendation");
        const line=el("div",undefined,"position-recommendation-line"),move=notation(j.recommendedDisplay);
        line.append(el("span",j.recommendedDisplay.label));
        move.children[0].hidden=true;
        if(recommendedRow){
          const jump=el("button","Jump to ↓","position-jump");jump.type="button";jump.title="Scroll to the recommended candidate";
          jump.setAttribute("aria-label",jump.title);
          recommendedRow.addEventListener("animationend",e=>{
            if(e.animationName==="position-jump-pulse"||e.animationName==="position-jump-still")recommendedRow.classList.remove("position-jump-target");
          });
          jump.addEventListener("click",()=>{
            // Scroll only the Analysis pane, accounting for its sticky header.
            // This is a visual highlight, not a variation selection.
            const top=pane.getBoundingClientRect().top+pane.clientTop;
            pane.scrollTop+=recommendedRow.getBoundingClientRect().top-top-table.tHead.getBoundingClientRect().height-2;
            recommendedRow.classList.remove("position-jump-target");
            // Restart the pulse even if the user jumps to this row again
            // before the preceding animation has finished.
            void recommendedRow.offsetWidth;
            recommendedRow.classList.add("position-jump-target");
            recommendedRow.querySelector("button")?.focus({preventScroll:true});
          });
          line.append(jump);
        }
        recommendation.append(el("span",j.name+" recommends","analysis-detail"),line,move);body.append(recommendation);
      }
      const summary=el("div",undefined,"position-minimax");
      summary.append(el("div","Perfect info minimax","analysis-detail analysis-minimax-heading"));
      if(mm?.status==="checked"){
        const label=mm.counts.win===1?"Unique winning move":mm.counts.win>1?"Winning moves available":mm.counts.continue===1?"Unique surviving move":mm.counts.continue>1?"Can continue":"All moves lose";
        summary.append(el("span",label,"analysis-badge "+(mm.counts.win?"agree":"")),el("div",mm.counts.win+" win · "+mm.counts.continue+" continue · "+mm.counts.loss+" loss","analysis-detail"));
      }else{
        const detail=el("span",mm?.status==="unresolved"?"Unresolved":"Unavailable","analysis-detail");detail.title=mm?.reason??"";summary.append(detail);
      }
      body.append(summary,el("div","Candidates ("+result.legalChoices+")","position-candidate-heading"),table);
    }
    function synchronize(){
      if(suspended)return;
      if(selectedVersion!==judge.value){
        selectedVersion=judge.value;cancel(false);temporary=null;error="";pane.scrollTop=0;
      }
      const node=current?.node,ready=!!node&&!current.blocked;
      const result=ready?lookup(node):null;
      // A newly completed Match report can satisfy the current position
      // while its standalone analysis is still waiting or running.
      if(job&&(!ready||job.node!==node||job.version!==judge.value||result))cancel(false);
      if(result)error="";
      if(ready&&!result&&!job&&!error)run();
      else render();
    }
    function suspend(){
      if(suspended)return;
      suspended=true;
      // Preserve completed DOM (including sort and scroll); unfinished
      // work must not continue when the tab is not visible.
      if(job){cancel(false);render();}
    }
    function update(next){
      suspended=false;
      if(next?.node!==current?.node||next?.blocked!==current?.blocked||next?.caption!==current?.caption){
        cancel(false);temporary=null;error="";pane.scrollTop=0;
      }
      current=next;synchronize();
    }
    async function run(){
      if(!current?.node||current.blocked||job||lookup(current.node))return;
      const node=current.node,version=judge.value,token={node,version,client:null,wake:null};job=token;error="";render();
      const active=()=>job===token&&current?.node===node&&!current.blocked&&judge.value===version;
      try{
        await yieldToUI(token);if(!active())return;
        const judges=version==="none"?[]:[await judgeLoader(version)];
        if(!active())return;
        token.client=minimaxFactory();
        const result=await A().analyzePosition(node.state,{judges,minimax:token.client?.solve??null,cancelled:()=>!active()});
        if(!active())return;
        if(!result)throw Error("No analysis result");
        if(result.minimax?.status==="unavailable")temporary={key:id(node,version),result};
        else cache.set(id(node,version),{node,version,result});
        onChange();
        return result;
      }catch(e){if(active())error="Analysis unavailable: "+(e.message||String(e));}
      finally{closeClient(token);if(job===token){job=null;render();}}
    }
    function reset(){suspended=false;cancel(false);cache.clear();temporary=null;current=null;error="";lastRender=null;pane.scrollTop=0;render();}
    function prune(){
      let changed=false;
      for(const [k,entry] of cache)if(findNode(entry.node.treeRound,entry.node.id)!==entry.node){cache.delete(k);changed=true;}
      if(changed)onChange();
    }
    function snapshotState(){
      const selected=current?.node?id(current.node):null;
      const entries=[...cache.entries()].filter(([,e])=>!e.derived&&findNode(e.node.treeRound,e.node.id)===e.node);
      entries.sort((a,b)=>Number(b[0]===selected)-Number(a[0]===selected)||cache.used(b[0])-cache.used(a[0]));
      return {version:1,judge:judge.value,selected,entries:entries.map(([k,e])=>({treeRound:e.node.treeRound,id:e.node.id,judge:e.version,result:e.result,used:cache.used(k)}))};
    }
    function restoreState(data){
      if(data?.version!==1||!versions.includes(data.judge)||!Array.isArray(data.entries))return false;
      judge.value=data.judge;selectedVersion=data.judge;
      for(const e of [...data.entries].sort((a,b)=>Number(a.treeRound+":"+a.id+":"+a.judge===data.selected)-Number(b.treeRound+":"+b.id+":"+b.judge===data.selected)||(a.used??0)-(b.used??0))){
        try{const node=findNode(e.treeRound,e.id);if(versions.includes(e.judge)&&valid(node,e.result)&&e.result.minimax?.status!=="unavailable")cache.set(id(node,e.judge),{node,version:e.judge,result:e.result},e.used);}catch{}
      }
      lastRender=null;return true;
    }
    judge.addEventListener("change",()=>{synchronize();onChange();});
    render();
    return Object.freeze({update,suspend,run,reset,cancel,prune,snapshotState,restoreState,setJudgeLocked:locked=>{judgeLocked=!!locked;judge.disabled=judgeLocked;},refresh:synchronize});
  }
  root.HanamikojiPositionPanel=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiPositionPanel;
})(globalThis);
