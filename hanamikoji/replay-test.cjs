"use strict";
// User-supplied suit-equivalent v0.2 and v0.3 game histories. h=initial hands,
// d=draw order; move tuples are [player, action, suit indices] or
// [player, 0, chosen group index]. No private identities or actual card IDs.
const records=[
  {
    "game": 1,
    "round": 1,
    "starter": 1,
    "h": [
      [
        5,
        4,
        1,
        4,
        2,
        5
      ],
      [
        1,
        3,
        5,
        5,
        4,
        0
      ]
    ],
    "d": [
      [
        2,
        0,
        6,
        6
      ],
      [
        6,
        6,
        3,
        3
      ]
    ],
    "moves": [
      [
        1,
        4,
        [
          1,
          3,
          4,
          0
        ]
      ],
      [
        0,
        0,
        1
      ],
      [
        0,
        4,
        [
          5,
          4,
          5,
          4
        ]
      ],
      [
        1,
        0,
        0
      ],
      [
        1,
        2,
        [
          5,
          6
        ]
      ],
      [
        0,
        3,
        [
          2,
          1,
          0
        ]
      ],
      [
        1,
        0,
        0
      ],
      [
        1,
        1,
        [
          6
        ]
      ],
      [
        0,
        1,
        [
          6
        ]
      ],
      [
        1,
        3,
        [
          5,
          3,
          3
        ]
      ],
      [
        0,
        0,
        0
      ],
      [
        0,
        2,
        [
          2,
          6
        ]
      ]
    ],
    "unused": 6,
    "scores": [
      9,
      5
    ],
    "favors": [
      3,
      2
    ],
    "winner": null
  },
  {
    "game": 1,
    "round": 2,
    "starter": 0,
    "h": [
      [
        5,
        2,
        4,
        6,
        4,
        5
      ],
      [
        2,
        3,
        4,
        3,
        1,
        5
      ]
    ],
    "d": [
      [
        6,
        1,
        6,
        6
      ],
      [
        0,
        5,
        6,
        0
      ]
    ],
    "moves": [
      [
        0,
        3,
        [
          6,
          5,
          4
        ]
      ],
      [
        1,
        0,
        0
      ],
      [
        1,
        4,
        [
          4,
          1,
          5,
          0
        ]
      ],
      [
        0,
        0,
        1
      ],
      [
        0,
        1,
        [
          1
        ]
      ],
      [
        1,
        2,
        [
          3,
          5
        ]
      ],
      [
        0,
        4,
        [
          6,
          6,
          5,
          2
        ]
      ],
      [
        1,
        0,
        0
      ],
      [
        1,
        1,
        [
          2
        ]
      ],
      [
        0,
        2,
        [
          4,
          6
        ]
      ],
      [
        1,
        3,
        [
          3,
          6,
          0
        ]
      ],
      [
        0,
        0,
        0
      ]
    ],
    "unused": 3,
    "scores": [
      12,
      7
    ],
    "favors": [
      4,
      2
    ],
    "winner": 0
  },
  {
    "game": 2,
    "round": 1,
    "starter": 0,
    "h": [
      [
        4,
        0,
        4,
        6,
        3,
        3
      ],
      [
        2,
        5,
        5,
        6,
        2,
        4
      ]
    ],
    "d": [
      [
        6,
        0,
        1,
        1
      ],
      [
        6,
        5,
        6,
        5
      ]
    ],
    "moves": [
      [
        0,
        3,
        [
          4,
          3,
          0
        ]
      ],
      [
        1,
        0,
        1
      ],
      [
        1,
        2,
        [
          2,
          2
        ]
      ],
      [
        0,
        2,
        [
          4,
          0
        ]
      ],
      [
        1,
        3,
        [
          5,
          5,
          5
        ]
      ],
      [
        0,
        0,
        0
      ],
      [
        0,
        4,
        [
          6,
          6,
          3,
          1
        ]
      ],
      [
        1,
        0,
        0
      ],
      [
        1,
        1,
        [
          4
        ]
      ],
      [
        0,
        1,
        [
          1
        ]
      ],
      [
        1,
        4,
        [
          6,
          6,
          6,
          5
        ]
      ],
      [
        0,
        0,
        1
      ]
    ],
    "unused": 3,
    "scores": [
      4,
      5
    ],
    "favors": [
      2,
      1
    ],
    "winner": null
  },
  {
    "game": 2,
    "round": 2,
    "starter": 1,
    "h": [
      [
        3,
        4,
        5,
        3,
        5,
        5
      ],
      [
        2,
        1,
        6,
        4,
        1,
        0
      ]
    ],
    "d": [
      [
        6,
        2,
        3,
        6
      ],
      [
        4,
        0,
        5,
        6
      ]
    ],
    "moves": [
      [
        1,
        2,
        [
          1,
          0
        ]
      ],
      [
        0,
        3,
        [
          5,
          5,
          5
        ]
      ],
      [
        1,
        0,
        0
      ],
      [
        1,
        1,
        [
          0
        ]
      ],
      [
        0,
        4,
        [
          3,
          4,
          3,
          6
        ]
      ],
      [
        1,
        0,
        1
      ],
      [
        1,
        4,
        [
          2,
          5,
          4,
          4
        ]
      ],
      [
        0,
        0,
        0
      ],
      [
        0,
        1,
        [
          3
        ]
      ],
      [
        1,
        3,
        [
          6,
          1,
          6
        ]
      ],
      [
        0,
        0,
        1
      ],
      [
        0,
        2,
        [
          2,
          6
        ]
      ]
    ],
    "unused": 6,
    "scores": [
      11,
      10
    ],
    "favors": [
      4,
      3
    ],
    "winner": 0
  },
  {"game":3,"round":1,"starter":1,"h":[[4,2,5,4,6,3],[3,0,5,6,3,0]],"d":[[5,4,2,6],[1,1,6,5]],"moves":[[1,1,[5]],[0,1,[5]],[1,2,[0,1]],[0,3,[4,4,4]],[1,0,0],[1,3,[6,0,1]],[0,0,0],[0,4,[6,2,5,3]],[1,0,1],[1,4,[3,6,3,5]],[0,0,1],[0,2,[2,6]]],"unused":6,"scores":[10,7],"favors":[3,3],"winner":null},
  {"game":3,"round":2,"starter":0,"h":[[0,4,5,5,6,2],[2,4,1,3,5,3]],"d":[[4,5,3,6],[6,6,1,6]],"moves":[[0,3,[5,4,2]],[1,0,0],[1,4,[2,6,4,3]],[0,0,0],[0,2,[4,6]],[1,2,[1,3]],[0,4,[5,5,3,0]],[1,0,1],[1,1,[5]],[0,1,[6]],[1,3,[6,1,6]],[0,0,1]],"unused":0,"scores":[12,5],"favors":[4,2],"winner":0},
  {"game":4,"round":1,"starter":0,"h":[[6,4,6,5,1,6],[3,6,2,0,3,5]],"d":[[4,2,6,5],[0,4,1,3]],"moves":[[0,3,[6,6,6]],[1,0,0],[1,2,[3,0]],[0,4,[4,4,5,2]],[1,0,1],[1,1,[3]],[0,1,[6]],[1,3,[2,0,1]],[0,0,2],[0,2,[1,5]],[1,4,[6,3,5,4]],[0,0,0]],"unused":5,"scores":[10,8],"favors":[3,3],"winner":null},
  {"game":4,"round":2,"starter":1,"h":[[5,5,4,3,4,3],[0,3,6,4,6,2]],"d":[[2,6,1,5],[0,1,5,6]],"moves":[[1,4,[0,3,4,0]],[0,0,0],[0,3,[5,4,2]],[1,0,0],[1,1,[6]],[0,1,[6]],[1,2,[6,1]],[0,4,[3,5,3,1]],[1,0,0],[1,3,[2,5,6]],[0,0,2],[0,2,[5,4]]],"unused":6,"scores":[13,8],"favors":[4,3],"winner":0},
  {"game":5,"round":1,"starter":1,"h":[[6,1,6,6,5,2],[6,2,4,3,3,1]],"d":[[5,6,3,5],[0,4,0,5]],"moves":[[1,1,[6]],[0,3,[6,6,6]],[1,0,0],[1,3,[2,1,0]],[0,0,2],[0,4,[5,1,5,2]],[1,0,0],[1,4,[4,4,3,0]],[0,0,1],[0,1,[6]],[1,2,[3,5]],[0,2,[3,5]]],"unused":4,"scores":[10,5],"favors":[3,2],"winner":null},
  {"game":5,"round":2,"starter":0,"h":[[1,6,6,6,3,6],[0,5,3,4,2,4]],"d":[[0,3,5,1],[2,5,4,5]],"moves":[[0,1,[0]],[1,4,[0,2,3,2]],[0,0,1],[0,2,[6,3]],[1,1,[4]],[0,3,[6,6,6]],[1,0,0],[1,2,[4,4]],[0,4,[1,1,3,5]],[1,0,1],[1,3,[5,5,5]],[0,0,0]],"unused":6,"scores":[12,7],"favors":[4,2],"winner":0},
  {"game":6,"round":1,"starter":0,"h":[[6,1,6,1,3,4],[2,6,4,3,3,6]],"d":[[5,4,5,5],[0,5,2,6]],"moves":[[0,3,[4,3,1]],[1,0,2],[1,4,[4,0,3,3]],[0,0,0],[0,1,[5]],[1,3,[2,6,5]],[0,0,0],[0,4,[6,6,5,1]],[1,0,0],[1,2,[6,2]],[0,2,[5,4]],[1,1,[6]]],"unused":0,"scores":[11,8],"favors":[4,2],"winner":0}
];
function run(E,observe=()=>{}){
  const assert=(x,m)=>{if(!x)throw Error(m);};
  let owners=Array(7).fill(null);
  for(const r of records){
    if(r.round===1)owners=Array(7).fill(null);
    const pool=Array.from({length:21},(_,i)=>i);
    const take=type=>{const k=pool.findIndex(id=>E.suitOf(id)===type);assert(k>=0,"Invalid deal");return pool.splice(k,1)[0];};
    const h=r.h.map(a=>a.map(take)),d=r.d.map(a=>a.map(take)),deck=[];
    for(let i=0;i<4;i++)deck.push(d[r.starter][i],d[1-r.starter][i]);
    deck.reverse();assert(pool.length===1&&E.suitOf(pool[0])===r.unused,"Unused suit");
    const s={round:r.round,starter:r.starter,turn:r.starter,owners:owners.slice(),hands:h.map(a=>a.slice()),deck,
      removed:pool[0],used:[[],[]],table:[[],[]],secret:[[],[]],discard:[[],[]],pending:null,phase:"act",
      winner:null,events:[],initialHands:h.map(a=>a.slice()),draws:[[],[]]};
    const first=s.deck.pop();s.hands[s.starter].push(first);s.draws[s.starter].push(first);
    r.moves.forEach(([p,a,x],i)=>{
      observe(r,i,E.view(s,p));
      if(a===0){E.choose(s,p,x);return;}
      const hand=s.hands[p].slice(),cards=x.map(type=>{
        const k=hand.findIndex(id=>E.suitOf(id)===type);assert(k>=0,"Illegal recorded card");return hand.splice(k,1)[0];
      });
      E.play(s,p,a,cards);
    });
    const scores=E.score(s.owners);
    assert(scores.every((x,i)=>x.points===r.scores[i]&&x.favors===r.favors[i]),"Recorded scores");
    assert(s.winner===r.winner,"Recorded winner");
    assert(s.draws.every((a,p)=>a.every((id,i)=>id===d[p][i])),"Recorded draws");
    owners=s.owners.slice();
  }
}
if(require.main===module){
  require("./engine.js");run(globalThis.Hanamikoji);
  console.log("Passed eleven rounds of six v0.2/v0.3 match replays.");
}
module.exports={records,run};
