"use strict";
// Pure game engine; all state changes occur through its public API.
globalThis.Hanamikoji = (function makeEngine() {
  "use strict";
  const suits = Object.freeze([
    {label:"2A", value:2, color:"#b46261"}, {label:"2B", value:2, color:"#bf8b43"},
    {label:"2C", value:2, color:"#778e51"}, {label:"3A", value:3, color:"#398d91"},
    {label:"3B", value:3, color:"#617bb7"}, {label:"4", value:4, color:"#8c6aaa"},
    {label:"5", value:5, color:"#a34c83"}
  ].map(Object.freeze));
  const actions = Object.freeze([
    null, {name:"Secret", size:1, description:"Keep one card hidden until scoring."},
    {name:"Trade-off", size:2, description:"Remove two cards face down."},
    {name:"Gift", size:3, description:"Opponent takes one; you keep two."},
    {name:"Competition", size:4, description:"Make two pairs; opponent takes one pair."}
  ].map(x=>x&&Object.freeze(x)));
  const cardSuits = suits.flatMap((s,i)=>Array(s.value).fill(i));
  const suitOf = id=>cardSuits[id];
  const counts = cards=>{
    const n=Array(7).fill(0);
    for (const id of cards) n[suitOf(id)]++;
    return n;
  };
  const check=(condition,message)=>{if(!condition) throw Error(message);};
  const shuffled = rng=>{
    const cards=cardSuits.map((_,i)=>i);
    for(let i=cards.length-1;i>0;i--){
      const j=Math.floor(rng()*(i+1)); [cards[i],cards[j]]=[cards[j],cards[i]];
    }
    return cards;
  };
  function score(owners) {
    return [0,1].map(p=>owners.reduce((a,o,i)=>{
      if(o===p){a.favors++;a.points+=suits[i].value;} return a;
    },{favors:0,points:0}));
  }
  function winnerOf(scores) {
    for(const p of [0,1]) if(scores[p].points>=11) return p;
    for(const p of [0,1]) if(scores[p].favors>=4) return p;
    return null;
  }
  function draw(s,p) {
    check(s.deck.length>0,"Deck is empty");
    const card=s.deck.pop();s.hands[p].push(card);s.draws[p].push(card);
  }
  function deal(round,starter,owners,rng) {
    const deck=shuffled(rng), removed=deck.pop();
    const s={round,starter,turn:starter,owners:[...owners],hands:[deck.splice(0,6),deck.splice(0,6)],
      deck,removed,used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],
      pending:null,phase:"act",winner:null,events:[],initialHands:null,draws:[[],[]]};
    s.initialHands=s.hands.map(h=>[...h]);
    draw(s,starter);
    return s;
  }
  function newGame(rng=Math.random,starter=Math.floor(rng()*2)){
    check(starter===0||starter===1,"Invalid starter");
    return deal(1,starter,Array(7).fill(null),rng);
  }
  function nextRound(s,rng=Math.random){
    check(s.phase==="roundEnd","Round cannot advance");
    return deal(s.round+1,1-s.starter,s.owners,rng);
  }
  function finishTurn(s){
    s.pending=null;
    if(s.used.every(a=>a.length===4)){
      const c=s.table.map((cards,p)=>counts(cards.concat(s.secret[p])));
      s.owners=s.owners.map((o,i)=>c[0][i]>c[1][i]?0:c[1][i]>c[0][i]?1:o);
      s.winner=winnerOf(score(s.owners));
      s.phase=s.winner===null?"roundEnd":"gameOver";
      s.events.push({kind:"score"});
    }else{
      s.turn=1-s.turn; s.phase="act"; draw(s,s.turn);
    }
  }
  function play(s,p,action,cards){
    check(s.phase==="act"&&s.turn===p,"Not your action");
    check(Number.isInteger(action)&&action>=1&&action<=4&&!s.used[p].includes(action),"Action unavailable");
    check(Array.isArray(cards)&&cards.length===action&&new Set(cards).size===cards.length,"Wrong number of distinct cards");
    check(cards.every(id=>s.hands[p].includes(id)),"Card is not in your hand");
    s.hands[p]=s.hands[p].filter(id=>!cards.includes(id));
    s.used[p].push(action);
    if(action<3){
      (action===1?s.secret:s.discard)[p].push(...cards);
      s.events.push({kind:"hidden",player:p,action});
      finishTurn(s);
    }else{
      const groups=action===3?cards.map(id=>[id]):[cards.slice(0,2),cards.slice(2)];
      s.pending={actor:p,action,groups};
      s.phase="choose";
      s.events.push({kind:"offer",player:p,action,groups:groups.map(g=>[...g])});
    }
    return s;
  }
  function choose(s,p,index){
    check(s.phase==="choose"&&s.pending&&p===1-s.pending.actor,"Not your choice");
    const {actor,action,groups}=s.pending;
    check(Number.isInteger(index)&&index>=0&&index<groups.length,"Invalid group");
    s.table[p].push(...groups[index]);
    const rest=groups.filter((_,i)=>i!==index).flat();
    s.table[actor].push(...rest);
    s.events.push({kind:"choice",player:p,action,taken:[...groups[index]],given:[...rest]});
    finishTurn(s); return s;
  }
  function view(s,p){
    const revealed=s.phase==="roundEnd"||s.phase==="gameOver";
    return {player:p,round:s.round,starter:s.starter,turn:s.turn,phase:s.phase,
      owners:[...s.owners],scores:score(s.owners),winner:s.winner,deckSize:s.deck.length,
      hand:[...s.hands[p]],handSizes:s.hands.map(h=>h.length),used:s.used.map(a=>[...a]),
      table:s.table.map((a,i)=>revealed?a.concat(s.secret[i]):[...a]),
      secret:[...s.secret[p]],discard:[...s.discard[p]],
      secretSizes:s.secret.map(a=>a.length),discardSizes:s.discard.map(a=>a.length),
      revealedSecrets:revealed?s.secret.map(a=>[...a]):null,
      revealedDiscards:revealed?s.discard.map(a=>[...a]):null,
      revealedUnused:revealed?s.removed:null,
      revealedDeal:revealed?{initialHands:s.initialHands.map(h=>[...h]),draws:s.draws.map(h=>[...h])}:null,
      pending:s.pending?{...s.pending,groups:s.pending.groups.map(g=>[...g])}:null,
      events:s.events.map(e=>JSON.parse(JSON.stringify(e)))};
  }
  function combinations(a,k){
    const out=[];
    function walk(start,items){
      if(items.length===k){out.push(items);return;}
      for(let i=start;i<=a.length-(k-items.length);i++) walk(i+1,items.concat(a[i]));
    }
    walk(0,[]); return out;
  }
  function legalMoves(v){
    if(v.phase!=="act"||v.turn!==v.player)return [];
    const out=[],seen=new Set();
    for(let action=1;action<=4;action++){
      if(v.used[v.player].includes(action))continue;
      for(const c of combinations(v.hand,action)){
        const orders=action===4?[c,[c[0],c[2],c[1],c[3]],[c[0],c[3],c[1],c[2]]]:[c];
        for(const cards of orders){
          const types=cards.map(suitOf);
          const key=action+":"+(action===4?
            [types.slice(0,2).sort().join(","),types.slice(2).sort().join(",")].sort().join("|"):
            types.sort().join(","));
          if(!seen.has(key)){seen.add(key);out.push({action,cards});}
        }
      }
    }
    return out;
  }
  // A response is distinct only if its received suit multiset differs.
  // Physical card IDs, pair order and order within a pair do not matter.
  function decisionMoves(v){
    if(v.phase!=="choose")return legalMoves(v);
    if(!v.pending||v.player!==1-v.pending.actor)return [];
    const seen=new Set(),out=[];
    v.pending.groups.forEach((group,i)=>{
      const key=counts(group).join(",");
      if(!seen.has(key)){seen.add(key);out.push(i);}
    });
    return out;
  }
  return Object.freeze({suits,actions,suitOf,counts,score,winnerOf,newGame,nextRound,play,choose,view,legalMoves,decisionMoves});
})();
