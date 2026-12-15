# Hanamikoji / 21 Flowers

A standalone, dependency-free browser prototype of the original base game by Kota Nakayama. Open `index.html` or serve the folder with any static HTTP server. No backend, build step, account, or network dependencies required. The local portrait sprite is derived from the supplied reference screenshots.

## Files

- `index.html`, `style.css`, `app.js`: responsive interface and human/bot turn orchestration.
- `engine.js`: rules, legal move generation, scoring, round transitions, and player-specific observations. Cards are unique integer IDs mapped to seven suits. Player 0 is the human; player 1 is the bot. Engine methods mutate the current round; `nextRound` returns a fresh state.
- `bot-v0.1.js`: unchanged baseline heuristic.
- `bot.js`: action-aware v0.2. Enumerates legal moves; computes per-suit majority probabilities using remaining keep/give/discard slots and finite-population sampling. Estimates game outcome under the actual victory rules; once its own remaining slots are exhausted, integrates jointly over unknown opponent allocations. Only receives `engine.view(state, player)`.
- `benchmark.cjs`: reproducible paired head-to-head games, with both policies playing each seat on identical seeded deals. Run `node benchmark.cjs 200 20261214`. Separate shuffle and policy RNGs; action frequencies and wins by starting role are reported.
- `test.cjs`: deterministic rules and self-play smoke test; run `node test.cjs` in this folder.

## Future AI work

The v0.2 heuristic assumes uniform assignment of unseen cards and uniform future placements subject to remaining action capacities. Early joint favor probabilities still approximate independence across suits. It does not yet simulate deliberate future actions or infer hidden-card preferences from observed play. Next steps: hidden-state sampling, rollouts, information-set search, and evaluation against multiple policies. Completed-round history exports now record both original six-card hands, the four draws per player in chronological order, and the unused card, enabling suit-level replay. These deal records are not revealed during play.

The seven portraits in `portraits.webp` are 216 × 308 pixels per card. The clearer character biography illustrations are registered to the corresponding full cards using feature-based affine alignment, and blended into the existing card artwork while preserving the original outer areas and value badges. Areas absent from the clearer source retain the prior screenshot detail. `items.webp` contains the seven distinct gift cards (scroll, flute, fan, shamisen, umbrella, tea set, flowers), and `actions.webp` contains the four illustrated action tiles. All sprites are ordered to match the engine and derived from the supplied screenshots. No artificial labels are overlaid on the artwork. Action icons retain accessible names and hover descriptions; spent actions are desaturated. The original white favor token (`favor.webp`) sits at the top, center, or bottom of each portrait. Each visible gift is represented by a matching colored number disc from `counters.svg`, also used in the chronological history. The seven original brush-style numeral silhouettes are traced as smooth cubic Bézier paths with solid fills, and the dark discs are vector circles. The three 2 glyphs have connected strokes. The same vector glyphs replace the raster numbers on both portrait corner badges via the transparent `portrait-values.svg` overlay. History tokens are 22 CSS pixels wide. `back.webp` is the miniature card back for opponent secrets and discards; secrets, discards, and the unused card are revealed at scoring and logged in history; neither discards nor the unused card count toward scoring. Opponent secrets and discards and the unused card remain hidden from a player's observation until the round ends. The five reveal groups are symmetric around the unused card (secret, discards, unused, discards, secret) and enlarge at scoring. The native dark theme uses a deep blue palette and a static, dense snow pattern (`snow.svg`) inspired by the supplied cover. The responsive layout fits within the viewport, with a two-column layout in short landscape windows and an internal scroll fallback for exceptionally short screens. Rules and match history open in dialogs; history opens at the newest entry and completed round observations remain in memory until a new game is started or the page is refreshed.

## Background music (v1.0)

The supplied `Shakuhachi_in_the_Moonlight.ogg` loops through a single audio element. The music note / pause button remembers the playback preference in local storage. When autoplay is blocked, playback is retried on the next user interaction. `music.js` caches the complete versioned track in Cache Storage and creates one object URL per page; subsequent loops and games reuse it. If Cache Storage is unavailable, normal browser HTTP caching is used instead.

## v0.2 benchmark results

Each seed generates paired deals with the two policies swapping seats, retaining the same shuffled deck and starting seat for each pair. The three runs below use the same unmodified candidate and baseline.

| Seed | Paired deals | Games | v0.2 wins | v0.1 wins | v0.2 win rate |
|---|---:|---:|---:|---:|---:|
| 20261214 | 20 | 40 | 20 | 20 | 50.00% |
| 278391 | 80 | 160 | 102 | 58 | 63.75% |
| 976512 | 80 | 160 | 95 | 65 | 59.38% |
| Total | 180 | 360 | 217 | 143 | 60.28% |

No games reached the 30-round cap. The first action used by each player in each round (not necessarily the opening move of the round) was Secret / Discard / Gift / Competition: v0.1 = 680 / 1 / 36 / 0, v0.2 = 69 / 164 / 140 / 344. These are results against the baseline, not a claim of optimal play or robustness against humans.

Run `node bot-test.cjs` for a legal endgame regression in which the old bot takes a pair of 3As to make a 3–0 majority and loses 9–12; v0.2 instead takes 5 and 2A, winning 11–10 despite the opponent's four favors. The test also checks that recording the deal does not expose it before scoring and that paired self-play gives an exactly balanced result. Run `node test.cjs` for engine invariants and mixed random/self-play games.
