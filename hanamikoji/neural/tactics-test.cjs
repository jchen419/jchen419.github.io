"use strict";
// Build the native trainer first (see README). No deployed weights are modified.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const binary=path.join(__dirname,process.platform==="win32"?"hana3.exe":"hana3");
const dataset=path.join(__dirname,"tactics.txt"),dir=fs.mkdtempSync(path.join(os.tmpdir(),"hana-tactics-"));
const ck=path.join(dir,"net-test.bin"),original=path.join(dir,"net-original.bin");
function run(args,{input,status=0}={}){
  const p=spawnSync(binary,args,{input,encoding:"utf8",maxBuffer:8*1024*1024});
  if(p.error)throw p.error;
  assert.equal(p.status,status,p.stdout+"\n"+p.stderr);return p;
}
try{
  run(["train",ck,"0","--games","2","--threads","1","--seed","123","--learning-rate","0.0001"]);
  fs.copyFileSync(ck,original);
  const code="5.9AAAADgAAAAVa7gEPA4S1BOQvGHyfAdIPQyEQIqqHps";
  const position=require("./position.cjs").main([code,"4"]);
  const pos=path.join(dir,"move4.txt");fs.writeFileSync(pos,position);
  assert.equal(run(["-",ck],{input:position}).stdout,run([pos,ck]).stdout,"stdin parity");
  const report=()=>run(["tactics",ck,dataset,"--position-margin","0.01"]).stdout;
  const before=report();assert.match(before,/positions=1 correct=[01] margin_pass=[01]/);
  assert.match(before,/rank=\d+\/14/);
  assert.match(before,/secret 3B \*/);
  const invalid=path.join(dir,"invalid.txt");
  fs.writeFileSync(invalid,fs.readFileSync(dataset,"utf8").replace("preferred=secret 3B","preferred=secret 5"));
  assert.match(run(["tactics",ck,invalid],{status:1}).stderr,/not legal/);
  // Rate one replaces every gradient slot, rate zero leaves self-play unchanged.
  const mixed=path.join(dir,"net-mixed.bin"),plain=path.join(dir,"net-plain.bin"),zero=path.join(dir,"net-zero.bin");
  for(const x of [mixed,plain,zero])fs.copyFileSync(original,x);
  const args=["0","--games","2","--threads","1","--seed","456","--learning-rate","0.0001"];
  const mix=run(["train",mixed,...args,"--positions",dataset,"--position-rate","1"]);
  const counts=mix.stderr.match(/samples=(\d+) tactical_samples=(\d+) tactical_active=(\d+)/);
  assert(counts&&Number(counts[1])>0);assert.equal(counts[1],counts[2]);
  run(["train",plain,...args]);
  const z=run(["train",zero,...args,"--positions",dataset,"--position-rate","0"]);
  assert.match(z.stderr,/tactical_samples=0 tactical_active=0/);
  assert.deepEqual(fs.readFileSync(zero),fs.readFileSync(plain),"rate zero preserves baseline");
  run(["tune",ck,dataset,"--steps","1000","--learning-rate","0.001","--position-margin","0.01"]);
  const after=run(["tactics",ck,dataset,"--position-margin","0.01","--require-all"]).stdout;
  assert.match(after,/positions=1 correct=1 margin_pass=1/);
  assert.match(after,/top=secret 3B/);
  console.log("PASS: native stdin, tactics ranking, illegal preference, sample mixing, and tactical-only correction");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
