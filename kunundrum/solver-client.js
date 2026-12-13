// Browser client for the pthread-enabled WebAssembly solver. A fresh URL worker per solve.
(function(){'use strict';
const SCRIPT_URL=new URL(document.currentScript.src);
const BASE_URL=new URL('.',SCRIPT_URL);
// Version every lazily loaded solver asset together, including nested pthreads.
const RELEASE=SCRIPT_URL.searchParams.get('v')||'worker-2',WORKER_PROTOCOL=2;
function assetURL(file){const url=new URL(file,BASE_URL);url.searchParams.set('v',RELEASE);return url;}
const available=()=>self.crossOriginIsolated===true&&typeof SharedArrayBuffer==='function';
const maxThreads=()=>Math.min(64,Math.max(1,navigator.hardwareConcurrency||1));
function threadCount(o){
 const n=Number(o.threads??1);
 if(!Number.isInteger(n)||n<1||n>maxThreads())throw new Error('invalid threads: '+o.threads);
 return o.algorithm==='beam'?1:n;
}
let sourcePromise=null;
function loadSource(){
 if(!available())return Promise.reject(new Error('Solver unavailable'));
 if(window.KUNSOLVE_VERSION&&window.KUNSOLVE_THREADED===true)return Promise.resolve(window.KUNSOLVE_VERSION);
 if(!sourcePromise)sourcePromise=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=assetURL('kunsolve-bundle.js').href;
  s.onload=()=>{if(window.KUNSOLVE_VERSION&&window.KUNSOLVE_THREADED===true)resolve(window.KUNSOLVE_VERSION);else{sourcePromise=null;s.remove();reject(new Error('Rebuild the solver with node Solver/wasm/build.js'));}};
  s.onerror=()=>{sourcePromise=null;s.remove();reject(new Error('Could not load solver files'));};
  document.head.appendChild(s);
 });
 return sourcePromise;
}
const ALGORITHMS=['auto','forward','bidirectional','beam'],HEURISTICS=['static','dynamic'];
// options -> CLI flag string. Everything is validated; nothing user-typed reaches the flag string unchecked.
function buildFlags(o){
 const f=[];const num=(key,flag,{int=true,min=-Infinity,max=Infinity}={})=>{const v=o[key];if(v===undefined||v===null||v==='')return;const n=Number(v);
  if(!Number.isFinite(n)||n<min||n>max)throw new Error('invalid '+key+': '+v);f.push(flag,String(int?Math.trunc(n):n));};
 if(o.algorithm){if(!ALGORITHMS.includes(o.algorithm))throw new Error('invalid algorithm: '+o.algorithm);f.push('--algorithm',o.algorithm);}
 if(o.beamHeuristic){if(!HEURISTICS.includes(o.beamHeuristic))throw new Error('invalid beamHeuristic: '+o.beamHeuristic);f.push('--beam-heuristic',o.beamHeuristic);}
 num('seconds','--seconds',{int:false,min:0,max:86400});num('maxStates','--max-states',{min:0});num('maxMemoryMB','--max-memory',{min:1,max:3000});
 num('maxDepth','--max-depth',{min:1,max:100000});num('maxScore','--max-score',{min:-1e12,max:1e12});
 num('beamWidth','--beam-width',{min:1});num('seed','--seed',{min:0});
 f.push('--threads',String(threadCount(o)));
 if(o.noGroups===true)f.push('--no-groups');
 if(o.difficulty===true)f.push('--difficulty');
 return f.join(' ');}
// Solver progress lines ("forward depth 5 visited 1234 elapsed 0.8s", "beam depth 7 kept 20000 ...") -> {line, depth, fwdDepth, revDepth, states, elapsed}
function parseProgress(line){const d=/\bdepth (\d+)/g;let depth=null,m;while((m=d.exec(line)))depth=Math.max(depth||0,+m[1]);
 const s=/\b(?:states|visited|kept) (\d+)/.exec(line),e=/elapsed ([\d.]+)s/.exec(line);
 const f=/\bforward depth (\d+)/.exec(line),r=/\breverse depth (\d+)/.exec(line);
 return {line,depth,fwdDepth:f?+f[1]:null,revDepth:r?+r[1]:null,states:s?+s[1]:null,elapsed:e?+e[1]:null};}
