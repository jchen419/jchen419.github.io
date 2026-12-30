// Compare actual exported float32 weights and observation encoding with native inference.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const E=require('../engine.js');
async function main(){
  const filename=process.argv[2]||path.join(__dirname,'weights.js');
  const source=fs.readFileSync(filename,'utf8');
  const match=source.match(/^globalThis\.HeartsWeights(2?) = "([A-Za-z0-9+/=]+)";\s*$/);
  assert(match,'Run export-weights.py first; expected a single weights assignment.');
  const v2=match[1]==='2',N=require(v2?'./v2/inference.js':'./inference.js'),text=match[2],bytes=Buffer.from(text,'base64'),model=N.load(text);
  assert.throws(()=>N.load(null));assert.throws(()=>N.load(text.slice(0,-4)));
  for(const offset of [0,12]){const b=Buffer.from(bytes);b[offset]^=1;assert.throws(()=>N.load(b.toString('base64')));}
  const bad=Buffer.from(bytes);bad.writeFloatLE(NaN,60);assert.throws(()=>N.load(bad.toString('base64')));
  const d=Array.from({length:52},(_,i)=>i),d2=d.slice();[d2[1],d2[2]]=[d2[2],d2[1]];
  const x=new E.Game(),y=new E.Game();x.start(d);y.start(d2);
  assert.deepEqual(N.encode(x.observe(0)),N.encode(y.observe(0)));assert.deepEqual(model.scores(x.observe(0)),model.scores(y.observe(0)));
  const child=spawn(process.argv[3]||path.join(__dirname,'browser-reference'),[],{stdio:['pipe','pipe','inherit']});
  const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>code===0?resolve():reject(Error('native reference exited '+code)));});
  child.stdin.on('error',()=>{});child.stdin.end(bytes);
  let game,matches=0,rounds=0,actions=0,nonforced=0,logits=0;
  for await(const line of readline.createInterface({input:child.stdout,crlfDelay:Infinity})){
    const row=JSON.parse(line);
    if('match'in row){if(game)assert.equal(game.phase,'end');game=new E.Game();matches++;}
    else if(row.deck){game.start(row.deck);rounds++;}
    else if('actor'in row){
      assert.equal(game.actor,row.actor);const o=game.observe(game.actor),f=N.encode(o),s=model.scores(o);
      assert.deepEqual(f.indices,row.features.map(x=>x[0]));assert.deepEqual(f.values,row.features.map(x=>Math.fround(x[1])));
      if(v2)assert.deepEqual(f.card,row.cardFeatures.map(([c,x])=>[c,x.map(Math.fround)]));
      assert.deepEqual(s.map(x=>x.card),row.scores.map(x=>x[0]));
      for(let i=0;i<s.length;i++)assert.equal(s[i].logit,Math.fround(row.scores[i][1]),'float32 logit mismatch');
      assert.equal(model.choose(o),row.pick,'greedy decision mismatch');
      if(s.length>1)nonforced++;logits+=s.length;actions++;game.act(row.card);
    }else{assert.deepEqual(game.scores,row.totals);assert.equal(E.winners(game.scores).reduce((m,p)=>m|1<<p,0),row.winners);}
  }
  await done;assert.equal(game.phase,'end');assert.equal(matches,12);
  console.log(`Neural schema ${v2?2:1} parity OK: ${matches} matches, ${rounds} rounds, ${actions} actions (${nonforced} nonforced), ${logits} exact float32 legal logits; model ${model.meta.games} matches`);
}
main().catch(e=>{console.error(e);process.exit(1);});
