"use strict";
// Presentation of the standalone analyzer within the existing Replay panel.
(function(root){
  const proofLabels={"missed-guaranteed-win":"Missed guaranteed win · loss possible","missed-immediate-win":"Missed guaranteed win · continuation possible","risked-immediate-loss":"Risked immediate loss","no-proof-found":"No proven mistake"};
  const finding=d=>d.proof.status==="checked"&&d.proof.classification!=="no-proof-found";
  const minimaxLabels={"unique-win":"Unique winning move","unique-survival":"Unique surviving move","missed-win":"Missed forced win","avoidable-loss":"Avoidable loss","all-lose":"All moves lose",optimal:"Optimal move"};
  const minimaxFinding=d=>d.minimax?.status==="checked"&&d.legalChoices>1&&!["optimal","all-lose"].includes(d.minimax.classification);
  function create({select,moveDisplay,onVariation=()=>{},activeVariation=()=>null,onVariationExport=()=>{},minimaxFactory=()=>root.HanamikojiMinimax?.createClient(),onRankingOpen=()=>{},onRankingScroll=()=>{},onReportChange=()=>{},judgeLoader=root.HanamikojiAnalysis.browserJudge,yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
    const A=root.HanamikojiAnalysis,$=id=>document.getElementById(id),get=id=>$("analysis-"+id);
    const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    const primary=get("judge1"),secondary=get("judge2"),runButton=get("run"),cancelButton=get("cancel"),exportButton=get("export"),status=get("status"),
      settings=get("settings"),settingsTitle=get("settings-title"),secondLabel=get("judge2-label"),addJudge=get("add-judge");
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(primary.value))primary.value="0.5";
    if(!["none","0.1","0.2","0.3","0.4","0.5","0.6"].includes(secondary.value))secondary.value="none";
    if(!["all","disagree","minimax"].includes(get("filter").value))get("filter").value="all";
    let match=null,location=null,canReveal=false,signature=null,report=null,busy=null,completedCount=0,rowRefs=[],markCandidateRows=()=>{},restoredSettings=null;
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
      const vs=versions(),label=vs.length?(vs.length===1?"Judge: ":"Judges: ")+vs.map(v=>"v"+v).join(", "):"Judge: None";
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
    // Both sources use canonical suit displays, including the intact pairs
    // of Competition. Join by move identity, never by position in a ranking.
    const displayKey=display=>JSON.stringify([display.label,display.groups]);
    function compareNumbers(a,b){
      for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i];
      return a.length-b.length;
    }
    function moveOrder(display){
      const action=display.label==="Take"?0:root.Hanamikoji.actions.findIndex(a=>a?.name===display.label);
      return [action,...display.groups.flatMap(g=>[...g,-1])];
    }
    function candidateDetails(d){
      const m=d.minimax?.status==="checked"?d.minimax:null,j=d.judges.find(x=>x.rank);
      if(!m&&!j)return null;
      const ranked=new Map((j?.rank??[]).map((r,i)=>[displayKey(r.display),{...r,rank:i+1}]));
      // Keep the minimax outcome/suit ordering when available; otherwise
      // preserve neural rank order. Do not fabricate results for either source.
      const candidates=m?m.candidates:j.rank;
      const details=el("details",undefined,"analysis-ranking"),body=el("div",undefined,"analysis-ranking-body");
      details.append(el("summary","Candidates ("+candidates.length+")"),body);
      const rows=[],played=displayKey(d.playedDisplay);
      function markRows(){
        const active=activeVariation();
        const key=active?.d.round===d.round&&active.d.step===d.step?displayKey(active.c.display):played;
        for(const {c,tr} of rows){
          const selected=displayKey(c.display)===key;
          tr.classList.toggle("analysis-current",selected);
          if(selected)tr.setAttribute("aria-current","true");else tr.removeAttribute("aria-current");
        }
      }
      markCandidateRows=markRows;
      details.addEventListener("toggle",()=>{
        if(!details.open)return;
        if(body.children.length){onRankingOpen();return;}
        if(m&&candidates.some(c=>c.line?.length))body.append(el("p","Select a move to review an optimal variation on the board.","muted small"));
        const modeled=j?.scoreKind==="expected-value";
        if(j)body.append(el("p",j.name+": "+scoreExplanation(j)+(modeled?" Modeled frequencies of winning now, another round, or losing now are separate from the perfect info minimax outcome.":""),
          "muted small"));
        const wrap=el("div",undefined,"analysis-ranking-wrap"),table=el("table",undefined,"analysis-ranking-table"),head=el("thead"),hr=el("tr"),tb=el("tbody");
        wrap.id="analysis-ranking-wrap";wrap.tabIndex=0;wrap.setAttribute("role","region");wrap.setAttribute("aria-label","Move candidates");wrap.addEventListener("scroll",onRankingScroll);
        const finalPoints=c=>c.scores[d.seat].points+"–"+c.scores[1-d.seat].points;
        const hasVariations=!!m&&candidates.some(c=>c.line?.length);
        function stacked(primary,secondary,cls){
          const td=el("td",undefined,cls);
          td.append(el("span",primary,"candidate-number"),el("span",secondary,"candidate-sub"));return td;
        }
        function candidateLabel(c){
          return c.display.label+" "+c.display.groups.map(g=>g.map(i=>root.Hanamikoji.suits[i].label).join(" ")).join(" / ");
        }
        function exportCell(c){
          const td=el("td",undefined,"candidate-export-cell");
          if(!c.line?.length)return td;
          const save=el("button","Export","analysis-jump candidate-export");
          save.type="button";save.title="Export variation";
          save.setAttribute("aria-label","Export variation: "+candidateLabel(c));save.setAttribute("aria-haspopup","dialog");save.setAttribute("aria-controls","export-dialog");
          save.addEventListener("click",()=>onVariationExport(d,c));
          td.append(save);return td;
        }
        // Sort presentation rows only, using unrounded numeric values and
        // preserving the canonical candidate/continuation association.
        const pointsKey=c=>[c.scores[d.seat].points,-c.scores[1-d.seat].points];
        const columns=[
          {id:"move",label:"Move",direction:1,key:c=>moveOrder(c.display)},
          ...(m?[
            {id:"outcome",label:"Outcome",direction:-1,key:c=>[c.value,...pointsKey(c)]}
          ]:[]),
          ...(j?[
            {id:"value",label:"v0.6 Value",direction:-1,key:(c,r)=>r?[r.score,-r.rank]:null},
            ...(modeled?[{id:"modeled",label:"v0.6 Win / continue / loss",direction:-1,key:(c,r)=>r?.outcome?[r.outcome.win,-r.outcome.loss]:null}]:[])
          ]:[]),
          ...(hasVariations?[{label:"",cls:"candidate-export-cell",ariaLabel:"Export variation"}]:[])
        ];
        if(hasVariations)table.classList.add("has-variations");
        if(modeled)table.classList.add("has-modeled");
        if(j)table.classList.add("has-value");
        const headers=[];
        let sortId=m?"outcome":"value",direction=-1;
        function sortRows(){
          const column=columns.find(c=>c.id===sortId);
          const ordered=rows.slice().sort((a,b)=>{
            const x=column.key(a.c,a.r),y=column.key(b.c,b.r);
            // Missing evaluations remain last in either direction.
            return x===null?(y===null?a.index-b.index:1):y===null?-1:direction*compareNumbers(x,y)||a.index-b.index;
          });
          tb.replaceChildren(...ordered.map(x=>x.tr));
          for(const [col,th] of headers){
            if(col.id===sortId)th.setAttribute("aria-sort",direction===1?"ascending":"descending");
            else th.removeAttribute("aria-sort");
          }
        }
        for(const col of columns){
          const th=el("th",undefined,col.cls??"candidate-col-"+col.id);th.scope="col";
          if(col.id){
            const b=el("button",col.label,"analysis-sort-button");b.type="button";
            b.title="Sort by "+col.label+". Click again to reverse.";
            b.addEventListener("click",()=>{direction=sortId===col.id?-direction:col.direction;sortId=col.id;sortRows();});
            th.append(b);headers.push([col,th]);
            if(col.id===sortId)th.setAttribute("aria-sort",direction===1?"ascending":"descending");
          }else{th.textContent=col.label;if(col.ariaLabel)th.setAttribute("aria-label",col.ariaLabel);}
          hr.append(th);
        }
        head.append(hr);table.append(head);
        for(const c of candidates){
          const tr=el("tr"),td=el("td"),r=ranked.get(displayKey(c.display));
          const notation=moveContent(c.display,"analysis-table-move");
          if(c.line?.length&&m){
            const review=el("button",undefined,"candidate-review");
            review.type="button";review.title="Review variation on the board";
            review.setAttribute("aria-label","Review variation: "+candidateLabel(c));
            review.append(notation);review.addEventListener("click",()=>onVariation(d,c,1));td.append(review);
            tr.classList.add("candidate-interactive");
            tr.addEventListener("click",e=>{if(!e.target?.closest?.("button"))onVariation(d,c,1);});
          }else td.append(notation);
          if(displayKey(c.display)===played)td.append(el("span","Played","analysis-detail"));
          tr.append(td);
          if(m)tr.append(stacked(finalPoints(c),c.outcome,"candidate-outcome"));
          if(j){
            tr.append(r?stacked(formatScore(j,r.score),"Rank "+r.rank,"candidate-value"):el("td","—","candidate-value"));
            if(modeled)tr.append(el("td",r?.outcome?outcomeText(r.outcome):"—"));
          }
          if(hasVariations)tr.append(exportCell(c));
          rows.push({c,r,tr,index:rows.length});tb.append(tr);
        }
        sortRows();markRows();
        table.append(tb);wrap.append(table);body.append(wrap);onRankingOpen();
      });
      details.open=true;
      return details;
    }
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
        b.append(el("span",j.name,"analysis-detail analysis-judge-name"),el("span",j.agrees?"Agrees":"Disagrees","analysis-badge "+(j.agrees?"agree":"risk")));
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
    function renderSelected(){
      markCandidateRows=()=>{};
      const box=get("selected");box.replaceChildren();
      if(!location||!match)return;
      if(!canReveal){box.append(el("p","Analysis of this round is available after scoring.","muted small"));return;}
      const d=selectedDecision();
      if(!d){
        box.append(el("p",report?"Select a recorded decision to see its analysis.":"Analyze the match to compare this move with the selected judges.","muted small"));return;
      }
      const grid=el("div",undefined,"analysis-selected-grid"),proof=proofContent(d),minimax=minimaxContent(d),candidates=candidateDetails(d);
      const showJudges=d.judges.length>0||d.legalChoices===1;
      if(showJudges)grid.append(judgesContent(d));
      if(proof){if(showJudges)grid.classList.add("has-proof");grid.append(proof);}
      if(minimax){grid.classList.add("has-minimax");grid.append(minimax);}
      if(candidates)grid.append(candidates);
      if(!showJudges&&!proof&&!minimax&&!candidates)grid.append(el("span","No exact check for this move","analysis-detail"));
      box.append(grid);
    }
    // Keep the full recorded-match report independent of variations.
    function renderRows(){
      const body=get("rows");body.replaceChildren();rowRefs=[];
      if(!report)return;
      const filter=get("filter").value,showJudges=report.summary.judges.length>0;
      for(const d of report.decisions){
        if(filter==="disagree"&&!d.judges.some(j=>!j.agrees)||filter==="minimax"&&!minimaxFinding(d))continue;
        const frame=match.replay.get(d.round,d.step+1,d.seat,false),info=root.HanamikojiReplay?.turnInfo(frame?.human.events??[],d.step+1);
        const tr=el("tr"),when=el("td"),go=el("button","R"+d.round+" · "+(info?info.turn+(info.kind==="choice"?" ↪":""):d.step+1),"analysis-jump");
        go.type="button";go.title=info?"Replay round "+d.round+" · "+info.label:"Replay this decision";
        go.addEventListener("click",()=>select?.(d.round,d.step+1));
        rowRefs.push({d,tr,go});
        when.append(go);
        const name=match.seatName?.(d.seat)??(report.players.every(x=>x==="local")||report.players.every(x=>!["local","remote"].includes(x))?"Player "+d.playerNumber:d.seat===0?"You":"Opponent");
        const version=root.HanamikojiIO.controllerLabel(d.controller,d.actualController);
        const move=el("td");move.append(el("span",name+(version?" · "+version:""),"analysis-detail"),moveContent(d.playedDisplay,"analysis-table-move"));
        if(!showJudges&&d.legalChoices===1)move.append(el("span","Forced move","analysis-badge forced"));
        const proof=el("td"),judges=el("td"),exact=proofContent(d);
        const mm=minimaxContent(d);if(mm)proof.append(mm);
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
      onReportChange(report);
      const results=get("results"),stats=get("stats");results.hidden=!report;stats.replaceChildren();
      if(!report){rowRefs=[];get("rows").replaceChildren();get("summary-note").textContent="";renderSelected();controls();return;}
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
      const name=p=>match.seatName?.(p)??(report.players.every(x=>x==="local")||report.players.every(x=>!["local","remote"].includes(x))?"Player "+(report.decisions.find(d=>d.seat===p)?.playerNumber??(p===report.firstStarter?1:2)):p===0?"You":"Opponent");
      const note=root.HanamikojiIO.neuralNote(report.neuralProvenance,name);
      get("summary-note").textContent="Completed rounds only."+(report.skippedRounds.length?" Unfinished round(s) skipped: "+report.skippedRounds.join(", ")+".":"")+(report.summary.judges.length?" Scores are judge-specific, not comparable win probabilities.":"")+(note?" "+note:"");
      controls();renderSelected();renderRows();
    }
    function cancel(message="Analysis canceled."){
      if(busy){busy.canceled=true;busy.client?.close();busy=null;say(message);}
      controls();
    }
    function clear(){
      report=null;renderReport();
    }
    function chooseReport({compact=false}={}){
      report=cache.get(cacheKey())??null;
      if(!report||compact)setSettingsOpen(!report);
      say(report?"Analysis ready. Select any recorded move.":completedCount?"Choose optional judges, then analyze the completed rounds.":"Complete a round to enable analysis.");
      renderReport();
    }
    function update(m,at,revealed){
      const next=A.snapshotKey(m),changed=signature!==next,wasHidden=!match,positionChanged=!location||location.round!==at.round||location.step!==at.step||canReveal!==!!revealed;
      if(changed){cancel();cache.clear();signature=next;completedCount=A.completed(m).records.length;report=null;}
      match=m;location={...at};canReveal=!!revealed;
      if(changed||wasHidden){chooseReport({compact:true});if(restoredSettings!==null){setSettingsOpen(restoredSettings);restoredSettings=null;}}
      else{if(positionChanged)renderSelected();if(report)markSelected();controls();}
    }
    function hide(){
      cancel();match=null;location=null;canReveal=false;report=null;
      // Explicit Hide replay scrubs the panel but retains cached reports.
      // Closing the outer History dialog leaves the panel mounted.
      clear();say("");controls();
    }
    function reset(){
      hide();cache.clear();signature=null;completedCount=0;restoredSettings=null;
      get("results").open=false;get("filter").value="all";setSettingsOpen(true);
      controls();
    }
    async function run(){
      if(!match||!completedCount||busy)return;
      const k=cacheKey(),existing=cache.get(k);
      if(existing){report=existing;get("results").open=true;chooseReport({compact:true});return existing;}
      // Move focus before controls() disables the clicked Analyze button.
      // Otherwise Chromium can drop focus to body before settings collapses.
      if(settings.contains?.(document.activeElement))settingsTitle.focus?.({preventScroll:true});
      const job={canceled:false,client:null};busy=job;const source=match,selectedVersions=versions();
      report=null;setSettingsOpen(true);renderReport();say("Loading selected judges…");controls();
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
        cache.set(k,result);report=result;say("Analysis ready. Select any recorded move.");setSettingsOpen(false);get("results").open=true;renderReport();return result;
      }catch(e){if(active()){report=null;setSettingsOpen(true);say("Analysis unavailable: "+(e.message||String(e)),true);renderReport();}}
      finally{job.client?.close();if(active()){busy=null;controls();}}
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
    // Reports are versioned and tied to the completed-match signature.
    // No pending computations are serialized or restarted on reload.
    function snapshotState(){
      if(!match||!signature)return null;
      const entries=[...cache],key=cacheKey();
      entries.sort((a,b)=>Number(b[0]===key)-Number(a[0]===key));
      return {version:1,signature,primary:primary.value,secondary:secondary.value,filter:get("filter").value,settingsOpen:settings.open,resultsOpen:get("results").open,entries};
    }
    function restoreState(m,data){
      if(!data||data.version!==1||data.signature!==A.snapshotKey(m)||!Array.isArray(data.entries))return false;
      const versions=["none","0.1","0.2","0.3","0.4","0.5","0.6"];
      if(!versions.includes(data.primary)||!versions.includes(data.secondary))return false;
      const restored=new Map(),records=A.completed(m).records;
      for(const entry of data.entries){
        if(!Array.isArray(entry)||entry.length!==2)continue;
        const [key,value]=entry;
        if(typeof key!=="string"||key.split(",").some(v=>v&&!versions.includes(v))||!value||!Array.isArray(value.decisions)||!Array.isArray(value.summary?.judges)||!Array.isArray(value.neuralProvenance)||!Array.isArray(value.skippedRounds)||!Array.isArray(value.players))continue;
        if(JSON.stringify(value.players)!==JSON.stringify(m.players)||value.decisions.length!==records.reduce((n,r)=>n+r.events.filter(e=>e.kind!=="score").length,0))continue;
        if(!value.decisions.every(d=>records.find(r=>r.round===d.round)?.events[d.step]?.player===d.seat&&d.playedDisplay&&d.proof&&Array.isArray(d.judges)))continue;
        restored.set(key,value);
      }
      cache.clear();for(const [key,value] of restored)cache.set(key,value);
      signature=data.signature;completedCount=records.length;
      primary.value=data.primary;secondary.value=data.secondary;
      get("filter").value=["all","disagree","minimax"].includes(data.filter)?data.filter:"all";
      get("results").open=!!data.resultsOpen;restoredSettings=!!data.settingsOpen;return true;
    }
    controls();return Object.freeze({update,hide,reset,run,snapshotState,restoreState,markCandidates:()=>markCandidateRows()});
  }
  root.HanamikojiAnalysisPanel=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiAnalysisPanel;
})(globalThis);
