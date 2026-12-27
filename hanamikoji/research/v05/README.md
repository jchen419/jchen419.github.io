# Research: v0.4.1 ablations and v0.5 continuation model

Pinned released source: 574f251888f2f4539dbd28e33cbbea43f5b69467. These files are research only; no browser bot or version changed.

## Release gate
Require a convincing improvement against v0.3 on independent paired deals. Freeze candidates before validation and require the lower bound of the paired-bootstrap 95% interval to exceed 50%; also check other prior bots before release. Neither candidate passed the first gate.

## Training
4,000 v0.2 self-play matches, random nonwinning carryover markers and starters (seed 19008421). Game-level 60% training, 20% model selection, 20% held-out prediction test. Refit on first two splits. Logistic regression using ownership counts by suit value, with empirical shrinkage, estimates eventual win under v0.2 self-play. It covers 274 suit-symmetric states relative to next starter. All 1,249 nonwinning states pass range and symmetry checks. On 1,127 round-start states from 800 held-out games, Brier 0.240863 vs 0.248984 and log loss 0.675020 vs 0.691315 for the original heuristic. This is not proof of stronger play.

## Experiments
35 paired deals per variant, development seed 107294327. Each component is added to v0.3 independently; not a full factorial design. Validation seeds are fresh.

| Variant | Development W–L | Independent W–L | 95% interval (validation) |
|---|---:|---:|---:|
| Exact forced-opponent planning | 38–32 | — | — |
| Contested endgame CFR | 35–35 | — | — |
| Hybrid MCTS without exact solver | 39–31 | — | — |
| Learned terminal continuation | 41–29 | 95–105 | 41.5–53.5% |
| Learned continuation and root prior | 40–30 | — | — |
| Double sampled worlds | 40–30 | 104–96 | 45.5–58.5% |

Learned validation seed 2731896143; sample2 seed 4189325167; 100 pairs each. Neither meets gate. Total 420 development games, 400 validation games, 4,000 training games. No round-cap draws. Paired-bootstrap intervals resample deal pairs. Two-sided paired sign-test p-values 0.5114 and 0.6440.

## Reproduce
Copy engine.js, bot-v0.1.js, bot-v0.2.js, bot-v0.3.js, bot.js (the pinned release's filename for today's `bot-v0.4.js`) and benchmark.cjs from the pinned release into a scratch directory with these research scripts. Node 22; Python with NumPy and scikit-learn (1.8.0 used). Create logs/. Run `node train.cjs 0 2 4000 > logs/train0.jsonl` and `node train.cjs 1 2 4000 > logs/train1.jsonl`, then `python fit.py`. Precomputed model is retained. Each development variant (`forced`, `cfr`, `mcts`, `learned`, `learned-full`, `sample2`): `node experiment.cjs VARIANT 0.3 107294327 35 0 1`. Validation: `node experiment.cjs learned 0.3 2731896143 100 0 1` and `node experiment.cjs sample2 0.3 4189325167 100 0 1`. Last arguments divide pair indices across workers. Results are JSON lines.

Next: improve sampling efficiency and train continuation values using stronger or diverse opponents, then use new holdout deals.
