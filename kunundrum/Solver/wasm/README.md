# Kunundrum solver as WebAssembly

The native solver's C++ core is compiled into a single-file WASM module and a generated Blob-worker payload for the browser. For the CLI, JSON API, limits and algorithms see [../README.md](../README.md).

## One-time Emscripten setup
```sh
git clone https://github.com/emscripten-core/emsdk.git
cd emsdk
./emsdk install latest
./emsdk activate latest
source ./emsdk_env.sh        # Windows: emsdk_env.bat   (repeat in every new terminal)
em++ --version               # should print a version
```
Needs git and Python 3 (emsdk bundles Node).

## Build and check (from `Solver/`)
```sh
node wasm/build.js           # or make wasm; generates wasm/build/kunsolve.js AND ../kunsolve-bundle.js
make                         # native kunsolve for comparison (optional)
node wasm/api-test.js        # compares structured WASM and native results, replays routes
node wasm/browser-test.js    # Playwright/Chromium: client on file:// and HTTP
node wasm/ui-test.js         # Playwright/Chromium: actual Solver dialog
```
`wasm/build/` is a Git-ignored intermediate directory. The generated `../kunsolve-bundle.js` (from `Solver/`) is tracked because the browser loads it directly.

The bundle (`kunsolve-bundle.js`) carries `window.KUNSOLVE_VERSION`, stamped by `bundle.js` from `SOLVER_VERSION` in `solver.cpp` at build time; the Solver dialog shows it. It only changes when you rebuild, so it can lag behind the native solver. The WASM build stays single-threaded (v0.19 threading is native only).

The current tracked bundle reports v0.30. Rebuild after solver source changes. Browser tests require Playwright and Chromium; native comparison also requires a current locally built executable. The WASM heap limit is 2 GB. Cancellation terminates the dedicated worker; no WebAssembly threads or native disk search are used in the browser.
