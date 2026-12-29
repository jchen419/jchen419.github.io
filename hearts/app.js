'use strict';
const E=Hearts,$=id=>document.getElementById(id),names=['South','West','North','East'],directions=['Hold','Left','Across','Right'],suits=['♣','♦','♠','♥'],ranks='23456789TJQKA';
let game,controllers,dealRng,botRng,human=-1,paused=false,timer=null,selection=[],lastTrick=null,roundLog=[],passedNotice=false;
let neural=null,neuralError='Weights missing. Run neural/export-weights.py with your trained checkpoint.';
try{if(globalThis.HeartsWeights!=null)neural=HeartsNeural.load(globalThis.HeartsWeights);}catch(e){neuralError=e.message;}
const neuralLabel=neural?'Neural v0.1 · '+BigInt(neural.meta.games).toLocaleString()+' matches':'Neural unavailable · '+neuralError;
const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
const cardName=c=>({T:'10',J:'Jack',Q:'Queen',K:'King',A:'Ace'}[ranks[E.rank(c)]]||ranks[E.rank(c)])+' of '+['clubs','diamonds','spades','hearts'][E.suit(c)];
function card(c,click,disabled=false,selected=false,received=false){
  const x=node(click?'button':'span',undefined,'card'+(E.suit(c)%2?' red':'')+(selected?' selected':'')+(received?' received':''));
  const value=ranks[E.rank(c)]==='T'?'10':ranks[E.rank(c)],symbol=suits[E.suit(c)],face=node('span',undefined,'card-face');
  for(const cls of ['card-corner','card-corner bottom']){const corner=node('span',undefined,cls);corner.append(node('span',value),node('span',symbol));face.append(corner);}
  face.append(node('span',symbol,'card-pip'));face.setAttribute('aria-hidden','true');x.append(face);x.title=cardName(c);x.setAttribute('aria-label',cardName(c));
  if(click){x.type='button';x.disabled=disabled;x.onclick=click;if(game.phase==='pass')x.setAttribute('aria-pressed',String(selected));}return x;
}
function backCard(){const x=node('span',undefined,'card back');x.append(node('span',undefined,'card-face'));x.setAttribute('aria-label','Face-down card');return x;}
function cancel(){if(timer!==null){clearTimeout(timer);timer=null;}}
function start(){
  const cs=names.map((_,p)=>$('controller'+p).value),hs=cs.flatMap((c,p)=>c==='human'?[p]:[]),seed=Number($('seed').value);
  if(hs.length>1){$('error').textContent='Choose at most one human seat; use zero for spectator mode.';return;}
  if(!Number.isInteger(seed)||seed<1||seed>4294967295){$('error').textContent='Enter an integer seed from 1 to 4294967295.';return;}
  if(cs.includes('neural')&&!neural){$('error').textContent='Cannot start neural match: '+neuralError;return;}
  $('player-settings').open=false;cancel();$('error').textContent='';controllers=cs;human=hs.length?hs[0]:-1;dealRng=new E.Rng(seed);botRng=names.map((_,p)=>new E.Rng((seed^Math.imul(p+1,0x9e3779b9))>>>0));
  game=new E.Game();paused=false;roundLog=[];nextRound();
}
function nextRound(){if(game.phase!=='between')return;cancel();selection=[];lastTrick=null;passedNotice=false;game.start(E.deal(dealRng));render();schedule();}
function apply(c){
  if(game.phase==='pass'){game.act(c);if(game.phase==='play'){passedNotice=human>=0;selection=[];}}
  else {const before=game.observe(game.actor),oldScores=game.scores.slice();game.act(c);if(game.seats[game.seats.length-1]===human)passedNotice=false;
    if(before.n===3){const cards=before.trick.concat(c),leader=(game.history.length?game.seats[game.seats.length-4]:0),winner=(leader+E.winningIndex(cards))%4;lastTrick={cards,leader,winner,points:cards.reduce((a,x)=>a+E.penalty(x),0)};
      if(game.phase!=='play')roundLog.push({round:game.round+1,raw:game.raw.slice(),scores:game.scores.slice(),delta:game.scores.map((v,p)=>v-oldScores[p])});}
  }
}
function advance(){
  cancel();if(lastTrick){lastTrick=null;render();schedule();return;}
  if(game.phase==='between'||game.phase==='end'||game.actor===human)return;
  const p=game.actor,o=game.observe(p);let c;
  try{c=controllers[p]==='neural'?neural.choose(o):controllers[p]==='random'?E.randomCard(o,botRng[p]):E.heuristic(o);}
  catch(e){paused=true;$('error').textContent='Bot decision failed: '+e.message+' (match paused; no fallback).';render();return;}
  apply(c);render();schedule();
}
function schedule(){cancel();if(paused||$('help-dialog').open)return;if(lastTrick||((game.phase==='pass'||game.phase==='play')&&game.actor!==human)){const ms=Number($('speed').value);timer=setTimeout(advance,lastTrick?Math.max(500,ms*2):ms);}}
function choose(c){
  if(lastTrick||game.actor!==human)return;
  if(game.phase==='pass'){if(selection.includes(c))selection=selection.filter(x=>x!==c);else if(selection.length<3)selection.push(c);render();return;}
  if(!E.legal(game.observe(human)).includes(c))return;apply(c);render();schedule();
}
function render(){
  const terminal=game.phase==='end',win=E.winners(game.scores),canHuman=!lastTrick&&game.actor===human&&human>=0,pass=game.phase==='pass';
  $('round').textContent='Round '+(game.round+1)+' · '+(pass?'Pass '+directions[game.direction].toLowerCase():'Tricks '+game.tricks+'/13')+' · '+directions[game.direction]+' pass';$('broken').textContent='Hearts '+(game.broken?'broken':'unbroken');$('mode').textContent=human<0?'Spectator · all hands visible':'Playing '+names[human];
  for(let p=0;p<4;p++){const o=game.observe(p),visible=human<0||human===p,el=$('seat'+p);el.replaceChildren();el.classList.toggle('active',!lastTrick&&game.actor===p);const info=node('div',undefined,'seat-info'),title=node('div',names[p]+(win.includes(p)?' ★':''),'seat-title'+(win.includes(p)?' winner':''));title.append(node('span',controllers[p]==='neural'?'Neural v0.1':controllers[p],'seat-controller'));const meta=node('div',undefined,'seat-meta');meta.append(node('span',game.scores[p]+' total'),node('span',game.raw[p]+' captured'));info.append(title,meta);el.append(info);
    const hand=node('div',undefined,'hand'),allowed=canHuman&&p===human?E.legal(o):[];
    for(const c of o.hand){
      const slot=node('div',undefined,'hand-slot');
      if(visible){const interactive=p===human;slot.append(card(c,interactive?()=>choose(c):null,interactive&&(!allowed.includes(c)||(pass&&selection.length===3&&!selection.includes(c))),p===human&&selection.includes(c),p===human&&passedNotice&&o.received.includes(c)));}
      else slot.append(backCard());
      hand.append(slot);
    }el.append(hand);
  }
  const t=$('trick');t.replaceChildren();const cards=lastTrick?lastTrick.cards:game.trick,leader=lastTrick?lastTrick.leader:game.leader;
  for(let p=0;p<4;p++){const slot=node('div',undefined,'trick-slot t'+p),i=(p-leader+4)%4;if(leader>=0&&i<cards.length)slot.append(card(cards[i]),node('div',names[p]));t.append(slot);}
  let msg;if(lastTrick)msg=names[lastTrick.winner]+' takes the trick ('+lastTrick.points+' points).';else if(terminal)msg=win.map(p=>names[p]).join(' & ')+(win.length>1?' share the victory!':' wins!');else if(game.phase==='between')msg='Round complete. '+(game.raw.includes(26)?names[game.raw.indexOf(26)]+' shot the moon!':'Ready for the next deal.');else if(pass)msg=canHuman?'Select three cards to pass '+directions[game.direction].toLowerCase()+' ('+selection.length+'/3).':names[game.actor]+' is selecting cards.';else msg=(passedNotice?'Pass received (outlined cards). ':'')+(canHuman?'Your turn — choose a legal card.':names[game.actor]+' to play.');
  $('status').textContent=msg;$('confirm').hidden=!(canHuman&&pass);$('confirm').disabled=selection.length!==3;$('next').hidden=game.phase!=='between'||!!lastTrick;
  $('pause').textContent=paused?'Resume':'Pause';$('step').disabled=!lastTrick&&(game.actor<0||game.actor===human);$('pause').disabled=terminal&&!lastTrick;
  const history=$('history');history.replaceChildren();if(!roundLog.length){history.append(node('p','Scores appear after the first round.'));}else{const table=node('table'),head=node('tr');for(const v of ['Round',...names])head.append(node('th',v));const th=node('thead');th.append(head);table.append(th);const body=node('tbody');for(const row of roundLog){const tr=node('tr');tr.append(node('td',String(row.round)+(row.raw.includes(26)?' ☾':'')));row.scores.forEach((v,p)=>{const td=node('td');td.append(node('span',String(v),'score-value'),node('span','('+(row.delta[p]>=0?'+':'')+row.delta[p]+')','score-delta'));tr.append(td);});body.append(tr);}table.append(body);history.append(table);}
}
names.forEach((name,p)=>{const label=node('label',name),s=node('select');s.id='controller'+p;for(const c of ['human','heuristic','random','neural']){const opt=node('option',c);opt.value=c;s.append(opt);}s.value=p===0?'human':'heuristic';label.append(s);$('controllers').append(label);});
$('help').onclick=()=>{cancel();$('help-dialog').showModal();};$('help-dialog').onclose=schedule;
$('neural-status').textContent=neuralLabel;
$('seed').value=String(crypto.getRandomValues(new Uint32Array(1))[0]||1);$('new').onclick=start;$('speed').onchange=schedule;$('pause').onclick=()=>{paused=!paused;render();schedule();};$('step').onclick=()=>{paused=true;advance();render();};$('confirm').onclick=()=>{if(game.phase!=='pass'||game.actor!==human||selection.length!==3)return;for(const c of selection.slice())apply(c);selection=[];render();schedule();};$('next').onclick=nextRound;start();
