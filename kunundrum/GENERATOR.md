# Kunundrum random generator — tuned construction (4.22.0)

## Production configuration

The generator uses the original 4.17.6 forward-walk/goal-selection algorithm (experiment B), with the 4.21.0 decision-based selection loop and the validated tuned70 construction mixture. See `generator.js` for the implementation. Neither the codec nor solver changed. The tracked WASM bundle is v0.30.

- Draw wall family **once per generation request**: rooms 70%, clumps 30%. Four distinct colors, catalog size distribution and nominal mechanic rates (arrows 30%, teleports 40%, tunnels 15%, gates 30%) remain unchanged. Gate cap remains five.
- Draw one quota range per request; draw a uniform integer within it for each construction walk, not a target optimum. Actual witness length can exceed the quota (cap 70).
- On rooms, draw partition count, second-opening probability and gate strategy once per request. A mechanic profile is drawn per candidate, with a retry after 120 wall attempts; up to 12 walks per layout. Explicit small/flat boards use the original clumps and four-draw quota for feasibility.
- The walk weights stoppers and unused elements as in B, prohibits repeated stops including switches, and uses the latest viable goal snapshot after the shared quota is reached. No distance-gain weighting or distance/stopper snapshot score. Atomic teleport families, per-gate counterfactual usage and deadlines are retained.
- Accept the first qualifying board **after** the usual unused-element pruning/re-solve comparison. Aim for OPT ≥12, decision density ≥2.0 and minimum groups. The 4.5 s total and 1 s per-candidate budgets, final group/graph retry, conservative density-estimate compatibility and best-certified fallback are unchanged. A budget fallback can be short; these thresholds are targets, not an unconditional guarantee. No upper bound/length band, heuristic prefilter or unused-floor penalty.

| Quota | Distribution | Mean | Clumps weight | Rooms weight |
|---|---|---:|---:|---:|
| Q1 | Sum of four independent uniform 4–7 draws | 22 | small-board fallback only | — |
| Q2 | Uniform 16–28 | 22 | 0% | 15% |
| Q3 | Uniform 12–32 | 22 | 0% | 0% |
| Q4 | Uniform 20–32 | 26 | 20% | 45% |
| Q5 | Uniform 24–40 | 32 | 55% | 0% |
| Q6 | Uniform 32–48 | 40 | 25% | 40% |

Room geometry: choose 1/2/3 attempted partitions with probabilities 30/45/25%; split at random eligible positions. Choose the probability of requesting a second opening as 0.30 (30% of requests) or 0.60 (70%). An additional draw can coincide with the first opening, and small regions may not admit another split. Protect openings and adjacent cells, add local wall bars toward 24–43% wall density, reject disconnected ordinary floor. Clumps retain the original 18–40% density target.

Gate strategies on rooms: G1 60%, G3 15%, G5 25%. G1 gives ordinary doorways a 70% placement preference. G3/G5 select from eligible recorded partition openings with 85% probability if available, otherwise use G1. In G5, a multi-gate group initially all in the same phase has a 50% chance to flip the last gate to the opposite phase (naturally mixed groups unchanged). These are preferences, not structural guarantees. Clumps use G1. No extra gate-containing profile requirement.

## Research method (December 10, 2026)

Previous A–D tests (48 full requests each) compared original construction and selection (A), original construction/new selection (B), 4.21.0 construction/clumps (C), and 4.21.0 construction/mixed walls (D). B achieved 48/48 joint targets, mean OPT 14.54, D 2.210, mobile-stopper density 20.0%, 6.48 candidates and 0.795 s; C/D reached 47/48, and A only 16/48 joint targets. All 16 qualifying A puzzles were retained unchanged by B. A subsequent 100-request-per-family B comparison found clumps OPT 13.95/D 2.227/0.581 s and rooms OPT 15.22/D 2.171/0.839 s, with 0% versus 11% OPT≥20. Targeting length bands added rejections, especially for 20–24; the tuned approach instead changes construction without additional acceptance criteria.

Parameter screening used 100 individual candidate-generation requests for each of 28 configurations (1,200 quota, 1,000 geometry, 600 gate; 2,800 total), all with the original B walk plus two correctness fixes and bounded construction. The screen used a 650 ms construction budget and 1 s per solve; a candidate counted as qualifying only when replay-verified OPT≥12, exact D≥2.0 and minimum groups certified, after usual mechanic-usage checks and pruning comparison. Counts include construction failures (four total) and solver/graph failures. Throughput includes construction, solving and pruning under concurrent workers, and is not browser latency. Geometry and gate screens used Q4; gate screen requested gates on every profile, not ordinary production frequencies.

