"use strict";
// Presentation of the standalone analyzer within the existing Replay panel.
(function(root){
  const proofLabels={"missed-guaranteed-win":"Missed guaranteed win · loss possible","missed-immediate-win":"Missed guaranteed win · continuation possible","risked-immediate-loss":"Risked immediate loss","no-proof-found":"No proven mistake"};
  const finding=d=>d.proof.status==="checked"&&d.proof.classification!=="no-proof-found";
  function create({select,moveDisplay,onRankingOpen=()=>{},onRankingScroll=()=>{},judgeLoader=root.HanamikojiAnalysis.browserJudge,yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
    const A=root.HanamikojiAnalysis,$=id=>document.getElementById(id),get=id=>$("analysis-"+id);
    const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    const primary=get("judge1"),secondary=get("judge2"),runButton=get("run"),cancelButton=get("cancel"),exportButton=get("export"),status=get("status"),
      settings=get("settings"),settingsTitle=get("settings-title"),secondLabel=get("judge2-label"),addJudge=get("add-judge");
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(primary.value))primary.value="0.5";
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(secondary.value))secondary.value="none";
    if(!["all","disagree","proof"].includes(get("filter").value))get("filter").value="all";
    let match=null,location=null,canReveal=false,signature=null,report=null,busy=null,completedCount=0,rowRefs=[];
    // Keep reports across replay navigation and ordinary dialog dismissal.
    // In-progress moves do not change the completed snapshot.
    const cache=new Map();
    const versions=()=>[...new Set([primary.value,secondary.value])].filter(v=>v!=="none");
    const cacheKey=()=>versions().join(",");
    function setSettingsOpen(open){
      // Do not leave focus inside content about to become hidden.
      if(!open&&settings.open&&settings.contains?.(document.activeElement))settingsTitle.focus?.({preventScroll:true});
      settings.open=open;
    }
    const say=(text,error=false)=>{status.textContent=text;status.classList.toggle("analysis-error",error);};
    function controls(){
      const vs=versions(),label=vs.length?(vs.length===1?"Judge: ":"Judges: ")+vs.map(v=>"v"+v).join(", "):"Proofs only";
      const hasSecond=secondary.value!=="none";
      settingsTitle.textContent=label+(busy?" · Analyzing…":"");
      secondLabel.hidden=!hasSecond;
      addJudge.textContent=hasSecond?"Remove judge":"Add judge";
      addJudge.setAttribute("aria-expanded",String(hasSecond));
      addJudge.disabled=!!busy||primary.value==="none";
      for(const option of secondary.options??[])option.disabled=option.value===primary.value&&option.value!=="none";
      runButton.hidden=!!report;
      runButton.disabled=!match||!completedCount||!!busy||!!report;
      const showJudges=vs.length>0;
      get("disagree-option").hidden=get("disagree-option").disabled=!showJudges;
      get("judge-heading").hidden=!showJudges;
      if(!showJudges&&get("filter").value==="disagree")get("filter").value="all";
      primary.disabled=secondary.disabled=!!busy;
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
      const witness=el("div",undefined,"analysis-certificate-line");
      witness.append(el("span","Feasible recorded Secret:"),secretContent(p.actualWorldWitness.secret));
      certificate.append(witness,el("div","Played outcomes in witness: "+p.actualWorldWitness.playedOutcomes.join(", ")));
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
    const scoreExplanation=j=>j.scoreKind==="neural-value"?"Learned afterstate value (0–1). Offers use the least favorable immediate reply; not a calibrated win probability.":j.scoreKind==="expected-value"?"Expected match value over uniformly weighted distinct unseen-card assignments, using the solver's modeled response and learned continuation value. Not an adversarial guarantee.":"Judge-specific evaluator units; scores are not comparable across judges.";
    const percent=x=>Math.round(x*1000)/10+"%";
    const outcomeText=o=>percent(o.win)+" / "+percent(o.continuation)+" / "+percent(o.loss);
    function rankDetails(j){
      const details=el("details",undefined,"analysis-ranking");
      details.append(el("summary","Ranked moves ("+j.rank.length+")"));
      // Build the detailed rows only on expansion, not every replay step.
      const body=el("div",undefined,"analysis-ranking-body");details.append(body);
      details.addEventListener("toggle",()=>{
        if(!details.open)return;
        if(body.children.length){onRankingOpen();return;}
        const note=el("p",scoreExplanation(j)+(j.scoreKind==="expected-value"?" Outcome columns are modeled frequencies of winning now, another round, or losing now; the world count is not a confidence interval.":""),"muted small");
        body.append(note);
        const wrap=el("div",undefined,"analysis-ranking-wrap");
        wrap.id="analysis-ranking-wrap";wrap.tabIndex=0;
        wrap.setAttribute("role","region");wrap.setAttribute("aria-label","Ranked neural moves");
        wrap.addEventListener("scroll",onRankingScroll);
        const table=el("table",undefined,"analysis-ranking-table"),head=el("thead"),header=el("tr");
        const labels=["Rank","Move","Value",...(j.scoreKind==="expected-value"?["Win / next round / loss"]:[])];
        for(const label of labels){const th=el("th",label);th.scope="col";header.append(th);}
        head.append(header);table.append(head);
        const tbody=el("tbody");
        j.rank.forEach((r,i)=>{
          const tr=el("tr"),rank=el("td",String(i+1)),move=el("td");
          if(i+1===j.playedRank){tr.classList.add("analysis-current");rank.append(el("span","Played","analysis-detail"));}
          move.append(moveContent(r.display,"analysis-table-move"));
          tr.append(rank,move,el("td",r.score.toFixed(3)));
          if(r.outcome)tr.append(el("td",outcomeText(r.outcome)));
          tbody.append(tr);
        });
        table.append(tbody);wrap.append(table);body.append(wrap);onRankingOpen();
      });
      return details;
    }
    function judgesContent(d,expanded=false){
      const box=el("div",undefined,"analysis-judges");
      if(d.legalChoices===1){
        const badge=el("span","Forced move","analysis-badge forced");
        badge.title="Only one distinct legal move by suit. No judge evaluation is needed.";
        box.append(badge);return box;
      }
      if(!d.judges.length)box.append(el("span",d.proof.status==="checked"?"No judge selected":"No analysis for this move","analysis-detail"));
      for(const j of d.judges){
        const b=el("div",undefined,"analysis-judge");
        b.append(el("span",j.name,"analysis-detail analysis-judge-name"),el("span",j.agrees?"Agrees":"Disagrees","analysis-badge "+(j.agrees?"agree":"risk")));
        if(!j.agrees)b.append(moveContent(j.recommendedDisplay,"analysis-recommendation"));
        if(Number.isFinite(j.rawScoreDifference)){
          const score=j.agrees?j.playedScore.toFixed(3):j.playedScore.toFixed(3)+" → "+j.recommendedScore.toFixed(3);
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
        if(expanded&&j.rank)b.append(rankDetails(j));
        box.append(b);
      }
      return box;
    }
    const selectedDecision=()=>report&&canReveal&&location?report.decisions.find(d=>d.round===location.round&&d.step+1===location.step):null;
    function renderSelected(){
      const box=get("selected");box.replaceChildren();
      if(!location||!match)return;
      if(!canReveal){box.append(el("p","Analysis of this round is available after scoring.","muted small"));return;}
      const d=selectedDecision();
      if(!d){
        box.append(el("p",report?"Select a recorded decision to see its analysis.":"Analyze the match to compare this move with the selected judges.","muted small"));return;
      }
      const grid=el("div",undefined,"analysis-selected-grid"),proof=proofContent(d);
      const showJudges=d.judges.length>0||d.legalChoices===1;
      if(showJudges)grid.append(judgesContent(d,true));
      if(proof){if(showJudges)grid.classList.add("has-proof");grid.append(proof);}
      if(!showJudges&&!proof)grid.append(el("span","No exact check for this move","analysis-detail"));
      box.append(grid);
    }
    function renderRows(){
      const body=get("rows");body.replaceChildren();rowRefs=[];
      if(!report)return;
      const filter=get("filter").value,showJudges=report.summary.judges.length>0;
      for(const d of report.decisions){
        if(filter==="disagree"&&!d.judges.some(j=>!j.agrees)||filter==="proof"&&!finding(d))continue;
        const tr=el("tr"),when=el("td"),go=el("button","R"+d.round+" · "+(d.step+1),"analysis-jump");
        go.type="button";go.title="Replay this decision";
        go.addEventListener("click",()=>select?.(d.round,d.step+1));
        rowRefs.push({d,tr,go});
        when.append(go);
        const name=match.seatName?.(d.seat)??(report.players.every(x=>x==="local")||report.players.every(x=>!["local","remote"].includes(x))?"Player "+d.playerNumber:d.seat===0?"You":"Opponent");
        const version=root.HanamikojiIO.controllerLabel(d.controller,d.actualController);
        const move=el("td");move.append(el("span",name+(version?" · "+version:""),"analysis-detail"),moveContent(d.playedDisplay,"analysis-table-move"));
        if(!showJudges&&d.legalChoices===1)move.append(el("span","Forced move","analysis-badge forced"));
        const proof=el("td"),judges=el("td"),exact=proofContent(d);
        if(exact)proof.append(exact);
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
      const results=get("results"),stats=get("stats");results.hidden=!report;stats.replaceChildren();
      if(!report){rowRefs=[];get("rows").replaceChildren();get("summary-note").textContent="";renderSelected();controls();return;}
      const s=report.summary;
      function stat(n,label){const e=el("div",undefined,"analysis-stat");e.append(el("strong",String(n)),el("span",label,"analysis-detail"));stats.append(e);}
      stat(s.nonForced+" / "+s.decisions,"Non-forced / total");
      stat(report.decisions.filter(d=>d.legalChoices>1&&d.proof.status==="checked").length,"Non-forced exact checks");
      stat(s.missedGuaranteedWins,"Missed wins · loss possible");stat(s.missedImmediateWins,"Missed wins · continuation possible");stat(s.riskedImmediateLoss,"Immediate-loss risks");
      for(const j of s.judges)stat(j.disagreements+" / "+(j.agreements+j.disagreements),j.name+" disagreements");
      const name=p=>match.seatName?.(p)??(report.players.every(x=>x==="local")||report.players.every(x=>!["local","remote"].includes(x))?"Player "+(p===report.firstStarter?1:2):p===0?"You":"Opponent");
      const note=root.HanamikojiIO.neuralNote(report.neuralProvenance,name);
      get("summary-note").textContent="Completed rounds only."+(report.skippedRounds.length?" Unfinished round(s) skipped: "+report.skippedRounds.join(", ")+".":"")+(report.summary.judges.length?" Raw scores are judge-specific, not comparable win probabilities.":"")+(note?" "+note:"");
      controls();renderSelected();renderRows();
    }
    function cancel(message="Analysis canceled."){
      if(busy){busy.canceled=true;busy=null;say(message);}
      controls();
    }
    function clear(){
      report=null;renderReport();
    }
    function chooseReport({compact=false}={}){
      report=cache.get(cacheKey())??null;
      if(!report||compact)setSettingsOpen(!report);
      say(report?"Analysis ready. Select any recorded move.":completedCount?"Choose judges, then analyze the completed rounds.":"Complete a round to enable analysis.");
      renderReport();
    }
    function update(m,at,revealed){
      const next=A.snapshotKey(m),changed=signature!==next,wasHidden=!match,positionChanged=!location||location.round!==at.round||location.step!==at.step||canReveal!==!!revealed;
      if(changed){cancel();cache.clear();signature=next;completedCount=A.completed(m).records.length;report=null;}
      match=m;location={...at};canReveal=!!revealed;
      if(changed||wasHidden){chooseReport({compact:true});}
      else{if(positionChanged)renderSelected();if(report)markSelected();controls();}
    }
    function hide(){
      cancel();match=null;location=null;canReveal=false;report=null;
      // Explicit Hide replay scrubs the panel but retains cached reports.
      // Closing the outer History dialog leaves the panel mounted.
      clear();say("");controls();
    }
    function reset(){
      hide();cache.clear();signature=null;completedCount=0;
      get("results").open=false;get("filter").value="all";setSettingsOpen(true);
      controls();
    }
    async function run(){
      if(!match||!completedCount||busy)return;
      const k=cacheKey(),existing=cache.get(k);
      if(existing){report=existing;chooseReport({compact:true});return existing;}
      // Move focus before controls() disables the clicked Analyze button.
      // Otherwise Chromium can drop focus to body before settings collapses.
      if(settings.contains?.(document.activeElement))settingsTitle.focus?.({preventScroll:true});
      const job={canceled:false};busy=job;const source=match,selectedVersions=versions();
      report=null;setSettingsOpen(true);renderReport();say("Loading selected judges…");controls();
      const active=()=>busy===job&&!job.canceled;
      try{
        await yieldControl();
        if(!active())return;
        const judges=[];
        for(const version of selectedVersions){
          judges.push(await judgeLoader(version));if(!active())return;
        }
        const result=await A.analyzeMatch(source,{judges,cancelled:()=>!active(),onDecision:async(d,n,total)=>{
          if(active()){say("Analyzing "+n+" / "+total+" decisions…");await yieldControl();}
        }});
        if(!active()||!result)return;
        cache.set(k,result);report=result;say("Analysis ready. Select any recorded move.");setSettingsOpen(false);renderReport();return result;
      }catch(e){if(active()){report=null;setSettingsOpen(true);say("Analysis unavailable: "+(e.message||String(e)),true);renderReport();}}
      finally{if(active()){busy=null;controls();}}
    }
    runButton.addEventListener("click",()=>run());
    cancelButton.addEventListener("click",()=>cancel());
    function judgesChanged(){
      if(primary.value==="none"||secondary.value===primary.value)secondary.value="none";
      cancel();chooseReport();
    }
    for(const s of [primary,secondary])s.addEventListener("change",judgesChanged);
    addJudge.addEventListener("click",()=>{
      if(addJudge.disabled)return;
      secondary.value=secondary.value==="none"?(primary.value==="0.5"?"0.6":"0.5"):"none";
      judgesChanged();
    });
    get("filter").addEventListener("change",renderRows);
    exportButton.addEventListener("click",()=>{
      if(!report)return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");
      a.href=url;a.download="hanamikoji-analysis.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    controls();return Object.freeze({update,hide,reset,run});
  }
  root.HanamikojiAnalysisPanel=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiAnalysisPanel;
})(globalThis);
