'use strict';
const E=Hearts,$=id=>document.getElementById(id),names=['South','West','North','East'],directions=['Hold','Left','Across','Right'],suits=['♣','♦','♠','♥'],ranks='23456789TJQKA';
let game,controllers,dealRng,botRng,human=-1,paused=false,timer=null,selection=[],lastTrick=null,roundLog=[],passedNotice=false,historyOffset=0;
let neural=null,neuralError='Weights missing. Run neural/export-weights.py with your trained checkpoint.';
try{if(globalThis.HeartsWeights!=null)neural=HeartsNeural.load(globalThis.HeartsWeights);}catch(e){neuralError=e.message;}
const neuralLabel=neural?'Neural v0.1 · '+BigInt(neural.meta.games).toLocaleString()+' matches':'Neural unavailable';
const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
const playerName=p=>p===human?'You':names[p];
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
  game=new E.Game();paused=false;roundLog=[];historyOffset=0;nextRound();
}
function nextRound(){if(game.phase!=='between')return;cancel();selection=[];lastTrick=null;passedNotice=false;game.start(E.deal(dealRng));render();schedule();}
function apply(c){
  if(game.phase==='pass'){game.act(c);if(game.phase==='play'){passedNotice=human>=0;selection=[];}}
  else {const before=game.observe(game.actor);game.act(c);if(game.seats[game.seats.length-1]===human)passedNotice=false;
    if(before.n===3){const cards=before.trick.concat(c),leader=(game.history.length?game.seats[game.seats.length-4]:0),winner=(leader+E.winningIndex(cards))%4;lastTrick={cards,leader,winner,points:cards.reduce((a,x)=>a+E.penalty(x),0)};
      // Once the last penalty trick is awarded, all remaining legal plays are score-neutral.
      // Finish them through the same engine, without further policy calls or animation.
      if(game.phase==='play'&&game.raw.reduce((sum,v)=>sum+v,0)===26){
        while(game.phase==='play')game.act(E.legal(game.observe(game.actor))[0]);
      }
      if(game.phase!=='play'){roundLog.push({round:game.round+1,raw:game.raw.slice(),scores:game.scores.slice()});historyOffset=0;}}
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
function schedule(){cancel();if(paused||$('help-dialog').open)return;if(lastTrick||((game.phase==='pass'||game.phase==='play')&&game.actor!==human)){const ms=Number($('speed').value);timer=setTimeout(advance,lastTrick?Math.max(500,ms*2):game.phase==='pass'?0:ms);}}
function choose(c){
  if(lastTrick||game.actor!==human)return;
  if(game.phase==='pass'){if(selection.includes(c))selection=selection.filter(x=>x!==c);else if(selection.length<3)selection.push(c);render();return;}
  if(!E.legal(game.observe(human)).includes(c))return;apply(c);render();schedule();
}
function render(){
  const terminal=game.phase==='end',win=E.winners(game.scores),canHuman=!lastTrick&&game.actor===human&&human>=0,pass=game.phase==='pass';
  $('round').textContent='Round '+(game.round+1)+(pass?' · Pass '+directions[game.direction].toLowerCase():'');$('mode').textContent=human<0?'Spectator':'';
  for(let p=0;p<4;p++)$('controller-name'+p).textContent=playerName(p);
  for(let p=0;p<4;p++){const o=game.observe(p),visible=human<0||human===p,el=$('seat'+p);el.replaceChildren();el.classList.toggle('active',!lastTrick&&game.actor===p);const info=node('div',undefined,'seat-info'),title=node('div',playerName(p),'seat-title'+(win.includes(p)?' winner':''));info.append(title);el.append(info);
    const hand=node('div',undefined,'hand'),allowed=canHuman&&p===human?E.legal(o):[];
    for(const c of o.hand){
      const slot=node('div',undefined,'hand-slot');
      if(visible){const interactive=p===human;slot.append(card(c,interactive?()=>choose(c):null,interactive&&(!allowed.includes(c)||(pass&&selection.length===3&&!selection.includes(c))),p===human&&selection.includes(c),p===human&&passedNotice&&o.received.includes(c)));}
      else slot.append(backCard());
      hand.append(slot);
    }el.append(hand);
  }
  const messageOnly=!lastTrick&&(pass||game.phase!=='play');const t=$('trick');t.hidden=messageOnly;t.parentElement.classList.toggle('message-only',messageOnly);t.replaceChildren();const cards=lastTrick?lastTrick.cards:game.trick,leader=lastTrick?lastTrick.leader:game.leader;
  for(let p=0;p<4;p++){const slot=node('div',undefined,'trick-slot t'+p),i=(p-leader+4)%4;if(leader>=0&&i<cards.length)slot.append(card(cards[i]));t.append(slot);}
  let msg;
  if(lastTrick)msg=playerName(lastTrick.winner)+(lastTrick.winner===human?' take':' takes')+' the trick.';
  else if(terminal)msg=win.map(playerName).join(' & ')+(win.length>1?' share the victory!':win[0]===human?' win!':' wins!');
  else if(game.phase==='between')msg='Round complete'+(game.raw.includes(26)?' · '+playerName(game.raw.indexOf(26))+' shot the moon!':'.');
  else if(pass)msg=canHuman?'Pass '+directions[game.direction].toLowerCase()+' ('+selection.length+'/3).':playerName(game.actor)+' is passing.';
  else msg=canHuman?'Your turn.':playerName(game.actor)+' to play.';
  $('status').textContent=msg;$('confirm').hidden=!(canHuman&&pass);$('confirm').disabled=selection.length!==3;$('next').hidden=game.phase!=='between'||!!lastTrick;
  $('pause').textContent=paused?'Resume':'Pause';$('step').disabled=!lastTrick&&(game.actor<0||game.actor===human);$('pause').disabled=terminal&&!lastTrick;
  renderHistory();
}
function historyCapacity(){return Math.max(1,Math.floor(($('history').clientHeight-24)/24));}
function renderHistory(){
  const history=$('history'),capacity=historyCapacity();
  historyOffset=Math.min(historyOffset,Math.max(0,roundLog.length-1));
  const end=roundLog.length-historyOffset,start=Math.max(0,end-capacity);
  $('history-prev').disabled=start===0;$('history-next').disabled=historyOffset===0;
  const table=node('table'),head=node('tr');for(const v of ['Round',...names.map((_,p)=>playerName(p))])head.append(node('th',v));const th=node('thead');th.append(head);table.append(th);
  const body=node('tbody');for(const row of roundLog.slice(start,end)){const tr=node('tr');tr.append(node('td',String(row.round)+(row.raw.includes(26)?' ☾':'')));row.scores.forEach(v=>tr.append(node('td',String(v))));body.append(tr);}table.append(body);history.replaceChildren(table);
}
$('history-prev').onclick=()=>{historyOffset=Math.min(Math.max(0,roundLog.length-1),historyOffset+historyCapacity());renderHistory();};
$('history-next').onclick=()=>{historyOffset=Math.max(0,historyOffset-historyCapacity());renderHistory();};
new ResizeObserver(()=>{if(game)renderHistory();}).observe($('history'));
names.forEach((name,p)=>{const label=node('label'),caption=node('span',name),s=node('select');caption.id='controller-name'+p;label.append(caption);s.id='controller'+p;for(const c of ['human','heuristic','random','neural']){const opt=node('option',c);opt.value=c;s.append(opt);}s.value=p===0?'human':'heuristic';label.append(s);$('controllers').append(label);});
$('help').onclick=()=>{cancel();$('help-dialog').showModal();};$('help-dialog').onclose=schedule;
$('neural-status').textContent=neuralLabel;
$('seed').value=String(crypto.getRandomValues(new Uint32Array(1))[0]||1);$('new').onclick=start;$('speed').onchange=schedule;$('pause').onclick=()=>{paused=!paused;render();schedule();};$('step').onclick=()=>{paused=true;advance();render();};$('confirm').onclick=()=>{if(game.phase!=='pass'||game.actor!==human||selection.length!==3)return;for(const c of selection.slice())apply(c);selection=[];render();schedule();};$('next').onclick=nextRound;start();
