# Neural v0.6: browser integration for hana3

The C++ solver in this directory is the original hana3 source, with portable headers and inference-only compilation guards. No feature, training, move-generation, or scoring semantics have been changed. The webapp uses greedy evaluation plus exact final-decision enumeration, matching the zero-search native benchmark. The C++ policy sees only the acting player's observation, converted using the same position format as the native benchmark.

## Build once

From the repository's hanamikoji directory, with Emscripten activated:

~~~sh
sh neural/build.sh
~~~

This creates **neural/solver.js** and **neural/solver.wasm**. Both must be published. No pthreads, cross-origin isolation, server, or external neural-network library are needed. Keep these generated files under version control when deploying.

## Export and replace weights

Given a full v3 training checkpoint (e.g. net3-1.3m.bin):

~~~sh
python3 neural/export-weights.py /path/to/net3-1.3m.bin
~~~

The default output is **neural/net3-weights.bin** (80,804 bytes). Alternatively specify an output path as the second argument. Keep the original training checkpoint elsewhere: this export contains only the weights, not the Adam state. It validates the v3 checkpoint and preserves every float32 weight exactly. Do not upload the full training checkpoint under the inference filename.

The exported format is little-endian: eight ASCII bytes HANA3WGT, six uint32 fields (format 1, feature schema 1, 144, 96, 64, 20193), then the original 20,193 IEEE754 float32 weights in Net order. The loader validates the header, length, and finiteness. Later checkpoints with the same architecture and feature schema can replace this file without recompiling WASM. New workers revalidate the weights URL against the HTTP cache; moves within one worker reuse its loaded network and continuation cache. Refresh the page after deploying different weights; an already-running game may otherwise use its old worker. Saved games record the controller version, not the checkpoint hash; historical moves are preserved but future decisions may change with weights.

## Tests (before deploying)

~~~sh
node neural/adapter-test.cjs
g++ -std=c++17 -O3 -ffp-contract=off -DHANA3_NATIVE_TEST neural/wasm.cpp -o neural/native-reference
node neural/test.cjs
# Optional: 100 paired deals (200 games) against frozen v0.5, using WASM inference.
node neural/test.cjs neural/net3-weights.bin 100 20261214
~~~

The parity test exercises both seats, all actions, pending offers, duplicate suits, late-round analysis and save/restore. It compares native and WASM choices on 2,400 legal decisions and fails on mismatches; cross-platform float rounding may need investigation for near ties. Also test a served copy of the app in a real browser: choose Neural v0.6 for a human or spectator match, verify the network assets load once per worker, and test save/restore, cancellation, and missing/incompatible weights. Do not treat a fallback match as a neural benchmark.

## Runtime and rollout

The app retains v0.5 as default, and the new experimental v0.6 is selectable in either player menu. It loads the neural assets only when a neural decision is requested. If WebAssembly, the worker, or the model fails, use v0.5 with an explicit fallback label on the board; do not change the saved controller choice. If a worker is terminated, the next worker initializes anew. The fallback is cached for that worker to avoid repeated failed fetches. Existing game-code controller indices 0–6 are preserved; v0.6 uses 7 in the existing three-bit field (older clients do not support this new controller).

Publish all three runtime files together (solver.js, solver.wasm, net3-weights.bin). For subsequent weights-only updates, replace net3-weights.bin and deploy. If changing solver ABI/feature definitions, increment the compatibility schema and runtime asset query versions together. Keep v0.5 as an independent benchmark and fallback.
