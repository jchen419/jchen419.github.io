# Hanamikoji / 21 Flowers

A standalone, dependency-free browser prototype of the original base game by Kota Nakayama. Open `index.html` or serve the folder with any static HTTP server. No backend, build step, account, or network dependencies required. The local portrait sprite is derived from the supplied reference screenshots.

## Files

- `index.html`, `style.css`, `app.js`: responsive interface and human/bot turn orchestration.
- `engine.js`: rules, legal move generation, scoring, round transitions, and player-specific observations. Cards are unique integer IDs mapped to seven suits. Player 0 is the human; player 1 is the bot. Engine methods mutate the current round; `nextRound` returns a fresh state.
- `bot-v0.1.js`: original baseline policy (behavior unchanged).
- `bot-v0.2.js`: action-aware v0.2 (behavior unchanged; evaluator exported for search). Enumerates legal moves; computes per-suit majority probabilities using remaining keep/give/discard slots and finite-population sampling. Estimates game outcome under the actual victory rules; once its own remaining slots are exhausted, integrates jointly over unknown opponent allocations. Only receives `engine.view(state, player)`.
- `bot-v0.3.js`: Search v0.3, unchanged adaptive determinization with sampled rollouts and late-round minimax.
- `bot-v0.4.js`: Information-set v0.4, exact observation-consistent endgame planning, bounded regret search, and hybrid information-set MCTS.
- `bot-v0.5.js`: Adaptive search v0.5, compact suit-count tactical simulator and adaptive sampling.
- `bot-worker.js`: runs the selected v0.3–v0.6 on a browser worker when supported, passing only player observations and an independent decision seed.
- `benchmark.cjs`: reproducible paired head-to-head games, with both policies playing each seat on identical seeded deals. Run `node benchmark.cjs 200 20261214 0.3 0.4`. Separate shuffle and policy RNGs; action frequencies and wins by starting role are reported.
- `test.cjs`: deterministic rules and self-play smoke test; run `node test.cjs` in this folder.

## Future AI work

The v0.2 heuristic assumes uniform assignment of unseen cards and uniform future placements subject to remaining action capacities. Early joint favor probabilities still approximate independence across suits. It does not yet simulate deliberate future actions or infer hidden-card preferences from observed play. v0.3 now samples possible hidden states and uses rollouts and bounded perfect-information minimax. Next steps: opponent-conditioned hidden-state inference, information-set search, calibration of continuation values, and evaluation against multiple policies. Completed-round history exports now record both original six-card hands, the four draws per player in chronological order, and the unused card, enabling suit-level replay. These deal records are not revealed during play.

The seven portraits in `portraits.webp` are 216 × 308 pixels per card. The clearer character biography illustrations are registered to the corresponding full cards using feature-based affine alignment, and blended into the existing card artwork while preserving the original outer areas and value badges. Areas absent from the clearer source retain the prior screenshot detail. `items.webp` contains the seven distinct gift cards (scroll, flute, fan, shamisen, umbrella, tea set, flowers), and `actions.webp` contains the four illustrated action tiles. All sprites are ordered to match the engine and derived from the supplied screenshots. No artificial labels are overlaid on the artwork. Action icons retain accessible names and hover descriptions; spent actions are desaturated. The original white favor token (`favor.webp`) sits at the top, center, or bottom of each portrait. Each visible gift is represented by a matching colored number disc from `counters.svg`, also used in the chronological history. The seven original brush-style numeral silhouettes are traced as smooth cubic Bézier paths with solid fills, and the dark discs are vector circles. The three 2 glyphs have connected strokes. The same vector glyphs replace the raster numbers on both portrait corner badges via the transparent `portrait-values.svg` overlay. History tokens are 22 CSS pixels wide. `back.webp` is the miniature card back for opponent secrets and discards; secrets, discards, and the unused card are revealed at scoring and logged in history; neither discards nor the unused card count toward scoring. Opponent secrets and discards and the unused card remain hidden from a player's observation until the round ends. The five reveal groups are symmetric around the unused card (secret, discards, unused, discards, secret) and enlarge at scoring. The native dark theme uses a deep blue palette and a static, dense snow pattern (`snow.svg`) inspired by the supplied cover. The responsive layout fits within the viewport, with a two-column layout in short landscape windows and an internal scroll fallback for exceptionally short screens. Rules and match history open in dialogs; history opens at the newest entry and completed round observations remain in memory until a new game is started or the page is refreshed.

## Background music (v1.0)

The supplied `Shakuhachi_in_the_Moonlight.ogg` loops through a single audio element. The music note / pause button controls playback for the current page; the preference is not persisted across reloads. When autoplay is blocked, playback is retried on the next user interaction. `music.js` caches the complete versioned track in Cache Storage and creates one object URL per page; subsequent loops and games reuse it. If Cache Storage is unavailable, normal browser HTTP caching is used instead.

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

## Information-set v0.4 (app v1.0.7)

Four opponents are available. New installations default to v0.4; existing preferences and saved games retain their original bot version. All earlier policies remain unchanged. v0.4 continues to use the same provisional win/loss/continuation utility, without a penalty for taking risks.

- With at most four actions left, enumerate weighted suit-distinct hidden assignments (up to 480 when at most six physical cards are unknown, otherwise 160). Compile the legal game forest with decisions keyed by the acting player's public history, own private cards and own observed future draws. When opponent moves are forced, optimize the root player's future actions exactly across their observation groups. Otherwise train shared observation-based strategies for both seats using bounded CFR-style nonnegative regret matching and linear averaging (12–48 iterations depending on tree size). The forest is capped at 125,000 nodes. This is approximate adversarial planning in a game conditioned on the root observation, not a solved imperfect-information equilibrium.
- Earlier or larger positions use multi-observer information-set MCTS, with observation-only rollout evaluations, common samples for root candidates, and additional samples for the top three candidates. Blend this correction with the v0.3 tactical prior, retaining the prior when the improvement is small. This is a deliberate hybrid: the tactical component still has strategy fusion, the information-set component does not choose separately based on the hidden deal. Uniform beliefs remain unconditioned on behavioral evidence.
- The one-round user fixture now enumerates all 360 suit-distinct worlds at the Competition (720 physical allocations). Taking Flowers gives 46.67% wins, 43.33% continuations and 10% losses under the observation-consistent continuation, versus 3.33% losses for the previous omniscient planner. Exact later analysis still prefers the risky discard: 30% win, 50% continue, 20% loss, versus certain continuation for banking 2C. `node info-search-test.cjs` checks these results, the earlier 20-world fixture, hidden-state isolation and a complete match.
- The initial standalone information-set prototype was weaker (5/16 wins against v0.3; a subsequent variant won 3/12). The released hybrid's initial results were 7/12 on the reused development seed 82617 and 5/8 on independent seed 431962, combined 12/20 (60%). Both v0.3 and v0.4 won 8/8 against the odd policy (seed 551013), which makes random actions and chooses the lowest printed-value total. Run `node benchmark.cjs 4 551013 odd 0.4` to reproduce. These samples are small and do not establish a strength ranking. The 20-world adversarial regression used 55,176 compiled nodes and about 1.8 seconds in the development runtime; device times vary.
- Future work: improve calibration of continuation utility with self-play, test larger independent tournaments and additional playing styles, and explore conservative behavioral inference separately. Existing saved-match schema 1 supports the new bot without invalidating old saves.

## Adaptive search v0.5 (app v1.0.8)

The frozen compact adaptive candidate passed the primary release criterion against v0.3: 118–82 in 200 independent games (59%, paired-bootstrap 95% CI 53.5–64.5%). Other prior bots: v0.1 77–23, v0.2 71–29, v0.4 50–50 (100 games each). The v0.4 result is inconclusive; all five bots are selectable. New installations default to v0.5; existing preferences and saved matches retain their bot version. No rules, history or replay behavior changes. See `research/v06/README.md` and `results.csv` for development comparisons and reproducibility details. Run `node adaptive-test.cjs` for the endgame regressions. The new bot uses a faster determinization search, not the v0.4 information-set solver. The continuation-value heuristic is unchanged; no blanket risk penalty was added.

## Compact layout (app v1.0.9)

The approved grouped-score layout uses centered action rails, compact numeric scores, enlarged hidden-card artwork, and painted lanterns cropped from the supplied box cover. Desktop gutters clip the inner portions of lanterns; on mobile their extra scroll area is capped at the measured board height. Replay mirrors hand/action rows around the board, with its header centered independently of button widths. Close controls use an accessible × icon. Music playback state is no longer persisted (the audio file cache is retained). When the human's sole remaining action is Secret, Discard or Gift, the interface automatically spends the remaining hand; Competition and offer choices still require user input. Each automatic move follows the same engine, replay and save path as a manual move. No bot algorithms or save schema changes. Run `node forced-action-test.cjs` for the forced-move and save/replay regression.

## Card-first actions (app v1.0.10)

