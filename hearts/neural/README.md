# Hearts neural v0.1 and v0.2 (app v0.5.2)

Native research implementation with compatible browser inference. Full training checkpoints remain local. The trained schema-1 2.25M export is preserved; schema 2 is experimental and needs its own training run. See the new architecture and pilot below, followed by the v0.1 training history.


## Neural v0.2: shared card-action scorer

The checked-in schema-1 export is the preserved 2.25M decay model (header: seed 20261229, 2,250,000 matches). It remains available as **Neural v0.1**, independently of **Neural v0.2**. No v0.2 trained weights are bundled yet. Version labels intentionally do not imply a difficulty ordering before strength is measured. The v0.1 network, feature encoding, inference file and deployed weights are unchanged.

### Build and run

From `hearts/`:

```sh
g++ -std=c++17 -O3 -march=native -ffp-contract=off -pthread -Wall -Wextra -Wpedantic neural/train-v2.cpp -o neural/neural-train-v2
./neural/neural-train-v2 selftest
./neural/neural-train-v2 train v2-100k.bin 100000 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train-v2 arena v2-100k.bin 250 20270103 heuristic
./neural/neural-train-v2 arena v2-100k.bin 1000 20270103 net decay-2250k.bin
./neural/neural-train-v2 arena decay-2250k.bin 1000 20270103 net v2-100k.bin
```

Use a new v0.2 checkpoint filename; its different topology requires initialization from scratch, not direct continuation of a v0.1 checkpoint. The two executables share the training infrastructure. `train.cpp` builds a schema-1 learner; `train-v2.cpp` builds a schema-2 learner. Either can evaluate either format as focal or opponent and load either format into the optional frozen opponent pool. Resuming a learner with the wrong schema is rejected. Pure v0.1 training remains deterministic with the original parameters and batch boundaries.

### Architecture

Schema 2 reuses the 725 sparse seat-relative state features from schema 1. The state trunk is 725 → 64 → 32 with leaky ReLU. A shared 24-unit hidden layer receives the 32 state activations and 40 features specific to each legal candidate card. The state contribution to that layer is calculated once per decision; each candidate then adds its own feature contribution, applies leaky ReLU, and receives a single shared output logit. There is no separate output row or output bias for each card. Greedy choices use the same legal mask and lowest-ID tie break; forced choices skip inference. The TD(lambda) objective, optimizer, exploration and match rules are unchanged.

The 40 action features, in order (zero-based groups), are:

| Indices | Meaning |
| --- | --- |
| 0–7 | Suit one-hot (4), rank /12, QS flag, 2C flag, penalty /13 |
| 8–13 | Active own suit length /13; own lower/higher counts /12; outstanding outside-hand lower/higher counts /12; outside-hand suit length /13 |
| 14–18 | Public played lower/higher /12; privately sent and still outstanding lower/higher /12; received-card flag |
| 19–23 | Last active own card of suit, no higher/lower own card, no higher/lower outstanding outside-hand card |
| 24–28 | Three other-seat suit void flags; numbers of later actors not known void / known void, each /3 (zero during passing) |
| 29–34 | Follows led suit, would currently win (true for a play lead), rank margin /12 and current winning rank /12 if following, discard flag, current trick points /26 |
| 35–39 | QS outstanding outside hand, QS in hand, active own points of candidate suit /26, outstanding outside-hand points of suit /26, selected passes of suit /3 |

Active own cards exclude selected passes. Outside-hand cards are the deck minus own hand and publicly played cards, including known sent cards; they are not assigned to hidden seats. Public voids are facts from past actions, not predictions about private holdings. Only the acting observation is used; opponent policy labels and hidden deals are excluded.

| | v0.1 | v0.2 |
| --- | ---: | ---: |
| Parameters | 104,564 | 50,321 |
| Float32 parameter bytes | 418,256 | 201,284 |
| Full training checkpoint bytes | 1,254,828 | 603,912 |
| Inference payload including header | 418,316 | 201,344 |

Schema-2 full checkpoints use magic `HEARTS02`; the seven uint32 fields are (1, 2, 725, 64, 32, 52, 50321). The three uint64 metadata fields and three float32 arrays (weights, Adam first and second moments) retain the same layout. The inference export uses magic `HEARTSW2` with only weights and the same metadata. The 40/24 action feature/head widths are fixed by schema 2. Flat weights are state W1 (feature-major), bias1, W2 (input-major), bias2, context-to-head weights (input-major), action-to-head weights (feature-major), head bias, shared output weights and single output bias. v0.2 backpropagation sums candidate gradients into the shared head and backpropagates the common context once. Optional heuristic imitation still masks all illegal actions.

### Export and validate

```sh
python3 neural/export-weights.py v2-100k.bin
g++ -std=c++17 -O3 -march=native -ffp-contract=off neural/browser-reference.cpp -o neural/browser-reference
node neural/test.cjs neural/weights-v2.js
# Optional browser smoke test of both exported models:
python3 neural/browser-test.py neural/weights.js neural/weights-v2.js
```

The exporter detects the architecture and writes schema 1 to `neural/weights.js`, schema 2 to `neural/weights-v2.js`. It rejects explicit exports to the other architecture's default path. Do not replace the preserved v0.1 model when deploying a v0.2 candidate. The browser selects each model separately and keeps existing saved controller IDs for v0.1. Schema-2 choices have their own ID, so records are separated by model version as well as lineup. The v0.2 placeholder cannot start a neural match until an actual compatible export is installed. Both models use the same observation-only interface and no runtime search.

