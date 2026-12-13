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
async function client(){
 let made=0,terminated=0,posted;
 class Worker{constructor(url){assert.equal(url.href,'https://example.test/kunundrum/solver-worker.js');made++;}terminate(){terminated++;}postMessage(m){posted=m;}}
 const ctx={document:{currentScript:{src:'https://example.test/kunundrum/solver-client.js'}},URL,Worker,navigator:{hardwareConcurrency:8},crossOriginIsolated:true,SharedArrayBuffer,KUNSOLVE_VERSION:'0.31',KUNSOLVE_THREADED:true};ctx.self=ctx.window=ctx;
 vm.runInNewContext(source('solver-client.js'),ctx);const c=ctx.KunSolver;
 assert.equal(c.buildFlags({}),'--threads 1');assert.match(c.buildFlags({threads:4}),/--threads 4/);assert.match(c.buildFlags({threads:4,algorithm:'beam'}),/--threads 1/);
 for(const threads of [0,-1,1.5,9,NaN])assert.throws(()=>c.buildFlags({threads}),/invalid threads/);
 const job=c.solve('K4.test',{threads:4});await Promise.resolve();assert.equal(made,1);assert.equal(posted.threads,4);job.cancel();await assert.rejects(job.promise,e=>e.cancelled===true);assert.equal(terminated,1);
 ctx.crossOriginIsolated=false;await assert.rejects(c.solve('K4.test',{}).promise,/unavailable/);assert.equal(made,1);
}
(async()=>{await isolation();await serviceWorker();await client();console.log('isolation-test: registration, single reload, loop guard, ranges, thread flags, cancellation and unavailable paths passed');})().catch(e=>{console.error(e);process.exitCode=1;});
