# Hanamikoji / 21 Flowers

A standalone, dependency-free browser prototype of the original base game by Kota Nakayama. Open `index.html` or serve the folder with any static HTTP server. No backend, build step, account, or network dependencies required. The local portrait sprite is derived from the supplied reference screenshots.

## Files

- `index.html`, `style.css`, `app.js`: responsive interface and human/bot turn orchestration.
- `engine.js`: rules, legal move generation, scoring, round transitions, and player-specific observations. Cards are unique integer IDs mapped to seven suits. Player 0 is the human; player 1 is the bot. Engine methods mutate the current round; `nextRound` returns a fresh state.
- `bot.js`: baseline heuristic, not a solved strategy. It enumerates distinct legal moves and pairings, scores approximate majority expectations using visible cards and its own hand, and considers the opponent's best response to offers. It only receives `engine.view(state, player)`, not the full state.
- `test.cjs`: deterministic rules and self-play smoke test; run `node test.cjs` in this folder.

## Future AI work

Build a stronger policy against the same observation interface, add head-to-head benchmarking with matched seeds and side swapping, then explore hidden-state sampling, rollouts, information-set search, or offline self-play. The current heuristic models unknown cards independently and is not calibrated; no playing-strength claim is made.

The seven portraits in `portraits.webp` retain the reference screenshot's native 108 × 154 pixels per card, with light sharpening and high-quality WebP encoding. `items.webp` contains the seven distinct gift cards (scroll, flute, fan, shamisen, umbrella, tea set, flowers), and `actions.webp` contains the four illustrated action tiles. All sprites are ordered to match the engine and derived from the supplied screenshots. No artificial labels are overlaid on the artwork. Action icons retain accessible names and hover descriptions; spent actions are desaturated. The original white favor token (`favor.webp`) sits at the top, center, or bottom of each portrait. Each visible gift is represented by a matching colored number disc from `counters.webp`, also used in the chronological history. `back.webp` is the miniature card back for opponent secrets and discards; secrets and discards are revealed at scoring, but discards do not affect scoring. Both remain hidden from the other player's observation until the round ends. The native dark theme is inspired by the supplied cover's snowy night palette. The responsive layout fits within the viewport, with a two-column layout in short landscape windows and an internal scroll fallback for exceptionally short screens. Rules and match history open in dialogs; history opens at the newest entry and completed round observations remain in memory until a new game is started or the page is refreshed.
