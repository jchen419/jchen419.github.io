# Hanamikoji / 21 Flowers

A standalone, dependency-free browser prototype of the original base game by Kota Nakayama. Open `index.html` or serve the folder with any static HTTP server. No backend, build step, account, or network dependencies required. The local portrait sprite is derived from the supplied reference screenshots.

## Files

- `index.html`, `style.css`, `app.js`: responsive interface and human/bot turn orchestration.
- `engine.js`: rules, legal move generation, scoring, round transitions, and player-specific observations. Cards are unique integer IDs mapped to seven suits. Player 0 is the human; player 1 is the bot. Engine methods mutate the current round; `nextRound` returns a fresh state.
- `bot.js`: baseline heuristic, not a solved strategy. It enumerates distinct legal moves and pairings, scores approximate majority expectations using visible cards and its own hand, and considers the opponent's best response to offers. It only receives `engine.view(state, player)`, not the full state.
- `test.cjs`: deterministic rules and self-play smoke test; run `node test.cjs` in this folder.

## Future AI work

Build a stronger policy against the same observation interface, add head-to-head benchmarking with matched seeds and side swapping, then explore hidden-state sampling, rollouts, information-set search, or offline self-play. The current heuristic models unknown cards independently and is not calibrated; no playing-strength claim is made.

The seven portraits are arranged left-to-right in `portraits.webp`. The interface uses CSS sprite positions and matching numbered labels for character and item cards until individual item artwork is available. Favor blossoms sit at the top, center, or bottom of the character card according to ownership. Rules and match history open in dialogs to keep the board compact. Completed round observations remain in memory until a new game is started or the page is refreshed; opponent discards and the set-aside card are never exposed.