The experimental reference source hashes were 0197960e577713522d73640dc4fb3e1a364dad28 (4.17.6), 491219931f6791277b5a561fa69968aba6770ab8 (4.21.0), 1845e95e9b093fc1f7be70cd27960432854b4729 (native solver v0.30), 2e5474d6cdcedccb851b284d7cc69787bef148fc (engine) and 5b5c65a7bbdff76d953b7642f17ebddc8201b66a (codec).

## Quota screening

All OPT counts and maxima below concern qualifying candidates, not all solved candidates. Each row has 100 requests.

| Family | Quota | Qualifying | OPT≥16 | OPT≥20 | Max OPT | Qualifiers/s |
|---|---|---:|---:|---:|---:|---:|
| Clumps | Q1 | 17 | 3 | 0 | 17 | 0.85 |
| Clumps | Q2 | 17 | 4 | 0 | 16 | 1.18 |
| Clumps | Q3 | 14 | 5 | 0 | 17 | 1.17 |
| Clumps | Q4 | 19 | 5 | 0 | 17 | 1.22 |
| Clumps | Q5 | 27 | 2 | 0 | 18 | 1.60 |
| Clumps | Q6 | 23 | 7 | 1 | 20 | 1.24 |
| Rooms | Q1 | 11 | 1 | 0 | 17 | 1.05 |
| Rooms | Q2 | 11 | 3 | 2 | 23 | 1.01 |
| Rooms | Q3 | 10 | 4 | 2 | 23 | 0.86 |
| Rooms | Q4 | 20 | 4 | 2 | 23 | 1.27 |
| Rooms | Q5 | 21 | 6 | 1 | 23 | 1.13 |
| Rooms | Q6 | 28 | 14 | 3 | 29 | 1.19 |

Widening the quota at fixed mean did not clearly improve overall yield. Longer quotas helped rooms, but Q4→Q6 raised mean witness length from 30.7 to 41.0 and mean qualifying OPT only 14.75→16.25, with walks per candidate rising 3.72→13.47. Keep a mixture, not maximum-length walks.

## Geometry screening

| Room configuration | Qualifying | OPT≥16 | OPT≥20 | Max OPT | Qualifiers/s |
|---|---:|---:|---:|---:|---:|
| Existing (1–3 partitions, 30% second opening, 24–43% density) | 15 | 9 | 2 | 22 | 0.89 |
| 1 partition | 18 | 6 | 1 | 20 | 1.30 |
| 2 partitions | 20 | 9 | 1 | 22 | 1.50 |
| 3 partitions | 14 | 4 | 2 | 28 | 0.88 |
| 0% second opening | 18 | 9 | 1 | 22 | 1.16 |
| 60% second opening | 24 | 15 | 2 | 23 | 1.40 |
| 20–30% density target | 16 | 4 | 0 | 19 | 1.04 |
| 30–40% density target | 11 | 6 | 0 | 19 | 0.87 |
| 40–50% density target | 13 | 4 | 0 | 19 | 1.33 |
| Off-center split preference | 16 | 5 | 0 | 18 | 1.12 |

Favor two partitions and more opportunities for alternate entrances, without changing the density target. Three partitions occasionally yield longer optima, not necessarily better throughput.

## Gate screening

| Gate strategy | Qualifying | OPT≥16 | OPT≥20 | Max OPT | Qualifiers/s |
|---|---:|---:|---:|---:|---:|
| G1 ordinary doorway preference | 20 | 6 | 0 | 19 | 0.75 |
| G2 articulation-point preference | 12 | 5 | 2 | 22 | 0.56 |
| G3 partition-opening preference | 17 | 5 | 1 | 27 | 0.73 |
| G4 G3 with remote switches | 17 | 7 | 0 | 18 | 0.68 |
| G5 G3 with occasional mixed-phase groups | 16 | 8 | 2 | 27 | 0.79 |
| G1 with switch revisits / exact-state cycle checks | 11 | 3 | 1 | 24 | 0.39 |

G2 considers articulation points of the orthogonal floor graph, ignoring special shortcuts. G4 prefers a switch in another leaf region and at least three Manhattan cells away when possible. Neither is adopted; repeat visits were also not productive. G3/G5 have provisional weights because long qualifiers are rare.

## Full-generation validation

Baseline70 uses B, 70/30 rooms/clumps, Q1 throughout, uniform 1–3 partitions, 30% second-opening request and G1. Tuned70 uses the production probabilities above. Main validation used 200 requests per variant with matched sizes and pseudorandom streams (harness only), alternating order and disjoint seeds from screening. Four single-threaded native workers shared a four-CPU quota. An additional 20 fresh matched requests per variant ran serially. Changed parameter draws naturally cause streams to diverge. All 440 returned boards were independently re-solved with a 10-second budget, matched minimum moves/groups, replayed and round-tripped K4; independent verification was excluded from timings.

