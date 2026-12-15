# LLM-authored allocation planner vs Adaptive search v0.5

Experiment on 2026-12-15. A fixed, LLM-written strategy (not an interactive LLM reasoning anew at each move, and not a proposed replacement bot) played the actual unchanged v0.5 from commit `8b86819072ae908ed352b820611c1ae0b335a626`. Both received only their own `E.view(state, player)`. No true opposing hand, future draw order or hidden discards supplied to either decision function.

## Protocol

50 independently seeded deals, with the same shuffle/starter and the two policies' seats swapped, for 100 matches; root seed 1862026459, 30-round cutoff (never reached). Each player had a separate deterministic RNG. The planner uses the v0.2 evaluator as a conservative probability prior, then evaluates possible allocations of known cards among remaining keep/give/discard capacities by dynamic programming. Unknown cards are integrated over remaining slots, the utility respects the actual victory conditions, and offer evaluation is 85% worst case plus 15% mean. Early planning blend 45%, later 35%; shortlist 12 leading prior candidates plus the best of each action. The parameters were fixed before the first game and not tuned against any of the 100 results. This relaxation can be optimistic about future offers and uses independent suit marginals rather than a joint posterior; it does not do the opponent's sampled tactical search.

## Results

- Planner 38–62, 38% win rate; paired-bootstrap 95% interval 29–47% (20,000 resamples, seed 21206); paired sign-test two-sided p=0.02896.
- Matched pairs with zero, one, two planner wins: 19, 24, 7.
- Starting first: 18/50; starting second: 20/50.
- 184 rounds, 1.84 average; wins 2.11 rounds, losses 1.68.
- Mean final points 9.55–10.48, favors 3.18–3.39.
- Round counts: 1 round(s): 8–25; 2 round(s): 20–32; 3 round(s): 9–5; 5 round(s): 1–0.
- Planner victories by points 36, by favors alone 2; v0.5 victories by points 60, by favors alone 2.
- First action each round: Secret 104–87, Discard 30–40, Gift 28–45, Competition 22–12 (planner–v0.5).

The result is evidence that v0.5 is stronger than this particular fixed allocation planner, not an estimate of GPT's ability when choosing each move directly.

## Reproduce and replay

Run `node run.cjs 0 50` from this folder (or split pair-index ranges and combine the arrays). `results.json` contains all 100 matches with outcome, per-round scores/favors, seat, opener counts, decisions and importable game code from the planner perspective. Each code was restored and checked at generation. `summary.json` contains aggregates and example matches. Paste any code into Import in the app; the opponent version is 0.5. No game mechanics or released bots were changed.
