"use strict";
const assert=require("node:assert/strict"),{positionFromGame,main}=require("./position.cjs");
const E=globalThis.Hanamikoji,C=globalThis.HanamikojiTurnCodec;
const A=require("./adapter.js"),S=globalThis.HanamikojiSave;
const game="5.9AAAADgAAAAVa7gEPA4S1BOQvGHyfAdIPQyEQIqqHps";
const expected=[
  "hand=3B 2B 4 4 3B","my_table=3A 5 5 2C 4","opp_table=3A 3A 5 5 5",
  "my_bank=","my_discard=","my_used=gift","opp_used=gift comp","my_markers=",
  "opp_markers=","offer=","seconds=0",""
].join("\n");
assert.equal(positionFromGame(game,4),expected);
assert.equal(main([game,"4"]),expected);
assert.equal(main([game,"4","--preferred","secret 3B","--name","Move 4"]),
  "\nname=Move 4\npreferred=secret 3B\n"+expected+"\n");
assert.throws(()=>main([game,"4","--name","x"]),/requires --preferred/);
assert.throws(()=>main([game,"4","--preferred","secret 3B\nhand=5"]),/Invalid value/);
const reply=[
  "hand=3B","my_table=3A 3A 5 5 5","opp_table=3A 5 5 2C 4",
  "my_bank=","my_discard=","my_used=gift comp","opp_used=gift","my_markers=",
  "opp_markers=","offer=comp 3B 4 | 4 3B","seconds=0",""
].join("\n");
assert.equal(main([game,"4","--response"]),reply);
assert.throws(()=>positionFromGame(game,5,{response:true}),/not available/);
assert.throws(()=>positionFromGame(game,4,{round:2}),/not in this game/);
assert.throws(()=>main([game,"0"]),/1 to 8/);
assert.throws(()=>main([game,"4","--round"]),/Invalid option/);
assert.throws(()=>main(["invalid","4"]),/compact game code/);
assert.match(main(["--help"]),/^Usage:/);
const multi=require("../recorded-games.json")[0].fragment;
const later=main([multi,"1","--round","2"]);
assert.match(later,/^hand=4 2C 3B 5 3B 4 5\n/);
assert.match(later,/\nmy_markers=2A 3B 4\nopp_markers=2C 3A\n/);
// The current, unplayed decision is available in an unfinished game.
const s=E.newGame(S.rng(123),1),encode=()=> "2."+C.encodeGame(["local","local"],s,[],[],0);
assert.equal(positionFromGame(encode(),1),A.position(E.view(s,1)));
assert.throws(()=>positionFromGame(encode(),2),/not available/);
E.play(s,1,3,s.hands[1].slice(0,3));
assert.equal(positionFromGame(encode(),1,{response:true}),A.position(E.view(s,0)));
assert.throws(()=>positionFromGame(encode(),2),/not available/);
E.choose(s,0,0);
assert.equal(positionFromGame(encode(),2),A.position(E.view(s,0)));
console.log("Passed neural position export: actions, responses, rounds, unfinished games and invalid input.");
