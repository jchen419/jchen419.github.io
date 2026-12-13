'use strict';
// Requires rebuilt runtime and Playwright. Exercise actual pthreads, isolation bootstrap and cancellation.
const assert=require('node:assert/strict'),{chromium}=require('playwright'),{server}=require('./test-server');
(async()=>{
 const s=await server({isolation:false}),browser=await chromium.launch();
 const base='http://127.0.0.1:'+s.address().port;
 try{
  const page=await browser.newPage();let navigations=0;
  page.on('framenavigated',f=>{if(f===page.mainFrame())navigations++;});
  await page.goto(base+'/index.html#level=6.6',{waitUntil:'commit'});
  await page.waitForFunction(()=>crossOriginIsolated&&window.KunundrumHost&&window.KunEditor);
  assert.equal(new URL(page.url()).hash,'#level=6.6');assert.equal(navigations,2,'first visit should reload exactly once');
  await page.reload();await page.waitForFunction(()=>crossOriginIsolated&&window.KunundrumHost&&window.KunEditor);
  assert.equal(navigations,3,'subsequent navigation should not trigger another reload');
  await page.click('#open-solver');await page.waitForFunction(()=>window.KunSolver&&window.KUNSOLVE_VERSION&&window.KUNSOLVE_THREADED);
  assert.equal(await page.inputValue('#solver-threads'),'1');
  const results=await page.evaluate(async()=>{
   const codes={};for(const line of window.KUNUNDRUM_LEVEL_CODES.split('\n')){const m=/^(\S+) = (\S+)/.exec(line);if(m)codes[m[1]]=m[2];}
   const out=[];
   for(const [level,algorithm] of [['10.8','bidirectional'],['6.6','forward']]){
    const code=codes[level],runs=[];
    for(const threads of [1,2,4]){
     const r=await KunSolver.solve(code,{algorithm,threads,seconds:0,maxMemoryMB:1000}).promise;
     runs.push({r,check:KunSolver.verifyResult(r,code)});
    }out.push(runs);
   }
   const job=KunSolver.solve(codes['10.9'],{algorithm:'forward',threads:4,seconds:120});
   setTimeout(()=>job.cancel(),1500);let cancelled=false;try{await job.promise;}catch(e){cancelled=!!e.cancelled;}
   const after=await KunSolver.solve(codes['6.6'],{threads:2}).promise;
   return {out,cancelled,after};
  });
  for(const runs of results.out){for(const {r,check} of runs){assert.equal(r.status,'OPTIMAL');assert(check.ok&&check.checked);for(const key of ['score','moves','solution','states','transitions','groups','groupsOptimal'])assert.deepEqual(r[key],runs[0].r[key],key);}}
  assert(results.cancelled);assert.equal(results.after.status,'OPTIMAL');
  // Generator uses the same threaded module with an explicitly serial search.
  const generated=await page.evaluate(async()=>{
   const solve=KunSolver.solve;let calls=0;const errors=[];
   KunSolver.solve=(code,options,progress)=>{calls++;if(options.threads!==1)throw new Error('generator did not request one thread');const job=solve(code,options,progress);job.promise.catch(e=>errors.push(e.message));return job;};
   try{const r=await KunEditor.generate();return {calls,errors,failed:!!r?.failed,solverError:r?.solverError?.message,optimal:r?.board?.optimal};}
   finally{KunSolver.solve=solve;}
  });
  assert(generated.calls>0,'generator never reached the solver');assert.deepEqual(generated.errors,[]);assert(!generated.solverError);if(!generated.failed)assert(generated.optimal);
  await page.click('.solver-advanced summary');await page.selectOption('#solver-algorithm','beam');assert(await page.isDisabled('#solver-threads'));
  await page.close();
  const local=await browser.newPage();await local.goto(require('url').pathToFileURL(require('path').resolve(__dirname,'../../index.html')).href);
  assert(await local.isDisabled('#open-solver'));await local.click('#edit-mode-button');assert(await local.isDisabled('#editor-generate'));await local.close();
  console.log('thread-test: isolation, reload, solver parity, cancellation and unavailable UI passed');
 }finally{await browser.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