### Development validation and initial 10k pilot

Both native executables compiled and passed their selftests, including finite differences, hidden-information invariance, mixed-version frozen policies, and deterministic resume. A 64-match pure v0.1 run was byte-identical to the prior trainer. A 64-match v0.2 mixed-schema pool run matched a 32+32 resume byte for byte; frozen checkpoint files were unchanged. Native/JavaScript parity on small synthetic-trained checkpoints compared 8,460 schema-2 decisions and 40,863 legal logits (including the 40 candidate features), and 8,920 schema-1 decisions and 42,736 logits, all exactly at float32 precision. A simulated-DOM controller test used the checked-in 2.25M export and a synthetic v0.2 model, confirming both seats' choices, save restoration, and missing-weight rejection/pause. The full updated Chromium suite has not been run.

A development pilot trained both architectures from scratch for 10,000 pure self-play matches using seed 20261229, four workers, batch 16, epsilon .12, lambda .95, LR .001. v0.2 was resumed from its saved 9,600-match batch boundary after an execution timeout. Evaluations used development seed 20270103, 250 blocks / 1,000 matches per field.

| Focal | Opponents | Win | Mean score | Mean rank | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: |
| v0.1 10k | 3 heuristic | 3.8% | 104.096 | 3.770 | 2.59–5.01% |
| v0.2 10k | 3 heuristic | 19.8% | 94.164 | 3.213 | 17.48–22.12% |
| v0.2 10k | 3 x v0.1 10k | 55.4% | 55.772 | 1.926 | 52.58–58.22% |
| v0.1 10k | 3 x v0.2 10k | 8.7% | 78.244 | 2.864 | 6.89–10.51% |

Learner samples: 5,454,053 for v0.1, 5,220,146 for v0.2. Reported training rates on the development host were about 445 matches/s for v0.1 and 786 matches/s through v0.2's first 9,600 matches (not a controlled timing study). In the heuristic evaluations, mean native nonforced latency was 2.680 vs 2.313 microseconds respectively (p95 2.984 vs 2.705). These differ in visited states and are not fixed-workload speed measurements. The early learning improvement is promising but does not demonstrate superiority over mature v0.1. No pilot weights are committed. Run the suggested 100k experiment first, compare learning efficiency at matched budgets, then assess against frozen 2.25M, heuristics and mixed fields on fresh seeds. Preserve the mature baseline; reduce LR only after measured improvement stalls.

## v0.1 build and run

From `hearts/`:

```sh
g++ -std=c++17 -O3 -march=native -ffp-contract=off -pthread -Wall -Wextra -Wpedantic neural/train.cpp -o neural/neural-train
./neural/neural-train selftest
./neural/neural-train init initial.bin 20261229
cp initial.bin pure.bin
./neural/neural-train train pure.bin 2560 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train arena pure.bin 250 20270102 heuristic
```

`train FILE GAMES SEED THREADS [BATCH EPSILON LAMBDA LR GUIDE IMITATION] [--pool CHECKPOINT ...]` starts from random weights if FILE does not exist, or resumes the supplied checkpoint for GAMES **additional** matches. Defaults: batch=16 matches, epsilon=.10, lambda=.95, lr=.001, guide=0, imitation=0. Epsilon is the probability of a uniform legal random action; guide is the additional probability of choosing the frozen heuristic rather than neural greedy. Their sum must not exceed one. Imitation is an optional nonnegative masked heuristic cross-entropy weight. With guide=imitation=0 the algorithm is pure neural self-play (apart from epsilon exploration). The heuristic is a teacher only if explicitly enabled. Without --pool, the same behavior policy applies independently at all four seats. With --pool, selected seats play frozen greedy networks; only current-policy seats contribute samples and gradients. Checkpoints save every 20 optimizer steps and at the end; resume uses the stored match counter and requires the same seed. Same binary, thread count, batch boundaries and hyperparameters give deterministic training and resume; changing thread count/batch partition or compiler can change floating-point accumulation. Hyperparameters are specified at each invocation and logged, not stored in checkpoints. Avoid simultaneous writes to one checkpoint. The 1000-round safety limit raises an error, never fabricates a win.

`arena FILE BLOCKS SEED heuristic|random|mixed|net [OPPONENT]` plays four matches per seed block, rotating the evaluated bot across all seats; `mixed` uses two heuristic opponents and one random opponent across the table. `net` requires another checkpoint. Deals and per-seat RNGs are separated. Reported wins include shared victories in full. Sole/shared wins, final score, rank, seat wins, block-mean standard error and approximate 95% interval, and native nonforced-action latency are also printed. Use independently chosen seed blocks; intervals are approximate, not guarantees, and comparisons on common blocks are correlated. No search, epsilon, guide, or imitation is active at evaluation time.


## v0.1 browser deployment (also see the v0.2 export instructions above)

From `hearts/`, export the chosen compatible training checkpoint:

```sh
python3 neural/export-weights.py pure-1m.bin
# Optional alternate destination (for testing; the app reads neural/weights.js):
python3 neural/export-weights.py pure-2m.bin /tmp/candidate.js
```

The default output is `hearts/neural/weights.js` (resolved relative to the exporter, independent of the working directory). The currently committed file contains the preserved trained v0.1 model. The exporter validates the checkpoint header, size, all float arrays and nonnegative Adam second moments, then atomically replaces the output. Its single Base64 assignment wraps an inference payload with magic `HEARTSW1`, the unchanged 7 uint32 architecture fields and 3 uint64 metadata fields (seed, matches, steps), followed by the original 104,564 little-endian float32 weights. Adam moments are excluded. The payload is 418,316 bytes; the JavaScript file is about 545 KiB. Keep your original .bin checkpoints local. Commit the exported weights.js to publish a model, bump the app patch version for a model update, and include [skip pages] unless deployment is intended. A compatible later checkpoint replaces the same file; no training or browser rebuild is required.

