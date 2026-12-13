'use strict';
const path=require('path'),http=require('http'),fs=require('fs');
const root=path.resolve(__dirname,'..','..');
const mime={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.svg':'image/svg+xml','.mp3':'audio/mpeg'};
function server({isolation=true}={}){return new Promise(resolve=>{
 const s=http.createServer((q,r)=>{
  const name=decodeURIComponent(new URL(q.url,'http://localhost').pathname);
  const f=path.resolve(root,'.'+name);
  if(!f.startsWith(root+path.sep)){r.writeHead(404);r.end();return;}
  fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return;}
   const headers={'Content-Type':mime[path.extname(f)]||'application/octet-stream'};
   if(isolation){headers['Cross-Origin-Opener-Policy']='same-origin';headers['Cross-Origin-Embedder-Policy']='require-corp';}
   r.writeHead(200,headers);r.end(d);
  });
 });s.listen(0,'127.0.0.1',()=>resolve(s));
});}
module.exports={server};
