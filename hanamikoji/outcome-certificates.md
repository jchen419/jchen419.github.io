# Adversarial outcome certificates (experimental CLI)

Run from this directory:

    node outcome-certificates.js "3.HTkzMcRg5BiMola-A1wIEDoChYJM5VVa_w"
    node outcome-certificates.js GAME_CODE --round 1 --step 10 --worlds 2048 --nodes 100000 --oracle-nodes 20000
    node outcome-certificates-test.cjs

Each recorded decision in completed rounds is evaluated from its acting player's original observation. For each suit-distinct candidate, win and survival (win or continuation) are independently labeled proven, disproven, or unresolved. A budget cutoff is never a proof. The limits control enumeration size (default 256), adversarial transition count per candidate/target (5000), and separate perfect-information transition count per candidate/target (1500). Actual revealed information is used only as a feasible counterexample or an additional world if enumeration was truncated. No behavioral probabilities, expected utilities, or future-round values are used.

The one-sided sure-outcome search branches over all legal opponent responses, merging worlds sharing the same next observation before choosing a common own move. Perfect-information minimax can refute a guarantee, not prove one. A partial set of feasible worlds can likewise refute but cannot certify a guarantee. This is not an equilibrium solver. Suit-equivalent physical cards, canonical ordering of offers, and inert discarded/unused assignments are collapsed. No behavioral inference from past choices is imposed.

This module is independent of frozen v0.4 and other gameplay bots. It uses the canonical engine and replay decoder, and follows v0.4's observation/world-enumeration approach without altering any bot. The existing final-decision proof and browser UI are unchanged. Incomplete rounds are skipped. The CLI is experimental: early-round world counts can be enormous, and exhaustive strategy search may remain unresolved even at much larger budgets. The returned statuses are existence/refutation results, not serialized strategy trees.