Refresh the browser, open Players & seed, choose Neural v0.1 for any seats, and click New match. The browser skips the score-neutral remainder of a round once all 26 points are captured; the native trainer and parity reference continue to play complete rounds. The v0.1 network and weight schema are unchanged. Browser matches resume from local storage after reload; future neural actions use the compatible weights currently loaded, not a copy of the model embedded in the save. A saved neural match is paused if compatible weights are unavailable. The summary reports Neural v0.1 and the checkpoint's training match count. Heuristic remains the default. Missing/incompatible weights cannot start a neural match; a runtime inference error pauses play instead of silently substituting another policy. The browser reads the script at page load, so refresh after replacing it (hard refresh if cached). Use only your own trusted exported weights script. The implementation is JavaScript, not WASM: the sparse encoder and float32 forward pass mirror net.hpp using Math.fround and ascending card order, with forced moves bypassing inference. Inputs are the same detached acting-seat observation as the baseline policies. No opponent controller labels, hidden hands, search, or exploration enter decisions.

### Validate your exported weights

```sh
cd hearts
g++ -std=c++17 -O3 -march=native -ffp-contract=off -Wall -Wextra -Wpedantic neural/browser-reference.cpp -o neural/browser-reference
node neural/test.cjs
# Optional explicit alternate script:
node neural/test.cjs /tmp/candidate.js
# Optional Chromium smoke tests (pip install playwright; playwright install chromium):
python3 neural/browser-test.py
python3 neural/browser-test.py neural/weights.js
```

Run the Node parity test with Node 18+ and a compiler supporting the listed flags (omit -march=native if necessary). It sends the exported payload to the C++ reference, compares the encoded features, every legal action logit, greedy choice and game outcomes over 12 seeded complete matches, and checks missing/corrupt weights and hidden-deal invariance. The smoke test uses an intentionally biased synthetic network by default, or the specified weights file; it verifies missing/incompatible weights, actual neural actions, human hand privacy and spectator play. It loads the real page scripts inline in headless Chromium. The development checks used a deterministic initialized checkpoint and synthetic fixture, not the user's trained model; they do not independently establish its strength. Run these tests with the actual trained export before publishing. Do not use the synthetic test model as a playing-strength candidate.

## Longer local training experiment

For Windows, WSL with GCC is recommended; on Linux/macOS use a C++17 compiler with pthread support. Omit `-march=native` if the compiler does not support it. The training checkpoint's replacement-by-rename behavior has been tested on Linux, not native Windows. No GPU or external ML library is required.

Start from a new filename. The following fixed-hyperparameter pure self-play schedule saves snapshots at 10k, 100k, 250k, 500k and 1M complete matches. Run one stage at a time and inspect evaluation results before continuing. The `GAMES` argument is incremental, so the copy retains the optimizer state and training counter. Use a consistent thread count and batch size across stages. Four threads are an example; effective parallelism cannot exceed the batch size.

```sh
./neural/neural-train train pure-10k.bin 10000 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train arena pure-10k.bin 250 20270103 heuristic

cp pure-10k.bin pure-100k.bin
./neural/neural-train train pure-100k.bin 90000 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train arena pure-100k.bin 250 20270103 heuristic

cp pure-100k.bin pure-250k.bin
./neural/neural-train train pure-250k.bin 150000 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train arena pure-250k.bin 250 20270103 heuristic

cp pure-250k.bin pure-500k.bin
./neural/neural-train train pure-500k.bin 250000 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train arena pure-500k.bin 250 20270103 heuristic

cp pure-500k.bin pure-1m.bin
./neural/neural-train train pure-1m.bin 500000 20261229 4 16 .12 .95 .001 0 0
./neural/neural-train arena pure-1m.bin 250 20270103 heuristic
```

These are proposed experiment settings, not proven optimal settings. If interrupted, use the last reported saved match count to calculate the remaining additional matches, and resume the same checkpoint with the original seed. Do not overwrite a partially trained stage with `cp`; the copy commands are for starting new stages only. The trainer saves every 20 updates (320 matches at batch size 16) and at the end. An abrupt stop may lose unsaved work; the previous complete checkpoint remains available, and a leftover `.tmp` is not a checkpoint to resume. Keep snapshots outside the deployed app; checkpoints are gitignored.

The `arena` runs above reuse a development evaluation seed for comparable intermediate results. A symmetric heuristic field is around 25% wins (slightly above when ties count). A self-play win rate alone cannot establish strength; compare against the frozen heuristic, mixed opponents and earlier checkpoints (`arena NEW.bin 250 20270103 net OLD.bin`). Once a candidate is selected, use previously untouched evaluation seeds, e.g. `arena CANDIDATE.bin 1000 20270104 heuristic`, and repeat for mixed opponents. Do not treat a seed used for model selection as a final holdout. At the end of each stage record the printed win rate, final score, block-based standard error, training throughput and settings. A million matches can take roughly 1.4–1.9 hours at 146–199 matches/s (earlier short-run measurements with four workers); actual hardware, policy and match lengths can change throughput. Estimate your own remaining run time from the printed games/s. A million games is a sensible scale to test, not a guarantee of learning. If the first 100k matches show no meaningful improvement, preserve that checkpoint and consider testing a longer TD horizon (lambda closer to 1), exploration, a better action representation, or heuristic warm-start as separate controlled experiments rather than committing blindly to one setting.

