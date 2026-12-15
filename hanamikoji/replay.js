"use strict";
// Read-only replay snapshots of actual transitions, independent of the bot.
// Both player views are recorded privately; the opponent view is exposed to
// the replay UI only after that round has finished and reveal is requested.
globalThis.HanamikojiReplay=(function(E){
  function create(){
    const rounds=new Map();
    function record(s){
      let entry=rounds.get(s.round);
      if(!entry){entry={frames:[],complete:false};rounds.set(s.round,entry);}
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
    function get(round,step,reveal=false){
      const e=rounds.get(round),f=e?.frames.find(x=>x.human.events.length===step);
      if(!f)return null;
      return {human:f.human,bot:e.complete&&reveal?f.bot:null,canReveal:e.complete};
    }
    function clear(){rounds.clear();}
    return Object.freeze({record,locations,get,clear});
  }
  return Object.freeze({create});
})(globalThis.Hanamikoji);
