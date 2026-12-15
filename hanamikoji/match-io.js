"use strict";
// Portable match I/O. The save module remains the single canonical restore path.
globalThis.HanamikojiIO=(function(E,S){
  const itemNames=Object.freeze(["Scroll","Flute","Fan","Shamisen","Umbrella","Tea set","Flowers"]);
  const person=p=>p===0?"You":"Opponent";
  const scoreText=(v,p)=>v.scores[p].favors+" favor"+(v.scores[p].favors===1?"":"s")+" · "+v.scores[p].points+" pts";
  const complete=v=>v.phase==="roundEnd"||v.phase==="gameOver";
  const historyTitle=r=>"Round "+r.round+(complete(r)?" · Complete":" · In progress");
  const historySummary=(r,opponent="Bot")=>person(r.starter)+" started"+(complete(r)?" · You: "+scoreText(r,0)+" · "+opponent+": "+scoreText(r,1):"");
  const suitLabels=E.suits.map((s,i)=>s.label+" ("+itemNames[i]+")");
  const cardText=ids=>ids.map(id=>suitLabels[E.suitOf(id)]).join(", ");
  function describe(e,v,words,cards){
    const subject=person(e.player);
    if(e.kind==="hidden"){
      words(subject+" played "+E.actions[e.action].name);
      if(e.player===0){words(": ");cards(e.action===1?v.secret:v.discard);}
      words(".");
    }else if(e.kind==="offer"){
      words(subject+" offered ");
      e.groups.forEach((g,i)=>{if(i)words(" / ");words("[");cards(g);words("]");});words(".");
    }else if(e.kind==="choice"){
      words(subject+" took ");cards(e.taken);
      words("; "+(e.player===0?"opponent":"you")+" received ");cards(e.given);words(".");
    }else if(e.kind==="score"){
      words("Secrets: you ");cards(v.revealedSecrets[0]);words("; opponent ");cards(v.revealedSecrets[1]);words(". Discards: you ");cards(v.revealedDiscards[0]);words("; opponent ");cards(v.revealedDiscards[1]);words(". Unused: ");cards([v.revealedUnused]);words(".");
    }
  }
  function eventText(e,v){let text="";describe(e,v,s=>text+=s,ids=>text+=cardText(ids));return text;}
  function historyText(version,botName,state,archive,human=false){
    const opponent=human?"Opponent":"Bot";
    const rounds=[...archive,E.view(state,0)].map(r=>[
      historyTitle(r),historySummary(r,opponent),
      ...(r.events.length?r.events.map((e,i)=>(i+1)+". "+eventText(e,r)):["No actions yet."]),
      ...(r.revealedDeal?["Initial hands (6 cards each):","You: "+cardText(r.revealedDeal.initialHands[0]),opponent+": "+cardText(r.revealedDeal.initialHands[1]),"Draw order (one card per turn; first draw included):","You: "+cardText(r.revealedDeal.draws[0]),opponent+": "+cardText(r.revealedDeal.draws[1])]:[])
    ].join("\n"));
    return ["Hanamikoji · v"+version+" · "+opponent+": "+botName,...rounds].join("\n\n");
  }
  const resumePrefix="Resume data (includes hidden cards): ";
  function copy(version,botName,level,state,archive,selected,seed){
    const summary=historyText(version,botName,state,archive);
    // A completed round already exposes its whole deal; no redundant save block.
    return complete(state)?summary:summary+"\n\n"+resumePrefix+S.encode(level,state,archive,null,selected,seed);
  }
  const check=(ok,m)=>{if(!ok)throw Error("Invalid history: "+m);};
  const match=(s,re,m)=>{const result=s?.match(re);check(result,m);return result;};
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const types=ids=>ids.map(E.suitOf);
  function cards(text){
    check(typeof text==="string"&&text.length>0,"missing card list");
    return text.split(/,\s*/).map(label=>{const i=suitLabels.indexOf(label.trim());check(i>=0,"unknown card "+label);return i;});
  }
  function parseRound(lines,number,owners,previous){
    const title=match(lines[0],/^Round (\d+) · (Complete|In progress)$/,"round heading");
    check(Number(title[1])===number,"round numbering");
    check(title[2]==="Complete","older unfinished histories lack the hidden deal and cannot be resumed; use a new Copy export with resume data");
    const summary=match(lines[1],/^(You|Opponent) started · You: (\d+) favors? · (\d+) pts · Bot: (\d+) favors? · (\d+) pts$/,"round score");
    const starter=summary[1]==="You"?0:1;
    check(!previous||previous.phase==="roundEnd"&&starter===1-previous.starter,"round transition");
    check(lines.length===21,"incomplete round (requires all 13 events, initial hands and draws)");
    const moves=lines.slice(2,15).map((line,i)=>{const m=match(line,/^(\d+)\. (.*)$/,"numbered event");check(Number(m[1])===i+1,"event numbering");return m[2];});
    const score=match(moves[12],/^Secrets(?: revealed)?: you (.+); opponent (.+)\. Discards(?: revealed)?: you (.+); opponent (.+)\. Unused(?: card)?: (.+)\.$/,"round reveal");
    const secret=[cards(score[1]),cards(score[2])],discard=[cards(score[3]),cards(score[4])],removed=cards(score[5]);
    check(secret.every(x=>x.length===1)&&discard.every(x=>x.length===2)&&removed.length===1,"hidden card counts");
    check(lines[15]==="Initial hands (6 cards each):"&&lines[18]==="Draw order (one card per turn; first draw included):","missing initial hands or draw order");
    const handTypes=[cards(match(lines[16],/^You: (.+)$/,"your initial hand")[1]),cards(match(lines[17],/^Bot: (.+)$/,"bot initial hand")[1])];
    const drawTypes=[cards(match(lines[19],/^You: (.+)$/,"your draws")[1]),cards(match(lines[20],/^Bot: (.+)$/,"bot draws")[1])];
    check(handTypes.every(h=>h.length===6)&&drawTypes.every(h=>h.length===4),"deal size");
    // Printed histories identify suits, not individual copies. Give identical
    // cards deterministic physical IDs without changing any visible position.
    const pool=E.suits.map(()=>[]);
    for(let id=0;id<21;id++)pool[E.suitOf(id)].push(id);
    function allocate(suits){return suits.map(t=>{check(pool[t].length>0,"too many "+suitLabels[t]);return pool[t].shift();});}
    const initialHands=handTypes.map(allocate),draws=drawTypes.map(allocate),unused=allocate(removed)[0];
    check(pool.every(p=>!p.length),"card conservation");
    const sequence=Array.from({length:8},(_,i)=>draws[(starter+i)%2][Math.floor(i/2)]);
    const s={round:number,starter,turn:starter,owners:owners.slice(),hands:initialHands.map(h=>h.slice()),deck:sequence.reverse(),removed:unused,
      used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],pending:null,phase:"act",winner:null,events:[],
      initialHands:initialHands.map(h=>h.slice()),draws:[[],[]]};
    const first=s.deck.pop();s.hands[starter].push(first);s.draws[starter].push(first);
    function findCards(p,suits){const hand=s.hands[p].slice();return suits.map(t=>{
      const i=hand.findIndex(id=>E.suitOf(id)===t);check(i>=0,"card not in "+person(p)+"'s hand");return hand.splice(i,1)[0];
    });}
    for(const line of moves.slice(0,12)){
      let m;
      if((m=line.match(/^(You|Opponent) played (Secret|Discard)(?:: (.+))?\.$/))){
        const p=m[1]==="You"?0:1,k=m[2]==="Secret"?1:2,suits=(k===1?secret:discard)[p];
        check(p===0?!!m[3]&&equal(cards(m[3]),suits):!m[3]||equal(cards(m[3]),suits),"hidden action disagrees with reveal");
        E.play(s,p,k,findCards(p,suits));
      }else if((m=line.match(/^(You|Opponent) offered (.+)\.$/))){
        const p=m[1]==="You"?0:1,groups=m[2].split(/\s+\/\s+/).map(g=>cards(match(g,/^\[(.+)\]$/,"offer group")[1]));
        const k=groups.length===3&&groups.every(g=>g.length===1)?3:groups.length===2&&groups.every(g=>g.length===2)?4:0;
        check(k,"invalid offer groups");E.play(s,p,k,findCards(p,groups.flat()));
      }else if((m=line.match(/^(You|Opponent) took (.+); (opponent|you) received (.+)\.$/))){
        const p=m[1]==="You"?0:1,taken=cards(m[2]),given=cards(m[4]);
        check(m[3]===(p===0?"opponent":"you")&&s.pending,"invalid choice");
        const g=s.pending.groups;
        // Compare both sides: identical offered groups may have different
        // positions, and the printed order of remaining cards disambiguates.
        const i=g.findIndex((x,j)=>equal(types(x),taken)&&equal(types(g.filter((_,k)=>k!==j).flat()),given));
        check(i>=0,"choice does not match offer");E.choose(s,p,i);
      }else throw Error("Invalid history: unrecognized event "+line);
    }
    check(complete(s)&&s.events.length===13&&s.events[12].kind==="score","round did not complete");
    check(equal(s.draws.map(types),drawTypes),"draw order mismatch");
    const v=E.view(s,0);
    check(equal(v.revealedSecrets.map(types),secret)&&equal(v.revealedDiscards.map(types),discard),"reveal mismatch");
    check(equal([v.scores[0].favors,v.scores[0].points,v.scores[1].favors,v.scores[1].points],summary.slice(2).map(Number)),"score disagrees with reconstructed board");
    return s;
  }
  function legacy(text){
    const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const header=match(lines.shift(),/^Hanamikoji · v[\w.-]+ · Bot: .+ v(0\.[1-5])$/,"missing or unsupported bot version");
    const rounds=[];for(const line of lines){if(/^Round \d+ · /.test(line))rounds.push([]);check(rounds.length,"missing round");rounds.at(-1).push(line);}
    check(rounds.length,"no rounds");
    let state=null,archive=[],owners=Array(7).fill(null);
    for(let i=0;i<rounds.length;i++){
      const next=parseRound(rounds[i],i+1,owners,state);
      if(state)archive.push(E.view(state,0));
      state=next;owners=state.owners.slice();
    }
    // Replay is derived from canonical engine transitions, just like autosave.
    // The old format never recorded the random decision seed.
    return S.restore(S.encode(header[1],state,archive,null,[],S.randomSeed()));
  }
  function restore(text){
    check(typeof text==="string"&&text.trim(),"paste a match first");
    const input=text.trim(),game=globalThis.HanamikojiTurnCodec?.readGame(input);
    if(game)return game;
    const online=globalThis.HanamikojiOnline?.read(input);
    if(online)return online;
    if(input.startsWith("{")){const r=S.restore(input);check(r.level!=="human","multiplayer session metadata is missing");return r;}
    const lines=input.split(/\r?\n/),footers=lines.filter(s=>s.startsWith(resumePrefix));
    if(footers.length){
      check(footers.length===1&&lines.at(-1)===footers[0],"invalid resume data footer");
      check(/^Hanamikoji · v/.test(input),"missing history heading");
      // Resume data is authoritative; never fill in missing hidden cards.
      const r=S.restore(footers[0].slice(resumePrefix.length));check(r.level!=="human","multiplayer session metadata is missing");return r;
    }
    return legacy(input);
  }
  function exportGame(level,state,archive,selected,seed,online=null){
    return "#game=1."+globalThis.HanamikojiTurnCodec.encodeGame(level,state,archive,selected,seed,online);
  }
  return Object.freeze({itemNames,scoreText,historyTitle,historySummary,describe,historyText,copy,exportGame,restore});
})(globalThis.Hanamikoji,globalThis.HanamikojiSave);
