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
    function suitGroup(suits,{boxed=false,paired=false,tooltips=true}={}){
      const group=el("span","history-cards");
      if(boxed&&suits.length)group.classList.add("move-group");
      if(paired)group.classList.add("move-pair");
      for(const i of suits)group.append(counter(i,tooltips));
      return group;
    }
    function move(display,cls="",prefix="",{tooltips=true}={}){
      const node=el("span",cls);
      node.classList.add("move-display");
      node.append(el("span","",prefix+display.label));
      display.groups.forEach((g,i)=>{
        if(i)node.append(el("span","move-pair-divider","/"));
        node.append(suitGroup(g,{boxed:true,paired:display.groups.length>1,tooltips}));
      });
      return node;
    }
    function actionGlyph(action){
      const n=el("span","marker timeline-action");
      n.style.setProperty("--action-position",((action-1)*100/3)+"%");
      n.setAttribute("aria-hidden","true");return n;
    }
    // Shared notation for the candidate preview and the selectable board branch.
    function timelineLine(line,firstTurn,playerNumber,makeItem){
      const groups=[];let group=null,turn=firstTurn;
      line.forEach((l,i)=>{
        if(i&&l.action!==0)turn++;
        const b=makeItem(l,i,turn),p="P"+playerNumber(l.seat);
        if(l.action===0){
          b.classList.add("timeline-response");
          b.append(suitGroup(l.display.groups[0],{boxed:true,tooltips:false}),el("span","timeline-choice","→"),el("span","timeline-player",p));
          if(group)group.append(b);else groups.push(b);
        }else{
          group=el("span","timeline-turn");group.dataset.turn=turn;
          const m=move(l.display,"history-offer-move","",{tooltips:false});m.children[0].hidden=true;
          b.append(el("span","timeline-number",String(turn)),el("span","timeline-player",p),actionGlyph(l.action),m);
          group.append(b);groups.push(group);
        }
      });
      return groups;
    }
    return Object.freeze({suitGroup,move,actionGlyph,timelineLine});
  }
  root.HanamikojiMoveDisplay=Object.freeze({create});
  if(typeof module==="object"&&module.exports)module.exports=root.HanamikojiMoveDisplay;
})(globalThis);
