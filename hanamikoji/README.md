# Hanamikoji / 21 Flowers

A standalone, dependency-free browser prototype of the original base game by Kota Nakayama. Open `index.html` or serve the folder with any static HTTP server. No backend, build step, account, or network dependencies required. The local portrait sprite is derived from the supplied reference screenshots.

## Files

- `index.html`, `style.css`, `app.js`: responsive interface and human/bot turn orchestration.
- `engine.js`: rules, legal move generation, scoring, round transitions, and player-specific observations. Cards are unique integer IDs mapped to seven suits. Player 0 is the human; player 1 is the bot. Engine methods mutate the current round; `nextRound` returns a fresh state.
- `bot-v0.1.js`: original baseline policy (behavior unchanged).
- `bot-v0.2.js`: action-aware v0.2 (behavior unchanged; evaluator exported for search). Enumerates legal moves; computes per-suit majority probabilities using remaining keep/give/discard slots and finite-population sampling. Estimates game outcome under the actual victory rules; once its own remaining slots are exhausted, integrates jointly over unknown opponent allocations. Only receives `engine.view(state, player)`.
- `bot.js`: Search v0.3, adaptive determinization with sampled rollouts and late-round minimax.
- `bot-worker.js`: runs v0.3 on a browser worker when supported, passing only player observations.
- `benchmark.cjs`: reproducible paired head-to-head games, with both policies playing each seat on identical seeded deals. Run `node benchmark.cjs 200 20261214 0.2 0.3`. Separate shuffle and policy RNGs; action frequencies and wins by starting role are reported.
- `test.cjs`: deterministic rules and self-play smoke test; run `node test.cjs` in this folder.

## Future AI work

The v0.2 heuristic assumes uniform assignment of unseen cards and uniform future placements subject to remaining action capacities. Early joint favor probabilities still approximate independence across suits. It does not yet simulate deliberate future actions or infer hidden-card preferences from observed play. v0.3 now samples possible hidden states and uses rollouts and bounded perfect-information minimax. Next steps: opponent-conditioned hidden-state inference, information-set search, calibration of continuation values, and evaluation against multiple policies. Completed-round history exports now record both original six-card hands, the four draws per player in chronological order, and the unused card, enabling suit-level replay. These deal records are not revealed during play.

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

## Search v0.3 (app v1.0.3)

New game opens an opponent picker (Classic v0.1, Action-aware v0.2, Search v0.3). The chosen opponent is held fixed throughout the game, shown in the opponent row and exported history, and remembered locally. Search is the default.

Early decisions rank legal moves using v0.2, shortlist up to seven moves (all options for a choice), sample six uniformly shuffled hidden assignments, and roll out each using an inexpensive action-aware policy within the hypothetical full-information deal. Offers consider the worst immediate opponent response. The rollouts are blended with the original evaluator (32% search with at least seven actions left, 50% otherwise). With four or fewer unplayed actions across both players, v0.3 considers all legal root candidates and uses alpha-beta minimax to the end of the round, either enumerating up to 48 distinct suit-level hidden assignments (weighted for unordered groups) or sampling twelve. A 180,000-node cap triggers a bounded rollout fallback. Forced moves are played immediately. Search evaluates only observations; the actual hidden state is not used. Perfect-information determinizations permit future decisions to depend on the assumed hidden deal, so their results are not information-set guarantees; the model also does not infer how past moves affect the posterior. Continuation value is an approximation, as in v0.2.

Run `node search-test.cjs` to reproduce the user's 20-world example: v0.2's chosen Competition loses in 13/20 perfect-information worlds; v0.3 selects Gift [2C]/[3B]/[2B], with no losses in the twenty worlds under perfect-information optimal continuation. The test also checks that two distinct actual hidden deals with the same player observation lead to the same search result with the same random seed.

Run `node replay-test.cjs` to verify both supplied v0.2 match histories (four rounds) and use their suit-equivalent decisions as development fixtures.

### Initial v0.3 benchmark results

All runs used the same final search policy; each deal was played twice with seats exchanged.

| Opponent | Seed | Pairs | Games | v0.3 wins | Losses | Win rate |
|---|---:|---:|---:|---:|---:|---:|
| v0.2 | 20261214 | 4 | 8 | 5 | 3 | 62.5% |
| v0.2 | 278391 | 12 | 24 | 18 | 6 | 75.0% |
| v0.2 | 976512 | 12 | 24 | 16 | 8 | 66.7% |
| v0.2 total | | 28 | 56 | 39 | 17 | 69.6% |
| v0.1 | 829103 | 12 | 24 | 16 | 8 | 66.7% |

No game reached the round cap. These are initial limited-sample comparisons, not ratings or guarantees of human playing strength. The 20-world regression took about 214 ms and 32,882 search nodes in the development runtime; browser/device timings differ. The UI uses a worker when supported, with a synchronous fallback. The old policies retain their decision functions unchanged.

## Match replay (app v1.0.4)

History now opens a read-only graphical replay from a round's Start link, any event, or the Replay button. Previous / Next (and left / right arrow keys) traverse the original positions across rounds, including pending offers and separate final reveal frames. The replay records both player observations at each real transition, but exposes the opponent hand and hidden cards only via an optional checkbox after that round has completed. It never changes a live game, its random decisions, or the copied history; a pending opponent turn may finish in the background. Replay snapshots are in memory and cleared with a new game, just like match history. No bot algorithm or rules changes in v1.0.4.

## Split-pane history (app v1.0.5)

History opens as a taller move list; selecting a move expands it to the right on screens at least 760px wide, or switches to the replay on narrower screens. Hover/focus arrows and a persistent selection mark indicate which position is being reviewed. Both panes scroll independently; the selected move stays visible during navigation. The board and its surrounding hand/action rows have fixed vertical geometry at a given viewport size, with the variable-length event description and offer below the board. Hide replay returns to the move list. The keyboard shortcuts, full history copy and completed-round-only reveal remain unchanged. The bot is unchanged. The additional v0.3 game has been added to the match replay fixtures.

## Automatic match save (app v1.0.6)

The current match is saved synchronously in localStorage after each render/committed move, including the selected opponent, pending offer, dealt cards, exact draw order, all completed rounds, and any selected cards. Reloading reconstructs the engine state and every History/Replay position from a compact, versioned deal-and-event log. The save is validated through legal engine transitions and card conservation. Opponent hand/secret reveal remains restricted to completed rounds. An independent per-position decision seed is saved, so restarting a pending search uses the same observation and random stream; worker and synchronous fallback use the same seed. No actual deck or hidden human cards are passed to the bot. The selected bot's strategy is unchanged. Starting a new game replaces the save. Browser storage must be available; a status warning appears if writing fails. Saves are local to the browser/site, not synchronized across devices; games played before v1.0.6 cannot be recovered from a reload. Run `node save-test.cjs` to test serialization, exact replay restoration, malformed saves and reproducible pending bot decisions.