Toggle cards in your hand, then activate the matching unused action icon to play. Competition takes the first two selected cards as pair A and the next two as pair B; deselecting and reselecting a card moves it to the end of that order. Selected cards persist through reloads with the existing save schema; older action-first saves remain readable. Automatic final actions and incoming offer choices are unchanged. On mobile the lanterns determine their own footer height and the snow background fills at least the visible viewport. Run `node selection-test.cjs` for the card-first and save regression tests.

## Development workflow

Commit completed, appropriately tested Hanamikoji changes directly to `main` by default, in a single coherent commit per requested update. Do not create preview branches or require a separate approval step unless the user explicitly requests a preview. Keep changes focused, preserve unrelated repository files, and verify the final branch head. Report any testing limitations or blockers; avoid unnecessary repository operations and follow-up commits.

Commit messages must include `[skip pages]` by default. The user pulls commits locally and tests via `file://`, then deploys GitHub Pages manually using the Pages workflow's `workflow_dispatch` trigger. Do not trigger a deployment unless explicitly requested.

Bump the app's version on every app change: cosmetic changes increment the patch (third) number, functionality changes increment the minor (second) number and reset the patch to zero, and major changes increment the major (first) number and reset the minor and patch to zero. Keep the app title tooltip consistent; refresh cache keys for changed assets and scripts. Compact notation has its own independent format version.

## Replay keyboard navigation (app v1.1.0)

Press H to open History when no other modal is open. History initially focuses Start in the first round. Right or Down opens the focused replay position (defaulting to the first round's Start), then steps forward; Left or Up steps back once replay is open. Arrow keys navigate replay rather than scrolling the dialog, except when editing or selecting text in a text field. Focus is preserved when a bot move refreshes the history list.

## Import and portable matches (app v1.2.0)

Import accepts the complete output of Copy and the existing schema-1 autosave JSON. Successful imports replace the current match, rebuild its replay from legal engine moves, restore the opponent version and resume pending turns on the main board. Invalid imports leave the current match unchanged. Finished-round exports remain readable, including deal and draw order; older complete histories with these details are supported (identical suit copies receive deterministic physical IDs). In-progress exports append a compact resume-data JSON line that includes hidden cards, remaining deck, selection order and the current bot decision seed. This data is not encrypted: keep unfinished exports private if you do not want hidden information exposed. Older incomplete histories without sufficient deal data cannot be faithfully imported. Run `node import-test.cjs` to check the shared restore path and portable history round trips.

## Human multiplayer (app v1.3.0)

New game → Human · online → Host game creates a random room. Copy its invitation and send it to one friend; the guest opens the link and confirms Join / load game. Both browsers show their own hands at the bottom and synchronize legal match states over PeerJS 1.5.5 (loaded only for live play from jsDelivr, using the default public signaling service). No application server or account is required. Both players must use compatible app versions and keep the page open for live play. The next round is started by the player who will act first; offer choices and automatic final actions follow the normal rules. Live mode pauses when disconnected, retries automatically, and also offers Reconnect. Refreshing restores the local online save and reconnects. Use separate browser profiles/devices for the two seats (tabs on one origin share autosave). Do not open the same seat in multiple tabs.

If live connection fails (e.g. restrictive NAT or network), choose Use turn links. Take your legal action(s), then Copy turn link and send it to your opponent, who opens it or pastes it into Import. A turn link includes the entire portable game state encoded in URL-safe Base64; long games produce longer links. Each recipient can continue from their own perspective. To return to live mode, both choose Use live connection. State synchronization and link imports reject older/conflicting histories rather than silently rolling them back. An invitation is not itself a saved match; joining keeps the old match until the initial host state is received. For local file tests, paste the invitation/turn link into the running local copy rather than opening its published-site address until the site is deployed.

Online history exports include a readable history plus the existing save structure wrapped with room, seat and transport-mode metadata. Import restores both the game and its seat. Legacy bot saves and histories are unchanged. Hidden information stays hidden in normal play and replay, but the full deal is present in both browsers and link/save data. This is for trusted casual players, not anti-cheat. PeerJS signaling is external and a connection is not guaranteed without a TURN relay; turn links do not require PeerJS. No remote database or permanent room service is used. Run `node online-test.cjs` for perspective, synchronization, continuation, stale/forked-state and connection-protocol tests.

## Compact turn links and import controls (app v1.4.0)

Import is now in the main toolbar, between History and New game; it also accepts room invitations. The Online dialog has a single always-visible editable link textarea, automatically filled with the current invitation or outgoing turn link. It accepts pasted incoming links without network updates overwriting them. The Copy buttons copy the generated link; Join / load game loads the pasted one.

Turn notation v2 uses `#turn=2.<base64url>`. Its bitstream contains a 128-bit room ID, recipient seat and initial starter (one bit each), then for each round the exact 21-card permutation ranked in 66 bits (21! possibilities), a four-bit count of decisions, ranked ordered legal actions/offer choices using only as many bits as required by the current position, and a one-bit continuation flag. Scores, markers, draws, hands, hidden actions, and replay frames are reconstructed through engine transitions. A CRC-16/CCITT checksum detects accidental corruption, not cheating. The format preserves exact physical card IDs and action order, so it can synchronize with existing saved matches. Legacy v1 JSON turn links, readable histories and autosaves are still accepted. No changes to the live PeerJS protocol. See `turn-codec.js` and `online-test.cjs`.

## Unified export (app v1.5.0)

The main toolbar is History → Import → Export → New game. History is for browsing/replay only. Export copies a compact `#game=1.<base64url>` fragment and displays it in a small dialog for manual copying if clipboard access is unavailable. Paste the fragment (or a URL ending in it) into Import to restore the main board, including unfinished matches. The fragment preserves the exporting player's seat and connection mode for human games, or the bot version for bot games, plus the current decision seed and card selection. A turn link still transfers the match to the other player; use the Online dialog for that. Opening a URL with a game fragment opens Import for confirmation rather than silently replacing the match. Online room invitations, v1/v2 turn links, autosave JSON and older readable Copy exports remain importable.

Game notation v1 shares the ranked-deal/decision bitstream and CRC-16 of Turn v2. It prefixes a 3-bit opponent code, optional room/seat/mode for human matches, 32-bit decision seed, 3-bit selection count and 5-bit physical IDs for selected cards. No duplicate history prose, JSON, scores or snapshots are exported. Local autosave keeps its existing schema. The format is obfuscation, not secrecy. Run `node export-test.cjs` for compact save and backward-compatibility regressions.

## Completed-round replay and recorded games (app v1.6.0)

History automatically shows the opponent's cards, secrets and discards at each recorded position of completed rounds. In the unfinished final round, the opponent's private cards remain hidden throughout its replay. There is no reveal checkbox. The main board's normal visibility rules are unchanged.

The eight available user-supplied matches (15 rounds) are archived as importable compact game fragments in `recorded-games.json`: two against v0.2, five against v0.3 and one against v0.5. Games 1–6 replace the old suit-level fixture arrays; games 7–8 are the two subsequently supplied complete histories. Each entry retains its original round scores, favor counts and winner for regression checks. The old histories did not identify physically identical copies or record decision seeds, so deterministic suit-equivalent IDs and seed zero were used. `replay-test.cjs` derives its observation fixtures from these fragments, keeping the original game and move numbering. No unshared games have been recovered from browser storage.

Export/Import now use compact notation rather than lengthy prose histories. The obsolete prose generator and parser have been removed. Existing raw autosaves and v1/v2 multiplayer links remain compatible. If another old text history is needed, the previous revision (`300c168`) can be used to import and convert it to a fragment. Run `node replay-test.cjs`, `node history-replay-test.cjs`, `node import-test.cjs`, `node export-test.cjs` and `node online-test.cjs` for regression checks.

## Game codes and replay jumps (app v1.7.0)

Import/Export now call the notation a Game code. Export emits only `1.<base64url>` (the leading number is the independent format version). Import also accepts previous `#game=1.<base64url>` values, hash-prefixed codes, and URLs with either hash form. The bitstream and checksum are unchanged; invitations and turn links retain their existing prefixes. The archived games use the shorter code. In History, Home opens the beginning of the first round, End the latest recorded position, PageUp the current round's start (or the previous round's start when already at a start), and PageDown the next round's start if one exists. These keys do not scroll the history dialog. Arrow shortcuts are unchanged.

## Replay reveal and completed imports (app v1.8.0)

Replay reveals the unused card alongside the opponent's private cards at every position in a completed round, including its start and pre-score frame. The unused card remains face down throughout an unfinished round's replay. Successful imports of completed bot or human games open History with replay expanded at the beginning of round one; resumable imports (including a completed round in an unfinished game) still return to the main board. Game-link imports still require confirmation before replacing the current match. No changes to game rules, bot policies, save schema or compact notation. Run `node history-replay-test.cjs`, `node import-test.cjs` and `node import-ui-test.cjs` for regressions.

