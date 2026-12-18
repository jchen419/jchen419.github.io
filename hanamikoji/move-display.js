"use strict";
// One visual notation for played and suggested moves. Suit groups contain
// suit indices (not physical card IDs); the caller supplies the existing
// accessible SVG counter renderer.
(function(root){
  function create(counter){
    function el(tag,cls,text){
      const n=document.createElement(tag);
      if(cls)n.className=cls;
      if(text!==undefined)n.textContent=text;
      return n;
    }
    function suitGroup(suits,{boxed=false,paired=false}={}){
      const group=el("span","history-cards");
      if(boxed&&suits.length)group.classList.add("move-group");
      if(paired)group.classList.add("move-pair");
      for(const i of suits)group.append(counter(i));
      return group;
    }
    function move(display,cls="",prefix=""){
      const node=el("span",cls);
      node.classList.add("move-display");
      node.append(el("span","",prefix+display.label));
      display.groups.forEach((g,i)=>{
        if(i)node.append(el("span","move-pair-divider","/"));
        node.append(suitGroup(g,{boxed:true,paired:display.groups.length>1}));
      });
      return node;
    }
    return Object.freeze({suitGroup,move});
  }
  root.HanamikojiMoveDisplay=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiMoveDisplay;
})(globalThis);
