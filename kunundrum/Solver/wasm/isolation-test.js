'use strict';
// Fast JS-only checks: no Emscripten or browser needed. Does not replace thread-test.js.
const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict'),path=require('path');
const root=path.resolve(__dirname,'../..');
const source=f=>fs.readFileSync(path.join(root,f),'utf8');
async function isolation(){
 const script='https://example.test/kunundrum/isolation.js',scope='https://example.test/kunundrum/',worker=scope+'coi-serviceworker.js';
 const storage=new Map();let reloads=0,registered=0,callback;
 function page({isolated=false,protocol='https:',secure=true,controller=null}={}){
  const sw={controller,addEventListener:(e,f)=>{assert.equal(e,'controllerchange');callback=f;},register:(url,opts)=>{assert.equal(url,worker);assert.equal(opts.scope,scope);registered++;return Promise.resolve({});}};
  const ctx={document:{currentScript:{src:script}},URL,location:{protocol,reload:()=>reloads++},navigator:{serviceWorker:sw},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},crossOriginIsolated:isolated,isSecureContext:secure,SharedArrayBuffer};
  ctx.window=ctx.self=ctx;vm.runInNewContext(source('isolation.js'),ctx);return {ctx,sw};
 }
 const first=page();await Promise.resolve();assert.equal(registered,1);assert.equal(reloads,0);
 first.sw.controller={scriptURL:worker};callback();callback();assert.equal(reloads,1);
 // A controlled but nonisolated reloaded page must not reload endlessly.
 page({controller:{scriptURL:worker}});await Promise.resolve();assert.equal(reloads,1);
 const isolated=page({isolated:true,controller:{scriptURL:worker}});assert(isolated.ctx.KunIsolation.available());assert.equal(storage.size,0);
 const file=page({protocol:'file:',secure:true});assert(!file.ctx.KunIsolation.available());assert.equal(registered,2);
 // Direct headers bypass service-worker registration; unrelated controller cannot trigger reload.
 const unrelated=page({controller:{scriptURL:'https://example.test/sw.js'}});await Promise.resolve();assert.equal(reloads,1);
}
async function serviceWorker(){
 const listeners={},origin='https://example.test';let upstream;
 const self={location:{origin},addEventListener:(e,f)=>listeners[e]=f,skipWaiting:()=>Promise.resolve(),clients:{claim:()=>Promise.resolve()}};
 vm.runInNewContext(source('coi-serviceworker.js'),{self,URL,Headers,Response,fetch:async req=>{assert.equal(req.headers.get('range'),'bytes=0-3');return upstream;}});
 upstream=new Response('test',{status:206,headers:{'Content-Type':'audio/mpeg','Content-Range':'bytes 0-3/16','Accept-Ranges':'bytes'}});
 const request=new Request(origin+'/kunundrum/Music/test.mp3',{headers:{Range:'bytes=0-3'}});let response;
 listeners.fetch({request,respondWith:p=>response=p});const r=await response;
 assert.equal(r.status,206);assert.equal(r.headers.get('Content-Range'),'bytes 0-3/16');assert.equal(await r.text(),'test');
 assert.equal(r.headers.get('Cross-Origin-Opener-Policy'),'same-origin');assert.equal(r.headers.get('Cross-Origin-Embedder-Policy'),'require-corp');
 response=null;listeners.fetch({request:new Request('https://external.test/file'),respondWith:p=>response=p});assert.equal(response,null);
}
// Emscripten can spawn a named pthread at the bootstrap script URL. Its
// initialization protocol must go to the imported runtime, not our solve handler.
async function workerEntrypoint(){
 const runtime='https://example.test/kunundrum/solver-runtime/kunsolve.js?v=4.23.3';
 function worker(name){
  const posted=[],events={};let imports=0,closed=0,cleaned=0;
  const ctx={name,URL,SharedArrayBuffer,crossOriginIsolated:true,location:{href:'https://example.test/kunundrum/solver-worker.js?v=4.23.3'},
   postMessage:m=>posted.push(m),close:()=>closed++,addEventListener:(type,cb)=>events[type]=cb};
  ctx.self=ctx;
  ctx.importScripts=url=>{assert.equal(url,runtime);imports++;
   if(name==='em-pthread')ctx.onmessage=({data:m})=>{assert.equal(m.cmd,1);ctx.postMessage({cmd:3});};
   else ctx.createKunsolve=async opts=>{
    assert.equal(ctx.KUN_PTHREAD_POOL_SIZE,4);assert.equal(opts.locateFile('kunsolve.wasm'),runtime.replace('.js','.wasm'));
    opts.monitorRunDependencies(1);opts.monitorRunDependencies(0);
    return {ccall:()=>JSON.stringify({status:'OPTIMAL'}),HEAPU8:{length:64*1048576},PThread:{terminateAllThreads:()=>cleaned++}};
   };
  };
  vm.runInNewContext(source('solver-worker.js'),ctx);
  return {ctx,posted,events,counts:()=>[imports,closed,cleaned]};
 }
 const child=worker('em-pthread');assert.deepEqual(child.counts(),[1,0,0]);
 child.ctx.onmessage({data:{cmd:1}});assert.equal(child.posted[0].cmd,3);assert.deepEqual(child.counts(),[1,0,0]);
 const parent=worker('kunundrum-solver');assert.deepEqual(parent.counts(),[0,0,0]);assert.equal(parent.posted[0].type,'hello');assert.equal(parent.posted[0].protocol,2);assert.equal(parent.posted[0].release,'4.23.3');assert.equal(parent.posted[0].isolated,true);
 await parent.ctx.onmessage({data:{type:'solve',threads:4,code:'K4.test',flags:'--threads 4'}});
 assert.deepEqual(parent.posted.map(m=>m.type),['hello','startup','startup','startup','ready','result']);
 assert.equal(parent.posted.at(-1).result.status,'OPTIMAL');assert.deepEqual(parent.counts(),[1,1,1]);
 const rejected=worker('');rejected.events.unhandledrejection({reason:new Error('dependency failed'),preventDefault:()=>{}});
 assert.equal(rejected.posted.at(-1).message,'dependency failed');assert.equal(rejected.counts()[1],1);
}
async function client(){
 let made=0,terminated=0,posted,active,timer;
 class Worker{constructor(url,opts){assert.equal(url.href,'https://example.test/kunundrum/solver-worker.js?v=4.23.3');assert.equal(opts.name,'kunundrum-solver');made++;active=this;posted=undefined;}terminate(){terminated++;}postMessage(m){posted=m;}}
 const ctx={document:{currentScript:{src:'https://example.test/kunundrum/solver-client.js?v=4.23.3'}},URL,Worker,navigator:{hardwareConcurrency:8},crossOriginIsolated:true,SharedArrayBuffer,KUNSOLVE_VERSION:'0.31',KUNSOLVE_THREADED:true,setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=null;},console:{warn:()=>{}}};ctx.self=ctx.window=ctx;
 vm.runInNewContext(source('solver-client.js'),ctx);const c=ctx.KunSolver;
 assert.equal(c.buildFlags({}),'--threads 1');assert.match(c.buildFlags({threads:4}),/--threads 4/);assert.match(c.buildFlags({threads:4,algorithm:'beam'}),/--threads 1/);
 for(const threads of [0,-1,1.5,9,NaN])assert.throws(()=>c.buildFlags({threads}),/invalid threads/);
 const hello=(overrides={})=>active.onmessage({data:{type:'hello',protocol:2,release:'4.23.3',isolated:true,...overrides}});
 const job=c.solve('K4.test',{threads:4});await Promise.resolve();assert.equal(made,1);assert.equal(posted,undefined,'do not start before handshake');hello();assert.equal(posted.threads,4);job.cancel();await assert.rejects(job.promise,e=>e.cancelled===true);assert.equal(terminated,1);
 assert.equal(timer,null,'cancel clears startup timer');
 const missing=c.solve('K4.test',{});await Promise.resolve();timer();await assert.rejects(missing.promise,/startup timed out: Waiting for solver worker/);assert.equal(posted,undefined);
 const stale=c.solve('K4.test',{});await Promise.resolve();hello({release:'4.23.2'});await assert.rejects(stale.promise,/version mismatch/);assert.equal(posted,undefined);
 const notIsolated=c.solve('K4.test',{});await Promise.resolve();hello({isolated:false});await assert.rejects(notIsolated.promise,/not cross-origin isolated/);assert.equal(posted,undefined);
 const progress=[];const timed=c.solve('K4.test',{threads:4},p=>progress.push(p));await Promise.resolve();hello();
 active.onmessage({data:{type:'startup',line:'Initializing 4-thread pool'}});
 active.onmessage({data:{type:'diagnostic',line:'worker failed to load'}});
 assert.equal(progress.at(-1).starting,true);assert.equal(progress.at(-1).line,'Initializing 4-thread pool');
 timer();await assert.rejects(timed.promise,/startup timed out: Initializing 4-thread pool.*worker failed to load/);assert.equal(terminated,5);assert.equal(timer,null);
 const ready=c.solve('K4.test',{});await Promise.resolve();hello();active.onmessage({data:{type:'ready'}});assert.equal(timer,null,'ready clears startup timer');
 active.onmessage({data:{type:'result',result:{status:'OPTIMAL'},threads:1}});assert.equal((await ready.promise).status,'OPTIMAL');
 ctx.crossOriginIsolated=false;await assert.rejects(c.solve('K4.test',{}).promise,/unavailable/);assert.equal(made,6);
}
(async()=>{await isolation();await serviceWorker();await workerEntrypoint();await client();console.log('isolation-test: registration, single reload, loop guard, ranges, versioned pthread entrypoint, worker handshake, thread flags, startup timeout, cancellation and unavailable paths passed');})().catch(e=>{console.error(e);process.exitCode=1;});
