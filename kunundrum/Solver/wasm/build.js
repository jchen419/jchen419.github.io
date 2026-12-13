'use strict';
// Builds one pthread-enabled Emscripten module. Requires an isolated HTTP(S) page.
const {spawnSync}=require('child_process'),fs=require('fs'),path=require('path');
const out=path.join(__dirname,'build');fs.mkdirSync(out,{recursive:true});
// Prevent obsolete generated worker files from surviving a toolchain upgrade.
for(const file of fs.readdirSync(out))if(/^kunsolve\./.test(file))fs.rmSync(path.join(out,file));
const args=['-O3','-std=c++17','-DNDEBUG','-fexceptions','-pthread',path.join(__dirname,'..','solver.cpp'),'-o',path.join(out,'kunsolve.js'),
 '-sMODULARIZE=1','-sEXPORT_NAME=createKunsolve','-sINVOKE_RUN=0','-sEXIT_RUNTIME=1',
 '-sENVIRONMENT=web,worker,node','-sEXPORTED_RUNTIME_METHODS=callMain,ccall,HEAPU8,PThread','-sEXPORTED_FUNCTIONS=_main,_kun_solve',
 '-sPTHREAD_POOL_SIZE=globalThis.KUN_PTHREAD_POOL_SIZE','-sPTHREAD_POOL_SIZE_STRICT=2',
 '-sALLOW_MEMORY_GROWTH=1','-sINITIAL_MEMORY=67108864','-sMAXIMUM_MEMORY=4294967296','-sSTACK_SIZE=4194304','-sDEFAULT_PTHREAD_STACK_SIZE=4194304'];
console.log('em++ '+args.join(' '));
const r=spawnSync('em++',args,{stdio:'inherit',shell:process.platform==='win32'});
if(r.error){console.error('Could not run em++ ('+r.error.message+'). Activate Emscripten first.');process.exit(1);}
if(r.status===0)require('./bundle.js').run();
process.exit(r.status===null?1:r.status);
