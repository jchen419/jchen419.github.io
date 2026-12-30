# Hearts 0.5.2 — two neural bot versions

Four-player Hearts with human play, spectator mode, random and heuristic controllers, a native C++17 engine, regression tests, and seat-rotated benchmarks. Native neural self-play and optional heuristic-guided training are available, and the browser can use a compatible exported neural model. Neural v0.1 retains the trained 2.25M model; the new neural v0.2 controller has a separate weight file and is ready for training.

## Play

Open `index.html` directly in a browser, or serve the directory with `python3 -m http.server 8000` and open `http://localhost:8000/`. No server-side game logic, WASM, or browser build step is needed. Neural play needs compatible exported weights for the selected version. The browser engine is a JavaScript mirror of the native engine.

- Open **Players & seed** to choose one human seat (South by default), or set all seats to bots for spectator mode. Changing controller selectors takes effect on **New match**. Spectators see all four hands; a human sees only their own hand and public play.
- The browser seed determines the initial shuffled deck for every round, independently of the controllers or plays (the deal RNG is separate from the random-bot RNGs). The same seed yields identical pre-pass deals in corresponding rounds, although passing, moves and the number of rounds can differ. Repeat the seed, model weights, controllers and moves to reproduce a match. New match generates a fresh random seed by default. Editing the seed or clicking its reroll icon sets a one-match override, including when you explicitly reenter the current seed. Rerolling does not affect the current match. Reload restores the active seed and discards unstarted settings changes. Browser and native random generators differ; parity tests use identical explicit decks and moves, rather than assuming the same seed generates the same decks.
- Select/deselect three cards and confirm to pass. A large block arrow above the pass text points at the recipient from the center of the board (the human's recipient, or the acting player's recipient in spectator mode). Selected pass cards lift toward the board center; received cards have a subtle cream tint, not a selection outline, until your first play. Every hand is a single overlapping row oriented toward the center (the side hands are rotated). Card faces have a 5:7 width-to-height ratio, exposed rank and enlarged suit indices, and individually clickable strips. Hand areas retain their positions as cards are played, and remaining cards close up without gaps. Click a legal card to play; when only one card is legal on a human turn, it plays automatically at the selected speed. While waiting for another player or a completed-trick animation, click a card to queue it (blue highlight). Click again to cancel or select another card to replace it; the queued card plays automatically when legal on your turn, otherwise the queue is cleared. A completed trick remains visible briefly before play continues. After the final trick, each seat displays the penalty cards it captured (all hearts and Q♠), even after reloading a saved round. The human's card buttons remain mounted while their hand is unchanged so fast bot updates cannot interrupt a pending click. Bots select pass cards without the normal play delay. Once all 26 penalty points have been awarded, the browser completes the score-neutral tail using legal engine moves without further animation or policy calls; round scoring is unchanged. The native engine and trainer still play all thirteen tricks. This may change subsequent random-bot RNG sequences compared with earlier browser versions.
- Pause (P) toggles automatic bot and forced human actions and trick clearing; N advances to the next round when ready, or starts a new match only after the terminal trick animation clears. Shortcuts are ignored inside settings, dialogs and editable controls. Step advances one bot card, one forced human card, or clears the completed trick. Human actions remain available when paused. Next round is manual, including spectator games. The toolbar and board fit the viewport on typical desktop and mobile sizes. The history selector switches between round history (points awarded in each round, including positive or negative moon adjustments, with a cumulative Total footer) and match history (final scores and win counts for completed matches with the same controller types in the same seats). Tied winners each earn a full win. The Total and Wins footers cover the entire current match or completed-match record respectively, not just the visible page. The history uses larger score text, with smaller headings on narrow panels. Earlier/later arrows page through the selected history without scrolling; the panel appears on the right on wider screens and below on narrow portrait screens. Match records survive new matches and reloads; abandoned matches are not counted. Different neural checkpoints of the same model version using the same controller lineup are grouped together. A moon icon marks a successful moon. The human seat is labeled You; player labels show the name and current-round captured penalty points when nonzero (before any moon-scoring adjustment). **How to play** opens a modal rules dialog and suspends automatic play until it is closed. Clicking outside the help dialog or settings popup closes it.
- The app is intentionally a single local match: no online multiplayer or undo yet. The current match is autosaved in localStorage and resumed on reload in the same browser and storage origin. The save contains the initial seed, recorded card actions, random-bot state, controllers, speed, pause state, pass selections and queued card; the game is reconstructed by legal replay. New match replaces the active match while preserving completed-match records. Older saves remain compatible; previous matches not retained in storage cannot be recovered. If storage is unavailable (including some local-file browser configurations), the status bar warns that autosave is unavailable. Invalid saves start a fresh match. Reloading with updated compatible neural weights uses the new model for future actions; a saved neural match is paused if the weights are missing.

## Native build and tests

```sh
cd hearts
g++ -std=c++17 -O3 -Wall -Wextra -Wpedantic main.cpp -o hearts
./hearts selftest
./hearts arena 250 20261229 hr
./hearts arena 250 20261229 rr
./hearts arena 250 20261229 hh
```

