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


## Targeted learning (native trainer only)

Rebuild the native executable from the hanamikoji directory (no WASM rebuild needed):

~~~sh
g++ -std=c++17 -O3 -ffp-contract=off -pthread neural/hana3.cpp -o neural/hana3
./neural/hana3 selftest
node neural/position-test.cjs
node neural/tactics-test.cjs
~~~

Evaluate a position without an intermediate file:

~~~sh
node neural/position.cjs '5.9AAAADgAAAAVa7gEPA4S1BOQvGHyfAdIPQyEQIqqHps' 4 | ./neural/hana3 - net3-1.3m.bin
~~~

The curated dataset, neural/tactics.txt, contains blank-line-separated native position records with optional name= and required preferred= fields. The first entry is the actual round 1 move 4 regression (Secret 3B). Multiple acceptable moves can be separated by semicolons. Preferred moves are checked for legality; use secret, trade-off, gift, competition (pairs separated by |), or take for a response. Legacy bank, discard and comp spellings are accepted. Use an observation, not the actual opponent's hand or the actual future draws. Currently only non-final decisions with at least two legal choices and at least one nonpreferred choice are supported: final decisions use a different, exact-enumeration policy.

Add a position from a game code using the exporter (this example would duplicate the existing first entry, so substitute a new game/move):

~~~sh
node neural/position.cjs GAME_CODE 4 --round 1 --preferred 'secret 3B' --name 'Defense example' >> neural/tactics.txt
~~~

Inspect the full greedy ranking and score margin for every position; asterisks mark acceptable moves. The margin is the best acceptable score minus the best alternative score. The default required margin is 0.02; --require-all exits with status 2 if any position misses it.

~~~sh
./neural/hana3 tactics net3-1.3m.bin neural/tactics.txt
~~~

**Experiment A: tactical-only fine-tuning.** Copy your full original checkpoint (including optimizer state). This command applies up to 100 Adam updates using the curated positions alone, stopping early when all margins pass. It modifies only the copied checkpoint and does not export/deploy weights.

~~~sh
cp net3-1.3m.bin net3-tactics.bin
./neural/hana3 tune net3-tactics.bin neural/tactics.txt \
  --steps 100 --learning-rate 0.0001 --position-margin 0.02
./neural/hana3 tactics net3-tactics.bin neural/tactics.txt
~~~

**Experiment B: mixed self-play.** Start from another copy of the baseline. Each ordinary TD or auxiliary teacher gradient slot is independently replaced by a uniformly sampled curated position with probability --position-rate (0–1, default 0.01 when --positions is supplied, otherwise 0). The trainer reports actual sample counts and how many tactical slots needed a correction. A rate of 1 uses only tactical gradients but still generates the self-play games for scheduling; tune is more efficient for pure tactical training. A fixed --learning-rate overrides the existing schedule; omitting it keeps the schedule. The preference loss is on the logits of the best acceptable move and strongest competing move, including the worst-response afterstate for offers; it contributes no gradient once the probability-score margin is satisfied. It does not label a preferred move as a guaranteed win.

~~~sh
cp net3-1.3m.bin net3-mixed.bin
./neural/hana3 train net3-mixed.bin 0 --games 10000 --threads 4 \
  --positions neural/tactics.txt --position-rate 0.01 \
  --learning-rate 0.0001 --position-margin 0.02
./neural/hana3 tactics net3-mixed.bin neural/tactics.txt
./neural/hana3 arena net3-mixed.bin 2000 0 20261223 --opponent net3-1.3m.bin
~~~

Passing the training positions measures fit, not generalization; use a separate held-out tactical file and paired independent arena seeds before deciding whether to export new weights. These commands do not change the existing browser model or gameplay. A full checkpoint is needed for training; inference-only net3-weights.js cannot directly resume Adam.
