"use strict";
// Portable match I/O. The save module remains the single canonical restore path.
globalThis.HanamikojiIO=(function(E,S){
  const itemNames=Object.freeze(["Scroll","Flute","Fan","Shamisen","Umbrella","Tea set","Flowers"]);
  const person=p=>p===0?"You":"Opponent";
  const scoreText=(v,p)=>v.scores[p].points+" pts, "+v.scores[p].favors+" suit"+(v.scores[p].favors===1?"":"s");
  const complete=v=>v.phase==="roundEnd"||v.phase==="gameOver";
  const historyTitle=r=>"Round "+r.round+(complete(r)?" · Complete":" · In progress");
  const historySummary=(r,names=["You","Opponent"])=>names[r.starter]+" started"+(complete(r)?" · "+names[0]+": "+scoreText(r,0)+" · "+names[1]+": "+scoreText(r,1):"");
  function describe(e,v,words,cards,names=["You","Opponent"],other=null,offer=null,present=false){
    const subject=names[e.player];
    const verb=(seat,base,past)=>present?base+(names[seat]==="You"?"":"s"):past;
    if(e.kind==="hidden"){
      words(subject+" "+verb(e.player,"play","played")+" "+E.actions[e.action].name);
      const revealed=e.action===1?v.revealedSecrets:v.revealedDiscards;
      const visible=e.player===0?(e.action===1?v.secret:v.discard):revealed?revealed[1]:other?(e.action===1?other.secret:other.discard):null;
      if(visible){words(": ");cards(visible);}
      words(".");
    }else if(e.kind==="offer"){
      words(subject+" "+verb(e.player,"play","played")+" ");
      if(offer)offer(e);
      else{
        // Accessible text retains the action name and the distinction between
        // a Gift's three cards and Competition's two pairs.
        words(E.actions[e.action].name+" ");
        if(e.action===3)cards(e.groups.flat());
        else e.groups.forEach((g,i)=>{if(i)words(" / ");words("[");cards(g);words("]");});
      }
      words(".");
    }else if(e.kind==="choice"){
      words(subject+" "+verb(e.player,"take","took")+" ");cards(e.taken);
      words("; "+names[1-e.player]+" "+verb(1-e.player,"receive","received")+" ");cards(e.given);words(".");
    }else if(e.kind==="score"){
      words("Secrets: "+names[0]+" ");cards(v.revealedSecrets[0]);words("; "+names[1]+" ");cards(v.revealedSecrets[1]);words(". Discards: "+names[0]+" ");cards(v.revealedDiscards[0]);words("; "+names[1]+" ");cards(v.revealedDiscards[1]);words(". Unused: ");cards([v.revealedUnused]);words(".");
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
    throw Error("Invalid match: paste a game code or turn link. Old text histories are no longer supported.");
  }
  function exportGame(level,state,archive,selected,seed,online=null,neuralMoves=[],series=[0,0]){
    const prior=S.seriesScore(online?online.series:series);
    return (prior.some(Boolean)?"5.":online?.generation?"4.":neuralMoves.length?"3.":"2.")+globalThis.HanamikojiTurnCodec.encodeGame(level,state,archive,selected,seed,online,neuralMoves,series);
  }
  const controllerLabel=(configured,actual)=>configured==="0.6"?(actual===null?"v0.6 (unverified)":actual==="0.5"?"v0.5 (fallback)":actual==="forced"?"Forced move":"v0.6"):configured==="local"||configured==="remote"?"":"v"+configured;
  function neuralNote(summary,seatName){
    return summary.filter(s=>s.fallback||s.unverified||s.forced).map(s=>seatName(s.seat)+": "+[s.fallback?s.fallback+" v0.5 fallback move(s)":"",s.unverified?s.unverified+" unverified v0.6 move(s)":"",s.neural?s.neural+" verified v0.6 move(s)":"",s.forced?s.forced+" forced move(s) (no evaluation needed)":""
    ].filter(Boolean).join(", ")+".").join(" ");
  }
  return Object.freeze({itemNames,scoreText,historyTitle,historySummary,describe,exportGame,restore,controllerLabel,neuralNote});
})(globalThis.Hanamikoji,globalThis.HanamikojiSave);
