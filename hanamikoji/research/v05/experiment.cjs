'use strict';
// Research variants in isolated scopes; the released files remain untouched.
const fs=require('node:fs'),vm=require('node:vm');
const {mix,rng,play}=require('./benchmark.cjs');
const E=globalThis.Hanamikoji,V3=globalThis.HanamikojiBotV03,V4=globalThis.HanamikojiBotV04,V2=globalThis.HanamikojiBotV02;
const source4=fs.readFileSync(__dirname+(fs.existsSync(__dirname+'/bot-v0.4.js')?'/bot-v0.4.js':'/bot.js'),'utf8'),source3=fs.readFileSync(__dirname+'/bot-v0.3.js','utf8'),source2=fs.readFileSync(__dirname+'/bot-v0.2.js','utf8');
function edit(s,a,b){if(s.split(a).length!==2)throw Error('Bad edit '+a);return s.replace(a,b)}
function load(code,globals,out){const context={...globals};vm.runInNewContext(code,context);return context[out];}
function ablation(mode){
 let src=source4;
 if(mode==='mcts')src=edit(src,'if(remaining<=4)set=enumerate(v,unknownCards(v).length<=6?480:160);','if(false)set=enumerate(v,160);');
 else {
   src=edit(src,'    const prior=V3.analyze(v,rng);','    return V3.analyze(v,rng);\n    const prior=V3.analyze(v,rng);');
   if(mode==='forced')src=edit(src,'        if(c){','        if(c)return V3.analyze(v,rng);\n        if(c){');
   if(mode==='cfr')src=edit(src,'        const scored=exactPlan(set,r,v.player,budget).sort','        return V3.analyze(v,rng);\n        const scored=exactPlan(set,r,v.player,budget).sort');
 }
 return load(src,{Hanamikoji:E,HanamikojiBotV02:V2,HanamikojiBotV03:V3},'HanamikojiBotV04');
}
function makeV3({samples=1,learned=false,priorLearned=false,largerExact=false}={}){
 let H=V2,src=source3,lookup;
 if(learned||priorLearned)lookup=require('./continuation-model.cjs').value;
 if(priorLearned){
   let s=source2;
   s=edit(s,'const payoff=new Float64Array(2187);','const payoff=new Float64Array(2187);\n  const learnedPayoff=[new Float64Array(2187),new Float64Array(2187)];');
   s=edit(s,'    payoff[j]=utility(mp,ep,mf,ef);','    payoff[j]=utility(mp,ep,mf,ef);\n    for(let starter=0;starter<2;starter++){let c=j;const o=[];for(let i=0;i<7;i++){let d=c%3;c=Math.floor(c/3);o.push(d===0?null:d-1);}learnedPayoff[starter][j]=mp>=11||ep>=11||mf>=4||ef>=4?payoff[j]:globalThis.continuation(o,0,starter);}');
   s=edit(s,'function expectation(p){','function expectation(p,payoff){');
   s=edit(s,'const me=v.player,opp=1-me,own=counts','const me=v.player,opp=1-me,payoff=learnedPayoff[v.starter===me?1:0],own=counts');
   s=edit(s,'return expectation(margins.map((m,i)=>probabilities(ctx,i,held[i]-used[i],m)));','return expectation(margins.map((m,i)=>probabilities(ctx,i,held[i]-used[i],m)),payoff);');
   H=load(s,{Hanamikoji:E,continuation:lookup},'HanamikojiBotV02');
 }
 if(learned)src=edit(src,'return .035*(b.points-c.points)+.055*(b.favors-c.favors);','return globalThis.continuation(s.owners,me,1-s.starter);');
 if(samples!==1)src=edit(src,'deep?12:6,deep','deep?'+(12*samples)+':'+(6*samples)+',deep');
 if(largerExact)src=edit(src,'worlds(v,rng,48,','worlds(v,rng,160,');
 return load(src,{Hanamikoji:E,HanamikojiBotV02:H,continuation:lookup},'HanamikojiBotV03');
}
function get(name){switch(name){case '0.3':return V3;case '0.4':return V4;case '0.2':return V2;case '0.1':return globalThis.HanamikojiBotV01;case 'forced':case 'cfr':case 'mcts':case 'late':return ablation(name);case 'sample2':return makeV3({samples:2});case 'learned':return makeV3({learned:true});case 'learned-full':return makeV3({learned:true,priorLearned:true});case 'learned-sample2':return makeV3({learned:true,samples:2});default:throw Error(name);}}
if(require.main===module){
 const [name,baseline,seedArg,pairsArg,workerArg,workersArg]=process.argv.slice(2),seed=+seedArg,pairs=+pairsArg,worker=+workerArg,workers=+workersArg;
 const candidate=get(name),other=get(baseline);
 for(let i=worker;i<pairs;i+=workers){const deal=mix(seed,i),starter=mix(deal,0)%2,games=[],start=Date.now();for(let p=0;p<2;p++){
  const bots=p===0?[candidate,other]:[other,candidate],openings=[[0,0,0,0],[0,0,0,0]];const r=play(E,bots,deal,openings);games.push({seat:p,starts:starter===p,winner:r.winner===null?'draw':r.winner===p?name:baseline,rounds:r.rounds,opening:openings[p]});}
 console.log(JSON.stringify({name,baseline,seed,i,deal,games,ms:Date.now()-start}));}
}
module.exports={get,makeV3,ablation};
