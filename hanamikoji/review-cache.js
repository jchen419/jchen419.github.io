"use strict";
// Disposable analysis only. The game and explored tree are saved separately.
(function(root){
  const budget=1536*1024,memoryBudget=4*1024*1024;
  const bytes=s=>2*s.length; // Conservative UTF-16 storage accounting.
  let last=0;
  const tick=()=>last=Math.max(Date.now(),last+1);
  const timestamp=n=>Number.isFinite(n)&&n>=0?Math.min(n,Date.now()+1000000):0;
  function lru({limit=memoryBudget,maxEntries=512,weight=x=>bytes(JSON.stringify(x))}={}){
    const map=new Map();let total=0;
    function remove(k){const e=map.get(k);if(e){total-=e.size;map.delete(k);return true;}return false;}
    function set(k,value,used=tick()){
      remove(k);used=timestamp(used);last=Math.max(last,used);
      const size=weight(value);map.set(k,{value,size,used});total+=size;
      // An oversized current result may remain usable in this session,
      // but cannot force the persisted cache over its separate limit.
      while(map.size>1&&(total>limit||map.size>maxEntries)){
        let oldest=null;for(const [key,e] of map)if(key!==k&&(!oldest||e.used<oldest[1].used))oldest=[key,e];
        if(!oldest)break;remove(oldest[0]);
      }
    }
    function get(k,touch=true){const e=map.get(k);if(e&&touch)e.used=tick();return e?.value;}
    function* entries(){for(const [k,e] of map)yield [k,e.value];}
    return {get,set,delete:remove,clear(){map.clear();total=0;},used:k=>map.get(k)?.used??0,entries,[Symbol.iterator]:entries,get size(){return map.size;},get bytes(){return total;}};
  }
  function exactBase(mm){
    const {playedKey,played,classification,...base}=mm;
    return base;
  }
  function classify(base,playedKey){
    if(!playedKey&&!base)return null;
    if(!base||base.status!=="checked")return null;
    const played=playedKey==null?null:base.candidates.find(c=>c.key===playedKey);
    if(playedKey!=null&&!played)return null;
    const {best,counts}=base;
    const classification=played&&played.value<best?(best===1?"missed-win":"avoidable-loss"):
      best===1&&counts.win===1?"unique-win":best===0&&counts.continue===1?"unique-survival":best===-1?"all-lose":played?"optimal":"position";
    return {...base,...(played?{playedKey,played:played.value}:{}),classification};
  }
  function solverCache(factory,{limit=memoryBudget}={}){
    const cache=lru({limit}),M=()=>root.HanamikojiMinimax;
    const key=position=>M().input(position).join(",");
    function remember(position,mm){
      if(mm?.status!=="checked"||!Array.isArray(mm.candidates)||!mm.candidates.length||!mm.counts||![-1,0,1].includes(mm.best))return;
      // Incomplete/unavailable/canceled solves are not cached as exact.
      const s=position.state,p=s.phase==="choose"?1-s.pending.actor:s.turn,v=root.Hanamikoji.view(s,p),A=root.HanamikojiAnalysis;
      const legal=new Set(A.legal(v).map(m=>A.key(v,m)));
      if(mm.candidates.length!==legal.size||!mm.candidates.every(c=>legal.delete(c.key)&&c.line?.length&&Array.isArray(c.scores)))return;
      const k=key(position);if(!cache.get(k,false))cache.set(k,exactBase(mm));
    }
    function client(){
      let underlying=null,closed=false;
      return {async solve(position,playedKey){
        if(closed)return {status:"unresolved",reason:"Canceled"};
        const cached=classify(cache.get(key(position)),playedKey);
        if(cached)return cached;
        underlying??=factory();
        if(!underlying)return {status:"unavailable",reason:"Minimax unavailable"};
        const result=await underlying.solve(position,playedKey);
        if(!closed)remember(position,result);
        return result;
      },close(){if(!closed){closed=true;underlying?.close();underlying=null;}}};
    }
    return {client,remember,clear:()=>cache.clear()};
  }
  // Storage-only transform of decoded minimax results. Each 24-bit word
  // occupies four URL-safe ASCII characters. Header: length (4), value+1
  // (2), winner (2), seven ternary owners (12). Move: action (3), seat (1),
  // four suits (3 each; 7=padding), draw (4; 0..13=seat*7+suit, 14=none).
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const labels=["Take","Secret","Trade-off","Gift","Competition"];
  const check=ok=>{if(!ok)throw Error("Invalid compact minimax candidates");};
  const word=n=>alphabet[(n>>>18)&63]+alphabet[(n>>>12)&63]+alphabet[(n>>>6)&63]+alphabet[n&63];
  const readWord=(s,i)=>(alphabet.indexOf(s[i])<<18)|(alphabet.indexOf(s[i+1])<<12)|(alphabet.indexOf(s[i+2])<<6)|alphabet.indexOf(s[i+3]);
  const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
  const ownerCode=o=>o===null?0:o===0?1:o===1?2:-1;
  const outcome=v=>v===1?"Win":v===0?"Continue":"Loss";
  const moveKey=(action,groups)=>(action===0?"take":action)+":"+(action===4?groups.map(g=>g.join(",")).sort().join("|"):groups[0].join(","));
  function decodeCandidates(encoded){
    check(typeof encoded==="string"&&encoded.length%4===0&&encoded.length<=168*13*4&&/^[A-Za-z0-9_-]*$/.test(encoded));
    const candidates=[];
    let i=0;
    while(i<encoded.length){
      const header=readWord(encoded,i);i+=4;
      const length=header&15,value=((header>>>4)&3)-1,w=(header>>>6)&3;
      let packedOwners=header>>>8;
      check(integer(length,1,12)&&integer(value,-1,1)&&w<=2&&packedOwners<2187&&i+4*length<=encoded.length&&candidates.length<168);
      const owners=Array.from({length:7},()=>{const o=packedOwners%3;packedOwners=Math.floor(packedOwners/3);return o===0?null:o-1;});
      const line=[];
      for(let j=0;j<length;j++,i+=4){
        const n=readWord(encoded,i),action=n&7,seat=(n>>>3)&1,draw=(n>>>16)&15;
        check(action<=4&&draw<=14&&n<(1<<20));
        const slots=Array.from({length:4},(_,k)=>(n>>>(4+3*k))&7);
        const size=slots.indexOf(7),cards=size<0?slots:slots.slice(0,size);
        check(slots.slice(cards.length).every(x=>x===7)&&(action===0?cards.length===1||cards.length===2:cards.length===action));
        const groups=action===4?[cards.slice(0,2),cards.slice(2)]:[cards];
        line.push({seat,action,display:{label:labels[action],groups},draw:draw===14?null:{seat:Math.floor(draw/7),suit:draw%7}});
      }
      const first=line[0];
      candidates.push({key:moveKey(first.action,first.display.groups),display:first.display,value,outcome:outcome(value),line,scores:root.Hanamikoji.score(owners),owners,winner:w===0?null:w-1});
    }
    return candidates;
  }
  // Verify the complete decoded payload. Any new or nonstandard schema
  // falls back to JSON rather than dropping fields or changing results.
  function equal(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
  }
  const candidateEncoding=new WeakMap();
  function encodeCandidates(candidates){
    if(candidateEncoding.has(candidates))return candidateEncoding.get(candidates);
    let encoded="";
    try{
      check(candidates.length<=168);
      for(const c of candidates){
        check(integer(c.value,-1,1)&&ownerCode(c.winner)>=0&&Array.isArray(c.owners)&&c.owners.length===7&&c.owners.every(o=>ownerCode(o)>=0)&&Array.isArray(c.line)&&integer(c.line.length,1,12));
        const owners=c.owners.reduce((n,o,j)=>n+ownerCode(o)*3**j,0);
        encoded+=word(c.line.length|((c.value+1)<<4)|(ownerCode(c.winner)<<6)|(owners<<8));
        for(const l of c.line){
          check(integer(l.seat,0,1)&&integer(l.action,0,4)&&Array.isArray(l.display?.groups));
          const cards=l.display.groups.flat();
          check(cards.length<=4&&cards.every(s=>integer(s,0,6))&&(l.action===0?cards.length===1||cards.length===2:cards.length===l.action));
          const draw=l.draw===null?14:integer(l.draw?.seat,0,1)&&integer(l.draw?.suit,0,6)?l.draw.seat*7+l.draw.suit:-1;
          check(draw>=0);
          const suits=Array.from({length:4},(_,j)=>cards[j]??7).reduce((n,s,j)=>n|(s<<(4+3*j)),0);
          encoded+=word(l.action|(l.seat<<3)|suits|(draw<<16));
        }
      }
      check(equal(candidates,decodeCandidates(encoded)));
      if(JSON.stringify(encoded).length>=JSON.stringify(candidates).length)encoded=candidates;
    }catch{encoded=candidates;}
    candidateEncoding.set(candidates,encoded);return encoded;
  }
  function candidateCounts(candidates){
    const counts={win:0,continue:0,loss:0};
    for(const c of candidates)if(c.value===1)counts.win++;else if(c.value===0)counts.continue++;else if(c.value===-1)counts.loss++;
    return counts;
  }
  function consistent(base,candidates){
    return candidates.length>0&&new Set(candidates.map(c=>c.key)).size===candidates.length&&equal(candidateCounts(candidates),base.counts)&&Math.max(...candidates.map(c=>c.value))===base.best;
  }
  // Version 3 pools compact exact candidate arrays across judge snapshots.
  // References retain only the recorded-move fields and classification.
  // Select the most recently used entries within a hard serialized budget.
  function pack(match,data,position,limit=budget){
    const out={version:3,match,data:{...data,entries:[]},position:{...position,entries:[]},exact:[]};
    let size=bytes(JSON.stringify(out));
    if(size>limit)return null;
    const interned=new Map(),byObject=new WeakMap();
    const tasks=[
      ...data.entries.map(entry=>({kind:"report",entry,used:entry[2]??0,priority:entry[0]===(data.primary==="none"?"":data.primary)?1:0})),
      ...position.entries.map(entry=>({kind:"position",entry,used:entry.used??0,priority:position.selected===entry.treeRound+":"+entry.id+":"+entry.judge?2:0}))
    ].sort((a,b)=>b.priority-a.priority||b.used-a.used);
    for(const task of tasks){
      const additions=[],pending=new Map();
      function ref(d){
        const mm=d.minimax;
        if(mm?.status!=="checked"||!Array.isArray(mm.candidates))return d;
        const base=exactBase(mm);
        if(consistent(base,mm.candidates))base.candidates=encodeCandidates(mm.candidates);
        // Content interning shares results across judge versions.
        let encoded=byObject.get(mm);
        if(!encoded){encoded=JSON.stringify(base);byObject.set(mm,encoded);}
        let index=interned.get(encoded)??pending.get(encoded);
        if(index===undefined){index=out.exact.length+additions.length;pending.set(encoded,index);additions.push({encoded,base});}
        const {classification,playedKey,played}=mm;
        return {...d,minimax:{shared:index,classification,...(playedKey!==undefined?{playedKey,played}:{})}};
      }
      const e=task.entry,entry=task.kind==="report"?[e[0],{...e[1],decisions:e[1].decisions.map(ref)},e[2]??0]:{...e,result:ref(e.result)};
      const cost=bytes(JSON.stringify(entry))+2+additions.reduce((n,x)=>n+bytes(x.encoded)+2,0);
      if(size+cost>limit)continue;
      size+=cost;
      for(const {encoded,base} of additions){interned.set(encoded,out.exact.length);out.exact.push(base);}
      (task.kind==="report"?out.data:out.position).entries.push(entry);
    }
    const encoded=JSON.stringify(out);
    return bytes(encoded)<=limit?encoded:null;
  }
  function unpack(raw){
    if(raw?.version===1)return raw;
    if(![2,3].includes(raw?.version)||!Array.isArray(raw.exact)||!Array.isArray(raw.data?.entries)||!Array.isArray(raw.position?.entries))return null;
    // Decode each shared result only once. Invalid data is disposable.
    const decoded=new Map();
    function baseAt(index){
      if(decoded.has(index))return decoded.get(index);
      const base=raw.exact[index];
      if(base?.status!=="checked")throw Error("Invalid cached exact result");
      let result=base;
      if(raw.version===3&&typeof base.candidates==="string"){
        const candidates=decodeCandidates(base.candidates);
        check(consistent(base,candidates));result={...base,candidates};
      }else if(!Array.isArray(base.candidates))throw Error("Invalid cached exact result");
      decoded.set(index,result);return result;
    }
    function expand(d){
      const mm=d?.minimax;if(mm?.shared===undefined)return d;
      if(!Number.isInteger(mm.shared)||mm.shared<0||mm.shared>=raw.exact.length)throw Error("Invalid cached exact reference");
      const base=baseAt(mm.shared);
      const {classification,playedKey,played}=mm;
      return {...d,minimax:{...base,classification,...(playedKey!==undefined?{playedKey,played}:{})}};
    }
    const entries=[],positions=[];
    for(const e of raw.data.entries)try{entries.push([e[0],{...e[1],decisions:e[1].decisions.map(expand)},e[2]]);}catch{}
    for(const e of raw.position.entries)try{positions.push({...e,result:expand(e.result)});}catch{}
    return {version:1,match:raw.match,data:{...raw.data,entries},position:{...raw.position,entries:positions}};
  }
  const api=Object.freeze({budget,bytes,lru,solverCache,pack,unpack});
  root.HanamikojiReviewCache=api;
  if(typeof module==="object"&&module.exports)module.exports=api;
})(globalThis);
