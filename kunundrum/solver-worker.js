/* A fresh dedicated worker per solve, with its own shared WASM heap and pthread pool. */
'use strict';
const RELEASE = new URL(self.location.href).searchParams.get('v') || 'worker-2';
function versioned(file, base) {
  const url = new URL(file, base);
  url.searchParams.set('v', RELEASE);
  return url.href;
}
const runtimeURL = versioned('solver-runtime/kunsolve.js', self.location.href);
// Emscripten may use self.location.href (this bootstrap URL) rather than
// mainScriptUrlOrBlob when creating its named pthread workers. In that case
// load the generated runtime directly: it installs its own pthread handler.
if (self.name === 'em-pthread') {
  importScripts(runtimeURL);
} else {
  self.onmessage = async ({data: m}) => {
    if (m?.type !== 'solve') return;
    self.onmessage = null;
    let module, result;
    let stage = 'Loading solver runtime';
    const starting = line => { stage = line; self.postMessage({type:'startup', line}); };
    try {
      const threads = m.threads;
      if (!Number.isInteger(threads) || threads < 1 || threads > 64) throw new Error('Invalid thread count');
      if (!self.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') throw new Error('Solver unavailable');
      // Rehashing can create N helpers at once (other loops create N-1).
      // Preallocate before entering synchronous C++ to avoid a join deadlock.
      self.KUN_PTHREAD_POOL_SIZE = threads > 1 ? threads : 0;
      starting('Loading solver runtime');
      importScripts(runtimeURL);
      starting('Initializing WebAssembly');
      module = await createKunsolve({
        mainScriptUrlOrBlob: runtimeURL,
        locateFile: file => versioned(file, runtimeURL),
        monitorRunDependencies: n => { if (n > 0 && threads > 1) starting(`Initializing ${threads}-thread pool`); },
        onProgress: line => self.postMessage({type:'progress', line}),
        print: () => {},
        printErr: (...args) => self.postMessage({type:'diagnostic', line:args.join(' ')})
      });
      stage = 'Running solver';
      self.postMessage({type:'ready'});
      const json = module.ccall('kun_solve', 'string', ['string', 'string'], [m.code, m.flags]);
      result = {type:'result', result:JSON.parse(json), heapMB:Math.floor(module.HEAPU8.length / 1048576), threads};
    } catch (err) {
      result = {type:'error', message:stage+': '+String(err?.message || err)};
    } finally {
      // Explicitly release idle pthread workers on the normal completion path.
      try { module?.PThread?.terminateAllThreads(); }
      catch (err) { result = {type:'error', message:'Solver cleanup failed: '+String(err?.message || err)}; }
      self.postMessage(result);
      self.close();
    }
  };
  // An asynchronous runtime dependency can reject outside createKunsolve's
  // awaited promise. Report the failure rather than waiting forever.
  self.addEventListener('unhandledrejection', event => {
    event.preventDefault();
    self.postMessage({type:'error', message:String(event.reason?.message || event.reason)});
    self.close();
  });
  // Acknowledge the actual worker version before the client sends any solve.
  self.postMessage({type:'hello', protocol:2, release:RELEASE,
    isolated:self.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function'});
}
