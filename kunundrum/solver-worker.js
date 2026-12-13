/* A fresh dedicated worker per solve, with its own shared WASM heap and pthread pool. */
'use strict';
self.onmessage = async ({data: m}) => {
  if (m?.type !== 'solve') return;
  self.onmessage = null;
  let module;
  let result;
  try {
    const threads = m.threads;
    if (!Number.isInteger(threads) || threads < 1 || threads > 64) throw new Error('Invalid thread count');
    if (!self.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') throw new Error('Solver unavailable');
    // The rehash code can create N helpers at once (other parallel loops create N-1).
    // Preallocate all of them before entering synchronous C++; never wait for a new
    // worker to start while the calling worker is blocked on pthread_join.
    self.KUN_PTHREAD_POOL_SIZE = threads > 1 ? threads : 0;
    const url = new URL('solver-runtime/kunsolve.js', self.location.href).href;
    importScripts(url);
    module = await createKunsolve({
      mainScriptUrlOrBlob: url,
      locateFile: file => new URL(file, url).href,
      onProgress: line => self.postMessage({type:'progress', line}),
      print: () => {}, printErr: () => {}
    });
    const json = module.ccall('kun_solve', 'string', ['string', 'string'], [m.code, m.flags]);
    result = {type:'result', result:JSON.parse(json), heapMB:Math.floor(module.HEAPU8.length / 1048576), threads};
  } catch (err) {
    result = {type:'error', message:String(err?.message || err)};
  } finally {
    // Explicitly release idle pthread workers on the normal completion path.
    try { module?.PThread?.terminateAllThreads(); }
    catch (err) { result = {type:'error', message:'Solver cleanup failed: '+String(err?.message || err)}; }
    self.postMessage(result);
    self.close();
  }
};
