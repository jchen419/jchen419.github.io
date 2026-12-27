# Compact adaptive search research — v06

Frozen candidate: race24, published as Adaptive search v0.5. Baseline source: 574f251888f2f4539dbd28e33cbbea43f5b69467. The browser wrapper only changes export and display name. The primary release gate is a paired-bootstrap 95% lower confidence limit above 50% versus established benchmark v0.3; check other prior bots before release. The new bot passes the primary gate but is not established as superior to v0.4.

## Search design

Use packed 3-bit suit counts, cached legal suit multisets, precomputed marginal majority-change distributions, and per-world alpha-beta transposition tables. Exact tactical worlds pool opponent discards with the unused card using correct multiplicity weights. Preserve the v0.2 root evaluator and v0.3-style deterministic-world rollout, terminal utility and tactical minimax. Early shortlist of eight leading moves plus competitive action types; 24 sampled worlds early, 40 late, enumeration up to 240 pooled worlds with at most four unplayed actions, 180,000-node minimax cap. Root candidates share sampled deals. Paired racing removes weak candidates at 8/16/24/32 sample checkpoints, always retaining at least two. No candidate pruning by sampling when enumerating exactly. The v0.3 prior/rollout weights (.32 early, .50 middle) and win/loss/continuation utility remain unchanged.

This is a determinization search, not an information-set solver. It has the strategy-fusion limitation of v0.3, while v0.4 retains its separate information-set approach. The learned continuation model from research/v05 is not used.

## Results

Four development configurations each played 30 paired deals (seed 2903817601) against v0.3; race24 selected and frozen. Validation 100 fresh pairs seed 3958170277. Cross-checks 50 pairs each seed 2984751049. All 740 games finished with no round-cap draws.

| Candidate | Opponent | Stage | W–L | 95% paired-bootstrap interval |
|---|---|---|---:|---:|
| compact | 0.3 | development | 34–26 | 43.3–70.0% |
| race24 | 0.3 | development | 38–22 | 53.3–73.3% |
| race48 | 0.3 | development | 29–31 | 36.7–60.0% |
| race24deep | 0.3 | development | 34–26 | 43.3–70.0% |
| race24 | 0.3 | independent validation | 118–82 | 53.5–64.5% |
| race24 | 0.1 | cross-check | 77–23 | 69–84% |
| race24 | 0.2 | cross-check | 71–29 | 61–80% |
| race24 | 0.4 | cross-check | 50–50 | 41–59% |

The 59% result against v0.3 passes the gate; paired sign-test p=0.00393. The tied v0.4 comparison is inconclusive, not evidence of equal strength. Both remain selectable. No tuning used validation results.

## Verification and reproduction

The compact simulator passed 1,200 sampled positions, 67,475 legal-move/heuristic evaluations, 240 exact minimax comparisons, and 80 pooled vs unpooled weighted minimax comparisons. Ties can cause different rollout paths. A 414-position endgame corpus reduced tactical worlds from 24,465 to 20,933 (14.4%). On 51 fixed positions the candidate used 2,512.5 ms total CPU vs 3,888.3 ms for v0.3; median was 17.8 vs 13.9 ms, p95 219.6 vs 182.5 ms, maximum 305.1 vs 1,191.8 ms. Timings are not browser latency guarantees. Regression tests cover the earlier 20-world Gift, defensive Secret/risky discard, and hidden-state isolation.

Copy the six baseline release files engine.js, bot-v0.1.js, bot-v0.2.js, bot-v0.3.js, bot.js (the pinned release's filename for today's `bot-v0.4.js`) and benchmark.cjs into a scratch directory with fast-search.cjs and run06.cjs. Also copy research/v05/continuation-model.cjs into that directory for the optional unused learned config. Node 22.16.0 used. Development: node run06.cjs VARIANT 0.3 2903817601 30, with VARIANT compact, race24, race48, race24deep. Validation: node run06.cjs race24 0.3 3958170277 100. Cross-check: node run06.cjs race24 VERSION 2984751049 50. Optional final two arguments split pair indices among workers. Results are JSON lines. The pre-validation SHA256 for fast-search.cjs is 1756d93dbc511010d9befd4b1c9a953ad697be04bdf89c9a7b7afff6cf821a3f; run06.cjs is 6e6c084398610c683ddc201de5bd613021c4caf7377851db56d17f72c110447a.
