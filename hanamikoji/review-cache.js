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
  // Version 2 pools exact candidate arrays across judge-specific snapshots.
  // References retain only the recorded-move fields and classification.
  // Select the most recently used entries within a hard serialized budget.
  function pack(match,data,position,limit=budget){
    const out={version:2,match,data:{...data,entries:[]},position:{...position,entries:[]},exact:[]};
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
        // Cache only by complete minimax object; equal arrays may carry
        // different metadata. Content interning handles separate objects.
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
    if(raw?.version!==2||!Array.isArray(raw.exact)||!Array.isArray(raw.data?.entries)||!Array.isArray(raw.position?.entries))return null;
    function expand(d){
      const mm=d?.minimax;if(mm?.shared===undefined)return d;
      if(!Number.isInteger(mm.shared)||mm.shared<0||mm.shared>=raw.exact.length)throw Error("Invalid cached exact reference");
      const base=raw.exact[mm.shared];
      if(base?.status!=="checked"||!Array.isArray(base.candidates))throw Error("Invalid cached exact result");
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