## Observation and model

`net.hpp` encodes the acting seat's `Observation` into 725 features, using sparse nonzero input rows. Card IDs and seat rotation follow `hearts.hpp`. In order, 13 binary planes of 52 cards: hand, selected passes, sent, received, four played-card masks by relative seat, four current-trick masks by relative seat, legal cards. Then 49 features: four cumulative scores /100, four captured point totals /26, four hand sizes /13, 16 public suit-void bits (seat then suit), four pass-direction one-hots, two phase flags (pass/play), four leader one-hots, four trick-length one-hots, hearts broken, tricks completed /13, four own suit counts /13, current trick points /26. No hidden opponent cards, future draws, controller labels, or absolute seat ID. Played-card planes summarize history; previous trick order is not explicitly encoded in this first model.

Architecture: 725 -> 128 -> 64 -> 52, float32, leaky ReLU (.01), card-major final output rows. One sparse forward pass over hidden layers, then logits for legal cards; greedy picks the largest logit (ties lowest card ID); sigmoid maps each action's logit to a win-value estimate. Forced actions bypass the network. 104,564 trainable parameters, ~408 KiB of float32 weights. Passing selects three cards sequentially; actual exchange remains simultaneous. The same network handles pass and play.

## Learning

Generate whole matches with a frozen snapshot of the network. Store nonforced choice states and the executed action's sigmoid value separately for each player. For every seat, start the backward sweep at its own terminal reward (1 for sole or shared victory, otherwise 0). Train the selected action logit with binary cross entropy on the current target G; for the preceding choice use G <- (1-lambda) Q(executed action) + lambda G. This is a sampled, on-policy TD(lambda) return over that seat's decision-to-decision transitions, with no intermediate reward or discount. Bootstraps and gradients use the same frozen snapshot; forced decisions are skipped rather than treated as terminal. Optional heuristic imitation adds a masked softmax cross-entropy gradient on all legal actions; it is a warm-start aid, not part of the win objective. Values during imitation need not be calibrated probabilities. The training Brier diagnostic compares predicted action values to actual terminal win, not the TD target; compare only under comparable behavior policies.

Each batch has fixed match tickets assigned to workers; deal/exploration RNG streams derive from the global seed and ticket. Workers accumulate gradients independently, joined and reduced in fixed worker order before one Adam update. No shared network writes occur during self-play. Model-only `choose()` needs the acting observation and can later be reused in WASM or mirrored in JavaScript.

## Checkpoint format

Little-endian binary: 8 ASCII bytes `HEARTS01`, seven uint32 fields (format 1, feature schema 1, input 725, hidden 128, hidden 64, output 52, parameter count 104564), three uint64 fields (seed, completed matches, Adam steps), then three float32 arrays of parameter count each (weights, Adam first moment, second moment). Weights are input-major W1, b1, hidden-major W2, b2, **card-major W3**, b3. Header, exact file length, finite floats and nonnegative second moments are validated. Save via temporary file and atomic rename. `.bin` checkpoints and trainer executable are gitignored. This is a training checkpoint, not yet the browser weight format.

## First experiments (2026-12-29)

Pure self-play, 2,560 matches, seed 20261229, 4 workers, batches of 16, epsilon .12, lambda .95, lr .001. A second experiment starts from the identical initialization, uses 2,048 matches with guide=.8, epsilon=.1 and imitation=1; a third continues that model for 2,048 pure self-play matches at lr .0002 and epsilon=.1. All other parameters unchanged. Reproduce:

```sh
cp initial.bin guided.bin
./neural/neural-train train guided.bin 2048 20261229 4 16 .1 .95 .001 .8 1
cp guided.bin refined.bin
./neural/neural-train train refined.bin 2048 20261229 4 16 .1 .95 .0002 0 0
for model in initial pure guided refined; do
  for opponent in heuristic mixed random; do
    ./neural/neural-train arena "$model.bin" 250 20270102 "$opponent"
  done
done
```

Independent evaluation: 250 deal blocks (1,000 matches) per model/opponent combination, seed 20270102. Full-credit win rates:

| Model | vs 3 heuristic | vs mixed | vs 3 random | Mean score vs heuristic |
| --- | ---: | ---: | ---: | ---: |
| Random initialization | 4.0% | 1.3% | 25.9% | 106.47 |
| Pure self-play 2,560 | 3.4% | 1.2% | 16.6% | 106.37 |
| Guided 2,048 | 17.8% | 19.5% | 91.6% | 83.14 |
| Guided + pure 2,048 | 14.2% | 16.0% | 90.3% | 87.23 |

The guided model's heuristic-opponent approximate block-based 95% interval is 15.84–19.76%; further pure training regressed. The guided model remains below symmetric heuristic strength (~25% plus ties). Native guided nonforced decisions averaged ~0.0042 ms (p95 ~0.0033 ms) against heuristics on this development machine, not a browser benchmark. Pure training achieved roughly 146–199 matches/s with four workers in these short runs; no performance guarantee. Evaluation seed 20270101 was used for preliminary checks, so it is not the final reported seed. The reported experiment is evidence of a useful warm-start, not evidence that TD alone improved play. Do not deploy any of these weights as a strength upgrade. Next: investigate improved action encoding/inductive bias, target horizon, opponent mixtures and longer training, with frozen checkpoint comparisons and additional independent seed blocks.