## Rules terminology and mode title (app v1.9.0)

The Rules dialog describes all four actions and uses suit and Victory marker consistently, as do user-facing scores, board descriptions and results. The second action is named Trade-off; discarded cards are still called discards. Internal score fields (`favors`), CSS classes, existing saved games and bot algorithms are unchanged. The browser title reflects the current bot version, live online match or turn-link online match, including after imports and mode switches. Run `node import-ui-test.cjs` to exercise the title and terminology regressions.

## Player configurations and spectator playback (app v1.10.0)

New game selects two controllers in starting order; Swap exchanges them. Two local players share the screen with a privacy handover at each change of decision-maker. Two bots start paused, expose both hands, private piles and the unused card to the spectator, and offer Play/Pause and single-decision Step; each bot still receives only its own observation. Scoring pauses playback until Next round. Music and the animation toggle are on the status bar. Motion is optional, respects reduced-motion preferences, and never changes engine outcomes. The app uses game-code format 2 (two 3-bit controllers) and save schema 2. Repository-recorded games have been migrated; old browser autosaves are migrated once on startup. Version-1 game codes are not imported by the new app. Current turn-link format and live transport are unchanged. Run `node player-ui-test.cjs` for deterministic controller, handover, spectator, animation and migration checks.

## Staged move animation and status shortcuts (app v1.11.0)

Moves are saved immediately but their display is staged: offers arrive in empty slots, choices move to the appropriate suit before counters change, and a face-down draw arrives before its identity appears in the hand. Scoring first reveals Secrets, then moves Victory markers and updates points. Disabling motion or opening a dialog settles the committed position immediately. Status-bar controls are small icon/text links on wider screens and icon-only on narrow screens. M toggles music, A toggles animation, Space plays or pauses spectator mode, and N steps a single decision. The shortcuts do not intercept text editing or select controls. Save and game-code formats are unchanged.

## Dotted arrival slots and sequential scoring (app v1.12.0)

Draws briefly show a dotted empty hand slot before the card flies from the deck; offer and choice placeholders use the same outline. At scoring, all seven suits are evaluated left to right, for 500 ms each. Changed Victory markers move; unchanged markers pulse in place. Scores update after each suit is awarded, and the result appears only after the sequence. Disabling animations or interrupting the sequence settles to the committed result immediately. Hidden hands remain private and game-code formats are unchanged.

The arrival-slot outline was changed from dotted to dashed in app v1.12.1. Timing and scoring behavior are unchanged.

In app v1.12.2, offer outlines appear only while cards are arriving. Allocation uses invisible placeholders to preserve the offer layout without flashing dashed borders.

In app v1.12.3, the draw placeholder reserves the drawn card's sorted position in each visible hand, so the arriving card stays in the same position when revealed. Hidden opponent hands still use the card-count destination.

## Spectator round controls and victory fireworks (app v1.13.0)

At a nonterminal round boundary, Play (Space) deals the next round and resumes automatic decisions; Step (N) deals the next round and remains paused. The Next round button remains available. Each round still pauses after scoring. A newly completed human win against a bot, or a completed bot-versus-bot match, plays three staggered gold, pink and aqua fireworks after the result is displayed. Each burst is approximately 30% of the viewport width, capped to fit short screens. The effect lasts about 1.6 seconds, does not intercept input, respects the Animation toggle and reduced-motion preference, and is not repeated for restored or imported games. No engine or save-format changes.

App v1.13.1 increases each firework from 48 to 140 sparks across four radial rings, with a longer fade-out (about 2 seconds total for the celebration).

App v1.13.2 renders the same three 140-spark bursts on a single transparent canvas, using elapsed-time animation frames and two batched strokes per burst instead of independently animated DOM elements and per-spark shadows. A capped canvas resolution reduces high-DPI rendering cost; duration and cancellation behavior are unchanged.

App v1.13.3 loops the same three-burst canvas sequence until the next click/tap or Escape. The click still reaches the underlying control; hiding the page, disabling animations, or leaving the result stops the loop and releases the canvas. The density, backing-store cap, and per-burst timing remain unchanged. No fireworks run in a background tab.

App v1.13.4 randomizes the three firework centers, launch order, and colors once per celebration cycle using an independent cosmetic random stream. Centers remain inside the viewport, and the three colors are distinct and excluded from the following cycle's palette. The canvas, 140-spark geometry, timing, and rendering budget are unchanged.

App v1.13.5 collapses the empty upper spectator hand row on round and match results, restoring it when the next round or game is dealt. The row stays in place during move and scoring animations. The Rules dialog separates the winning conditions into their own paragraph.

App v1.13.6 exposes a cosmetic DevTools preview: `HanamikojiFireworks.preview()` starts the normal effect, `HanamikojiFireworks.preview(3)` tries a wider 3-CSS-pixel spark (default 1.8; positive widths up to 12), and `HanamikojiFireworks.stop()` stops it. The glow scales proportionally. Previewing requires animations enabled and no open dialog, follows the normal dismissal/reduced-motion rules, and never changes the match or default spark width.

App v1.13.7 sets the default firework spark width to 6 CSS pixels, matching `HanamikojiFireworks.preview(6)`, while retaining the proportional glow and custom preview control.

## Decision-based local handoffs (app v1.14.0)

In local two-player games, the device stays with the last confirmed viewer until the other player has a decision requiring input. Automatic final Secret, Trade-off and Gift actions execute for either seat without revealing that seat's private hand or requiring a handoff. Gift and Competition offer choices still require input, and Competition is never automatically formed. An unconfirmed session (new game, reload or import) hides private information until the first actual decision is acknowledged. A subsequent round retains the last confirmed viewer, with a player-specific next-round button when that player starts. The handoff dialog names the recipient, explains the task and asks the other player to pass the device to the recipient before the hand is revealed.

App v1.14.1 simplifies the handoff instruction to name the player passing the device and its recipient.

App v1.14.2 shows the round and upcoming move number in each handoff dialog, using History's event numbering (including offer choices and automatic actions). Regression tests check local History descriptions, accessibility labels, and replay frames from both player perspectives. During the active round, only the confirmed player's private cards and public moves are shown; completed rounds reveal both sides. The handoff clears private history and replay content. This is shared-device UI privacy, not a security boundary: portable game codes and browser storage contain the complete match.

## Version 2.0.0

The app's major version now reflects the breaking game-code change introduced with independent player controllers in v1.10.0. Game codes remain format 2, local saves remain schema 2, and existing format-2 codes and saves are unchanged. Format-1 game codes are not supported; legacy browser autosaves still migrate on startup. This release includes the spectator, animation, victory celebration, and local handoff improvements through v1.14.2. No bot algorithms, rules, or serialization behavior change in this version bump. App cache keys are refreshed for the public release; bot versions and the music asset cache key are unchanged.

App v2.0.1 sizes desktop portraits from the available viewport height and width, with compact hand and hidden-card rows and an allowance for the active spectator hand. The shared panel width follows the portrait row, preserving more side gutter for the lanterns. The minimum toolbar width, bounded portrait size and natural scrolling fallback prevent excessive compression; mobile and short landscape sizing are unchanged. Card 2A receives a slightly stronger right-edge crop to remove a residual screenshot rim.

## Neural v0.6 (app v2.1.0; optional WASM controller)

The experimental neural controller is the hana3/v3 greedy network plus exact final-decision analysis, without Monte Carlo rollouts. v0.5 remains the default. Build and export instructions, asset paths, and parity/benchmark tests are in [neural/README.md](neural/README.md). The single-file WASM loader and separately exported weights script support direct file:// play as well as HTTP(S); until both assets are available, v0.6 uses an explicitly labeled v0.5 fallback. The new controller uses the previously unused compact code ID 7; existing saved matches and controller IDs are unchanged.

## Replay analysis (app v2.2.0)

Round scores appear after the scoring/reveal event in History. The collapsible Analysis section follows the recorded move caption below the replay Secret/discards row. Open or import a match normally, select Replay, expand Analysis, choose a judge (or proofs only), and Analyze match. Use Add judge to optionally compare a second evaluator. Results cover completed rounds only and follow the selected history move. The full report retains summaries, filters, outcome certificates, and JSON export; round/move links jump to the corresponding replay frame. Reports are cached for the same completed snapshot and judge selection. Judge settings collapse after a successful analysis; expand the Judges line to change the selection. Replay navigation stays visible while scrolling, and stepping preserves the visible analysis position when offer cards appear or disappear. Explicitly hiding Replay, changing matches, or a privacy handoff cancels stale work and clears the displayed report. Dismissing the History dialog retains its review state.

