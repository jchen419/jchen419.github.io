'use strict';
const {mix,rng,play}=require('./benchmark.cjs'),F=require('./fast-search.cjs'),E=globalThis.Hanamikoji,V3=globalThis.HanamikojiBotV03;
const configs={
 'compact':{samples:6,lateSamples:12,cap:48,rootN:4,race:false,weightEarly:.32,weightMid:.50},
 'race24':{samples:24,lateSamples:40,cap:240,rootN:8,race:true,weightEarly:.32,weightMid:.50},
 'race48':{samples:48,lateSamples:64,cap:240,rootN:10,race:true,weightEarly:.40,weightMid:.56},
 'race24deep':{samples:24,lateSamples:32,cap:240,rootN:6,race:true,deepAt:5,lateBudget:220000,weightEarly:.32,weightMid:.50},
 'race24learned':{samples:24,lateSamples:40,cap:240,rootN:8,race:true,weightEarly:.32,weightMid:.50,value:require('./continuation-model.cjs').value},
};
function get(name){if(name==='0.3')return V3;if(name==='0.4')return globalThis.HanamikojiBotV04;if(name==='0.2')return globalThis.HanamikojiBotV02;if(name==='0.1')return globalThis.HanamikojiBotV01;if(configs[name])return F.factory(configs[name]);throw Error('Unknown '+name)}
if(require.main===module){const [name,baseline,seedArg,pairsArg,workerArg='0',workersArg='1']=process.argv.slice(2),seed=+seedArg,pairs=+pairsArg,worker=+workerArg,workers=+workersArg;
const candidate=get(name),other=get(baseline);for(let i=worker;i<pairs;i+=workers){const deal=mix(seed,i),starter=mix(deal,0)%2,games=[],start=Date.now();for(let p=0;p<2;p++){
  const bots=p===0?[candidate,other]:[other,candidate],openings=[[0,0,0,0],[0,0,0,0]];const t=Date.now(),r=play(E,bots,deal,openings);games.push({seat:p,starts:starter===p,winner:r.winner===null?'draw':r.winner===p?name:baseline,rounds:r.rounds,opening:openings[p],ms:Date.now()-t});}
 console.log(JSON.stringify({name,baseline,seed,i,deal,games,ms:Date.now()-start}));}}
module.exports={configs,get};
