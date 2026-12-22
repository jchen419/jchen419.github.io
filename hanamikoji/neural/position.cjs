"use strict";
// Export the acting player's observation in the native hana3 position format.
require("../engine.js");
require("../replay.js");
require("../match-save.js");
require("../turn-codec.js");
const A=require("./adapter.js"),E=globalThis.Hanamikoji,R=globalThis.HanamikojiReplay,C=globalThis.HanamikojiTurnCodec;
const usage="Usage: node neural/position.cjs GAME_CODE MOVE [--round N] [--response] [--preferred MOVE [--name NAME]]";
function positionFromGame(code,move,{round=1,response=false}={}){
  if(!Number.isSafeInteger(move)||move<1||move>8)throw Error("Move must be an integer from 1 to 8");
  if(!Number.isSafeInteger(round)||round<1)throw Error("Round must be a positive integer");
  const match=C.readGame(code);
  if(!match)throw Error("Expected a compact game code");
  const record=round===match.state.round?match.state:match.archive.find(r=>r.round===round);
  if(!record)throw Error("Round "+round+" is not in this game");
  for(const [step,event] of record.events.entries()){
    const {turn,kind}=R.turnInfo(record.events,step+1);
    if(turn!==move||(response?kind!=="choice":kind!=="hidden"&&kind!=="offer"))continue;
    const frame=match.replay.get(round,step,event.player);
    if(!frame)throw Error("Missing pre-decision replay frame");
    return A.position(frame.human);
  }
  // An unfinished export can also contain the next decision, not yet played.
  const s=match.state,turn=R.turnInfo(record.events).turn;
  if(round===s.round){
    if(!response&&s.phase==="act"&&move===turn+1)return A.position(E.view(s,s.turn));
    if(response&&s.phase==="choose"&&move===turn)return A.position(E.view(s,1-s.pending.actor));
  }
  throw Error("Round "+round+", move "+move+(response?" response":"")+" is not available");
}
function main(args){
  if(args.length===1&&["--help","-h"].includes(args[0]))return usage+"\n";
  if(args.length<2)throw Error("Game code and move number are required");
  const [code,move,...opts]=args;
  let round=1,response=false,hasRound=false,preferred=null,name=null;
  for(let i=0;i<opts.length;i++){
    if(opts[i]==="--round"&&!hasRound&&i+1<opts.length&&/^\d+$/.test(opts[i+1])){
      round=Number(opts[++i]);hasRound=true;
    }else if(opts[i]==="--response"&&!response){response=true;}
    else if((opts[i]==="--preferred"&&preferred===null||opts[i]==="--name"&&name===null)&&i+1<opts.length){
      const key=opts[i],value=opts[++i].trim();
      if(!value||/[\r\n]/.test(value)||value.startsWith("--"))throw Error("Invalid value for "+key);
      if(key==="--preferred")preferred=value;else name=value;
    }else throw Error("Invalid option: "+opts[i]);
  }
  if(!/^\d+$/.test(move))throw Error("Move must be an integer from 1 to 8");
  const position=positionFromGame(code,Number(move),{round,response});
  if(name!==null&&preferred===null)throw Error("--name requires --preferred");
  // The C++ dataset loader validates the named moves against the observation.
  return preferred===null?position:"\n"+(name!==null?"name="+name+"\n":"")+"preferred="+preferred+"\n"+position+"\n";
}
if(require.main===module){
  try{process.stdout.write(main(process.argv.slice(2)));}
  catch(e){console.error(e.message+"\n"+usage);process.exitCode=1;}
}
module.exports={positionFromGame,main};
