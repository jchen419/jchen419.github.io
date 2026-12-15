'use strict';
const {rng,mix}=require('./benchmark.cjs');const E=globalThis.Hanamikoji,B=globalThis.HanamikojiBotV02;
const worker=+process.argv[2],workers=+process.argv[3],n=+process.argv[4]||4000,seed=19008421;
const states=[];
for(let j=0;j<2187;j++){let x=j,o=[];for(let i=0;i<7;i++){o.push(x%3===2?null:x%3);x=Math.floor(x/3)}if(E.winnerOf(E.score(o))===null)states.push(o)}
// Uniform starting marker configurations; random starter. Collect each round start.
for(let i=worker;i<n;i+=workers){const seed2=mix(seed,i),r=rng(seed2),owners=states[Math.floor(r()*states.length)],starter=Math.floor(r()*2),pr=[rng(mix(seed2,101)),rng(mix(seed2,102))];let s=E.newGame(rng(mix(seed2,1)),starter);s.owners=owners.slice();let path=[{owners,starter}];
 while(s.round<=30&&s.phase!=='gameOver'){
   if(s.phase==='roundEnd'){s=E.nextRound(s,rng(mix(seed2,s.round+1)));path.push({owners:s.owners.slice(),starter:s.starter});continue;}
   if(s.phase==='act'){const p=s.turn,m=B.move(E.view(s,p),pr[p]);E.play(s,p,m.action,m.cards);}else{const p=1-s.pending.actor;E.choose(s,p,B.choose(E.view(s,p),pr[p]));}
 }
 console.log(JSON.stringify({i,seed:seed2,path,winner:s.phase==='gameOver'?s.winner:null}));
}
