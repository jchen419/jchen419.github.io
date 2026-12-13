# Kunundrum solver as WebAssembly

One pthread-enabled Emscripten runtime; native C++ and WASM share the same search algorithms. Default browser threads: 1. Beam and generator use 1. A shared heap requires cross-origin isolation even with one thread. GitHub Pages obtains it through the Kunundrum-only service worker; an initial reload preserves the URL. For local development serve over localhost HTTP (the service worker works there too). file:// remains usable for play/edit/import/replay, not solver or generator.

Install Emscripten with emsdk, activate it and source `emsdk_env.sh` (Windows: `emsdk_env.bat`). From Solver/:

```sh
node wasm/build.js
make
node wasm/api-test.js
node wasm/browser-test.js
node wasm/ui-test.js
node wasm/isolation-test.js
node wasm/thread-test.js
node tests/integrity.js
```

The build publishes `../solver-runtime/kunsolve.js`, `kunsolve.wasm`, and any generated `kunsolve.worker.js`, plus the generated `../kunsolve-bundle.js` version stamp. Track the published files, not intermediate `wasm/build/` or native executables. Browser tests require Playwright and Chromium; API parity tests also require the native solver. The WASM heap can grow from 64 MiB to 4 GiB, subject to browser/device limits. The default search budget remains 1000 MB, maximum UI budget 3000 MB. Native disk search is not available. Never commit an app version with a stale or absent runtime.