| Metric (all returned boards) | Baseline70 | Tuned70 |
|---|---:|---:|
| Returned | 200/200 | 200/200 |
| Joint target met | 192/200 | 195/200 |
| Mean OPT | 14.625 | 15.255 |
| SD OPT (population) | 2.564 | 2.746 |
| Max OPT | 27 | 26 |
| Mean D | 2.187436 | 2.187335 |
| Mean D × sqrt(OPT) | 8.337 | 8.505 |
| Interaction ratio | 30.19% | 30.97% |
| Mobile-stopper density | 18.21% | 17.79% |
| Mean wall layouts | 25.47 | 18.81 |
| Mean walks | 22.62 | 31.33 |
| Mean valid candidates | 8.18 | 4.97 |
| Mean solver calls | 9.185 | 5.880 |
| Mean time (s) | 0.999 | 0.876 |
| Median time (s) | 0.686 | 0.576 |
| P90 time (s) | 2.397 | 2.060 |
| Accepted first candidate | 26/200 | 37/200 |

| OPT | Baseline count | Tuned count |
|---:|---:|---:|
| 12 | 48 | 29 |
| 13 | 30 | 34 |
| 14 | 37 | 29 |
| 15 | 23 | 32 |
| 16 | 26 | 20 |
| 17 | 11 | 19 |
| 18 | 11 | 11 |
| 19 | 3 | 13 |
| 20 | 4 | 3 |
| 21 | 4 | 3 |
| 22 | 1 | 2 |
| 23 | 0 | 2 |
| 24 | 0 | 2 |
| 25 | 1 | 0 |
| 26 | 0 | 1 |
| 27 | 1 | 0 |

OPT≥16 increased from 31% to 38%, OPT≥20 from 5.5% to 6.5%; exactly 12 fell from 24% to 14.5%. Of 64 tuned room/Q6 returns, seven reached OPT≥20, mean OPT 15.95 and all met both targets. Mean solver calls fell 36%, while construction walks increased. Paired bootstrap 95% intervals for tuned-minus-baseline differences: mean OPT +0.630 [0.110, 1.145]; candidates −3.210 [−4.330, −2.090]; solver calls −3.305 [−4.480, −2.135]; latency −123 ms [−286, +40]; exact D −0.00010 [−0.03342, +0.03278]. Timing improvement is not conclusive.

| Serial check (20 each) | Baseline | Tuned |
|---|---:|---:|
| Mean time (s) | 0.625 | 0.572 |
| Mean OPT | 14.55 | 15.20 |
| Mean D | 2.220 | 2.211 |
| Joint target | 20/20 | 20/20 |

## Prefilter experiment (not adopted)

Models trained on construction/board features only; split by matched trial index (55/15/30 train/calibration/test). Held-out sample 837, including 149 qualifiers. At a calibration recall target of 98%:

| Model | Skipped | Lost qualifiers | Estimated solver time saved |
|---|---:|---:|---:|
| Simple construction statistics (logistic) | 3.2% | 6 | 2.3% |
| Replay-derived statistics (logistic) | 12.4% | 11 | 7.6% |
| Gradient-boosted model | 6.2% | 2 | 4.1% |

No model provides compelling savings after feature cost and lost qualifiers. Improving the construction yield is preferred over heuristic rejection.

## Implementation verification and reproduction

The production constructor was matched against the archived tuned70 experiment on 100 fresh seeded cases (34 clumps, 66 rooms, all three gate strategies): board-only K4, witness route, witness length and number of wall attempts matched in every case; every witness replayed. Another 24 full native generation requests produced 24 boards, range OPT 12–25, mean OPT 16.833, mean exact D 2.208, 23/24 joint targets (one 18-move board with D=1.990805), mean 3.917 candidates, 4.625 solver calls and 0.819 s. All 24 independently re-solved with a 10-second budget, matched certified group counts and round-tripped K4. Seven seeded construction fixtures in `Solver/tests/generator-construction.js` cover both wall families and multiple quota/gate strategies; production remains unseeded.

Run from the app directory:

```sh
node Solver/tests/generator-construction.js
make -C Solver
node Solver/tests/generator.js 100
```

The project research archive `Kunundrum_parameter_experiments.zip` (not committed) contains the exact reference sources, `bench_parameters.cjs`, `final_configs.json`, `README_parameters.md` reproduction instructions, raw JSONL, summaries, prefilter scripts and playtest codes. The earlier A–D and B-vs-rooms archives are also in the project research files.

Limitations: results are native, not browser timings. Screening parameters were not fully crossed; finalists were chosen exploratorily. Long-puzzle counts are small; the human difficulty metric is a proxy. No claim of a guaranteed length range or of a measured WASM speedup. The tested production parameter probabilities are provisional.