`arena BLOCKS SEED MODE` runs four matches per deal-seed block, moving the evaluated policy through all seats while reusing the deal stream and independent per-seat policy RNGs. `hr` = one heuristic vs three random; `rr` = all random; `hh` = all heuristic. Equal-policy modes repeat the same match for each evaluated seat, so the number of independent seed blocks is not the number of rows. Wins include ties in full; sole/shared wins are reported separately. Rank is 1 plus the number of strictly better scores. A 1000-round safety limit raises an error rather than silently assigning a result.

## Native/browser parity and interface tests

```sh
g++ -std=c++17 -O3 -Wall -Wextra -Wpedantic parity.cpp -o parity-reference
node test.cjs
# Optional UI smoke test (Python Playwright and Chromium required):
python -m pip install playwright
python -m playwright install chromium
python browser-test.py
python session-test.py
# To check real loading, optionally serve the directory and run:
HEARTS_URL=http://localhost:8000/ python browser-test.py
HEARTS_URL=http://localhost:8000/ python session-test.py
```

`test.cjs` replays 24 complete native matches in JavaScript and compares every seat's observation, active seat, legal cards, heuristic recommendation, round points, scores, and winner mask. It also checks moon scoring, hidden-deal invariance, observation isolation, and rejection of illegal actions. `browser-test.py` loads the actual HTML/CSS/JS in headless Chromium (inline by default; set `HEARTS_URL` for real navigation or a file URL, and `CHROMIUM` to use a system Chromium executable). It exercises full human rounds from all four desktop seat orientations and two mobile seats, click targets of every overlapping card, fixed hand geometry and single-row alignment, spectator play, pause/step, reset, settings, the help dialog, paginated history, viewport fit, immediate bot passing and early scoring completion. The development sandbox blocked file and localhost navigation, so the release smoke test used inline loading; direct URL loading should be checked separately. `session-test.py` checks exact state recovery across passing, play, a completed round and the next deal, queued-card replacement/cancellation and legality at execution. Without HEARTS_URL it transfers the saved storage value to a fresh Chromium document; with HEARTS_URL it tests actual reloads.

## Install or update neural controllers

From `hearts/`, run `python3 neural/export-weights.py CHECKPOINT.bin`. The exporter detects the model architecture and writes `neural/weights.js` (v0.1) or `neural/weights-v2.js` (v0.2). The preserved v0.1 weights are already installed; the v0.2 file is a placeholder until trained weights are exported. Refresh the page, open **Players & seed**, select **Neural v0.1** or **Neural v0.2** per seat, and start a match. Missing/incompatible weights prevent selecting that model for a new match; no fallback is silently substituted. Keep original training checkpoints local.

## Neural training (native)

See [neural/README.md](neural/README.md) for the new shared-action model, training commands, cross-version arenas, checkpoint formats, validation and benchmarks. Build `neural/train.cpp` for v0.1 and `neural/train-v2.cpp` for v0.2. Both support cross-version arena and frozen opponents. Existing v0.1 saves, training checkpoints and exported weights remain compatible.

## Rules

- Four players, 52 cards, ace high; card IDs 0–51 in clubs, diamonds, spades, hearts order (2 through ace). Clockwise seat order; passing left (+1), right (+3), across (+2), hold (0).
- Pick three cards privately; exchange simultaneously. The holder of 2C starts. Follow suit if possible. On trick one, a void player cannot discard points unless every remaining card is a point card.
- Highest card of led suit wins; that player leads next. Hearts cannot be led until a heart has been played, except when holding only hearts. QS does not break hearts, and must be led if it is the only non-heart in an unbroken-heart hand.
- Hearts cost 1 each, QS costs 13; no other penalties. Capturing all 26 adds 26 to all opponents, unless that would immediately end the match without the shooter among the winners, in which case subtract 26 from the shooter instead. Scores cannot become negative under this rule.
- A match ends after a round when any score reaches 100 or more. Every player tied for the lowest score receives full victory credit (1); all others receive 0.

## Architecture and roadmap

`hearts.hpp` owns the native rules, state and policies; `main.cpp` provides the CLI and tests. `engine.js` mirrors the engine and policies for browser play; `app.js` handles rendering and controller scheduling. `Game::observe(seat)` and `Game.observe(seat)` return detached, seat-relative observations: own hand and passes; public card history, tricks, points, hand sizes and void suits. Neither exposes opponents' private hands, private passes, future deals, or controller identities. Legal action generation and policies operate only on observations. Spectator rendering is separate from bot decision inputs. Passing choices are serialized for convenience but hands are unchanged until all selections are made. Deals and controller randomness have independent streams. The simple heuristic prioritizes safe discards, losing tricks and avoiding point cards; it is not a strong human-level bot and does not yet explicitly reason about moon attempts or match standings.

The two compact action-value networks, observation encoders, parallel temporal-difference self-play (including an optional frozen historical-opponent pool), and native seeded arena are implemented in `neural/`. The JavaScript inference modules mirror both C++ models and are covered by native/JavaScript float32 parity tests. Next: train and evaluate v0.2, retain v0.1 as a frozen baseline, and independently validate deployment candidates. Use `hanamikoji/neural/hana3.cpp` and its README for proven C++ neural, checkpoint, training and WASM infrastructure. Keep training checkpoints out of the static app; evaluate candidate models against frozen and mixed opponents with independent seed blocks. All policies must remain seat-independent and observation-only. Every app change bumps VERSION and the visible version; commits default to `[skip pages]`.