function solve(code,options,onProgress){
 let worker=null,settled=false,rejectFn,startupTimer=null;
 let stage='Loading solver files',diagnostic='';
 const clearStartup=()=>{if(startupTimer!==null){clearTimeout(startupTimer);startupTimer=null;}};
 const cleanup=()=>{clearStartup();if(worker){worker.terminate();worker=null;}};
 const starting=line=>{stage=line;if(onProgress)onProgress({...parseProgress(line),starting:true});};
 const promise=new Promise((resolve,reject)=>{rejectFn=reject;
  let flags,threads;
  try{const o=options||{};flags=buildFlags(o);threads=threadCount(o);if(!available())throw new Error('Solver unavailable');}
  catch(e){settled=true;reject(e);return;}
  const fail=e=>{if(settled)return;settled=true;cleanup();reject(e);};
  // C++'s search timer starts only after the module has initialized.
  startupTimer=setTimeout(()=>fail(new Error(`Solver startup timed out: ${stage}${diagnostic?' ('+diagnostic+')':''}`)),30000);
  loadSource().then(()=>{if(settled)return;
   starting('Waiting for solver worker');
   const url=assetURL('solver-worker.js');
   worker=new Worker(url,{name:'kunundrum-solver'});
   let sent=false;
   worker.onmessage=ev=>{if(settled)return;const m=ev.data;
    if(m.type==='hello'){
     if(m.protocol!==WORKER_PROTOCOL||m.release!==RELEASE)return fail(new Error('Solver worker version mismatch; reload the page'));
     if(!m.isolated)return fail(new Error('Solver worker is not cross-origin isolated'));
     if(!sent){sent=true;starting('Solver worker ready');worker.postMessage({type:'solve',code:String(code),flags,threads});}
     return;
    }
    if(!sent)return fail(new Error('Unexpected response before solver worker handshake'));
    if(m.type==='startup')starting(m.line);
    else if(m.type==='diagnostic'){diagnostic=m.line;console.warn('Kunundrum solver:',m.line);}
    else if(m.type==='ready'){clearStartup();starting('Starting search');}
    else if(m.type==='progress'){clearStartup();if(onProgress)onProgress(parseProgress(m.line));}
    else if(m.type==='result'){settled=true;cleanup();resolve(Object.assign({heapMB:m.heapMB,threads:m.threads},m.result));}
    else if(m.type==='error')fail(new Error(m.message));};
   worker.onerror=ev=>fail(new Error(ev.message||'Could not start solver worker: '+url.href));
   worker.onmessageerror=()=>fail(new Error('could not decode the solver worker message'));
  }).catch(fail);
 });
 const cancel=()=>{if(settled)return;settled=true;cleanup();const e=new Error('cancelled');e.cancelled=true;rejectFn(e);};
 return {promise,cancel};}
// (`Codec` is a top-level const in codec.js: a global binding, not a window property.)
// A returned route is only trusted after the app's own codec has decoded the board it was given and the route has been replayed through Core to a finished board.
function verifyResult(result,code){if(!result||!result.hasSolution)return {ok:true,checked:false};
 try{
  const board=Codec.decodeBoard(code);let state=Core.createInitialState(board);
  const resolve=Core.createResolver();for(const t of Core.parseSolution(result.solution)){const m=Core.applyMove(state,board,resolve(state,t),t.direction,t.choices);if(m.kind!=='ok')throw new Error('The solver returned a route that does not replay: '+m.message);state=m.state;}
  if(!Core.isComplete(state))throw new Error('The solver returned a route that does not finish the board.');
  return {ok:true,checked:true};
 }catch(e){return {ok:false,checked:true,error:e.message};}}
window.KunSolver={solve,buildFlags,parseProgress,verifyResult,loadSource,available,maxThreads};
})();
