# Neural v0.6: browser integration for hana3

The C++ solver is the original hana3 with portable headers, inference-only compilation guards and qualified std::move calls. The webapp uses greedy evaluation plus exact final-decision enumeration, matching the zero-search native benchmark. No neural features, move generation, scoring or training semantics have changed. Only the acting player's observation is passed to the solver.

## Build once

From the repository's hanamikoji directory, with Emscripten activated:

~~~sh
sh neural/build.sh
~~~

This creates **neural/solver.js**, containing both the loader and the WASM module (-sSINGLE_FILE=1). The previous separate solver.wasm is no longer needed; remove it if present. No pthreads, cross-origin isolation, server, or external neural-network library are needed. The build explicitly exports HEAPU8 (required by newer Emscripten releases) and reserves a 1 MiB stack. If Node is available it also runs smoke-test.cjs on the actual generated module, using the deployed weights if present or synthetic zero weights otherwise.

## Export and replace weights

Given a full v3 training checkpoint (e.g. net3-1.3m.bin), or a previously exported inference-only binary:

~~~sh
python3 neural/export-weights.py /path/to/net3-1.3m.bin
# Or convert the old inference-only file:
python3 neural/export-weights.py /path/to/net3-weights.bin
~~~

The default output is **neural/net3-weights.js** (107,781 bytes), containing a single Base64 string encoding the 80,804-byte inference payload. Optionally give a second output path ending in .js or .bin; a .bin output retains the original inference format for native use. The original checkpoint and optimizer state stay separate. No precision is lost or quantization performed.

The embedded weight format is unchanged: eight ASCII bytes HANA3WGT, six little-endian uint32 fields (format 1, feature schema 1, 144, 96, 64, 20193), and 20,193 IEEE754 float32 weights. The loader validates the header, length and finiteness. Compatible later checkpoints replace only net3-weights.js; no WASM recompilation is necessary.

## Tests (before deploying)

~~~sh
node neural/smoke-test.cjs
node neural/adapter-test.cjs
node player-ui-test.cjs
g++ -std=c++17 -O3 -ffp-contract=off -DHANA3_NATIVE_TEST neural/wasm.cpp -o neural/native-reference
node neural/test.cjs
# Optional: 100 paired deals (200 games) against frozen v0.5 using WASM.
node neural/test.cjs neural/net3-weights.js 100 20261214
~~~

The parity test uses the embedded module (no separate WASM file), checks 2,400 legal decisions against native inference, and rejects incompatible weights. It also accepts an inference .bin as its first argument. Investigate any floating-point near ties before release.

Open index.html directly from the local filesystem and select Neural v0.6. Test human and spectator modes, save/restore, pause while loading, and missing/incompatible weights. Also test a served copy (e.g. python3 -m http.server 8000). The board must not display "v0.5 (fallback)" during a neural benchmark or match.

## Runtime and rollout

The new bot is selectable in either player menu; v0.5 remains the default. The heavy assets are loaded only when a neural decision is requested. On HTTP(S) the existing worker runs the single-file WASM solver, fetching the weights script with cache revalidation and parsing its single assignment as data. If the worker itself is unavailable, the page can load the same module. On file: the page loads the weights and solver via ordinary local script tags and runs the same WASM code on the main thread, with no local fetch or worker dependency. Initialization is cached per page or worker, and canceled/stale moves are ignored. Errors still trigger the explicitly labeled v0.5 fallback.

Deploy only **solver.js** and **net3-weights.js** alongside the source/framework. For a weights-only update, replace net3-weights.js and refresh after deployment. An already-initialized page or worker retains its loaded weights until reinitialized. Existing saved controller IDs remain unchanged; v0.6 occupies the previously unused ID 7. Saved games record the controller, not the checkpoint hash; future decisions may change after a weights update.

If the board shows a fallback, look for the "Neural v0.6 unavailable" warning in the browser console. A loader lacking HEAPU8 must be rebuilt with the updated build.sh; the already-exported weights are still compatible. Reload the page after replacing solver.js.

## Detailed analysis (app v3.2.0)

Rebuild `solver.js` with `sh neural/build.sh` to export `hana_analyze` alongside `hana_decide`. The new function returns a JSON object containing `mode` and every ranked candidate's native move string and full-precision score. In `exact-final` mode it also returns `win`, `loss`, and `worlds` for each candidate; continuation is the remaining frequency. In `greedy` mode there are no outcome frequencies. Both functions call the same zero-search policy and preserve stable tie-breaking. The JS adapter exposes `analyze(view)` only if the binary provides this export. The previous bundle continues to play and gives recommendation-only analysis (explicitly labeled). Existing inference weights are unchanged. The smoke/parity tests check legal rank coverage, score ordering, exact outcome frequencies, native/WASM agreement and unchanged chosen moves. For a native detailed JSON reference use `native-reference WEIGHTS --analyze` with the same blank-line-delimited input positions.

## Export a game position for native analysis

From the hanamikoji directory:

~~~sh
node neural/position.cjs '5.9AAAADgAAAAVa7gEPA4S1BOQvGHyfAdIPQyEQIqqHps' 4 > move4.txt
./neural/hana3 move4.txt net3-1.3m.bin
~~~

The move number follows the webapp (1–8 per round); the default is round 1. Use `--round 2` for a later round or `--response` for the choice following a Gift or Competition. The utility exports the position **before** the selected decision, automatically from the acting player's perspective. It also supports the current decision in an unfinished game. Only the observation is exported, with no opponent-private cards, future draws, or recorded move; `seconds=0` uses the normal greedy/exact-final policy. The native format retains its existing `my_bank` and `bank` spellings for Secret. Output is written to stdout; errors go to stderr. Run `node neural/position-test.cjs` for the exporter regression tests.