The exact check is deliberately limited to final decisions; earlier decisions receive judge comparisons only. Forced moves have one distinct legal option by suit, so they are labeled separately rather than counted as judge agreements. A final move can be certified as a guaranteed win or as unable to lose immediately; otherwise no proven mistake only means the specific missed-guarantee tests did not establish one. Disagreements and immediate-loss risks do not by themselves establish mistakes. Raw evaluator scores have different meanings; no cross-bot average is computed. Neural v0.6 returns recommendations and, with the updated solver build, the full ranked candidate values and modeled final-decision outcomes. Older solver builds remain recommendation-only; an unavailable neural judge reports an error instead of silently substituting v0.5. Analysis yields between decisions and works from file URLs without a worker or server.

For command-line research: node game-analysis.js GAME_CODE --judge 0.5,0.6 (or --judge none for proofs only). Run node analysis-test.cjs for the analysis regression suite.

## App v2.2.6

Version catch-up: the neural-controller and integrated-analysis additions correspond to v2.1.0 and v2.2.0; the six subsequent History/Replay interface refinements correspond to v2.2.1–v2.2.6. The title tooltip and changed application asset cache keys are updated accordingly. This is a bookkeeping correction for the intervening commits, not a change to game-code format 2, save schema 2, bot versions or neural weights.

History, Replay captions, judge recommendations, and outcome certificates now share the same move renderer: Gift shows three adjacent suit circles, and Competition shows two bordered pairs separated by a slash. Accessible History text explicitly names the action and preserves Competition pair boundaries. Hidden-card visibility is unchanged.

## App v2.2.7

Inline Gift and Competition notation aligns with the surrounding text baseline. Exact-proof results are displayed only for the final action and its response, if any; earlier replay decisions use the full analysis width for judge results and leave the exact-check column blank in the match report. The existing proof algorithm and JSON output are unchanged.

## App v2.2.8

Judge recommendations precede exact-check results in both the selected-move analysis and the match report. On wide replay panels the judge section retains two-thirds of the available column width; on narrow panels it comes first vertically. No change to evaluation or proof algorithms.

## App v2.2.10

New Game describes the neural self-play evaluator without the implementation-specific WASM suffix in its menu. Rules uses three sections (Setup and turns, Scoring and winning, Playing in the webapp), with more spacing and unchanged rules. All displayed move groups in History, Replay, and Analysis use the same bordered background; Competition keeps two separate pairs. Scoring reveals and hidden cards retain their existing treatment.

## App v2.2.11

The neural bot description is more concise. The scoring/reveal event (move 13) uses the same move-group boxes as other History and Replay events. The status bar no longer shows a routine successful-save tooltip; storage and restore warnings remain available.

## App v3.0.0

UI review refinements: the report uses the same player names and controller labels as the game, preserves report certificate disclosures during Replay navigation, places JSON export in the report, and hides redundant Analyze match controls for cached reports. Proof-only reports omit the judge column and disagreement filter. Missed guaranteed wins distinguish loss possible from continuation possible in the recorded-deal witness. Move circles use a consistent 22px size, Rules calls its last section Controls, and New Game omits the duplicated starter explanation. Replay navigation and player rails reflow only below 400px. Raw scores and modes, completed-match replacement, and music playback behavior are unchanged.

Neural controller provenance is recorded per committed decision, saved with the match, and shown in History, Replay, Export, and analysis reports. Configured controllers are retained; the report adds actualController (null for unverified historical neural decisions), playerNumber and neuralProvenance counts. Format-3 game codes extend the existing binary layout with two bits per configured neural decision (unknown, v0.6, v0.5 fallback), covered by the checksum. Format-2 codes and schema-2 saves without this metadata remain readable and are exported byte-for-byte as before; turn links are unchanged. Older app versions cannot import format-3 codes. Existing v0.6 games without provenance cannot be verified retrospectively. No bot policy or scoring changes.

## App v3.1.0

Closing History (including Escape) dismisses the dialog without resetting Replay or Analysis. Reopening within the same page restores the selected frame, open disclosures, judge/filter selections, existing report and independent scroll offsets (including the horizontal report-table offset). Analysis can finish while the dialog is hidden. The move list and selected replay view are not rebuilt on unchanged game positions; if play advances, the review refreshes without jumping to the newest move. A newly completed round invalidates a report based on the earlier completed snapshot. Explicit Hide replay retains its previous behavior. Starting or importing a new match and local privacy handoffs reset review state and clear private DOM content. Review state is in-memory only, not part of game codes or autosaves.

## App v3.2.0

Detailed v0.6 Analysis uses a new `hana_analyze` WASM export sharing exactly the same zero-search greedy/exact-final ranking as `hana_decide`. With the rebuilt `neural/solver.js`, the replay and Match report display the played and recommended evaluator values and the played rank; final decisions also display modeled win/continuation/loss frequencies and the number of distinct unseen-card assignments enumerated. A collapsible ranked-moves table on the selected decision exposes every candidate, with suit-circle notation, and the JSON/CLI report includes full-precision rankings. Ordinary values are learned afterstate estimates (offers use the least favorable immediate reply); final expected values use the uniformly weighted unseen assignments, a modeled responder, and learned continuation values. These are not calibrated probabilities or adversarial proof certificates. Forced moves still need no judge evaluation. The old solver bundle remains usable with an explicitly labeled recommendation-only mode until rebuilt. No weights, playing policy, game-code or save changes.

## App v3.2.1

While Replay is expanded, unmodified Left/Right arrows step through recorded positions regardless of which History or Analysis control has focus, including when the native dialog loses focus to the page body after an Analysis control is disabled or hidden. The document-level shortcut is active only while History is open. Starting analysis transfers focus before disabling its button. All four keyboard stepping arrows focus the selected History entry without scrolling the replay pane (Up/Down still operate normally within Analysis controls); on narrow layouts with the list hidden, focus returns to the replay pane instead. The selected entry's existing highlight replaces its redundant outer focus ring; other buttons keep their normal focus indicators. First/last position boundaries restore focus without moving beyond the recorded positions. Other navigation keys and normal Up/Down selection inside Analysis controls remain unchanged. Native open select menus may handle keys themselves. No solver, game-code or save changes.

## App v3.2.2

Remove the redundant actual-Secret and played-move outcome lines from the outcome certificate. Keep the numeric outcome notation and explain the acting player's perspective, offer-choice order, and distinction between the actual Secret and guarantees over all possible Secrets in the Match report footer. No changes to proof calculations or serialized reports.

## App v3.2.3

Use ascending suit order (2A, 2B, 2C, 3A, 3B, 4, 5) for displayed move notation in History, Replay captions, and Analysis. Sort Competition cards within each pair and order the intact pairs lexicographically. Outcome certificate candidates are ordered by suit groups, and their response outcomes follow the displayed card/pair order. The JSON/CLI notation follows the same convention. Ranked moves remain in evaluator score order; engine moves, actual offers, proof classifications, alternative selection, bot policies and game codes are unchanged.


## App v3.3.0 — Integrated board and replay

The main board uses two equally sized player areas, both ordered Hand / Offer / Secret / Discards from left to right. Both hands are shown as faces or backs according to the observation rules. Pending offers appear on the offering player's side with bright group borders; each player has fixed, smaller Secret and Discard slots (75% of the hand/offer card width). The rows compact at scoring, and the viewport fit uses the available space for the portraits without feeding back into panel width. Secret and Trade-off cards animate horizontally into individual pile slots. Round and match results and continuation controls appear in the status bar.

A horizontal timeline replaces the History dialog and shares the live board for read-only replay. Each round has eight numbered action groups, plus its start and reveal. Offer responses show the taken card or pair followed by the receiving player; full allocations remain in accessible descriptions and analysis. Left/Right step through positions, Ctrl+Left/Right jump between round starts, Home/End jump to the first/latest position while reviewing, and Home also enters review from a result screen. H focuses the timeline; wheel scrolling over it browses horizontally without changing the selected position. Selecting the latest position returns to live play.

Analysis is hidden until match end and then remains available across the timeline. Its heading and expanded report do not reduce the fitted portrait size. Timeline findings distinguish proof findings, immediate-loss risks, and judge disagreements. The unused card is presented as the bottom card of the deck: eight cards remain after the first draw and one before scoring. At the reveal, the number is replaced by the unused suit in a fixed-size, boxed counter slot, including in spectator mode and replay. The engine representation, saved games, game-code formats, exact draw order, bot policies, and analysis algorithms are unchanged.

Run `node player-ui-test.cjs`, `node import-ui-test.cjs`, `node replay-test.cjs`, and `node analysis-test.cjs` for the UI, replay, and analysis regression suites.

## App v3.3.1

Portrait columns and gaps snap to device pixels instead of distributing fractional track widths. The artwork and value overlay are painted directly into clipped overscan boxes, with extra right-edge trim on 2A, 3B and 4 to remove residual sprite rims. The value overlay uses the same nonuniform scaling as the underlying raster sprite, preserving the alignment of the SVG numerals under asymmetric cropping. No gameplay changes.

## App v3.3.2

Simplify the Rules dialog's setup, reveal-action and replay instructions. Remove the H shortcut; timeline navigation remains available via the arrow keys, Home/End and direct selection. No changes to game rules or saved games.


