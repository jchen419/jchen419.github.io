"use strict";
// Presentation of the recorded match report, independent of position analysis.
(function(root){
  const proofLabels={"missed-guaranteed-win":"Missed guaranteed win · loss possible","missed-immediate-win":"Missed guaranteed win · continuation possible","risked-immediate-loss":"Risked immediate loss","no-proof-found":"No proven mistake"};
  const finding=d=>d.proof.status==="checked"&&d.proof.classification!=="no-proof-found";
  const minimaxLabels={"unique-win":"Unique winning move","unique-survival":"Unique surviving move","missed-win":"Missed forced win","avoidable-loss":"Avoidable loss","all-lose":"All moves lose",optimal:"Optimal move"};
  const transientFailure=r=>r.decisions.some(d=>d.minimax?.status==="unavailable");
  const minimaxFinding=d=>d.minimax?.status==="checked"&&d.legalChoices>1&&!["optimal","all-lose"].includes(d.minimax.classification);
  function create({select,moveDisplay,onReportChange=()=>{},minimaxFactory=()=>root.HanamikojiMinimax?.createClient(),judgeLoader=root.HanamikojiAnalysis.browserJudge,yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
    const A=root.HanamikojiAnalysis,$=id=>document.getElementById(id),get=id=>$("analysis-"+id);
    const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    const primary=$("position-judge"),runButton=get("run"),cancelButton=get("cancel"),exportButton=get("export"),status=get("status"),judgeHeading=get("judge-heading");
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(primary.value))primary.value="0.5";
    if(!["all","disagree","minimax"].includes(get("filter").value))get("filter").value="all";
    let match=null,location=null,canReveal=false,signature=null,report=null,busy=null,completedCount=0,rowRefs=[];
    // Keep reports across replay navigation and ordinary dialog dismissal.
    // In-progress moves do not change the completed snapshot.
    const cache=root.HanamikojiReviewCache.lru({maxEntries:16});
    const versions=()=>primary.value==="none"?[]:[primary.value];
    const cacheKey=()=>versions().join(",");
    const say=(text,error=false)=>{status.textContent=text;status.classList.toggle("analysis-error",error);};
    function controls(){
      const vs=versions();
      judgeHeading.textContent=vs.length?"Judge recommendation (v"+vs[0]+")":"Judge recommendation";
      runButton.hidden=!!report||!!busy;
      runButton.disabled=!match||!completedCount||!!busy||!!report;
      const showJudges=vs.length>0;
      get("disagree-option").hidden=get("disagree-option").disabled=!showJudges;
      judgeHeading.hidden=!showJudges;
      if(!showJudges&&get("filter").value==="disagree")get("filter").value="all";
      cancelButton.hidden=!busy;
      exportButton.disabled=!report||!!busy;
    }
    const {suitGroup,move:moveContent}=moveDisplay;
    function secretContent(label){
      if(label===null)return el("span","none");
      return suitGroup([root.Hanamikoji.suits.findIndex(s=>s.label===label)]);
    }
    function proofContent(d){
      if(d.proof.status!=="checked")return null;
      const frag=el("div",undefined,"analysis-proof");
      const p=d.proof,cls=p.classification,played=p.candidates.find(c=>c.key===p.playedKey);
      let label=proofLabels[cls],color=cls==="missed-guaranteed-win"?" proven":finding(d)?" risk":"",explanation="";
      if(cls==="no-proof-found"){
        if(played?.guaranteedWin){
          label="Guaranteed win";color=" agree";
          explanation="The played move wins the game for every possible hidden Secret and every legal immediate reply checked.";
        }else if(played?.guaranteedSurvival){
          label="No immediate loss possible";
          explanation="The played move cannot lose the game at this scoring, for any possible hidden Secret or immediate reply checked. This does not establish optimality.";
        }else{
          explanation="The exact final-decision check found no guaranteed winning or safe alternative with a counterexample to the played move in the recorded deal. The move is not certified optimal.";
        }
      }
      const badge=el("span",label,"analysis-badge"+color);
      if(cls==="missed-guaranteed-win")explanation="A guaranteed winning alternative existed. With the recorded hidden Secret, the played move allowed immediate defeat.";
      if(cls==="missed-immediate-win")explanation="A guaranteed winning alternative existed. With the recorded hidden Secret, the played move could require another round.";
      if(explanation)badge.title=explanation;
      frag.append(badge);
      if(p.alternativeDisplay)frag.append(moveContent(p.alternativeDisplay,"analysis-detail analysis-proof-alternative","Alternative: "));
      const details=el("details"),summary=el("summary","Outcome certificate"),certificate=el("div",undefined,"analysis-certificate");
      for(const c of p.candidates){
        const candidate=el("div",undefined,"analysis-certificate-candidate");
        candidate.append(moveContent(c.display,"analysis-certificate-move"));
        if(c.guaranteedWin||c.guaranteedSurvival)candidate.append(el("div",c.guaranteedWin?"Guaranteed win":"No immediate loss","analysis-detail"));
        for(const r of c.rows){
          const line=el("div",undefined,"analysis-certificate-line");
          line.append(el("span","Secret"),secretContent(r.secret),el("span",": "+r.outcomes.join(", ")));
          candidate.append(line);
        }
        certificate.append(candidate);
      }
      details.append(summary,certificate);frag.append(details);return frag;
    }
    function minimaxContent(d){
      const m=d.minimax;if(!m)return null;
      const box=el("div",undefined,"analysis-minimax");
      if(m.status!=="checked"){box.append(el("span","Perfect info minimax: "+(m.status==="unresolved"?"unresolved":"unavailable"),"analysis-detail"));box.title=m.reason??"";return box;}
      const bad=m.played<m.best,label=d.legalChoices===1?"Forced move · "+root.HanamikojiMinimax.outcome(m.played):minimaxLabels[m.classification];
      const badge=el("span",label,"analysis-badge "+(bad?"proven":m.best===1?"agree":""));
      badge.title="Perfect-information minimax: actual hidden cards and draw order, optimal play until the end of this round. Not a guarantee based on information available during play.";
      box.append(el("div","Perfect info minimax","analysis-detail analysis-minimax-heading"),badge);
      if(bad)box.append(el("div","Played: "+root.HanamikojiMinimax.outcome(m.played),"analysis-detail"));
      box.append(el("div",m.counts.win+" win · "+m.counts.continue+" continue · "+m.counts.loss+" loss","analysis-detail"));
      if(bad)box.append(moveContent(m.candidates[0].display,"analysis-detail analysis-proof-alternative","Alternative: "));
      return box;
    }
    // Keep reports and sorting in native evaluator units; center v0.6 only for display.
    const formatScore=(j,score)=>{
      const neural=j.scoreKind==="neural-value"||j.scoreKind==="expected-value";
      const text=(neural?2*score-1:score).toFixed(3);
      return text==="-0.000"?"0.000":text;
    };
    const scoreExplanation=j=>j.scoreKind==="neural-value"?"Learned afterstate value (−1 to 1, converted from native 0–1). Offers use the least favorable immediate reply; not a calibrated win probability.":j.scoreKind==="expected-value"?"Expected match value (−1 to 1, converted from native 0–1) over uniformly weighted distinct unseen-card assignments, using the solver's modeled response and learned continuation value. Not an adversarial guarantee.":"Judge-specific evaluator units; scores are not comparable across judges.";
    const percent=x=>Math.round(x*1000)/10+"%";
    const outcomeText=o=>percent(o.win)+" / "+percent(o.continuation)+" / "+percent(o.loss);
    function judgesContent(d){
      const box=el("div",undefined,"analysis-judges");
      if(d.legalChoices===1){
        const badge=el("span","Forced move","analysis-badge forced");
        badge.title="Only one distinct legal move by suit. No judge evaluation is needed.";
        box.append(badge);return box;
      }
      if(!d.judges.length)box.append(el("span",d.proof.status==="checked"?"No judge selected":"No analysis for this move","analysis-detail"));
      for(const j of d.judges){
        const b=el("div",undefined,"analysis-judge");
        const badge=el("span",j.agrees?"Agrees":"Disagrees","analysis-badge "+(j.agrees?"agree":"risk"));
        badge.title=j.name;
        b.append(badge);
        if(!j.agrees)b.append(moveContent(j.recommendedDisplay,"analysis-recommendation"));
        if(Number.isFinite(j.rawScoreDifference)){
          const score=formatScore(j,j.playedScore)+(j.agrees?"":" → "+formatScore(j,j.recommendedScore));
          const label=j.scoreKind==="neural-value"?"Neural value":j.scoreKind==="expected-value"?"Expected value":"Raw score";
          const s=el("span",label+": "+score,"analysis-detail analysis-judge-score");s.title=scoreExplanation(j);b.append(s);
        }
        if(j.rank)b.append(el("span","Rank "+j.playedRank+"/"+j.rank.length,"analysis-detail"));
        const mode=el("span",j.mode,"analysis-detail analysis-judge-mode");
        if(j.scoreKind)mode.title=scoreExplanation(j);
        else if(j.mode==="recommendation only (older solver)")mode.title="Rebuild neural/solver.js with neural/build.sh to enable detailed v0.6 analysis.";
        b.append(mode);
        if(j.playedOutcome&&j.recommendedOutcome){
          const o=el("span","Win / next round / loss: "+outcomeText(j.playedOutcome)+(j.agrees?"":" → "+outcomeText(j.recommendedOutcome))+" ("+j.playedOutcome.worlds+" worlds)","analysis-detail analysis-judge-outcomes");
          o.title=scoreExplanation(j)+" Frequencies for the recorded move"+(j.agrees?".":" and the recommended move.");b.append(o);
        }
        box.append(b);
      }
      return box;
    }
    const selectedDecision=()=>report&&canReveal&&location?report.decisions.find(d=>d.round===location.round&&d.step+1===location.step):null;
    // Keep the full recorded-match report independent of variations.
    function renderRows(){
      const body=get("rows");body.replaceChildren();rowRefs=[];
      if(!report)return;
      const filter=get("filter").value,showJudges=report.summary.judges.length>0;
      for(const d of report.decisions){
        if(filter==="disagree"&&!d.judges.some(j=>!j.agrees)||filter==="minimax"&&!minimaxFinding(d))continue;
        const frame=match.replay.get(d.round,d.step+1,d.seat,false),info=root.HanamikojiReplay?.turnInfo(frame?.human.events??[],d.step+1);
        const tr=el("tr",undefined,"analysis-interactive"),when=el("td"),go=el("button","R"+d.round+" · "+(info?info.turn+(info.kind==="choice"?" ↪":""):d.step+1),"analysis-jump");
        go.type="button";go.title=info?"Replay round "+d.round+" · "+info.label:"Replay this decision";
        tr.title=go.title;
        const jump=()=>select?.(d.round,d.step+1);
        go.addEventListener("click",jump);
        // Let the native button handle keyboard activation and keep the
        // outcome-certificate disclosure independent of row navigation.
        tr.addEventListener("click",e=>{
          if(!go.contains(e.target)&&!e.target?.closest?.("button,summary"))jump();
        });
        rowRefs.push({d,tr,go});
        when.append(go);
        const name=match.seatName?.(d.seat)??(report.players.every(x=>x==="local")||report.players.every(x=>!["local","remote"].includes(x))?"Player "+d.playerNumber:d.seat===0?"You":"Opponent");
        const version=root.HanamikojiIO.controllerLabel(d.controller,d.actualController);
        const move=el("td"),player=el("span",name+(version?" · "+version:""),"analysis-detail");
        player.title=player.textContent;move.append(player,moveContent(d.playedDisplay,"analysis-table-move"));
        const proof=el("td"),judges=el("td"),exact=proofContent(d);
        const mm=minimaxContent(d);if(mm)proof.append(mm);
        if(exact)proof.append(exact);
        // Checked minimax already identifies forced moves in its outcome
        // badge. Only supply a standalone badge if there is no judge
        // column and minimax could not supply that information.
        if(!showJudges&&d.legalChoices===1&&d.minimax?.status!=="checked"){
          const badge=el("span","Forced move","analysis-badge forced");badge.title="Only one distinct legal move by suit.";
          proof.append(badge);
        }
        if(showJudges)judges.append(judgesContent(d));
        tr.append(when,move);
        if(showJudges)tr.append(judges);
        tr.append(proof);body.append(tr);
      }
      if(!body.children.length){const tr=el("tr"),td=el("td","No matching decisions.");td.colSpan=showJudges?4:3;tr.append(td);body.append(tr);}
      markSelected();
    }
    function markSelected(){
      const chosen=selectedDecision();
      for(const {d,tr,go} of rowRefs){
        const active=d===chosen;
        tr.classList.toggle("analysis-current",active);
        if(active)go.setAttribute("aria-current","step");else go.removeAttribute("aria-current");
      }
    }
    function renderReport(){
      onReportChange(report);
      const results=get("results"),stats=get("stats");results.hidden=!report;stats.replaceChildren();
      if(!report){rowRefs=[];get("rows").replaceChildren();get("summary-note").textContent="";controls();return;}
      const s=report.summary;
      function stat(n,label){if(n===0)return;const e=el("div",undefined,"analysis-stat");e.append(el("strong",String(n)),el("span",label,"analysis-detail"));stats.append(e);}
      stat(s.nonForced+" / "+s.decisions,"Non-forced / total");
      if(Number.isInteger(s.minimaxChecked)){
        if(s.minimaxChecked<s.decisions)stat(s.minimaxChecked+" / "+s.decisions,"Perfect info minimax");
        stat(s.minimaxMistakes,"Minimax mistakes");
      }
      stat(report.decisions.filter(d=>d.legalChoices>1&&d.proof.status==="checked").length,"Non-forced guarantee checks");
      stat(s.missedGuaranteedWins,"Missed wins · loss possible");stat(s.missedImmediateWins,"Missed wins · continuation possible");stat(s.riskedImmediateLoss,"Immediate-loss risks");
      for(const j of s.judges)stat(j.disagreements+" / "+(j.agreements+j.disagreements),j.name+" disagreements");
      get("summary-note").textContent="Completed rounds only."+(report.skippedRounds.length?" Unfinished round(s) skipped: "+report.skippedRounds.join(", ")+".":"")+(report.summary.judges.length?" Scores are judge-specific, not comparable win probabilities.":"");
      controls();renderRows();
    }
    function cancel(message="Analysis canceled."){
      if(busy){busy.canceled=true;busy.client?.close();busy=null;say(message);}
      controls();
    }
    function clear(){
      report=null;renderReport();
    }
    function chooseReport(){
      report=match?cache.get(cacheKey())??null:null;
      say(report?"":completedCount?"":"Complete a round to enable analysis.");
      renderReport();
    }
    function update(m,at,revealed){
      const next=A.snapshotKey(m),changed=signature!==next,wasHidden=!match,positionChanged=!location||location.round!==at.round||location.step!==at.step||canReveal!==!!revealed;
      if(changed){cancel();cache.clear();signature=next;completedCount=A.completed(m).records.length;report=null;}
      match=m;location={...at};canReveal=!!revealed;
      if(changed||wasHidden)chooseReport();
      else{if(positionChanged&&report)markSelected();controls();}
    }
    function hide(){
      cancel();match=null;location=null;canReveal=false;report=null;
      // Explicit Hide replay scrubs the panel but retains cached reports.
      // Closing the outer History dialog leaves the panel mounted.
      clear();say("");controls();
    }
    function reset(){
      hide();cache.clear();signature=null;completedCount=0;
      get("filter").value="all";
      controls();
    }
    async function run(){
      if(!match||!completedCount||busy)return;
      const k=cacheKey(),existing=cache.get(k);
      if(existing&&!transientFailure(existing)){if(report!==existing)chooseReport();return existing;}
      // Keep focus on the report disclosure when a keyboard-activated
      // retry button disappears while the computation is running.
      if(document.activeElement===runButton)get("title").focus?.({preventScroll:true});
      const job={canceled:false,client:null};busy=job;const source=match,selectedVersions=versions();
      // Reopen an incomplete report to retry. Keep previous results
      // visible; the shared exact cache reuses successful minimax solves.
      report=existing??null;renderReport();say(selectedVersions.length?"Loading judge…":"Preparing exact analysis…");controls();
      const active=()=>busy===job&&!job.canceled;
      try{
        await yieldControl();
        if(!active())return;
        const judges=[];
        for(const version of selectedVersions){
          judges.push(await judgeLoader(version));if(!active())return;
        }
        job.client=minimaxFactory();
        const result=await A.analyzeMatch(source,{judges,minimax:job.client?.solve??null,cancelled:()=>!active(),onDecision:async(d,n,total)=>{
          if(active()){say("Analyzing "+n+" / "+total+" decisions…");await yieldControl();}
        }});
        if(!active()||!result)return;
        cache.set(k,result);report=result;say("");renderReport();return result;
      }catch(e){if(active()){report=existing??null;say("Analysis unavailable: "+(e.message||String(e)),true);renderReport();}}
      finally{job.client?.close();if(active()){busy=null;controls();}}
    }
    runButton.addEventListener("click",()=>run());
    cancelButton.addEventListener("click",()=>cancel());
    primary.addEventListener("change",()=>{
      cancel();if(match)chooseReport();else controls();
    });
    get("filter").addEventListener("change",renderRows);
    exportButton.addEventListener("click",()=>{
      if(!report)return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");
      a.href=url;a.download="hanamikoji-analysis.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    // Reports are versioned and tied to the completed-match signature.
    // No pending computations are serialized; cached reports are restored.
    function snapshotState(){
      if(!match||!signature)return null;
      const entries=[...cache].filter(([,value])=>!transientFailure(value)).map(([k,value])=>[k,value,cache.used(k)]),key=cacheKey();
      entries.sort((a,b)=>Number(b[0]===key)-Number(a[0]===key)||b[2]-a[2]);
      return {version:1,signature,primary:primary.value,secondary:"none",filter:get("filter").value,entries};
    }
    function restoreState(m,data){
      if(!data||data.version!==1||data.signature!==A.snapshotKey(m)||!Array.isArray(data.entries))return false;
      const versions=["none","0.1","0.2","0.3","0.4","0.5","0.6"];
      if(!versions.includes(data.primary)||!versions.includes(data.secondary))return false;
      const restored=new Map(),records=A.completed(m).records;
      for(const entry of data.entries){
        if(!Array.isArray(entry)||entry.length<2||entry.length>3)continue;
        const [key,value,used]=entry;
        if(typeof key!=="string"||key.split(",").some(v=>v&&!versions.includes(v))||!value||!Array.isArray(value.decisions)||!Array.isArray(value.summary?.judges)||!Array.isArray(value.neuralProvenance)||!Array.isArray(value.skippedRounds)||!Array.isArray(value.players))continue;
        if(JSON.stringify(value.players)!==JSON.stringify(m.players)||value.decisions.length!==records.reduce((n,r)=>n+r.events.filter(e=>e.kind!=="score").length,0))continue;
        if(!value.decisions.every(d=>records.find(r=>r.round===d.round)?.events[d.step]?.player===d.seat&&d.playedDisplay&&d.proof&&Array.isArray(d.judges)))continue;
        if(!transientFailure(value))restored.set(key,{value,used});
      }
      cache.clear();
      // Restore least-recently used reports first; keep the selected report last.
      const selected=data.primary==="none"?"":data.primary;
      for(const [key,{value,used}] of [...restored].sort((a,b)=>Number(a[0]===selected)-Number(b[0]===selected)||(a[1].used??0)-(b[1].used??0)))cache.set(key,value,used);
      signature=data.signature;completedCount=records.length;
      primary.value=data.primary;
      get("filter").value=["all","disagree","minimax"].includes(data.filter)?data.filter:"all";
      return true;
    }
    // Reuse a completed report at its *pre*-decision position. Older
    // multi-judge cache entries remain valid sources of position results.
    function positionResult(round,step,version){
      const wanted=version==="none"?"":version;
      const entries=[...cache.entries()].sort((a,b)=>Number(b[0]===wanted)-Number(a[0]===wanted));
      for(const [key,value] of entries){
        const vs=key?key.split(","):[],index=vs.indexOf(version);
        if(wanted&&index<0)continue;
        const d=value.decisions.find(d=>d.round===round&&d.step===step);
        if(d&&d.minimax?.status!=="unavailable"){cache.get(key);return {...d,judges:wanted&&d.judges[index]?[d.judges[index]]:[]};}
      }
      return null;
    }
    controls();return Object.freeze({update,hide,reset,run,snapshotState,restoreState,positionResult});
  }
  root.HanamikojiAnalysisPanel=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiAnalysisPanel;
})(globalThis);
