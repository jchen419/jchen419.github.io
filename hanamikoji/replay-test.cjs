"use strict";
// Compact exports of user-supplied completed games. Keep the established game
// and move numbers (and deterministic physical IDs) for bot research tests.
require("./engine.js");
require("./replay.js");
require("./match-save.js");
require("./match-io.js");
require("./turn-codec.js");
require("./online-game.js");
const E=globalThis.Hanamikoji,I=globalThis.HanamikojiIO;
const fixtures=require("./recorded-games.json");
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),assert=(x,m)=>{if(!x)throw Error(m);},types=ids=>ids.map(E.suitOf);
const records=[],positions=[];
for(const fixture of fixtures){
  const match=I.restore(fixture.fragment);
  assert(match.level===fixture.bot&&match.state.phase==="gameOver","Recorded bot and game end");
  const views=[...match.archive,E.view(match.state,0)];
  assert(views.length===fixture.rounds.length,"Recorded round count");
  assert(I.exportGame(match.level,match.state,match.archive,match.selected,match.decisionSeed)===fixture.fragment,"Canonical compact export");
  for(const v of views){
    const expected=fixture.rounds[v.round-1];
    assert(eq(v.scores.map(s=>s.points),expected.scores)&&eq(v.scores.map(s=>s.favors),expected.favors)&&v.winner===expected.winner,"Recorded score and winner");
    const moves=v.events.filter(e=>e.kind!=="score").map((e,i)=>{
      const frame=match.replay.get(v.round,i);
      assert(frame&&frame.bot&&frame.canReveal,"Completed-round opponent observations");
      if(e.kind==="choice")return [e.player,0,frame.human.pending.groups.findIndex(g=>eq(g,e.taken))];
      const cards=e.kind==="offer"?e.groups.flat():(e.action===1?v.revealedSecrets:v.revealedDiscards)[e.player];
      return [e.player,e.action,types(cards)];
    });
    const record={game:fixture.game,round:v.round,starter:v.starter,h:v.revealedDeal.initialHands.map(types),d:v.revealedDeal.draws.map(types),
      moves,unused:E.suitOf(v.revealedUnused),scores:expected.scores,favors:expected.favors,winner:expected.winner};
    assert(moves.length===12&&match.replay.locations().filter(x=>x.round===v.round).length===14,"Every replay position available");
    const labels=v.events.map((e,i)=>globalThis.HanamikojiReplay.turnInfo(v.events,i+1));
    assert(labels.filter(x=>x.kind==="hidden"||x.kind==="offer").map(x=>x.turn).join(",")==="1,2,3,4,5,6,7,8","Eight action turns");
    assert(labels.every((x,i)=>x.kind!=="choice"||x.turn===labels[i-1].turn)&&labels.at(-1).label==="Reveal","Responses share turn and reveal is distinct");
    records.push(record);positions.push({record,replay:match.replay});
  }
}
function run(engine,observe=()=>{}){
  assert(engine===E,"Use the same Hanamikoji engine");
  for(const {record,replay} of positions){
    record.moves.forEach(([p],i)=>{const frame=replay.get(record.round,i);observe(record,i,p===0?frame.human:frame.bot);});
  }
}
if(require.main===module){run(E);console.log("Passed "+records.length+" rounds of "+fixtures.length+" recorded matches.");}
module.exports={records,run};