## Actual-deal minimax analysis

After completing a match, Analyze match evaluates every recorded decision (including the opening and offer responses) using exact round-local perfect-information minimax. The optional bot judges continue to receive only their original observations. The existing final-action observation-based certificates remain separate. A candidate is a win, continuation or loss from the acting seat's perspective, assuming optimal play by both sides with the actual deal and future draws fixed. Continuation is neutral; future rounds are not evaluated. A unique win or survival is identified without selecting among equally optimal moves arbitrarily. The report's Minimax findings filter includes outcome-changing mistakes and unique winning/surviving choices; positions where all moves lose remain visible in the unfiltered report. The final-action certificates remain visible in the unfiltered report and selected-move analysis.

Expand Actual-deal candidates and choose Review to see the complete written principal variation (including draws), and navigate it on the board using the existing Previous/Next and arrow keys or by selecting a step. Recorded returns to the historical decision; the selected continuation stays available as a parallel timeline until hidden. Export in the continuation header copies a standalone local two-player game code with all earlier rounds and the recorded prefix followed by the complete selected line through scoring. Later recorded rounds, online session metadata and bot provenance are omitted. The top-level Export still exports the actual match; replay, autosave and the original match remain unchanged. A line is one optimal continuation, not a prediction of either player's behavior.

The freestanding C++17 solver is loaded only when analysis is requested. On HTTP(S), it runs in a dedicated Web Worker; under file://, a classic script supplies the identical embedded WASM binary for direct execution. Each position has a 100-million-transition budget; exhausted or unavailable positions are explicitly marked and never presented as exact. Cancel terminates the worker on HTTP(S); local synchronous searches can be canceled between decisions or during loading, not during an individual search. See minimax/README.md for the ABI/build and asset regeneration.


## Same-room online rematches

In a finished live match, either player can select Play again. The host generates exactly one fresh deal, clears the old match history, and synchronizes it over the existing peer channel; room, seats and original starting player are retained. The guest requests a rematch rather than generating a competing deal. Reconnecting peers synchronize the latest match generation, and old links cannot overwrite a newer rematch. A disconnected player can select Play again to reconnect first. In manual turn-link mode the host starts the new match and sends the normal turn link. Both clients must run the updated live protocol (2). Existing autosaves, original turn-v1/v2 links and game-v2/v3 codes remain readable. Only rematches add a generation to the portable notation (turn v3 / game v4).


## Series scores

The number in parentheses beside each player is now games won in the current series, rather than cards in hand. Play again and New game with the same local controller pairing preserve the totals, including when the starting order is swapped; different pairings and new online rooms start at zero. An online room shares the host-oriented totals, which are mapped to each player's viewpoint. Only completed games count. The current game's win is derived from its actual result rather than incremented on render, so replay, reload, duplicate snapshots and hypothetical continuations cannot count another win. Old saves begin with no prior wins; scores persist in autosaves and in game v5 / turn v4 codes when prior wins are nonzero. Older code formats remain readable and unchanged when no prior wins exist. Live peers require the updated protocol (3). A continuation exported for analysis remains a standalone game with no inherited series record.

## App v3.4.0

This release collects the actual-deal minimax analysis, same-room online rematches, persistent series scores, and first-time action/offer guidance introduced since v3.3.2. Live rematches now require consent from both players and use protocol 4; turn-link rematches remain host-initiated. The tutorial highlights the existing status hint and pulses the available action until the first confirmed action, without adding text to the player rail. The board keeps its portraits and victory markers mounted, updates only changed counters and other displayed regions, and avoids rebuilding the board for idle dialog and playback-control interactions. No change to game rules or bot policies.

## App v3.4.1

Use “Perfect info minimax” in the analysis interface, combine candidate outcomes and neural judge rankings in one table, and clarify the match report footer. Fireworks retain their existing geometry, colors and real-time cycle timing, but paint on a 30 Hz clock; skipped animation callbacks do no canvas work. The backing store is capped at one million pixels, only previous burst regions are cleared, and blank frames avoid drawing. The animation and gameplay rules are otherwise unchanged.

For every app change, increment the displayed app version in the Hanamikoji heading tooltip and update the cache versions of any changed browser assets.

## App v3.4.2

Fireworks return to a single full-canvas clear per rendered frame when the previous frame was visible, allowing the browser's whole-surface clearing optimizations. The 30 FPS drawing clock, one-million-pixel backing-store limit, cached geometry and blank-frame skipping remain. First-time tutorial instructions use emphasized warm-gold text in the normal status bar layout instead of a filled, button-like badge.

## App v3.4.3

The first-time tutorial hint gently pulses between warm gold and bright cream over the same 1.65-second period as the action-button pulse. It remains text-only, with no button-like border or background. The status hint respects the animation toggle and reduced-motion preference, retaining a static gold emphasis when motion is disabled.

## App v3.4.4

The combined Candidates table labels neural columns with v0.6. Select a data-column heading to sort; select it again to reverse the direction. The initial ordering remains minimax outcome then canonical move order (or neural rank when minimax is unavailable). Final points sort by the acting player's points, then fewer opponent points; modeled outcomes sort by win frequency, then lower loss frequency. Numeric sorting uses unrounded values, with stable ties and missing evaluations last. The played-move highlight and Review/export controls stay attached to their original moves. JSON reports and solvers are unchanged.

## App v3.4.5

Candidates initially sort by minimax outcome, then the acting player's final points (higher first), then opposing points (lower first), then canonical move order. The Outcome heading reverses the same numeric ordering; Final points remains independently sortable without outcome precedence. Points alone cannot distinguish all wins from continuations because four favors can win below 11 points. The sort arrows use thicker, font-independent SVG strokes. Minimax values and continuation selection are unchanged.

## App v3.4.6

The v0.6 Value column now breaks equal full-precision scores by neural rank rather than minimax candidate order, so sorting by Rank and Value produces identical orders in the corresponding directions. The neural solver, displayed scores and default minimax ordering are unchanged.

## App v3.4.7

The analysis panel displays both v0.6 learned and expected values on the signed −1 to 1 scale (2 × native value − 1), consistent with earlier search judges. All scores use three decimal places without a leading plus sign or negative zero. Candidate ranks, full-precision sorting, solver outputs, outcome frequencies and JSON/CLI exports retain their original behavior and native units. Matching numerical scales do not make different judges' utilities equivalent.

## App v3.4.8

The Match report footer uses “both players have perfect information,” timeline minimax tooltips use “Perfect info minimax,” and the continuation status tooltip uses the same terminology. Judge-only disagreements have a question mark instead of an exclamation mark; proof and immediate-loss-risk markers remain unchanged. No change to analysis results or finding precedence.

## App v3.4.9

Lower the shared timeline finding selector's specificity so the judge-only question mark and the risk/proven color overrides take effect. Chromium computed-style checks verify the question mark, distinct marker colors, and absence of markers for empty or missing findings.

## App v3.4.10

The Minimax findings filter excludes all-losing positions as well as ordinary optimal moves; the selected decision and unfiltered report still show their outcomes. Sort tooltips uniformly use “Sort by [column]. Click again to reverse.” Remove the JSON export sentence from the Match report footer. Sorting, solver results and raw exports are unchanged.

## App v3.4.11

Experimentally give the character row a single compositing hint (will-change: transform) to isolate static portrait painting from native dialog backdrop changes after idle periods. No timers, forced repaints, animation, or layout changes are added. A small Chromium fixture confirmed that the hint produces a dedicated layer retained while a modal opens and closes, with unchanged board bounds; the reported intermittent flicker has not been reproduced or confirmed fixed.

## App v3.4.12

Expand the selected move's Candidates disclosure by default, including when navigating to another analyzed move. The list remains collapsible, retains its 260px maximum scroll height and existing sorting and continuation controls, and is still populated on the native disclosure toggle event. No analysis or solver changes.

## App v3.5.0

The status-bar Play/Pause and Step controls, with Space and N shortcuts, also operate in Replay for all controller pairings and in reviewed minimax continuations. Replay advances one recorded position at a time (including offers, responses, scoring reveals and round boundaries) on a separate 700ms playback clock, without bot inference or move animations. It stops on the latest recorded position or the end of a continuation; it never starts a new round or rematch automatically. Manual navigation, dialogs, hidden tabs and match replacement cancel replay autoplay. The live game, observation privacy and existing spectator playback behavior are unchanged.

## App v3.5.1

Replay Play/Pause and Step respect the animation setting and reduced-motion preference. Historical moves animate from authorized snapshots only, with staged offers, allocations, hidden piles, draws and suit awards; Left/Right navigation stays instantaneous. A separate replay animation clock and flight list avoid interfering with live decisions, and manual navigation cancels replay effects. Space starts or pauses autoplay in Replay/Spectator mode; N replaces Space as the rematch shortcut, and Step has no shortcut. The spectator Play button can still explicitly start continuous play in a rematch.

