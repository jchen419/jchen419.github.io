const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),readline=require('node:readline'),E=require('./engine.js');
async function main(){
  assert.deepEqual(E.settle([90,50,80,60],[26,0,0,0]),[64,50,80,60]);
  assert.deepEqual(E.settle([76,50,50,80],[26,0,0,0]),[76,76,76,106]);
  assert.deepEqual(E.winners([76,76,76,106]),[0,1,2]);
  const d=Array.from({length:52},(_,i)=>i),d2=d.slice();[d2[1],d2[2]]=[d2[2],d2[1]];
  const a=new E.Game(),b=new E.Game();a.start(d);b.start(d2);assert.deepEqual(a.observe(0),b.observe(0));assert.equal(E.heuristic(a.observe(0)),E.heuristic(b.observe(0)));
  const v=a.observe(0);v.hand.length=0;assert.equal(a.observe(0).hand.length,13);assert.throws(()=>a.act(d[1]),/illegal/);
  const child=spawn(process.argv[2]||'./parity-reference',[],{stdio:['ignore','pipe','inherit']});
  const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>code===0?resolve():reject(Error('native reference exited '+code)));});
  let game,matches=0,rounds=0,actions=0;
  for await(const line of readline.createInterface({input:child.stdout,crlfDelay:Infinity})){
    const x=JSON.parse(line);
    if('match'in x){if(game)assert.equal(game.phase,'end');game=new E.Game();matches++;}
    else if(x.deck){game.start(x.deck);rounds++;}
    else if('actor'in x){assert.equal(game.actor,x.actor);for(let p=0;p<4;p++)assert.deepEqual(game.observe(p),x.views[p]);const o=game.observe(game.actor);assert.deepEqual(E.legal(o),x.legal);assert.equal(E.heuristic(o),x.heuristic);game.act(x.card);actions++;}
    else{assert.deepEqual(game.scores,x.scores);assert.deepEqual(game.raw,x.raw);assert.equal(E.winners(game.scores).reduce((m,p)=>m|(1<<p),0),x.winners);}
  }
  await done;assert.equal(game.phase,'end');assert.equal(matches,24);console.log(`Parity OK: ${matches} matches, ${rounds} rounds, ${actions} actions, ${4*actions} seat observations`);
}
main().catch(e=>{console.error(e);process.exit(1);});
