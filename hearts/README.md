# Hearts 0.1.0 — native foundation

First milestone: a deterministic four-player C++17 engine, observation-only random and heuristic controllers, regression tests, and seat-rotated benchmarks. No browser UI or neural training yet.

## Build and run

```sh
cd hearts
g++ -std=c++17 -O3 -Wall -Wextra -Wpedantic main.cpp -o hearts
./hearts selftest
./hearts arena 250 20261229 hr
./hearts arena 250 20261229 rr
./hearts arena 250 20261229 hh
```

`arena BLOCKS SEED MODE` runs four matches per deal-seed block, moving the evaluated policy through all seats while reusing the deal stream and independent per-seat policy RNGs. `hr` = one heuristic vs three random; `rr` = all random; `hh` = all heuristic. Equal-policy modes repeat the same match for each evaluated seat, so the number of independent seed blocks is not the number of rows. Reported wins include ties in full; sole/shared wins are reported separately. Rank is 1 plus the number of strictly better scores. The 1000-round safety limit raises an error rather than silently assigning a result.

## Rules

- Four players, 52 cards, ace high; card IDs 0–51 in clubs, diamonds, spades, hearts order (2 through ace). Clockwise seat order; passing left (+1), right (+3), across (+2), hold (0).
- Pick three cards privately; exchange simultaneously. The holder of 2C starts. Follow suit if possible. On trick one, a void player cannot discard points unless every remaining card is a point card.
- Highest card of led suit wins; that player leads next. Hearts cannot be led until a heart has been played, except when holding only hearts. QS does not break hearts, and must be led if it is the only non-heart in an unbroken-heart hand.
- Hearts cost 1 each, QS costs 13; no other penalties. Capturing all 26 adds 26 to all opponents, unless that would immediately end the match without the shooter among the winners, in which case subtract 26 from the shooter instead. Scores cannot become negative under this rule.
- A match ends after a round when any score reaches 100 or more. Every player tied for the lowest score receives full victory credit (1); all others receive 0.

## Architecture and next step

`hearts.hpp` owns rules, state and policies; `main.cpp` provides the native CLI and tests. `Game::observe(seat)` returns a copy of a seat-relative observation: own hand and passes; public card history, tricks, points, hand sizes and void suits. It excludes opponent hands, private passes and controller identities. `legal` and policies operate only on this type. During passing, choices are serialized for implementation convenience, but hands are unchanged until every seat has selected three cards. Deals and controller randomness have independent streams in the arena. The simple heuristic prioritizes safe discards, losing tricks and avoiding point cards; it is not a strong human-level bot and does not yet reason explicitly about moon attempts or match standings.

Next: a playable browser interface with selectable human/random/heuristic controllers and spectator mode, using the same native rules via WASM or a separately parity-tested adapter. Then build the small action-value network and self-play trainer using the Hanamikoji native neural infrastructure as a reference. Keep training checkpoints out of the static app, and use independent seed blocks for model comparisons.