## App v3.5.2

Live play, Replay and minimax continuations share a single observation-snapshot transition pipeline, including card flight timings, draw staging, Secret reveals, award sequencing and motion cleanup. Their scheduling and completion callbacks stay independent. Completed replay rounds supply both observations, as in spectator play; incomplete non-spectator rounds supply only the authorized observation and anonymous card backs. Manual navigation remains instantaneous, and the recorded scoring frame remains independently navigable. Regression coverage compares live and replay animation traces from the same spectator round.

## App v3.5.3

Replay autoplay pauses at every scored round boundary, just as live spectator playback does. Play at a recorded round result opens the next recorded round and resumes autoplay; Step opens the next round and stays paused. Both animated and instantaneous replay use the same completion path. No new deals, bot decisions or saved-game changes are made by historical playback.

## App v3.5.4

Keep status text stable during animation. Replay and minimax continuations describe the selected timeline position until the next position is selected on completion of its transition. Live play shows one caption for the action or choice throughout its animation, then the next turn or result. Intermediate allocation, draw and suit-award stages no longer change the status text. Card and marker motion, visibility, and playback scheduling are unchanged.

## App v3.5.5

Replay and continuation status captions identify the incoming position as soon as its animation begins and remain stable through its intermediate stages. The timeline selection and analysis still settle at the end of the transition; a scoring reveal reports Scoring until the result is displayed. Use “You start” for a human player's round start. Animation timing and scheduling are unchanged.


## App v3.5.6

The Candidates table stacks final points and minimax outcome in one sortable column, and v0.6 value and rank in another. The conditional modeled-outcome column remains separate when available. The Line column takes the remaining width and shows each full optimal continuation in the shared timeline notation, with independent horizontal scrolling; select the line to review it on the board, or Export at its end to copy the continuation without opening it first. The old Potential continuation box is removed. Original → returns to the original move and dismisses the branch; Latest → returns to the newest position. Timeline card circles have no individual tooltips, and move tooltips use suit labels. Play/Pause and Step use clearer tooltips. Solver results, sorting keys, game codes and playback timing remain unchanged.


## App v3.5.7

Give the Outcome and v0.6 Value headers sufficient room for their sort arrows, including in narrow layouts. Reserve a 12px bottom strip inside candidate line scrollports so overlay scrollbars do not cover the selectable line's hover underline. Continuation timeline tooltips reuse recorded move descriptions with the branch's own fully revealed allocations, including bracketed Competition pairs and both recipients of a response, without recorded bot-controller provenance. No solver or game state changes.


## App v3.5.8

Center candidate lines vertically with 6px of scrollport padding on each side. Omit terminal punctuation in timeline move tooltips, including before finding and controller annotations, while preserving the prose in the replay caption. Home and End navigate to the root and terminal position of an active continuation rather than leaving it; their behavior on the original timeline is unchanged. Update the Rules shortcut description accordingly.


## App v3.5.9

Use present-tense verbs with subject agreement in hypothetical continuation timeline tooltips; actual moves and replay captions remain in past tense. Clarify Home/End and Replay or Spectator keyboard shortcuts in Rules.


## App v3.5.10

Use variation terminology for hypothetical lines in the Candidates instructions, review and export controls, and variation timeline tooltips. Keep the status bar's explanatory perfect-info continuation tooltip and the distinct meaning of continuation in match outcome evaluations. Rules describe Home/End as navigating the beginning/end of the current line.


## App v3.5.11

Highlight the active variation's candidate row while retaining the Played label on the actual move. The highlight follows variation selection, navigation, sorting and return to the original line without rebuilding the candidate list. Exclude the supplementary variation timeline row from the portrait fit budget and retain the existing portrait width throughout a reviewed variation until the viewport or zoom changes. Original play and replay continue to fit normally.


## App v3.5.12

Return focus to the board after selecting a variation, returning to the original move, clicking ordinary non-modal commands with a pointer, or closing a dialog. Use a programmatic focus target without scrolling the page. Preserve native focus while editing forms, navigating by Tab, and activating ordinary controls from the keyboard. Never move focus away from an open dialog or a newly opened local handoff. Space can start autoplay immediately after selecting a variation or dismissing a modal.


## App v3.6.0 — public online lobby

Online is now available directly from the board. Open it to discover waiting public rooms, join one without an invitation, or host a public or private game. New game → Online opponent still supports choosing the starting player; the direct Online entry defaults to the host starting (or the last selected online starting order on reload). The lobby only lists waiting public hosts, not paired rooms or ongoing games. A public host stays listed after closing the dialog and can refresh in the same tab while waiting. The listing is withdrawn during the initial handshake and permanently removed after the first successful pairing; disconnects and rematches never make an occupied room public again. Private games retain the existing invitation workflow. Invitations and turn links remain usable even when lobby discovery fails.

No additional server or account is required: interested browsers compete to register the fixed PeerJS ID `hanamikoji-jchen419-lobby-v1`, with one browser coordinating an in-memory registry over independent WebRTC data channels. Clients announce only a waiting room ID (or null), send 10-second heartbeats, and expire after 35 seconds without a registration. Lost coordinators trigger randomized retries and the surviving hosts reannounce their rooms. Lobby connections stop when neither browsing nor publicly hosting, and never carry game state. Existing gameplay protocol, synchronization, exports and rematches are unchanged. Concurrent joins still rely on the single existing guest PeerJS ID; the lobby is not a seat authentication mechanism. The public signaling service, browser suspension and NAT restrictions can interrupt discovery; copy an invitation as a fallback. Public play remains trusted casual play, not anti-cheat. Run `node lobby-test.cjs` for simulated discovery, coordinator election/failover, stale registrations and cleanup.


## App v3.6.1

Keep the public lobby and current room controls together in the Online dialog; remove the separate Find a room view. The host's own waiting public room appears first with its status and no Join button, even while its listing is being established. Other waiting rooms remain joinable. Discovery continues for as long as the Online dialog is open, including private and paired sessions, and still continues in the background only for an unpaired public host. Preserve explicitly supplied incoming invitations when opening the dialog from a link. Invitation encoding and gameplay transport are unchanged.


## App v3.6.2 — three-digit room codes

Live hosts (public or private) now acquire an ephemeral three-digit invitation code, including leading zeros. The host displays it in the Online dialog; guests can enter the code directly or follow a URL ending in `#room=042`. The full invitation link remains available and is permanently tied to the original 128-bit room ID. Codes are not passwords: they are reusable rendezvous aliases and may refer to different rooms after a host leaves. The public lobby continues using full room IDs internally, independent of code availability. Private codes do not require the lobby coordinator.

Each host claims an exclusive PeerJS ID for its code and retries another code after a collision. A separate temporary lookup peer resolves the alias to the full room ID; only the existing gameplay transport exchanges game state. The code reservation survives rematches and ordinary game reconnection, is released when the host leaves live play, and attempts to reclaim the same code on refresh when session storage is available. Code failure does not interrupt gameplay, and a failed or canceled lookup does not replace the current match. All save, export, turn-link and gameplay protocol formats are unchanged. See `room-code-test.cjs` for collision, lookup, error, timeout and cleanup tests.


## App v3.6.3

Keep lobby presence after dismissing Online, once a visitor has opened it or restored a live game; release the lobby peer on page exit and rejoin on a cached-page restore. Only unpaired public hosts advertise a joinable room. The host's dialog closes on the initial successful pairing for both private and public rooms, not on later reconnects or rematches. The three-digit alias is included as optional host presentation metadata in live snapshots and in public lobby entries; updates do not affect room identity, saved-match formats or protocol compatibility. Guests display the same short code (including leading zeros) and no longer receive an automatically filled full room invitation. Hosts can still explicitly copy the full link. A missing code is harmless, and older peers without the optional fields remain compatible. The alias is stored separately from the saved game for same-tab refreshes.


## App v3.7.0 — online spectators

All live hosted rooms are discoverable; remove the private/public choice in favor of Host game. Waiting rooms offer Join, paired rooms offer Watch, and the host's listing includes the number of connected viewers. Occupied rooms are not offered as joinable during temporary player disconnections. The lobby uses a new coordinator namespace so older lobby clients cannot misinterpret occupied rooms as waiting; existing direct player invitations and saved match formats are still compatible. Turn-link games are not live rooms.

Spectators open a separate read-only WebRTC data channel to the host with a random peer ID, never a player ID. The host streams full validated game snapshots, including moves from either seat, series scores and rematch generations. Spectators see both hands, secrets and discards, can review the timeline and use analysis after game over, and cannot make moves, advance rounds, request rematches or drive the host's game. Live viewing follows incoming snapshots; replay remains independently navigable. A rematch starts a new timeline. The spectator's previous match is preserved in memory and autosave; Stop watching restores it, and reloading returns to that saved match. Starting or importing a different game intentionally replaces it. Hosts accept up to 16 simultaneous viewers. Viewers retry after a host connection interruption; no new service is required. Both players should be aware that viewers have perfect information. The UI and transport are not an anti-cheat system.