## Longer pure self-play results (2026-12-29, user-run)

The user reported the following local arena results for the staged pure self-play checkpoints (see the longer local training experiment above). Each evaluation used `arena CHECKPOINT 250 20270103 heuristic`: 250 shared deal-seed blocks, 1,000 matches, one neural seat against three frozen heuristic seats. Checkpoint names indicate cumulative match counts. Results are transcribed from the supplied arena output; checkpoints and training logs have not been independently inspected.

| Checkpoint | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pure-10k.bin | 3.8% | 3.7% | 0.1% | 104.096 | 3.770 | 0.006195 | 2.59–5.01% |
| pure-100k.bin | 19.5% | 18.2% | 1.3% | 85.106 | 2.879 | 0.011894 | 17.17–21.83% |
| pure-250k.bin | 27.2% | 25.9% | 1.3% | 78.566 | 2.580 | 0.012990 | 24.65–29.75% |
| pure-500k.bin | 38.9% | 37.6% | 1.3% | 71.830 | 2.284 | 0.014231 | 36.11–41.69% |
| pure-1m.bin | 57.7% | 56.7% | 1.0% | 65.566 | 1.890 | 0.014702 | 54.82–60.58% |
| pure-2m.bin | 58.0% | 56.3% | 1.7% | 64.018 | 1.821 | 0.015406 | 54.98–61.02% |

At 500k, seat wins were 93/112/97/87; 130,721 nonforced decisions averaged 0.001983 ms (p95 0.002515 ms) on the user's machine. The longer run strongly supports continuing the current approach: reported win rate, mean score, and mean rank all improve with training duration, and the 500k model exceeds the nominal symmetric heuristic reference of about 25% (slightly higher when ties receive full credit). The same evaluation seed is used across checkpoints, so these are correlated development results, not independent final holdouts. Next: preserve 500k, continue to 1M without changing hyperparameters, compare against frozen 500k and mixed opponents, then test a selected model on untouched seeds before browser integration. Do not infer general strength or a guaranteed monotonic learning curve from a single run.

### One-million-match follow-up (user-run)

The user reported the following 4,000-match evaluations (1,000 seed blocks each). In each row the focal model plays in rotation against three opponents; the reciprocal neural comparisons are different four-player configurations, not complementary win rates. Win credit includes shared wins in full.

| Focal model | Opponents | Seed | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1M | 3 x 500k | 20270103 | 32.825% | 31.475% | 1.350% | 67.4285 | 2.4295 | 0.007106 | 31.43–34.22% |
| 500k | 3 x 1M | 20270103 | 19.075% | 18.125% | 0.950% | 66.9437 | 2.4975 | 0.005955 | 17.91–20.24% |
| 1M | 3 heuristic | 20270104 | 57.050% | 55.425% | 1.625% | 65.7275 | 1.90025 | 0.007784 | 55.52–58.58% |
| 1M | 2 heuristic, 1 random | 20270104 | 38.175% | 36.575% | 1.600% | 44.2578 | 2.0745 | 0.007682 | 36.67–39.68% |
| 1M | 3 random | 20270104 | 92.375% | 91.875% | 0.500% | 24.3678 | 1.1000 | 0.004318 | 91.53–93.22% |

