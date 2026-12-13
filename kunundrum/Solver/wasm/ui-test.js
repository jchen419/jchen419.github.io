'use strict';
// Phase 3 check: the Solver dialog of the app in real Chromium from isolated HTTP (Playwright, dev only). Run from Solver/: node wasm/ui-test.js [screenshot.png]
const path=require('path'),assert=require('assert');const {chromium}=require('playwright');
const {server}=require('./test-server');
(async()=>{const s=await server();const browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const open=async (id,withRoute=false)=>{await page.goto('http://127.0.0.1:'+s.address().port+'/index.html#level='+id);await page.reload();await page.waitForSelector('#open-solver');if(withRoute)await page.keyboard.press('Shift+S');await page.click('#open-solver');await page.waitForSelector('#solver-dialog[open]');};
 const text=id=>page.textContent(id);
 // 1. open on 6.6 with its saved solution loaded as the current route; without a route Certify is disabled
 await open('6.6');
 // Basic limits are visible together below the board code; the position controls use the saved-route link style.
 const layout=await page.evaluate(()=>{
  const rect=id=>document.getElementById(id).getBoundingClientRect();
  const ids=['solver-seconds','solver-memory','solver-threads'], boxes=ids.map(rect);
  const links=['solver-use-initial','solver-use-position'].map(id=>document.getElementById(id));
  return {below:boxes[0].top>rect('solver-code').bottom, sameRow:boxes.every(b=>Math.abs(b.top-boxes[0].top)<1),
   ordered:boxes.every((b,i)=>i===0||b.left>boxes[i-1].left),
   links:links.every(b=>b.classList.contains('text-button')&&b.querySelector('[data-icon="arrow-down-left"]'))};
 });
 assert.deepStrictEqual(layout,{below:true,sameRow:true,ordered:true,links:true});
 assert(await page.isVisible('#solver-threads'));assert.equal(await page.inputValue('#solver-threads'),'1');
 const maxThreads=await page.evaluate(()=>Math.min(64,Math.max(1,navigator.hardwareConcurrency||1)));
 assert.equal(await page.getAttribute('#solver-memory','title'),'Maximum: 3000 MB');
 assert.equal(await page.getAttribute('label[for="solver-memory"]','title'),'Maximum: 3000 MB');
 const threadTitle=`Maximum: ${maxThreads} ${maxThreads===1?'thread':'threads'}`;
 assert.equal(await page.getAttribute('#solver-threads','title'),threadTitle);
 assert.equal(await page.getAttribute('label[for="solver-threads"]','title'),threadTitle);
 assert(/no complete route/.test(await text('#solver-code-help')));assert(await page.isDisabled('#solver-certify'));await page.keyboard.press('Escape');
 await open('6.6',true);assert(/6\.6/.test(await text('#solver-code-help')),await text('#solver-code-help'));assert(/current route: 18 moves, score 18/.test(await text('#solver-code-help')));
 assert(await page.isEnabled('#solver-certify'));
 // 2. certify -> certified optimal
 await page.click('#solver-certify');await page.waitForSelector('#solver-result:not([hidden])',{timeout:60000});
 assert(/certified optimal/i.test(await text('#solver-verdict')),await text('#solver-verdict'));assert(await page.isHidden('#solver-solution-box'));
 // 3. find best -> optimal, same score as saved, verified, solution present and copyable
 await page.click('#solver-solve');await page.waitForSelector('#solver-result:not([hidden])',{timeout:60000});
 const v=await text('#solver-verdict'),n=await text('#solver-note'),sol=await page.inputValue('#solver-solution');
 assert(/Optimal solution found: 18 moves, score 18/.test(v),v);assert(/Same score as the current route/.test(n),n);assert(/^[A-Za-z][A-Za-z0-9]*$/.test(sol),sol); // notation without separators since 4.5.0
 await page.screenshot({path:process.argv[2]||'/tmp/solver-dialog.png'});
 await page.click('#solver-copy');await page.waitForTimeout(300);
 // 4. stop a long search
 await page.click('.solver-advanced summary');assert(await page.isDisabled('#solver-beam-width'));
 await page.selectOption('#solver-algorithm','beam');assert(await page.isEnabled('#solver-beam-width')&&await page.isEnabled('#solver-beam-heuristic'));
 await page.selectOption('#solver-algorithm','forward');assert(await page.isDisabled('#solver-beam-width'));
 await page.keyboard.press('Escape');await page.waitForSelector('#solver-dialog:not([open])',{state:'attached'});
 await open('10.9');await page.click('#solver-solve');await page.waitForFunction(()=>/Searching/.test(document.getElementById('solver-progress').textContent),null,{timeout:30000});
 assert(await page.isDisabled('#solver-solve')&&await page.isVisible('#solver-stop')&&await page.isDisabled('#solver-seconds'));
 await page.click('#solver-stop');await page.waitForFunction(()=>document.getElementById('solver-progress').textContent==='Stopped.');assert(await page.isEnabled('#solver-solve'));
 // 5. keyboard moves are blocked while the dialog is open (state unchanged), Escape mid-run closes and stops
 const before=await page.evaluate(()=>document.getElementById('board-stage').innerHTML.length+'|'+localStorage.length);
 await page.click('#solver-solve');await page.waitForFunction(()=>/Searching/.test(document.getElementById('solver-progress').textContent));
 for(const k of ['ArrowRight','ArrowDown','r','Space'])await page.keyboard.press(k);
 await page.keyboard.press('Escape');await page.waitForSelector('#solver-dialog:not([open])',{state:'attached'});
 assert.strictEqual(await page.evaluate(()=>document.getElementById('board-stage').innerHTML.length+'|'+localStorage.length),before,'board changed while solver open');
 await page.click('#open-solver');await page.waitForSelector('#solver-dialog[open]');assert(await page.isEnabled('#solver-solve'));assert(await page.isHidden('#solver-result'));
 await page.keyboard.press('Escape');
 // 5b. the board code box: default is the initial position; custom and invalid codes; "Current position" after stepping along the route
 await open('6.6',true);
 const startCode=await page.inputValue('#solver-code');assert(/^K4\./.test(startCode),startCode);
 assert(/initial position/.test(await text('#solver-code-help')));assert(await page.isEnabled('#solver-certify'));await page.click('#solver-use-position');assert.equal(await page.inputValue('#solver-code'),startCode,'at move 0 the current position is the initial one');
 await page.fill('#solver-code','garbage');assert(await page.isVisible('#solver-code-error'));assert(await page.isDisabled('#solver-solve'));
 const other=await page.evaluate(()=>window.KUNUNDRUM_LEVEL_CODES.split('\n').find(l=>l.startsWith('1.1 = ')).slice(6));
 await page.fill('#solver-code',other);assert(await page.isHidden('#solver-code-error'));assert(/Custom board.*ignored/.test(await text('#solver-code-help')),await text('#solver-code-help'));
 assert(await page.isEnabled('#solver-solve')&&await page.isDisabled('#solver-certify'),'Certify only applies to the initial position');
 await page.click('#solver-solve');await page.waitForSelector('#solver-result:not([hidden])',{timeout:60000});assert(/Optimal solution found/.test(await text('#solver-verdict')),await text('#solver-verdict'));
 assert(!/current route/.test(await text('#solver-note')),'the saved route is not compared on a custom board');
 await page.click('#solver-use-initial');assert.equal(await page.inputValue('#solver-code'),startCode);assert(await page.isEnabled('#solver-certify'));assert(await page.isHidden('#solver-result')===true);
 await page.keyboard.press('Escape');await page.waitForSelector('#solver-dialog:not([open])',{state:'attached'});
 await page.click('#replay-next');await page.click('#replay-next');
 await page.click('#open-solver');await page.waitForSelector('#solver-dialog[open]');assert.equal(await page.inputValue('#solver-code'),startCode,'the box keeps its content while the start board is unchanged');
 await page.click('#solver-use-position');assert.notEqual(await page.inputValue('#solver-code'),startCode);assert(/position after move 2 of/.test(await text('#solver-code-help')),await text('#solver-code-help'));assert(await page.isDisabled('#solver-certify'));
 await page.click('#solver-solve');await page.waitForSelector('#solver-result:not([hidden])',{timeout:60000});assert(/Optimal solution found/.test(await text('#solver-verdict')),await text('#solver-verdict'));
 await page.keyboard.press('Escape');
 // 6. editing disables the button
 await page.click('#edit-mode-button');assert(await page.isDisabled('#open-solver'),'solver button should be disabled while editing');
 // Context palettes use actual object artwork, and only the wall tool retains the floor.
 for(const tool of ['ball','goal','teleport']){
  await page.click('[data-editor-tool="'+tool+'"]');
  for(const color of ['R','G','B','Y']){
   const glyph=page.locator('[data-color-icon="'+color+'"] svg');
   const selector=tool==='ball'?'.orb-core':tool==='goal'?'g[role="img"] circle[r="22.5"]':'g[role="img"] circle[r="19"]';
   assert(await glyph.locator(selector).count()>0);
   assert.equal(await glyph.locator('.grid-cell').count(),0);
  }
  assert.equal(await page.locator('#editor-colors button.chosen').count(),1);
  assert.equal(await page.isVisible('#editor-universal-color'),tool==='teleport');
 }
 assert(await page.locator('[data-color-icon="*"] svg g[role="img"] circle[r="19"]').count()>0);
 await page.click('#editor-universal-color');await page.click('[data-editor-tool="ball"]');
 assert.equal(await page.getAttribute('#editor-colors button.chosen','data-editor-color'),'G');
 for(const tool of ['ball','goal','gate','switch','arrow','teleport','tunnel','hex'])assert.equal(await page.locator('[data-tool-icon="'+tool+'"] svg .grid-cell').count(),0);
 assert.equal(await page.locator('[data-tool-icon="wall"] svg .grid-cell').count(),1);
 assert.equal(await page.locator('#editor-properties').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
 // Arrow directions use static board artwork in a compact circular palette.
 await page.click('[data-editor-tool="arrow"]');
 for(const [dir,angle] of [['u',270],['d',90],['l',180],['r',0]]){
  const control=page.locator('[data-editor-direction="'+dir+'"]');
  const glyph=control.locator('[data-direction-icon="'+dir+'"] svg');
  assert.equal(await glyph.locator('g[fill="#a0cddb"] polygon').count(),3);
  assert.equal(await glyph.locator('g[transform="rotate('+angle+')"]').count(),1);
  assert.equal(await glyph.locator('.rotating-arrow').count(),0);
  assert.equal(await control.evaluate(el=>getComputedStyle(el).borderRadius),'50%');
  assert.equal(await control.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
  assert.equal(await control.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  await control.click();assert.equal(await control.getAttribute('aria-pressed'),'true');
 }
 const rotating=page.locator('#editor-rotating'),type=page.locator('#editor-arrow-type');
 await rotating.uncheck();assert(await type.isHidden()&&await type.isDisabled());
 const checkboxPosition=await rotating.boundingBox();
 await rotating.check();assert(await type.isVisible()&&await type.isEnabled());
 assert.equal(await page.locator('#editor-directions g[fill="#ff8a9b"] polygon').count(),12);
 assert.equal(await page.locator('#editor-directions .rotating-arrow').count(),0);
 assert.equal(await page.locator('#editor-directions button.chosen').evaluate(el=>getComputedStyle(el).outlineColor),'rgb(255, 255, 255)');
 assert.deepStrictEqual(await rotating.boundingBox(),checkboxPosition,'checkbox moved when rotation was enabled');
 await type.selectOption('ccw');await rotating.uncheck();
 assert.equal(await page.locator('#editor-directions g[fill="#a0cddb"] polygon').count(),12);
 assert.deepStrictEqual(await rotating.boundingBox(),checkboxPosition,'checkbox moved when rotation was disabled');
 assert(await type.isHidden());await rotating.check();assert.equal(await type.inputValue(),'ccw');
 await rotating.uncheck();await page.click('[data-editor-tool="gate"]');
 assert(await page.isHidden('#editor-arrow-type-label')&&await page.isVisible('#editor-active-label'));
 await page.click('#edit-mode-button');assert(await page.isEnabled('#open-solver'));
 // Controlled teleport labels agree with gates and shared switch groups; uncontrolled ones have none.
 const teleportLabels=await page.evaluate(()=>{
  const board=Core.validateBoard({id:'labels',title:'Labels',width:4,height:4,
   balls:[{color:'R',x:1,y:1}],goals:[{color:'R',x:4,y:4}],
   gates:[{id:'G1',x:1,y:2,active:false}],
   switches:[{id:'S1',x:2,y:2,controls:['G1','T1','T2']},{id:'S2',x:3,y:2,controls:['T3','T4']},{id:'S3',x:4,y:2,controls:['T1','G1','T2']}],
   teleports:['R','R','B','B','G','G'].map((color,i)=>({id:'T'+(i+1),color,x:i<4?i+1:i-2,y:i<4?3:4,active:i!==1&&i!==3}))});
  const read=()=>{const doc=new DOMParser().parseFromString(KunundrumHost.svg(board),'image/svg+xml');
   return [...doc.querySelectorAll('g[role="img"]')].filter(g=>/ teleport | wall | switch /.test(g.getAttribute('aria-label')||'')).map(g=>g.querySelector('.tile-label')?.textContent||'');};
  const toggle=document.getElementById('toggle-labels'),was=toggle.getAttribute('aria-pressed')==='true';
  if(!was)toggle.click();
  const shown=read();toggle.click();const hidden=read();if(was)toggle.click();
  return {shown,hidden};
 });
 assert.deepStrictEqual(teleportLabels.shown,['1','1','1','2','2','','','1','2','1']);
 assert(teleportLabels.hidden.every(s=>s===''));
 // 7. Certify must not treat a depth-limited score bound as a global optimality proof.
 await open('1.8',true);
 await page.fill('#solver-max-depth','2');
 await page.click('#solver-certify');
 await page.waitForSelector('#solver-result:not([hidden])',{timeout:60000});
 const limited=await text('#solver-verdict'),limitedNote=await text('#solver-note');
 assert(/within 2 moves/i.test(limited),limited);
 assert(/not been certified optimal/i.test(limitedNote),limitedNote);
 assert(!/Current route certified optimal/i.test(limited),limited);
 await page.keyboard.press('Escape');
 assert.deepStrictEqual(errors,[],'page errors: '+errors.join(' | '));
 console.log('ui-test: all checks pass');await browser.close();s.close();})().catch(e=>{console.log('FAIL',e.message);process.exit(1);});