## App v3.7.1

Move the fixed Lobby command to the main toolbar, including during turn-link play and online spectating. Use a single highlighted room row for the current live room, with its code, availability or occupancy and a Host, Guest or Watching indicator instead of Join/Watch. Keep the current room visible even if its lobby listing is temporarily missing, without duplicating it when the registry returns. Simplify the lobby text. No transport or saved-game changes.


## App v3.7.2

Lobby is the entry point for live play. Show room status and host/join/watch controls up front (including Stop watching and a starting-player selector); keep connection and invitation controls in a collapsed disclosure that opens automatically for supplied invitations. New game now offers Turn-link opponent rather than Online opponent, starting an asynchronous human match directly with either starting player. The Send turn link command appears on the live board when a link is due and uses the existing copy dialog; incoming turn links open Import. The New game dialog also offers a separate, non-destructive connection-mode switch for an existing human match. Live and turn-link save formats, invitation links and peer protocols are unchanged.


## App v3.7.3

Put Reconnect directly on the host's or guest's highlighted lobby row, using a compact labeled icon. Before the first opponent connects, the host also has a Cancel action. Cancel releases the room's gameplay and code peers, withdraws its listing and restores the preceding match; a same-tab refresh retains the backup when session storage is available. Older waiting-room saves without a backup fall back to a new local game. Once paired, Cancel is removed (including after later disconnections). Reconnecting never changes the room or deal. No wire or portable save format changes.


## App v3.7.4

Move Lobby after New game. Put a copy-invitation icon on the host and guest room row beside Reconnect; copy the canonical full room URL, with a standard copy-dialog fallback if clipboard access fails. Remove Connection & invitations and its duplicate room information. Import accepts room codes and full invitations, opening Lobby and connecting after confirmation. Incoming invitation URLs open Import for confirmation. Hide the optional current-match connection-mode switch, retaining its implementation. No wire or saved-game format changes.


## App v3.7.5

