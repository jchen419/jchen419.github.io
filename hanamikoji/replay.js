"use strict";
// Read-only replay snapshots of actual transitions, independent of the bot.
// Both player views are recorded privately; the opponent view is exposed to
// the replay UI automatically, and only, after that round has finished.
// The unused card follows the same completed-round reveal policy.
globalThis.HanamikojiReplay=(function(E){
  function create(){
    const rounds=new Map();
    function record(s){
      let entry=rounds.get(s.round);
      if(!entry){entry={frames:[],complete:false,unused:s.removed};rounds.set(s.round,entry);}
      const step=s.events.length,last=entry.frames[entry.frames.length-1];
      if(last&&last.human.events.length===step)return false;
      const finished=s.phase==="roundEnd"||s.phase==="gameOver";
      function add(state){
        const human=E.view(state,0),bot=E.view(state,1);
        entry.frames.push({human,bot});
      }
      // Scoring is part of the final engine transition. Preserve an additional
      // pre-reveal frame using the actual table and the previous favor markers.
      if(finished&&s.events[step-1]?.kind==="score"&&last&&last.human.events.length===step-2){
        add({...s,phase:"scoring",winner:null,owners:last.human.owners.slice(),events:s.events.slice(0,-1)});
      }
      add(s);entry.complete=finished;return true;
    }
    function locations(){
      return [...rounds].flatMap(([round,e])=>e.frames.map(f=>({round,step:f.human.events.length})));
    }
    function get(round,step,viewer=0,spectator=false){
      const e=rounds.get(round),f=e?.frames.find(x=>x.human.events.length===step);
      if(!f)return null;
      return {human:viewer===0?f.human:f.bot,bot:e.complete||spectator?(viewer===0?f.bot:f.human):null,canReveal:e.complete,
        unused:e.complete||spectator?e.unused:null};
    }
    function clear(){rounds.clear();}
    return Object.freeze({record,locations,get,clear});
  }
  // PageUp/PageDown visit the start/end of the current round first;
  // repeating at that boundary visits the previous/next round's boundary.
  function jump(locations,at,key){
    if(!locations.length)return null;
    if(key==="Home")return locations[0];
    if(key==="End")return locations.at(-1);
    const starts=locations.filter(p=>p.step===0),current=at??locations[0];
    if(key==="PageUp"){
      return starts.find(p=>p.round===(current.step===0?current.round-1:current.round))??starts[0];
    }
    if(key==="PageDown"){
      const end=locations.findLast(p=>p.round===current.round);
      if(end&&current.step<end.step)return end;
      return locations.findLast(p=>p.round===current.round+1)??null;
    }
    // Legacy Ctrl+Right: go directly to the next round's start.
    if(key==="NextRound")return starts.find(p=>p.round>current.round)??null;
    return null;
  }
  // Engine step IDs stay stable for snapshots, saves and analysis. Display
  // numbering counts actual actions; a response belongs to the same turn.
  function turnInfo(events,step=events.length){
    const e=events[step-1],turn=events.slice(0,step).filter(x=>x.kind==="hidden"||x.kind==="offer").length;
    const kind=e?.kind??"start";
    return {turn,kind,label:kind==="start"?"Start":kind==="score"?"Reveal":"Move "+turn+(kind==="choice"?" · Response":"")};
  }
  return Object.freeze({create,jump,turnInfo});
})(globalThis.Hanamikoji);
