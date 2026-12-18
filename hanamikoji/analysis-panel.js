"use strict";
// Presentation of the standalone analyzer within the existing Replay panel.
(function(root){
  const proofLabels={"missed-guaranteed-win":"Proven missed guaranteed win","missed-immediate-win":"Missed guaranteed immediate win","risked-immediate-loss":"Risked immediate loss","no-proof-found":"No proven mistake"};
  const finding=d=>d.proof.status==="checked"&&d.proof.classification!=="no-proof-found";
  function create({select,suitCounter,judgeLoader=root.HanamikojiAnalysis.browserJudge,yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
    const A=root.HanamikojiAnalysis,$=id=>document.getElementById(id),get=id=>$("analysis-"+id);
    const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    const primary=get("judge1"),secondary=get("judge2"),runButton=get("run"),cancelButton=get("cancel"),exportButton=get("export"),status=get("status"),
      settings=get("settings"),settingsTitle=get("settings-title"),secondLabel=get("judge2-label"),addJudge=get("add-judge");
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(primary.value))primary.value="0.5";
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(secondary.value))secondary.value="none";
    if(!["all","disagree","proof"].includes(get("filter").value))get("filter").value="all";
    let match=null,location=null,canReveal=false,signature=null,report=null,busy=null,completedCount=0;
    // Keep reports across replay navigation/closing, but never across different
    // completed snapshots. In-progress moves do not change the snapshot.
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
      runButton.disabled=!match||!completedCount||!!busy;
      primary.disabled=secondary.disabled=!!busy;
      cancelButton.hidden=!busy;
      exportButton.disabled=!report||!!busy;
    }
    function suitGroup(suits){
      const group=el("span",undefined,"history-cards");
      for(const i of suits)group.append(suitCounter(i));
      return group;
    }
    function moveContent(display,cls,prefix=""){
      const move=el("span",undefined,cls);
      move.classList.add("analysis-move");
      move.append(el("span",prefix+display.label));
      display.groups.forEach((g,i)=>{
        if(i)move.append(el("span","/","analysis-pair-divider"));
        const group=suitGroup(g);
        if(display.groups.length>1)group.classList.add("analysis-pair");
        move.append(group);
      });
      return move;
    }
    function secretContent(label){
      if(label===null)return el("span","none");
      return suitGroup([root.Hanamikoji.suits.findIndex(s=>s.label===label)]);
    }
    function proofContent(d){
      const frag=el("div",undefined,"analysis-proof");
      if(d.proof.status!=="checked"){
        const badge=el("span","Exact check: final decisions only","analysis-badge");
        badge.title="The proof checker covers the final action of a round and any response to that action. Earlier moves may still have judge recommendations.";
        frag.append(badge);return frag;
      }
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
    function judgesContent(d){
      const box=el("div",undefined,"analysis-judges");
      if(d.legalChoices===1){
        const badge=el("span","Forced move","analysis-badge forced");
        badge.title="Only one distinct legal move by suit. No judge evaluation is needed.";
        box.append(badge);return box;
      }
      if(!d.judges.length)box.append(el("span","No judge","analysis-detail"));
      for(const j of d.judges){
        const b=el("div",undefined,"analysis-judge");
        b.append(el("span",j.name,"analysis-detail analysis-judge-name"),el("span",j.agrees?"Agrees":"Disagrees","analysis-badge "+(j.agrees?"agree":"risk")));
        if(!j.agrees)b.append(moveContent(j.recommendedDisplay,"analysis-recommendation"));
        if(Number.isFinite(j.rawScoreDifference)){
          const score=j.agrees?j.playedScore.toFixed(3):j.playedScore.toFixed(3)+" → "+j.recommendedScore.toFixed(3);
          b.append(el("span","Raw score: "+score,"analysis-detail analysis-judge-score"));
        }
        b.append(el("span",j.mode,"analysis-detail analysis-judge-mode"));box.append(b);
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
      grid.append(proof,judgesContent(d));box.append(grid);
    }
    function renderRows(){
      const body=get("rows");body.replaceChildren();
      if(!report)return;
      const filter=get("filter").value,chosen=selectedDecision();
      for(const d of report.decisions){
        if(filter==="disagree"&&!d.judges.some(j=>!j.agrees)||filter==="proof"&&!finding(d))continue;
        const tr=el("tr"),when=el("td"),go=el("button","R"+d.round+" · "+(d.step+1),"analysis-jump");
        go.type="button";go.title="Replay this decision";
        go.addEventListener("click",()=>select?.(d.round,d.step+1));
        if(d===chosen){tr.classList.add("analysis-current");go.setAttribute("aria-current","step");}
        when.append(go);
        const move=el("td");move.append(el("span","Seat "+(d.seat+1)+" · "+d.controller,"analysis-detail"),moveContent(d.playedDisplay,"analysis-table-move"));
        const proof=el("td"),judges=el("td");proof.append(proofContent(d));judges.append(judgesContent(d));
        tr.append(when,move,proof,judges);body.append(tr);
      }
      if(!body.children.length){const tr=el("tr"),td=el("td","No matching decisions.");td.colSpan=4;tr.append(td);body.append(tr);}
    }
    function renderReport(){
      const results=get("results"),stats=get("stats");results.hidden=!report;stats.replaceChildren();
      if(!report){get("rows").replaceChildren();get("summary-note").textContent="";renderSelected();controls();return;}
      const s=report.summary;
      function stat(n,label){const e=el("div",undefined,"analysis-stat");e.append(el("strong",String(n)),el("span",label,"analysis-detail"));stats.append(e);}
      stat(s.nonForced+" / "+s.decisions,"Non-forced / total");
      stat(report.decisions.filter(d=>d.legalChoices>1&&d.proof.status==="checked").length,"Non-forced exact checks");
      stat(s.missedGuaranteedWins,"Proven missed wins");stat(s.missedImmediateWins,"Missed immediate wins");stat(s.riskedImmediateLoss,"Immediate-loss risks");
      for(const j of s.judges)stat(j.disagreements+" / "+(j.agreements+j.disagreements),j.name+" disagreements");
      get("summary-note").textContent="Completed rounds only."+(report.skippedRounds.length?" Unfinished round(s) skipped: "+report.skippedRounds.join(", ")+".":"")+" Raw scores are judge-specific, not comparable win probabilities.";
      renderSelected();renderRows();controls();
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
      const next=A.snapshotKey(m),changed=signature!==next,wasHidden=!match;
      if(changed){cancel();cache.clear();signature=next;completedCount=A.completed(m).records.length;report=null;}
      match=m;location={...at};canReveal=!!revealed;
      if(changed||wasHidden){chooseReport({compact:true});}
      else{renderSelected();if(report)renderRows();controls();}
    }
    function hide(){
      cancel();match=null;location=null;canReveal=false;report=null;
      // Scrub the DOM on dialog closure or handoff. Completed-snapshot reports
      // are reusable only if the next opened match has the identical signature.
      clear();say("");controls();
    }
    async function run(){
      if(!match||!completedCount||busy)return;
      const k=cacheKey(),existing=cache.get(k);
      if(existing){report=existing;chooseReport({compact:true});return existing;}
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
        cache.set(k,result);report=result;say("Analysis ready. Select any recorded move.");renderReport();setSettingsOpen(false);return result;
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
    controls();return Object.freeze({update,hide,run});
  }
  root.HanamikojiAnalysisPanel=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiAnalysisPanel;
})(globalThis);
