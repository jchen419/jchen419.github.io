"use strict";
// Portable match I/O. The save module remains the single canonical restore path.
globalThis.HanamikojiIO=(function(E,S){
  const itemNames=Object.freeze(["Scroll","Flute","Fan","Shamisen","Umbrella","Tea set","Flowers"]);
  const person=p=>p===0?"You":"Opponent";
  const scoreText=(v,p)=>v.scores[p].favors+" favor"+(v.scores[p].favors===1?"":"s")+" · "+v.scores[p].points+" pts";
  const complete=v=>v.phase==="roundEnd"||v.phase==="gameOver";
  const historyTitle=r=>"Round "+r.round+(complete(r)?" · Complete":" · In progress");
  const historySummary=(r,opponent="Bot")=>person(r.starter)+" started"+(complete(r)?" · You: "+scoreText(r,0)+" · "+opponent+": "+scoreText(r,1):"");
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
  const check=(ok,m)=>{if(!ok)throw Error("Invalid match: "+m);};
  function restore(text){
    check(typeof text==="string"&&text.trim(),"paste a match first");
    const input=text.trim(),game=globalThis.HanamikojiTurnCodec?.readGame(input);
    if(game)return game;
    const online=globalThis.HanamikojiOnline?.read(input);
    if(online)return online;
    if(input.startsWith("{")){const r=S.restore(input);check(r.level!=="human","multiplayer session metadata is missing");return r;}
    throw Error("Invalid match: paste a compact game fragment or turn link. Old text histories are no longer supported.");
  }
  function exportGame(level,state,archive,selected,seed,online=null){
    return "#game=1."+globalThis.HanamikojiTurnCodec.encodeGame(level,state,archive,selected,seed,online);
  }
  return Object.freeze({itemNames,scoreText,historyTitle,historySummary,describe,exportGame,restore});
})(globalThis.Hanamikoji,globalThis.HanamikojiSave);