Development-seed 1M vs heuristic seat wins: 157/132/148/140; fresh-seed wins: 608/560/557/557. Across the six reported 1M evaluations (including development seed and excluding the reciprocal 500k focal run), mean native nonforced decision latency was approximately 1.88–1.96 microseconds, p95 approximately 2.32–2.44 microseconds (user's machine; not a browser benchmark). The longer run provides evidence of improvement against both the frozen heuristic and the earlier neural checkpoint, with a closely matching heuristic result on a fresh seed. Mixed-field strength warrants further evaluation; the lower win rate may reflect opponents' ability to exploit the random seat, not necessarily a failure of the neural policy itself. Establish a heuristic mixed-field control before drawing conclusions. Preserve the 1M checkpoint; continue the same training configuration to 2M and optionally 5M, comparing against frozen models and reserving additional unused seeds for final selection. Browser integration can proceed with the unchanged architecture, but requires the actual compatible trained weights, validation and native/browser parity testing. These results were supplied by the user; the checkpoint bytes and training logs have not been independently verified.

### Two-million-match follow-up (user-run)

Development seed 20270103, 1,000 matches against three heuristic opponents: 58.0% win rate (56.3% sole, 1.7% shared), mean score 64.018, mean rank 1.821, seat wins 155/136/149/140. The additional million matches produced a small improvement in mean score and rank, but essentially no change in measured heuristic win rate (57.7% at 1M versus 58.0% at 2M). A paired difference interval would require per-block outcomes, which were not supplied.

Reciprocal neural comparisons on the same development seed, 1,000 blocks and 4,000 matches per configuration:

| Focal model | Opponents | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1M | 3 x 2M | 23.050% | 22.175% | 0.875% | 74.6090 | 2.642 | 0.006560 | 21.76–24.34% |
| 2M | 3 x 1M | 26.225% | 24.950% | 1.275% | 65.5605 | 2.397 | 0.006724 | 24.91–27.54% |

Seat wins were 245/229/226/222 and 243/255/268/283 respectively. Mean native nonforced decision latency was 1.88–1.94 microseconds across all three evaluations, p95 2.29–2.40 microseconds. Reciprocal results modestly favor 2M, but are not complementary rates or a direct paired estimate of relative strength. The two configurations also differ in opponent strength, so their focal mean scores are not a controlled same-field comparison. Full-credit shared wins mean the symmetric reference is slightly above 25%. These results suggest diminishing returns, not a confirmed training ceiling. Preserve both checkpoints. Given the small gain from 1M to 2M, the next experiment prioritizes a short continuation with a smaller learning rate over another 3M games at the original rate. See the follow-up below. All figures are user-reported; checkpoint bytes and training logs have not been independently inspected.

### Learning-rate decay: 2.25M checkpoint (user-run)

Starting from pure-2m.bin, the proposed experiment continued for 250,000 matches with learning rate reduced from 0.001 to 0.0002, keeping the other training parameters unchanged (epsilon 0.12, lambda 0.95, four workers, batch size 16, seed 20261229, no guide or imitation). The reported checkpoint is decay-2250k.bin.

| Focal model | Opponents | Blocks | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.25M decay | 3 heuristic | 250 | 69.800% | 68.300% | 1.500% | 54.843 | 1.543 | 0.014423 | 66.97–72.63% |
| 2M | 3 x 2.25M decay | 1000 | 18.050% | 16.825% | 1.225% | 76.6633 | 2.69875 | 0.005912 | 16.89–19.21% |
| 2.25M decay | 3 x 2M | 1000 | 32.375% | 31.000% | 1.375% | 65.3132 | 2.29725 | 0.007154 | 30.97–33.78% |

All evaluations used development seed 20270103. Seat wins respectively: 181/176/166/175, 202/174/179/167, 324/340/313/318. Native mean nonforced-action latency was 1.907, 1.943, and 1.955 microseconds, with p95 2.324, 2.384, and 2.405 microseconds. The decay checkpoint gained 11.8 percentage points against heuristics relative to 2M, with improved score and rank. Its reciprocal comparisons also strongly favor the new checkpoint, though these are different four-player configurations and not complementary rates. The evidence supports reducing the learning rate at the apparent plateau, but a same-length continuation at 0.001 and independent training replicates would be required to isolate the learning-rate effect. The checkpoint and logs have not been independently inspected.

Next: preserve decay-2250k.bin, continue a further 250k matches at 0.0002 with the same other parameters, and benchmark against 2.25M, 2M and frozen heuristics. Do not change epsilon concurrently. Validate on a previously unused evaluation seed (e.g. 20270105 if unused for these models); retain separate untouched seeds for later final selection. Check mixed-field robustness as well as homogeneous heuristic opponents. Consider a further learning-rate reduction only if the new stage stalls. No architecture or weight-format changes are needed.

### Intermediate learning-rate decay checkpoint: 2.1M (user-run)

The user also reported an intermediate checkpoint, decay-2100k.bin, after the first 100,000 additional matches at learning rate 0.0002. All evaluations used development seed 20270103.

| Focal model | Opponents | Blocks | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.1M decay | 3 heuristic | 250 | 67.100% | 65.400% | 1.700% | 55.861 | 1.599 | 0.014101 | 64.34–69.86% |
| 2M | 3 x 2.1M decay | 1000 | 20.275% | 18.975% | 1.300% | 76.4183 | 2.65225 | 0.006133 | 19.07–21.48% |
| 2.1M decay | 3 x 2M | 1000 | 32.175% | 30.800% | 1.375% | 63.911 | 2.286 | 0.006880 | 30.83–33.52% |

Seat wins respectively: 170/168/168/165, 199/213/201/198, 314/339/322/312. Nonforced decision counts respectively: 125092, 433124, 441544. Mean native decision latency was 1.900, 1.962, and 1.944 microseconds; p95 2.334, 2.405, and 2.405 microseconds. Checkpoint bytes and training logs have not been independently inspected.

The heuristic win rate increased from 58.0% to 67.1% in the first 100k matches and then to 69.8% in the next 150k, so approximately 77% of the observed gain occurred in the first stage. Against the same 2M opponent field, the 2.1M and 2.25M win rates are nearly identical (32.175% and 32.375%), while mean score and rank slightly favor 2.1M. The reverse configurations favor 2.25M, but the overall evidence of superiority over 2.1M is modest, not conclusive. These are correlated development-seed evaluations; per-block differences are unavailable. Preserve both checkpoints, directly compare them on new evaluation seeds, and prefer another short 100k continuation at 0.0002 rather than committing to a large training run. Use an additional untouched seed for final model selection or confirmation. If improvement stalls, test a lower learning rate in a separate short branch while keeping other parameters fixed.

### Further late-stage continuations (user-run)

The user reports that the 2.35M checkpoint (learning rate 0.0002) and the 2.5M checkpoint (learning rate 0.00004) both achieved win rates comparable to the preceding decay checkpoints against heuristics and the frozen 2M model. Exact arena outputs, evaluation seeds and checkpoint bytes were not supplied for these stages. No numerical results or confidence intervals are inferred. This suggests a second practical plateau; further large continuations or automatic learning-rate reductions are not currently justified.

Next controlled experiment: branch from the preserved 2.25M decay checkpoint for 100k matches, keeping the original continuation settings except reducing epsilon from 0.12 to 0.05. Assuming the 2.35M continuation used the same starting checkpoint, optimizer state, seed, worker count, batch size and other hyperparameters, it provides the duration-matched comparison.

```sh
cp decay-2250k.bin eps05-2350k.bin
./neural/neural-train train eps05-2350k.bin 100000 20261229 4 16 .05 .95 .0002 0 0
```

Compare both 2.35M branches on common previously unused evaluation seeds against frozen heuristic, 2M and 2.25M opponent fields, and include a mixed field. Lower exploration may improve greedy-policy refinement or reduce coverage and robustness; improvement is not assumed. If the experiment fails to yield a useful gain, prioritize a historical-opponent self-play mixture with independent seat policies rather than further scaling the same training schedule. Preserve the current checkpoints and retain the best independently validated model for browser deployment.

### Reduced-exploration experiment: epsilon 0.05 (user-run)

The user reported reciprocal arena evaluations comparing eps05-2350k.bin (the proposed 100k-match continuation from decay-2250k.bin at epsilon 0.05 and learning rate 0.0002) with its parent checkpoint. Both configurations used development seed 20270103, 1000 blocks, and 4000 matches.

| Focal model | Opponents | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.25M decay | 3 x epsilon 0.05 | 26.300% | 24.925% | 1.375% | 69.9740 | 2.4710 | 0.006413 | 25.04–27.56% |
| epsilon 0.05 | 3 x 2.25M decay | 25.900% | 24.575% | 1.325% | 70.5945 | 2.4735 | 0.006410 | 24.64–27.16% |

Seat wins respectively: 280/276/238/258 and 265/270/245/256. Nonforced decision counts: 439329 and 435835. Mean native inference latency was 1.946 and 1.937 microseconds, p95 2.394 and 2.374 microseconds. Checkpoints and training logs have not been independently inspected.

These reciprocal configurations provide no persuasive evidence of a useful strength gain over the parent, although they do not establish equivalence or isolate the effect of epsilon relative to a duration-matched continuation at epsilon 0.12. No new heuristic or mixed-field results were provided. Retain 2.25M as the reference; deprioritize additional epsilon/LR tuning at this plateau.

Next experiment: optional historical-opponent self-play (implemented in app v0.4.8 trainer update). Preserve pure self-play as the default. In half of training matches retain all four current-policy seats; in the other half use one or two randomly assigned frozen-policy seats sampled from the preserved 500k, 1M, 2M and 2.25M checkpoints. Each seat acts independently on its own observation. Collect learning traces and gradients only from current-policy seats; frozen opponents are greedy and never updated. Keep the current learner's architecture, objective, optimizer state, epsilon 0.12 and learning rate 0.0002 unchanged for the initial experiment. Use deterministic ticket-derived opponent assignments and report the number of learner decisions as well as matches, since mixed episodes produce fewer learner samples. Compare a short continuation against the existing pure-self-play continuation, using common evaluation seeds, frozen homogeneous and mixed opponent fields, and a previously unused holdout before selecting a deployment model. No runtime search or browser changes are necessary for this experiment.

### Run the historical-opponent pool experiment

Rebuild the trainer and run the expanded selftest (from `hearts/`):

```sh
g++ -std=c++17 -O3 -march=native -ffp-contract=off -pthread -Wall -Wextra -Wpedantic neural/train.cpp -o neural/neural-train
./neural/neural-train selftest
cp decay-2250k.bin pool-2350k.bin
./neural/neural-train train pool-2350k.bin 100000 20261229 4 16 .12 .95 .0002 0 0 --pool pure-500k.bin pure-1m.bin pure-2m.bin decay-2250k.bin
```

Substitute your actual frozen snapshot filenames. Use a new output filename; on resume do not repeat the copy. The optional `--pool` flag must come after all provided positional hyperparameters, followed by 1–64 compatible full checkpoint files. Without the flag, training uses the original four-seat learner-only algorithm. Frozen weights are loaded once into memory, validated, and shared read-only across workers. The learner file (including aliases and its temporary output) cannot be an opponent file. The output retains the learner's original optimizer state and match counter; checkpoint format, network, feature encoding, arena commands and browser export are unchanged.

For each training match, independently select its lineup from a separate match-ticket-derived RNG stream. In expectation, 50% of matches have four learners, 25% have three learners and one frozen seat, and 25% have two learners and two frozen seats. Frozen seats are uniformly selected without replacement, and each frozen seat independently samples a pool model uniformly with replacement. Assignments stay fixed throughout the match. Frozen seats act greedily from their own observations; they never receive other seats' private information, coordinate actions, explore, or generate learning traces. Only learner seats receive the configured epsilon/guide behavior, terminal reward and TD(lambda) updates. Forced moves are bypassed as before. A match contributes on average 3.25 learner seats instead of four, not necessarily 81.25% of the original learner decisions (round lengths and forced choices vary).

The log prints each ordered pool checkpoint's filename, stored match count, seed and weight fingerprint (FNV-1a 64 over little-endian float32 weight bytes; a reproducibility aid, not a cryptographic digest). Keep the original pool files and order, same seed, thread count, batch boundaries and hyperparameters for deterministic resume. Pool configuration is **not** embedded in the backward-compatible checkpoint: resupply `--pool` on every continuation or omit it deliberately to resume pure self-play. `samples` counts only nonforced learner decisions since this invocation, `frozen_decisions` counts nonforced frozen decisions, `matches_0f/1f/2f` counts the match types, and `learner_samples/s` measures learner sample throughput. Use these counts and wall time as well as total matches when comparing training efficiency.

Evaluate both pool-2350k and the existing duration-matched pure decay-2350k on the same development seed, then on a previously unused evaluation seed:

```sh
./neural/neural-train arena pool-2350k.bin 1000 20270103 heuristic
./neural/neural-train arena pool-2350k.bin 1000 20270103 net decay-2250k.bin
./neural/neural-train arena decay-2250k.bin 1000 20270103 net pool-2350k.bin
./neural/neural-train arena pool-2350k.bin 1000 20270103 net pure-2m.bin
./neural/neural-train arena pool-2350k.bin 1000 20270103 mixed
```

Also run the same frozen-field evaluations for the pure continuation and parent; direct reciprocal pool-vs-pure comparisons help check relative strength. Use an untouched holdout for final selection. No strength claim is made for pool training before those experiments.

Development validation with synthetic initialized checkpoints: the C++17 trainer compiled with the flags above and passed the extended selftest (4,096 deterministic lineup assignments and distribution checks, legal mixed play, learner-only samples, unchanged pool fingerprints, deterministic mixed batch/checkpoint resume). A CLI run of 32 mixed matches matched a 16+16 continuation byte for byte and preserved both frozen input files; missing/empty pools and learner-as-opponent were rejected. A 64-match pure run matched the original trainer checkpoint byte for byte under the same build and settings. These tests do not evaluate playing strength of the user's trained models.

### Historical-opponent pool: 2.35M checkpoint (user-run)

The user reported the following evaluations for pool-2350k.bin, the proposed 100k-match historical-opponent continuation from decay-2250k.bin. All use development seed 20270103.

| Focal model | Opponents | Blocks | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.35M pool | 3 heuristic | 250 | 72.200% | 70.400% | 1.800% | 55.915 | 1.527 | 0.013987 | 69.46–74.94% |
| 2.35M pool | 3 x 2.25M decay | 1000 | 25.475% | 24.175% | 1.300% | 71.8452 | 2.50400 | 0.006668 | 24.17–26.78% |
| 2.25M decay | 3 x 2.35M pool | 1000 | 26.225% | 24.925% | 1.300% | 69.7375 | 2.45125 | 0.006592 | 24.93–27.52% |

Seat wins respectively: 184/188/174/176, 242/255/257/265, 265/262/262/260. Nonforced decision counts: 123948, 437229, 437685. Mean native decision latency was 2.196, 2.236 and 2.239 microseconds; p95 2.735, 2.795 and 2.795 microseconds. These timings are user-reported and not a controlled hardware comparison; the architecture and inference operation count have not changed. Training logs, exact learner sample count, realized pool proportions and checkpoint bytes were not supplied.

The pool model has the highest reported heuristic-field win rate so far (72.2% vs the parent's 69.8%), but a slightly higher mean score and overlapping marginal confidence intervals. A paired interval for the difference cannot be computed from these aggregate outputs. The reciprocal neural evaluations slightly favor the parent but do not establish that either model is stronger; they are different four-player configurations. There is no demonstrated general strength or robustness improvement yet, nor a duration/sample-matched estimate of the pool's causal effect.

Preserve both models. Before spending more training compute, evaluate parent and pool against identical frozen heuristic, mixed and 2M fields on a previously unused seed, with 1000 blocks each, and compare with the duration-matched pure 2.35M checkpoint if available. Keep a separate unused confirmation seed. Pool training has fewer expected learner seats per episode, so report learner sample counts and elapsed training time for future experiments. If no meaningful robustness advantage appears, do not simply extend this continuation: investigate action-conditioned parameter sharing and card-relative features in a separately versioned model, retaining the existing v0.1 architecture and checkpoint as a baseline. A same-budget architecture experiment should aim to preserve inexpensive observation-only inference; no architectural gain has yet been established.

### Fresh-seed pool comparison (user-run)

Following the requested parent-then-pool evaluation sequence, the user reported these four arena runs on seed 20270106, 1,000 blocks and 4,000 matches per configuration.

| Focal model | Opponents | Win | Sole | Shared | Mean score | Mean rank | Block SE | Approx. 95% interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.25M decay | 3 heuristic | 68.825% | 67.525% | 1.300% | 55.4768 | 1.57225 | 0.007110 | 67.43–70.22% |
| 2.25M decay | 2 heuristic, 1 random | 49.400% | 47.500% | 1.900% | 38.7107 | 1.84250 | 0.007844 | 47.86–50.94% |
| 2.35M pool | 3 heuristic | 68.500% | 66.900% | 1.600% | 56.7272 | 1.59425 | 0.007294 | 67.07–69.93% |
| 2.35M pool | 2 heuristic, 1 random | 49.250% | 47.500% | 1.750% | 40.1238 | 1.87050 | 0.007803 | 47.72–50.78% |

Seat wins in row order: 683/680/691/699, 510/495/484/487, 695/705/664/676, 485/487/501/497. Nonforced decision counts: 496741, 373444, 493255, 376537. Mean native inference latency: 2.197, 2.186, 2.218, 2.197 microseconds; p95: 2.745, 2.725, 2.765, 2.735 microseconds. The figures are user-reported, with model identities inferred from the specified command order; the trained checkpoints and logs have not been independently inspected.

On these shared fresh deals, pool training shows no useful advantage in either opponent field. The development-seed heuristic improvement did not replicate; the parent has slightly better win rate, mean score and mean rank in both fields (mixed sole-win rates tie). Differences are small, and aggregate block standard errors do not supply a paired difference interval. This is not proof of equivalence or evidence that every historical-pool strategy would fail. Retain decay-2250k.bin as the reference v0.1 checkpoint, preserve the other branches, and stop extending the current schedule. Next investigate a separately versioned v0.2 model with shared card-action scoring and card-relative features. Keep v0.1 inference and checkpoints available; benchmark under comparable learner-sample and compute budgets against fixed heuristic, mixed, and neural fields, with a separate untouched confirmation seed. This motivated the separately versioned v0.2 architecture and validation documented at the top of this README.