Use Leave for every current lobby room, including waiting hosts and spectators. Leaving a waiting host restores its previous match; leaving a spectator restores the match it was watching from. Leaving a paired player room stops its connections (and releases a host's code and advertisement), keeps the last saved position and replay available offline, and prevents automatic reconnect on reload using a separate local-storage marker. Explicitly importing a room invitation or game code can reopen the match. This is not a turn-link mode switch. Center all shared dialog headers against their close button and increase the right-edge crop of the five-point portrait using the existing sprite clipping scheme. No wire or portable save format changes.


## App v3.7.6

Balance the shared dialog header's vertical spacing: 11px top dialog padding plus the 1px outer border, and 12px padding below the centered 32px close control before the divider. The header moves upward by 8px and the divider by 5px. The handoff dialog retains its own padding. This is a style-only change; multiplayer transport and save formats are unchanged.


## App v3.8.0

Use explicit connection phases for live players and spectators. Player gameplay and public occupancy begin only after both peers validate and acknowledge matching canonical snapshots; an incoming guest keeps the prior match until synchronization completes. Player and spectator data channels exchange small heartbeats every 10 seconds with a 35-second receive lease. Explicit Leave sends a departure notice and waits briefly for its acknowledgement; the other player stops automatic retries and can reconnect intentionally (the host reserves the seat for the returning opponent). Watchers receive a terminal room-ended notice when a player leaves. If the network is already unavailable, delivery of an explicit departure cannot be guaranteed. Before claiming a seat, newcomers probe the actual host for join/watch/reserved status, independently of the lobby registry. Failed initial joins are bounded and preserve the previous game. Room-row buttons use the toolbar's hover and focus treatment. Live wire protocol 5, watch protocol 2 and lobby namespace v3 require all browsers to refresh; room IDs, invitation URLs and portable saves/turn-link formats are unchanged.


## App v3.8.1

Remember the last known short room code when leaving a paired game, and display “Left room NNN” (or “Left room” if no alias was assigned). Keep the departure label across reloads. Host game has an Allow spectating checkbox, checked by default, with the selection applying to the newly created room and all its rematches/reconnections. Remember rooms with spectating disabled in local storage on the host device; portable game formats are unchanged. Such rooms remain joinable and visible when occupied, but have no Watch action. The host's direct probe reports occupied, and its spectator transport refuses unauthorized connections before sending any game data. Add an optional permission to lobby announcements; older clients may omit the display flag, but the host still enforces it.


## App v3.8.2

Replace the hosting checkbox with a host-only eye toggle beside Reconnect and Copy invitation link. New rooms allow spectating by default; the setting can be changed while waiting or playing, is persisted per room, and is propagated immediately to the lobby. Turning it off ends all active and pending watch channels without disturbing the player channel; former viewers retain only the last received position until leaving. Re-enabling permits new watch connections. No wire-format changes.


## App v3.8.3

Add an optional player name above Rooms in Lobby. Save the name locally, normalize it to at most 24 characters, and transmit it as display-only metadata to live opponents and spectators. Room rows list named hosts and paired players; board headings use the supplied names while instructions and history retain the existing role labels. Name changes are published without a game move. Recent opponent names are cached separately for reload/offline review. Empty names retain the existing role labels. Existing room IDs, game codes, saves and protocol versions are unchanged; older peers/coordinators may omit name metadata.


## App v3.8.4

Use version names for bots in the player headings instead of a separate version label after the match score. Retain actual neural/fallback/unverified version indicators in the heading and detailed provenance in its tooltip. Use configured bot identities and optional human names in live and replay status, offer captions and recorded history; disambiguate equal names with P1/P2 in prose. Analysis, variation tooltips, privacy handoffs, generic controls and hand/pile tooltips retain role labels. The saved local name is also used for a single human playing a bot or a turn-link game; local two-player names remain Player 1/2, and opponent names are not transmitted in turn links. Name-only changes invalidate history presentation stamps without modifying game data. Remove the redundant Human/version metadata elements. No game format or protocol changes.


## App v3.8.5

Remove automatic v0.5 substitution for v0.6 gameplay. Before starting a neural match, check the actual initialized model on fixed synthetic opening, Gift/Competition response and final-action positions; a failed check leaves the old match and New game dialog intact. Reuse a checked engine (including across rounds/rematches) and retain an idle or logically canceled neural worker. A worker initialization failure can still use the same v0.6 engine on the main thread, including file://. Restored/imported unfinished neural matches are gated until the engine is ready. A later neural decision error stops the match on its current saved position, reports the failure and offers Retry v0.6; no other bot makes that decision. Existing recorded fallback provenance remains supported; portable formats are unchanged.


## App v3.8.6

Start public lobby discovery asynchronously after the first board render, including for local and bot play. Cache background room snapshots without triggering hidden Lobby dialog updates; render the current snapshot when opened. Offline events and page exit release discovery; online events and cached-page restore rejoin it. Serve the pinned PeerJS 1.5.5 distribution, MIT license and optional developer-tools source map from `vendor/peerjs-1.5.5/` (the npm build mirrored by cdnjs), rather than downloading it from jsDelivr. The public PeerJS signaling service is still external; discovery failures do not block local play. No game, room or protocol format changes.


## App v3.8.7

Title the dialog Online lobby, move the participant count beside Rooms, and reserve a lighter, scrollable area for three fixed-height room rows. Show No rooms inside the list only after discovery is ready; display connection progress or unavailability in the empty area instead while discovery is pending. Keep current-room controls and highlighting, and retain full room label tooltips for clipped names on narrow screens. No networking or game state changes.


## App v3.8.8

Restore the wording “in lobby” beside the participant count and lighten the room list background relative to the player-name field. A host awaiting an initial opponent sees Room NNN · Waiting for opponent… on the board once the short code is reserved; code acquisition, loss and reassignment update the status even with the Lobby closed. Paired-room reconnection and other connection statuses are unchanged.


## App v3.8.9

Add a persistent muted game-mode prefix to the status bar (Bot game, Local 2-player, Online (live), Turn-link, Spectating (bots), Spectating (online), or Offline review). The independent event caption retains its existing turn, animation, Replay, Variation and connection wording without losing the mode. Use Spectate/Spectating and singular/plural spectator counts in the online UI, including connection messages and the spectator tab title. The empty lobby suggests Host game. No game rules, protocol identifiers or save format changes.


## App v3.8.10

Every rematch starts with the player who did not start the previous game’s first round, independently of its number of rounds. This applies to human/bot play, local two-player, bot spectating, live rooms and turn-link games. The same controllers, engine seats, accumulated wins and online room/consent rules are retained. Identical local controllers use stable seat numbers across games (including handoffs, history and analysis); distinct controllers retain their existing per-game starting-order numbering. New game retains manual starting-order selection. No save, game-code, turn-link or network format changes.


## App v3.8.11

Omit redundant full-player counts from occupied lobby rows; retain spectator counts, waiting status and spectating restrictions. An explicit Leave from either player now closes the live room on both sides: release the host alias and signaling identity, withdraw the listing, end spectator sessions, retain both saved boards as offline reviews, and suppress rematch controls. The departing player sees Left room NNN; the other sees the opponent departure and room closure. Old invitations for the current closed match cannot reopen it. Temporary disconnections still reconnect. Delivery of an explicit departure during an existing network outage remains best-effort. No portable game or wire format changes.


## App v3.8.12

Rename `bot.js` to `bot-v0.4.js` to match the other versioned bot filenames, and update browser, worker, Node analysis, benchmark and regression-test references. The v0.4 source is unchanged byte-for-byte. Bump the worker URL to invalidate cached imports. Historical research reproduction continues to support the original filename from its pinned release. No bot behavior, game rules, save format or network changes.


## App v3.8.13

Limit active live-player and spectator reconnection attempts to two minutes per outage, then pause without discarding the room or saved match. Successful synchronization resets the budget; an online host passively listening for its original guest does not need a retry timer and remains reachable. Returning to the visible page, restoring it from the back-forward cache, regaining network access, or manually reconnecting can begin a new attempt. Initial player joins remain bounded; a pending spectator attempt releases the dialog at the limit. Explicit Leave remains terminal. Paused host connections release their short-code reservation; the original internal room ID remains intact. The lobby displays only three-digit aliases (or Room (no code)), removes the copy-invitation control, and retains import of room codes and existing invitation links, including legacy full IDs. No game, save, or wire format changes.


## App v3.8.14

Restore the host and guest Copy invitation link control, generating only `#room=NNN` URLs from the currently confirmed three-digit alias. Disable copying while the alias is unavailable or the guest is disconnected; never fall back to a saved, registry-cached or full room ID. Clipboard-denied fallback also shows the short URL. Existing full invitation imports remain compatible; the internal room ID and reconnection behavior are unchanged.


## App v3.8.15

Refine the final two decisions of each perfect-information minimax variation by outcome, then point differential, then favor differential, from the acting player's perspective. The root candidate and earlier variation prefix are unchanged. Keep the original choice when all three criteria tie. The JS decoder searches only the tiny terminal subtree after validating the original solver output; the WASM module, node budget, outcome classifications, rankings and findings are unchanged. `minimax-tail-test.cjs` checks both seats, outcome priority, terminal margins and prefix preservation against an independent reference.


## App v3.8.16

Allow the host to toggle spectating only while the room is waiting for its first opponent. Hide the eye during the initial handshake and permanently after successful pairing, including reconnections and rematches. Guard the event handler against stale controls. When locked off, show No spectating in the host row, as in guest and public rows. The existing room-specific saved permission and host-side spectator refusal remain unchanged. New rooms still default to allowing spectating. This prevents permission changes through the normal UI during play, not cheating by modified clients or spectators in rooms that allow viewing.


## App v3.8.17

Prevent vertically clipped lobby room descriptions by using a more comfortable line height and vertical padding, increasing the reserved row height to accommodate three complete lines, and constraining the grid column to the available width. Use ordinary single-line ellipsis for the wrapped own-room layout on narrow screens. Preserve the three-row reserved list and existing room behavior.


## App v3.8.18

Use the current board activity as the displayed mode: Variation and Replay override the underlying match, closed rooms use Replay, both forms of spectating use Spectating, live multiplayer uses Online, and human vs bot uses VS bot. Turn-link and Local 2-player remain unchanged. Derive the status-bar mode and browser title together; remove redundant Replay and Variation prefixes from event captions while retaining their explanatory tooltips and timeline labels. Returning to the latest position restores the underlying mode. No gameplay, save, visibility, or protocol changes.

## App v3.12.7

The vertical History sidebar shares the board with recorded replay and a tree of explored variations. Up/Down navigate visible rows; Left/Right follow the current line; Page Up/Page Down navigate round boundaries; Home/End navigate the current line. H toggles the sidebar. A completed game can be explored by choosing a minimax candidate or playing alternative moves directly on the board, manually or against a selected bot. Hypothetical rounds reuse recorded deals and inherit hypothetical victory markers. Deleting a branch removes its descendants without changing the recorded match.

A forced decision now means one distinct legal move by suit, for both actions and responses. Live play and interactive variations automatically execute such decisions while retaining the individual replay events and animations. Bot inference is unnecessary for these moves. The recorded game and portable codes remain unchanged.

Completed-match review trees, the active line, panel settings and cached reports are stored separately from the game autosave, keyed to the exact saved match. Reload reconstructs hypothetical states from their moves and recorded deals without restarting computation or playback. Temporary watching and cancellable waiting rooms preserve the prior match's review. Storage is browser-local and quota-limited; review trees are not part of exported game codes. Candidates open variations directly, with the detailed Match report preserved beside the selected analysis at desktop widths.

## App v3.13.0

History and Analysis are tabs in the existing 200px review sidebar. The board width and portrait fitting are unchanged. The position tab becomes available after game completion and evaluates the current decision (including a hypothetical one), rather than the recorded move that led to it. Analyze position runs exact round-local minimax and an optional observation-only judge, reusing an available cached match report at the same position where possible. Its two-column Candidates list stacks neural values below exact outcomes; sorting and direct variation exploration remain available. Candidates with an exact continuation add that line to the existing tree; if minimax is unresolved, selecting a legal candidate explores the move without claiming an exact continuation. The report below the board is the original recorded Match report with its own Analyze match settings and JSON export. The Add judge control and per-candidate export column are hidden/removed from the interface; the existing standalone continuation-export API remains available.

Position results and selected sidebar tab persist with the saved review, including hypothetical positions and temporary-room restoration. No computation or autoplay resumes merely from restoring a save. Position analysis does not alter recorded scores, match findings, game codes, or the real match.

The Analysis tab now contains the single shared judge selector for position analysis, the original Match report, and interactive variations. None keeps exact analysis enabled and plays both sides of an interactive variation manually. Expanding Match report starts the report automatically if it is not cached for the selected judge; a judge change refreshes an open report. Reports can finish while collapsed or be canceled, and cached reports and position results remain per judge. Selecting a candidate switches to History; Jump to stays in Analysis and pulses the recommended row.

Position analysis is continuous while the Analysis tab is open: uncached decisions are evaluated automatically, cached decisions display immediately, and navigation or hiding the tab cancels obsolete work. Evaluation pauses during autoplay and move animations and resumes at the settled position. The separate Match report still analyzes the original game only. The sidebar scroll resets to the recommendation when the position or judge changes.

Candidate selection keeps the Analysis tab open, while still adding the full continuation to History. The disposable review cache shares completed minimax results between judge versions and between position and match analysis. Version-2 saved analysis pools exact payloads, migrates v1 saves on read, and retains recent entries within a conservative 1.5 MiB UTF-16 budget; active results are preferred. The original match and variation tree are never evicted to make room for analysis. If the browser quota is tight the analysis budget shrinks further, and an essential save can reclaim the disposable analysis key. In-memory caches have separate bounded LRU limits.

Version 3 of the saved analysis cache compactly encodes decoded minimax candidates using four URL-safe ASCII characters per move plus four per candidate header. Move labels, suit groups, candidate keys, scores and outcome names are recovered on read; the complete original candidate payload is verified before compression, and nonstandard schemas fall back to JSON. Older v1/v2 caches remain readable. Exact solver/WASM, public analysis objects, JSON exports, game codes, variation trees and the existing storage budget are unchanged. Run node review-cache-test.cjs for storage regressions.

Phone portrait (viewport at most 600 CSS px wide and taller than wide) docks review below the unchanged board. History and post-match Analysis appear in two independently scrolling columns, with History spanning the full panel during unfinished games. The panel uses the remaining viewport height with a 200px minimum; Match report follows below it. Selecting a history row leaves the bottom panel open. Desktop and landscape retain their tabs and independent visibility preferences.

Short landscape layouts (601–1100 CSS px wide, at most 520px high) place player names and scores to the left of the existing card areas and a 2×2 action grid to their right. The board spans all three columns, saving the two separate player-rail rows. The header/status remain separate. The hand-width budget reserves both side columns, and short landscape hand sizing uses stable viewport height. No engine, replay, or animation DOM changes are needed.

Short landscape also docks the tabbed review panel beside the board (open by default), using a 160–200px responsive width, narrower name column and smaller gap between the piles to leave more room for cards. It has its own saved visibility preference, independent of portrait, desktop and other narrow viewports.

## App v3.17.19

Match report identifies the selected judge in the recommendation column heading. Select a recorded move by clicking anywhere on its row (the round/move button remains keyboard-accessible and outcome-certificate disclosures work independently). Switching browser or sidebar tabs preserves completed position analysis, including its sort and scroll state, when the position and judge are unchanged. Hidden tabs cancel pending position work, not completed results; position or judge changes still refresh as necessary.
