"use strict";
// Keep the local-file script byte-identical to the worker's WASM asset.
const fs=require("node:fs"),path=require("node:path");
const b64=fs.readFileSync(path.join(__dirname,"solver.wasm")).toString("base64");
const source="// Generated from solver.wasm by embed.cjs; do not edit.\n\"use strict\";\nglobalThis.HanamikojiMinimaxWasmBase64 =\n"+b64.match(/.{1,100}/g).map(x=>'  "'+x+'"').join(" +\n")+";\n";
fs.writeFileSync(path.join(__dirname,"solver-bytes.js"),source);
