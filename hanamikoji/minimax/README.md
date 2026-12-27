# Fixed-deal exact minimax

Build the freestanding WASM module from solver.cpp with clang++ 17 (or compatible clang/wasm-ld):

    clang++ --target=wasm32 -O3 -std=c++17 -nostdlib -fno-exceptions -fno-rtti -fno-builtin \
      -Wl,--no-entry -Wl,--export=solver_input -Wl,--export=solver_output \
      -Wl,--export=solver_stats -Wl,--export=solver_run -Wl,--export-memory \
      -Wl,-z,stack-size=262144 solver.cpp -o solver.wasm

After building, run node embed.cjs in this directory to regenerate solver-bytes.js from the exact binary. Commit both generated assets together. On HTTP(S), the worker loads solver.wasm; under file://, the page lazily loads solver-bytes.js as a classic script and instantiates the identical module directly. No fetch or Worker is required for local files. The local synchronous solver can only be canceled between decisions (or before initialization completes).

Run node minimax-test.cjs from the parent directory. The tested solver uses two threshold minimax searches, packed suit counts, cached moves, a collision-checked transposition table, and deterministic principal variations. It does not allocate during search or use probabilities. The JS decoder refines the last two decisions of each principal variation (excluding the fixed root candidate), maximizing/minimizing the lexicographic tuple of outcome, point differential and favor differential with the same exact deal. Earlier moves and all candidate outcomes are unchanged; this does not require any new WASM search. Run `node minimax-tail-test.cjs` from the parent directory for an independent bounded-tree regression.

The ABI takes 25 int32s: packed hands (seven 3-bit counts), packed 4-bit signed-offset margins (5 + seat0 - seat1, including Secrets), remaining action masks, turn/offerer, pending group count and three packed groups, seven starting owners (-1 neutral), and four suit draws per seat in chronological order. solver_run(max_transitions) returns a candidate count or a negative error (-1 budget, -2 malformed input, -3 internal error). Each 75-int output row begins with seat-0 value, line length, final margin, then up to 12 six-int records (seat, action, spent, first pair, second pair, reserved). Action 0 is Take. See minimax.js for engine reconstruction, legality checks and perspective conversion. The worker is not reentrant, and is terminated on cancellation. The binary is the same module used in the move-1 through move-4 benchmarks.
