"use strict";
// The original decisions and explored continuations share a completed-round
// tree. Canonical suit keys deduplicate equivalent moves, including choices.
(function(root){
  const E=()=>root.Hanamikoji,A=()=>root.HanamikojiAnalysis;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const actor=s=>s.phase==="act"?s.turn:s.phase==="choose"?1-s.pending.actor:null;
  function create(match,record){
    const recorded=new Map(),nodes=new Map();
    let serial=0,revision=0;
    function make(parent,props){
      const node={id:++serial,treeRound:record.round,parent,children:[],preferred:null,collapsed:false,...props};
      nodes.set(node.id,node);
      if(parent){parent.children.push(node);if(!parent.preferred)parent.preferred=node;}
      return node;
    }
    function played(s,event){
      if(event.kind==="choice")return s.pending.groups.findIndex(g=>g.length===event.taken.length&&g.every((id,i)=>id===event.taken[i]));
      return {action:event.action,cards:event.kind==="hidden"?(event.action===1?record.secret:record.discard)[event.player].slice():event.groups.flat()};
    }
    let prev=null;
    for(const at of match.replay.locations().filter(p=>p.round===record.round)){
      const f=match.replay.get(at.round,at.step,0,false),event=record.events[at.step-1];
      const state=actor(f.human)!==null?root.HanamikojiMinimax.capture(match,record,at.step).state:null;
      const key=event?.kind==="score"?"score":event?A().key(E().view(prev.state,actor(prev.state)),played(prev.state,event)):null;
      prev=make(prev,{round:at.round,step:at.step,recorded:true,state,key});
      recorded.set(at.step,prev);
    }
    const start=recorded.get(0);
    function append(parent,move,context=null,source="manual"){
      if(!parent?.state||actor(parent.state)===null)throw Error("Variation has no further decision");
      const p=actor(parent.state),v=E().view(parent.state,p),key=A().key(v,move);
      const existing=parent.children.find(n=>n.key===key);
      if(existing)return {node:existing,created:false};
      const state=clone(parent.state),display=A().moveDisplay(v,move),action=typeof move==="number"?0:move.action;
      if(action===0)E().choose(state,p,move);else E().play(state,p,action,move.cards);
      const node=make(parent,{round:state.round,step:state.events.length,eventStep:parent.state.events.length+1,recorded:false,state,key,line:{seat:p,action,display},context,source});
      revision++;
      return {node,created:true};
    }
    // Reuse the actual next deal, but never its recorded ownership state.
    // The child belongs to this tree even though its game round differs.
    function nextRound(parent,deal,context){
      if(!parent?.state||parent.state.phase!=="roundEnd"||deal.round!==parent.round+1||
          deal.phase!=="act"||deal.events.length!==0||deal.starter!==1-parent.state.starter)throw Error("Invalid recorded continuation deal");
      const key="round:"+deal.round,existing=parent.children.find(n=>n.key===key);
      if(existing)return {node:existing,created:false};
      const state=clone(deal);state.owners=parent.state.owners.slice();
      const node=make(parent,{round:state.round,step:0,eventStep:0,recorded:false,state,key,line:null,context,source:"deal"});
      revision++;
      return {node,created:true};
    }
    function addLine(origin,line,context){
      let parent=origin;const path=[origin];
      for(const l of line){
        if(!parent.state||actor(parent.state)!==l.seat)throw Error("Variation actor changed");
        const v=E().view(parent.state,l.seat),wanted=JSON.stringify(l.display);
        const m=A().legal(v).find(m=>JSON.stringify(A().moveDisplay(v,m))===wanted);
        if(m===undefined)throw Error("Variation move unavailable");
        parent=append(parent,m,context,"minimax").node;path.push(parent);
      }
      if(parent.recorded&&parent.preferred?.key==="score")path.push(parent.preferred);
      return path;
    }
    // Only hypothetical nodes can be removed. Repair the surviving parent's
    // preferred child, and remove every descendant from the identity map.
    function remove(node){
      if(!node||node.recorded||nodes.get(node.id)!==node||!node.parent)return null;
      const parent=node.parent;
      parent.children=parent.children.filter(child=>child!==node);
      if(parent.preferred===node)parent.preferred=parent.children[0]??null;
      function erase(n){for(const child of n.children)erase(child);nodes.delete(n.id);}
      erase(node);revision++;
      return parent;
    }
    function ancestors(node){const out=[];for(let n=node;n;n=n.parent)out.unshift(n);return out;}
    function prefer(node){for(let n=node;n?.parent;n=n.parent)n.parent.preferred=n;}
    function tail(node){const out=[];for(let n=node;n;n=n.preferred)out.push(n);return out;}
    function path(origin,node){
      const prefix=ancestors(node),i=prefix.indexOf(origin);
      if(i<0)throw Error("Variation is outside its origin");
      return prefix.slice(i).concat(tail(node).slice(1));
    }
    return Object.freeze({start,recorded,nodes,append,nextRound,addLine,remove,ancestors,prefer,tail,path,actor,get revision(){return revision;}});
  }
  root.HanamikojiVariationTree=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiVariationTree;
})(globalThis);
