'use strict';
const E=Hearts,$=id=>document.getElementById(id),names=['South','West','North','East'],directions=['Hold','Left','Across','Right'],suits=['♣','♦','♠','♥'],ranks='23456789TJQKA';
let game,controllers,dealRng,botRng,human=-1,paused=false,timer=null,selection=[],lastTrick=null,passReveal=false,roundLog=[],passedNotice=false,historySnapshot=null,historyFollow=true,activeSeed=0,seedPending=false,journal=[],queued=null,queueRejected=false,matchLog=[],historyMode='rounds';
let neural=null,neuralError='Weights missing. Run neural/export-weights.py with your trained checkpoint.';
try{if(globalThis.HeartsWeights!=null)neural=HeartsNeural.load(globalThis.HeartsWeights);}catch(e){neuralError=e.message;}
let neural2=null,neural2Error='v0.2 weights missing. Export a schema-2 checkpoint with neural/export-weights.py.';
try{if(globalThis.HeartsWeights2!=null)neural2=HeartsNeural2.load(globalThis.HeartsWeights2);}catch(e){neural2Error=e.message;}
const controllerTypes=['human','heuristic','random','neural','neural2'];
const neuralLabel=(neural?'Neural v0.1 · '+BigInt(neural.meta.games).toLocaleString()+' matches':'Neural v0.1 unavailable')+' · '+(neural2?'v0.2 · '+BigInt(neural2.meta.games).toLocaleString()+' matches':'v0.2 unavailable');
const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
const playerName=p=>p===human?'You':names[p];
const cardName=c=>({T:'10',J:'Jack',Q:'Queen',K:'King',A:'Ace'}[ranks[E.rank(c)]]||ranks[E.rank(c)])+' of '+['clubs','diamonds','spades','hearts'][E.suit(c)];
// Keep the physical button mounted during bot actions. Replacing it between
// pointerdown and pointerup can swallow clicks, especially at Fast speed.
function updateCard(x,c,disabled,selected,received,isQueued){
  x.classList.toggle('selected',selected);x.classList.toggle('received',received);x.classList.toggle('queued',isQueued);
  if(x.disabled!==disabled)x.disabled=disabled;
  x.setAttribute('aria-pressed',String(selected||isQueued));x.title=cardName(c)+(isQueued?' (queued; click to cancel)':'');
}
function card(c,click,disabled=false,selected=false,received=false,isQueued=false){
  const x=node(click?'button':'span',undefined,'card'+(E.suit(c)%2?' red':'')+(selected?' selected':'')+(received?' received':'')+(isQueued?' queued':''));
  const value=ranks[E.rank(c)]==='T'?'10':ranks[E.rank(c)],symbol=suits[E.suit(c)],face=node('span',undefined,'card-face');
  for(const cls of ['card-corner','card-corner bottom']){const corner=node('span',undefined,cls);corner.append(node('span',value,'card-rank'),node('span',symbol,'card-suit'));face.append(corner);}
  face.append(node('span',symbol,'card-pip'));face.setAttribute('aria-hidden','true');x.append(face);x.title=cardName(c);x.setAttribute('aria-label',cardName(c));x.setAttribute('data-card',String(c));
  if(click){x.type='button';x.onclick=click;updateCard(x,c,disabled,selected,received,isQueued);}return x;
}
function backCard(){const x=node('span',undefined,'card back');x.append(node('span',undefined,'card-face'));x.setAttribute('aria-label','Face-down card');return x;}
function cancel(){if(timer!==null){clearTimeout(timer);timer=null;}}
function randomSeed(exclude=0){
  let seed;do{seed=crypto.getRandomValues(new Uint32Array(1))[0];}while(!seed||seed===exclude||seed===activeSeed);return seed;
}
function start(){
  const cs=names.map((_,p)=>$('controller'+p).value),hs=cs.flatMap((c,p)=>c==='human'?[p]:[]),enteredSeed=Number($('seed').value);
  if(hs.length>1){$('error').textContent='Choose at most one human seat; use zero for spectator mode.';return;}
  if(!Number.isInteger(enteredSeed)||enteredSeed<1||enteredSeed>4294967295){$('error').textContent='Enter an integer seed from 1 to 4294967295.';return;}
  if(cs.includes('neural')&&!neural){$('error').textContent='Cannot start neural match: '+neuralError;return;}
  if(cs.includes('neural2')&&!neural2){$('error').textContent='Cannot start neural v0.2 match: '+neural2Error;return;}
  // An edited or rerolled seed is a one-match override; otherwise use fresh deals.
  const seed=game&&!seedPending&&enteredSeed===activeSeed?randomSeed():enteredSeed;
  if(game&&game.phase==='end')matchLog.push(completedMatch());
  $('player-settings').open=false;cancel();$('error').textContent='';controllers=cs;human=hs.length?hs[0]:-1;dealRng=new E.Rng(seed);botRng=names.map((_,p)=>new E.Rng((seed^Math.imul(p+1,0x9e3779b9))>>>0));
  game=new E.Game();activeSeed=seed;seedPending=false;$('seed').value=String(seed);journal=[];paused=false;roundLog=[];historySnapshot=null;nextRound();
}
function nextRound(){
  if(game.phase!=='between')return;
  cancel();selection=[];lastTrick=null;passReveal=false;passedNotice=false;queued=null;queueRejected=false;
  game.start(E.deal(dealRng));journal.push([]);render();schedule();
}
// Shared by live play and saved-match replay. The score-neutral tail is deterministic.
function playMove(g,c){
  const p=g.actor,play=g.phase==='play',cards=play?g.trick.concat(c):null,leader=g.leader;
  g.act(c);
  if(!play||cards.length!==4)return null;
  const trick={cards,leader,winner:(leader+E.winningIndex(cards))%4,points:cards.reduce((a,x)=>a+E.penalty(x),0)};
  if(g.phase==='play'&&g.raw.reduce((a,b)=>a+b,0)===26){while(g.phase==='play')g.act(E.legal(g.observe(g.actor))[0]);}
  return trick;
}
function apply(c){
  const wasPass=game.phase==='pass',p=game.actor;
  const trick=playMove(game,c);journal[journal.length-1].push(c);
  if(wasPass){if(game.phase==='play'){passReveal=true;passedNotice=human>=0;selection=[];}return;}
  passReveal=false;
  if(p===human){passedNotice=false;queued=null;queueRejected=false;}
  if(trick){lastTrick=trick;if(game.phase!=='play'){
    roundLog.push({round:game.round+1,raw:game.raw.slice(),scores:game.scores.slice()});queued=null;queueRejected=false;
  }}
}
function flushQueued(){
  if(queued===null||passReveal||lastTrick||game.phase!=='play'||game.actor!==human)return;
  const c=queued;queued=null;
  if(E.legal(game.observe(human)).includes(c))apply(c);else queueRejected=true;
}
// Human card play is automatic only when there is exactly one legal choice.
// Use the normal scheduler so pause, step and the completed-trick animation
// continue to work; passing still requires deliberate selection/confirmation.
function forcedHumanCard(){
  if(human<0||game.phase!=='play'||game.actor!==human)return null;
  const cards=E.legal(game.observe(human));return cards.length===1?cards[0]:null;
}
function canAdvance(){return passReveal||!!lastTrick||(game.actor>=0&&(game.actor!==human||forcedHumanCard()!==null));}
function advance(){
  cancel();
  if(passReveal){passReveal=false;flushQueued();render();schedule();return;}
  if(lastTrick){lastTrick=null;flushQueued();render();schedule();return;}
  // Spectators step through a complete simultaneous exchange, not its 12
  // internal card selections. Each policy still sees only its own observation.
  do{
    const forced=forcedHumanCard();if(game.actor<0||(game.actor===human&&forced===null))return;
    const p=game.actor,o=game.observe(p);let c;
    try{c=p===human?forced:controllers[p]==='neural'?neural.choose(o):controllers[p]==='neural2'?neural2.choose(o):controllers[p]==='random'?E.randomCard(o,botRng[p]):E.heuristic(o);}
    catch(e){paused=true;$('error').textContent='Bot decision failed: '+e.message+' (match paused; no fallback).';render();return;}
    apply(c);
  }while(human<0&&game.phase==='pass');
  flushQueued();render();schedule();
}
function schedule(){cancel();if(paused||$('help-dialog').open)return;if(canAdvance()){const ms=Number($('speed').value);timer=setTimeout(advance,passReveal?500:lastTrick?Math.max(500,ms*2):game.phase==='pass'?0:ms);}}
function choose(c){
  if(human<0||!game.observe(human).hand.includes(c))return;
  if(game.phase==='pass'){
    if(game.actor!==human)return;
    if(selection.includes(c))selection=selection.filter(x=>x!==c);else if(selection.length<3)selection.push(c);render();return;
  }
  if(game.phase!=='play')return;
  if(passReveal||lastTrick||game.actor!==human){queued=queued===c?null:c;queueRejected=false;render();return;}
  if(!E.legal(game.observe(human)).includes(c))return;
  apply(c);render();schedule();
}
const SAVE_KEY='hearts.match.v1';
function saveMatch(){
  try{
    localStorage.setItem(SAVE_KEY,JSON.stringify({version:1,seed:activeSeed,controllers,journal,botStates:botRng.map(r=>r.s),speed:$('speed').value,paused,selection,queued,queueRejected,passedNotice,showPass:passReveal,showTrick:!!lastTrick,matchLog,historyMode}));
    $('save-status').hidden=true;
  }catch(e){$('save-status').hidden=false;}
}
// Replay saved cards against regenerated deals instead of trusting arbitrary serialized engine state.
function restoreMatch(){
  let data;
  try{data=localStorage.getItem(SAVE_KEY);}catch(e){return false;}
  if(!data)return false;
  const check=(ok)=>{if(!ok)throw Error('Invalid saved match');};
  const uint=x=>Number.isInteger(x)&&x>0&&x<=4294967295;
  const isCard=x=>Number.isInteger(x)&&x>=0&&x<52;
  try{
    const d=JSON.parse(data);
    check(d.version===1&&uint(d.seed)&&Array.isArray(d.controllers)&&d.controllers.length===4&&d.controllers.every(c=>controllerTypes.includes(c)));
    // Optional fields preserve compatibility with v0.4.3/v0.4.4 saves.
    const archive=d.matchLog===undefined?[]:d.matchLog,view=d.historyMode===undefined?'rounds':d.historyMode;
    check(['rounds','matches'].includes(view)&&Array.isArray(archive)&&archive.every(row=>row&&uint(row.seed)&&Array.isArray(row.controllers)&&row.controllers.length===4&&row.controllers.every(c=>controllerTypes.includes(c))&&row.controllers.filter(c=>c==='human').length<=1&&Array.isArray(row.scores)&&row.scores.length===4&&row.scores.every(x=>Number.isInteger(x)&&x>=0&&x<=125)&&E.finished(row.scores)));
    const hs=d.controllers.flatMap((c,p)=>c==='human'?[p]:[]);check(hs.length<=1);const h=hs.length?hs[0]:-1;
    check(Array.isArray(d.botStates)&&d.botStates.length===4&&d.botStates.every(uint));
    check(Array.isArray(d.journal)&&d.journal.length>0&&d.journal.length<=100000);
    check(['70','350','900'].includes(d.speed)&&[d.paused,d.queueRejected,d.passedNotice,d.showTrick].every(v=>typeof v==='boolean'));
    const rng=new E.Rng(d.seed),g=new E.Game(),log=[];let trick=null;
    for(const moves of d.journal){
      check(Array.isArray(moves)&&moves.length<=64&&moves.every(isCard));g.start(E.deal(rng));trick=null;
      for(const c of moves){check(g.actor>=0);trick=playMove(g,c);}
      if(g.phase==='end'||g.phase==='between')log.push({round:g.round+1,raw:g.raw.slice(),scores:g.scores.slice()});
    }
    check(!d.showTrick||trick!==null);
    const showPass=d.showPass===undefined?false:d.showPass;
    check(typeof showPass==='boolean'&&(!showPass||(g.phase==='play'&&g.direction!==0&&g.history.length===0&&!d.showTrick)));
    check(Array.isArray(d.selection)&&d.selection.length<=3&&new Set(d.selection).size===d.selection.length&&d.selection.every(isCard));
    if(d.selection.length)check(h>=0&&g.phase==='pass'&&g.actor===h&&d.selection.every(c=>E.legal(g.observe(h)).includes(c)));
    check(d.queued===null||(isCard(d.queued)&&h>=0&&g.phase==='play'&&g.observe(h).hand.includes(d.queued)));
    game=g;dealRng=rng;botRng=d.botStates.map(x=>new E.Rng(x));activeSeed=d.seed;controllers=d.controllers;human=h;journal=d.journal;roundLog=log;historySnapshot=null;matchLog=archive;historyMode=view;$('history-view').value=view;
    paused=d.paused;selection=d.selection;queued=d.queued;queueRejected=d.queueRejected;passedNotice=d.passedNotice;passReveal=showPass;lastTrick=d.showTrick?trick:null;
    controllers.forEach((c,p)=>$('controller'+p).value=c);$('seed').value=String(activeSeed);$('speed').value=d.speed;
    if(controllers.includes('neural')&&!neural){paused=true;$('error').textContent='Saved match paused: '+neuralError;}
    if(controllers.includes('neural2')&&!neural2){paused=true;$('error').textContent='Saved match paused: '+neural2Error;}
    flushQueued();render();schedule();return true;
  }catch(e){console.warn('Unable to restore Hearts match:',e);return false;}
}
// Reconstruct captures from public completed tricks, including saved-match
// replay and the automatically completed score-neutral tail.
function capturedCards(g){
  const rows=[[],[],[],[]];
  for(let i=0;i+3<g.history.length;i+=4){
    const cards=g.history.slice(i,i+4),winner=g.seats[i+E.winningIndex(cards)];
    rows[winner].push(...cards.filter(c=>E.penalty(c)>0));
  }
  return rows.map(row=>row.sort((a,b)=>a-b));
}
const seatViews=[];
function renderSeat(p,win,canHuman,pass,captured){
  const o=game.observe(p),el=$('seat'+p);
  let v=seatViews[p];
  if(!v){
    const info=node('div',undefined,'seat-info'),title=node('div',undefined,'seat-title'),hand=node('div',undefined,'hand');
    info.append(title);el.replaceChildren(info,hand);v=seatViews[p]={title,hand,key:null};
  }
  el.classList.toggle('active',!passReveal&&!lastTrick&&game.actor===p);
  v.title.classList.toggle('winner',win.includes(p));v.title.textContent=playerName(p);
  if(game.raw[p])v.title.append(node('span',' · '+game.raw[p],'seat-points'));
  const visible=!!captured||human<0||human===p,interactive=!captured&&p===human;
  // The reveal is a view-only ordering. Opponents' private hands stay hidden
  // in human games, and engine hands remain sorted throughout.
  const reveal=!captured&&visible&&passReveal,received=reveal?o.received:[];
  const cards=captured?captured[p]:reveal?o.hand.filter(c=>!received.includes(c)).concat(received):o.hand;
  const key=(captured?'captured':interactive?'human':visible?'face':'back')+':'+(reveal?'reveal:':'')+cards.join(',');
  if(key!==v.key){
    v.hand.classList.toggle('captured',!!captured);v.hand.classList.toggle('full-capture',!!captured&&cards.length===14);
    v.hand.setAttribute('aria-label',playerName(p)+(captured?' captured penalty cards':' hand'));
    const slots=cards.map(c=>{
      const slot=node('div',undefined,'hand-slot'),incoming=received.includes(c);
      const face=visible?card(c,interactive?()=>choose(c):null,false,false,incoming):backCard();
      if(incoming)face.classList.add('pass-received');
      slot.append(face);return slot;
    });
    v.hand.replaceChildren(...slots);v.key=key;
  }
  if(interactive){
    const allowed=canHuman?E.legal(o):[],waiting=game.phase==='play'&&!canHuman;
    cards.forEach((c,i)=>updateCard(v.hand.children[i].firstElementChild,c,!waiting&&(!allowed.includes(c)||(pass&&selection.length===3&&!selection.includes(c))),pass&&selection.includes(c),passedNotice&&o.received.includes(c),queued===c));
  }
}
function render(){
  const terminal=game.phase==='end',win=E.winners(game.scores),canHuman=!passReveal&&!lastTrick&&game.actor===human&&human>=0,pass=game.phase==='pass';
  $('round').textContent='Round '+(game.round+1)+(pass?' · Pass '+directions[game.direction].toLowerCase():'');$('mode').textContent=human<0?'Spectator':'';
  for(let p=0;p<4;p++)$('controller-name'+p).textContent=playerName(p);
  // The arrow points at the receiving seat from the center of the table.
  // Keep the human's pass direction fixed even while other seats are selecting.
  const arrow=$('pass-arrow'),canConfirm=pass&&canHuman&&selection.length===3;
  arrow.hidden=!pass;arrow.disabled=!canConfirm;
  if(pass){const target=((human>=0?human:game.actor)+game.direction)%4;arrow.setAttribute('data-target',String(target));const label='Pass '+directions[game.direction].toLowerCase()+' to '+playerName(target);arrow.title=canConfirm?'Confirm: '+label:label;arrow.setAttribute('aria-label',canConfirm?'Confirm '+label.toLowerCase():label);}
  const captured=!lastTrick&&(terminal||game.phase==='between')?capturedCards(game):null;
  for(let p=0;p<4;p++)renderSeat(p,win,canHuman,pass,captured);
  const messageOnly=!lastTrick&&(passReveal||pass||game.phase!=='play');const t=$('trick');t.hidden=messageOnly;t.parentElement.classList.toggle('message-only',messageOnly);t.replaceChildren();const cards=lastTrick?lastTrick.cards:game.trick,leader=lastTrick?lastTrick.leader:game.leader;
  for(let p=0;p<4;p++){const slot=node('div',undefined,'trick-slot t'+p),i=(p-leader+4)%4;if(leader>=0&&i<cards.length)slot.append(card(cards[i]));t.append(slot);}
  let msg;
  if(lastTrick)msg=playerName(lastTrick.winner)+(lastTrick.winner===human?' take':' takes')+' the trick.';
  else if(terminal)msg=win.map(playerName).join(' & ')+(win.length>1?' share the victory!':win[0]===human?' win!':' wins!');
  else if(game.phase==='between')msg='Round complete'+(game.raw.includes(26)?' · '+playerName(game.raw.indexOf(26))+' shot the moon!':'.');
  else if(passReveal)msg='Cards received.';
  else if(pass)msg=canHuman?'Pass '+directions[game.direction].toLowerCase()+' ('+selection.length+'/3).':playerName(game.actor)+' is passing.';
  else msg=canHuman?(forcedHumanCard()!==null?'Only one legal card.':'Your turn.'):playerName(game.actor)+' to play.';
  if(queued!==null)msg+=' · '+ranks[E.rank(queued)].replace('T','10')+suits[E.suit(queued)]+' queued';
  else if(queueRejected&&canHuman)msg='Queued card is not legal. Choose another.';
  $('status').textContent=msg;$('confirm').hidden=!(canHuman&&pass);$('confirm').disabled=!canConfirm;$('next').hidden=game.phase!=='between'||!!lastTrick;
  const pauseLabel=paused?'Resume':'Pause',pauseButton=$('pause');
  $('pause-label').textContent=pauseLabel;pauseButton.setAttribute('aria-label',pauseLabel);
  pauseButton.setAttribute('data-paused',String(paused));pauseButton.title=pauseLabel+' (P)';
  $('step').disabled=!canAdvance();pauseButton.disabled=terminal&&!lastTrick;
  renderHistory();saveMatch();
}
function completedMatch(){return {controllers:controllers.slice(),seed:activeSeed,scores:game.scores.slice()};}
function historyRows(){
  if(historyMode==='rounds')return roundLog;
  // The current finished match stays in the active save until New match. Include it
  // virtually here, so reload cannot duplicate it in the archive.
  const rows=game.phase==='end'?matchLog.concat(completedMatch()):matchLog;
  return rows.filter(row=>row.controllers.every((c,p)=>c===controllers[p]));
}
function renderHistory(){
  const history=$('history'),matches=historyMode==='matches',source=matches?matchLog:roundLog,lineup=controllers.join(',');
  const final=matches&&game.phase==='end'?activeSeed+':'+game.scores.join(','):'';
  // Do not rebuild a long history (or disturb a user's scroll) on every card.
  const prev=historySnapshot,reset=!prev||prev.mode!==historyMode||prev.lineup!==lineup||prev.human!==human||prev.source!==source;
  if(!reset&&prev.size===source.length&&prev.final===final)return;
  const oldTop=history.scrollTop,follow=reset||history.scrollHeight-history.clientHeight-oldTop<=2;
  const rows=historyRows();
  const table=node('table',undefined,matches?'match-history':'round-history'),cols=node('colgroup'),head=node('tr');cols.append(node('col',undefined,'round-column'));for(let p=0;p<4;p++)cols.append(node('col',undefined,'player-column'));table.append(cols);for(const v of [matches?'Game':'Round',...names.map((_,p)=>playerName(p))])head.append(node('th',v));const th=node('thead');th.append(head);table.append(th);
  const body=node('tbody');rows.forEach((row,i)=>{const tr=node('tr'),winners=matches?E.winners(row.scores):[];tr.append(node('td',matches?String(i+1):String(row.round)+(row.raw.includes(26)?' ☾':'')));if(matches)tr.title='Seed '+row.seed;const before=matches||i===0?[0,0,0,0]:rows[i-1].scores;row.scores.forEach((v,p)=>tr.append(node('td',String(matches?v:v-before[p]),winners.includes(p)?'history-win':undefined)));body.append(tr);});table.append(body);
  if(matches){const tr=node('tr',undefined,'wins-row'),wins=[0,0,0,0];for(const row of rows)for(const p of E.winners(row.scores))wins[p]++;tr.append(node('td','Wins'));wins.forEach(v=>tr.append(node('td',String(v))));const foot=node('tfoot');foot.append(tr);table.append(foot);}
  else {const foot=node('tfoot'),tr=node('tr',undefined,'total-row'),totals=rows.length?rows[rows.length-1].scores:[0,0,0,0];tr.append(node('td','Total'));totals.forEach(v=>tr.append(node('td',String(v))));foot.append(tr);table.append(foot);}
  history.replaceChildren(table);
  history.scrollTop=follow?history.scrollHeight:oldTop;
  historyFollow=follow;
  historySnapshot={mode:historyMode,lineup,human,source,size:source.length,final};
}
$('history').addEventListener('scroll',()=>{const h=$('history');historyFollow=h.scrollHeight-h.clientHeight-h.scrollTop<=2;},{passive:true});
$('history-view').onchange=()=>{historyMode=$('history-view').value;historySnapshot=null;renderHistory();saveMatch();};
new ResizeObserver(()=>{if(historyFollow){const h=$('history');h.scrollTop=h.scrollHeight;}}).observe($('history'));
names.forEach((name,p)=>{const label=node('label'),caption=node('span',name),s=node('select');caption.id='controller-name'+p;label.append(caption);s.id='controller'+p;for(const c of controllerTypes){const opt=node('option',c==='neural'?'Neural v0.1':c==='neural2'?'Neural v0.2':c);opt.value=c;s.append(opt);}s.value=p===0?'human':'heuristic';label.append(s);$('controllers').append(label);});
$('help').onclick=()=>{cancel();$('help-dialog').showModal();};$('help-dialog').onclose=schedule;
$('neural-status').textContent=neuralLabel;
$('seed').value=String(randomSeed());$('seed').oninput=()=>{seedPending=true;};$('reroll-seed').onclick=()=>{$('seed').value=String(randomSeed(Number($('seed').value)));seedPending=true;};$('new').onclick=start;$('speed').onchange=()=>{saveMatch();schedule();};$('pause').onclick=()=>{paused=!paused;render();schedule();};$('step').onclick=()=>{paused=true;advance();render();};$('confirm').onclick=$('pass-arrow').onclick=()=>{if(game.phase!=='pass'||game.actor!==human||human<0||selection.length!==3)return;for(const c of selection.slice())apply(c);selection=[];render();schedule();};$('next').onclick=nextRound;
function positionSettings(){
  const settings=$('player-settings');if(!settings.open)return;
  const b=settings.querySelector('summary').getBoundingClientRect(),width=Math.min(410,innerWidth-12),left=Math.max(6,Math.min(b.left,innerWidth-width-6)),top=b.bottom+4;
  const panel=settings.querySelector('.settings-panel');panel.style.setProperty('--popup-left',left+'px');panel.style.setProperty('--popup-top',top+'px');panel.style.setProperty('--popup-height',Math.max(0,innerHeight-top-6)+'px');
}
$('player-settings').addEventListener('toggle',positionSettings);window.addEventListener('resize',positionSettings);
// Dismiss settings on an outside click without swallowing the clicked control.
document.addEventListener('click',e=>{
  const settings=$('player-settings');
  if(settings.open&&!settings.contains(e.target))settings.open=false;
});
const helpDialog=$('help-dialog');
helpDialog.addEventListener('click',e=>{
  if(e.target!==helpDialog)return;
  const b=helpDialog.getBoundingClientRect();
  if(e.clientX<b.left||e.clientX>=b.right||e.clientY<b.top||e.clientY>=b.bottom)helpDialog.close();
});
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
  const settings=$('player-settings');
  if(e.key==='Escape'&&settings.open&&!helpDialog.open){settings.open=false;return;}
  if(helpDialog.open||settings.open||e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
  const key=e.key.toLowerCase(),button=key==='p'?$('pause'):key==='n'?(game.phase==='end'&&!lastTrick?$('new'):$('next')):null;
  if(button&&!button.disabled&&!button.hidden){e.preventDefault();button.click();}
});
// The board theme is a browser preference, not part of the match or journal.
const THEME_KEY='hearts.boardTheme';
function setBoardTheme(dark,persist=false){
  document.documentElement.setAttribute('data-board-theme',dark?'dark':'light');
  $('dark-mode').checked=dark;
  if(persist){try{localStorage.setItem(THEME_KEY,dark?'dark':'light');}catch(e){/* Still apply the theme for this visit. */}}
}
function restoreBoardTheme(){
  let dark=true;
  try{dark=localStorage.getItem(THEME_KEY)!=='light';}catch(e){}
  setBoardTheme(dark);
}
$('dark-mode').onchange=()=>setBoardTheme($('dark-mode').checked,true);
restoreBoardTheme();
if(!restoreMatch())start();
