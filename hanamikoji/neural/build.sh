#!/bin/sh
# Run from any directory with an activated Emscripten SDK (emcc/em++ on PATH).
set -eu
cd "$(dirname "$0")"
"${EMXX:-em++}" -std=c++17 -O3 -ffp-contract=off -fexceptions wasm.cpp --no-entry \
  -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_NAME=createHanamikojiNeural -sENVIRONMENT=web,worker,node \
  -sDISABLE_EXCEPTION_CATCHING=0 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sFILESYSTEM=0 \
  -sEXPORTED_FUNCTIONS='["_hana_load_weights","_hana_decide","_hana_analyze","_hana_error","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["ccall","HEAPU8"]' -o solver.js
printf '%s\n' 'Built neural/solver.js (embedded WASM)'
# Exercise the actual compiled module rather than only a mocked adapter.
if command -v node >/dev/null 2>&1; then
  node smoke-test.cjs
else
  printf '%s\n' 'Node unavailable; run node neural/smoke-test.cjs before deploying.' >&2
fi
