"""Test saved-match restart and queued cards; optional HEARTS_URL tests real reloads."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
URL = os.environ.get('HEARTS_URL')
KEY = 'hearts.match.v1'
THEME_KEY = 'hearts.boardTheme'
HTML = (ROOT / 'index.html').read_text(encoding='utf-8')
HTML = HTML.replace('<link rel="stylesheet" href="style.css">', '<style>' + (ROOT / 'style.css').read_text(encoding='utf-8') + '</style>')
for name in ['engine.js', 'neural/inference.js', 'neural/weights.js', 'neural/v2/inference.js', 'neural/weights-v2.js', 'app.js']:
    HTML = HTML.replace('<script src="' + name + '"></script>', '<script>' + (ROOT / name).read_text(encoding='utf-8') + '</script>')

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None, args=['--no-sandbox'])
    context = browser.new_context(viewport={'width': 1200, 'height': 700})
    errors = []
    def fresh(saved=None):
        page = context.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        if URL:
            page.goto(URL)
        else:
            # Transfer both independent storage keys to a new document.
            initial = json.dumps(saved or {})
            shim = f'<script>Object.defineProperty(window,"localStorage",{{value:new class{{v={initial};getItem(k){{return this.v[k]??null}}setItem(k,v){{this.v[k]=v}}}}}})</script>'
            page.set_content(shim + HTML)
        return page

    page = fresh()
    def state():
        return page.evaluate('''() => JSON.stringify({game,controllers,seed:activeSeed,deal:dealRng.s,bots:botRng.map(r=>r.s),journal,paused,selection,lastTrick,passReveal,queued,queueRejected,passedNotice,roundLog,matchLog,historyMode,speed:$('speed').value,boardTheme:document.documentElement.getAttribute('data-board-theme'),darkMode:$('dark-mode').checked})''')
    def restart():
        global page
        before = state()
        if URL:
            page.reload()
        else:
            saved = page.evaluate('keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))', [KEY, THEME_KEY])
            page.close()
            page = fresh(saved)
        assert state() == before, 'restored match differs'
        assert not page.locator('#save-status').is_visible()
    def step():
        page.locator('#step').evaluate('(e)=>e.click()')
    def click_card(c):
        name = page.evaluate('(c)=>cardName(c)', c)
        page.get_by_role('button', name=name, exact=True).click()

    page.locator('#player-settings summary').click()
    page.get_by_role('checkbox',name='Dark mode').uncheck()
    page.locator('#seed').fill('12345')
    for p in range(1,4):
        page.locator('#controller'+str(p)).select_option('random')
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    page.locator('#pause').click()
    assert page.evaluate("document.documentElement.getAttribute('data-board-theme')==='light'")
    page.locator('#player-settings summary').click()
    page.locator('#speed').select_option('900')
    page.locator('#player-settings summary').click()
    page.locator('#seat0 button.card').nth(0).click()
    page.locator('#seat0 button.card').nth(1).click()
    restart()
    assert page.evaluate("document.documentElement.getAttribute('data-board-theme')==='light' && !$('dark-mode').checked")
    assert page.locator('#seat0 .selected').count()==2
    page.locator('#player-settings summary').click()
    page.get_by_role('checkbox',name='Dark mode').check()
    page.locator('#player-settings summary').click()
    page.locator('#seat0 button.card').nth(2).click()
    page.locator('#confirm').click()
    step()
    restart()  # Mid-exchange, including random bot state.
    assert page.evaluate("document.documentElement.getAttribute('data-board-theme')==='dark' && $('dark-mode').checked")
    while page.evaluate("game.phase==='pass'"):
        step()
    assert page.evaluate('passReveal && game.history.length===0')
    assert page.locator('#seat0 .pass-received').count()==3
    restart()  # Preserve the paused incoming group across reload.
    assert page.locator('#seat0 .pass-received').count()==3
    step()
    assert page.evaluate('!passReveal && game.history.length===0')
    # Reach the first completed trick; normal hand clicks still play immediately.
    while not page.evaluate('!!lastTrick'):
        if page.evaluate('game.actor===human'):
            click_card(page.evaluate('E.legal(game.observe(human))[0]'))
        else:
            step()
    # Predict the upcoming human legal set using an isolated copy solely in the test.
    def future_choices():
        return page.evaluate('''() => {const g=Object.assign(new E.Game(),JSON.parse(JSON.stringify(game))),r=botRng.map(x=>new E.Rng(x.s));while(g.phase==='play'&&g.actor!==human){const p=g.actor;playMove(g,E.randomCard(g.observe(p),r[p]));}return g.phase==='play'?[E.legal(g.observe(human)),g.observe(human).hand]:[[],[]]}''')
    legal, hand = future_choices()
    assert legal and len(hand)>1
    # Replace a queued choice, cancel it, then save a legal queued choice.
    click_card(hand[0]); assert page.locator('#seat0 .queued').count()==1
    click_card(hand[1]); assert page.evaluate('queued')==hand[1]
    click_card(hand[1]); assert page.evaluate('queued') is None
    c = legal[0]
    click_card(c)
    assert 'queued' in page.locator('#status').inner_text()
    restart()
    assert page.evaluate('queued')==c and page.locator('#seat0 .queued').count()==1
    # At Fast speed, a bot action may render between pointer-down and pointer-up.
    # The held legal button must remain connected, and the click must still queue.
    click_card(c)
    assert page.evaluate('queued') is None
    page.locator('#player-settings summary').click()
    page.locator('#speed').select_option('70')
    page.locator('#player-settings summary').click()
    step()  # Clear the completed trick; seed 12345 leaves two bots before South.
    assert page.evaluate('game.actor!==human && game.phase==="play" && !lastTrick')
    held=page.locator(f'#seat0 button[data-card="{c}"]')
    box=held.bounding_box()
    held.evaluate('(e)=>window.heldCard=e')
    prior=page.evaluate('game.history.length')
    page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
    page.mouse.down()
    page.evaluate('''() => new Promise(resolve=>setTimeout(()=>{advance();resolve()},Number($('speed').value)))''')
    assert page.evaluate('game.history.length')==prior+1
    assert page.evaluate('heldCard.isConnected && game.actor!==human && !lastTrick')
    assert held.evaluate('(e)=>e===window.heldCard')
    page.mouse.up()
    assert page.evaluate('queued')==c and held.get_attribute('aria-pressed')=='true'
    # Let the normal Fast-speed timer reach the human turn, without stepping.
    page.locator('#pause').click()
    page.wait_for_function('(c)=>game.played[0].includes(c)', arg=c, timeout=8000)
    page.locator('#pause').click()
    assert page.evaluate('(c)=>game.played[0].includes(c)',c)
    assert page.locator('#seat0 .queued').count()==0
    # Find a later animation with a legal-set restriction for the upcoming turn.
    for _ in range(100):
        if page.evaluate('!!lastTrick && game.phase===\'play\''):
            legal,hand=future_choices()
            if legal and set(hand)-set(legal): break
        if page.evaluate('!lastTrick && game.actor===human'):
            page.evaluate('choose(E.legal(game.observe(human))[0])')
        else:
            step()
    else: raise AssertionError('No illegal queue fixture found')
    c=next(x for x in hand if x not in legal)
    click_card(c)
    for _ in range(5):
        if page.evaluate('queued===null'):break
        step()
    assert page.evaluate('(c)=>queueRejected && game.actor===human && game.observe(human).hand.includes(c)',c)
    assert 'not legal' in page.locator('#status').inner_text()
    restart()
    # Finish the round and reload its completed-trick animation and scored history.
    while page.evaluate("game.phase==='play'"):
        if page.evaluate('!lastTrick && game.actor===human'):
            page.evaluate('choose(E.legal(game.observe(human))[0])')
        else:step()
    assert page.evaluate('!!lastTrick && roundLog.length===1')
    first_scores=page.evaluate('game.scores')
    restart()
    assert page.locator('#history tbody tr td').all_inner_texts()[1:]==list(map(str,first_scores))
    assert page.locator('#history tfoot td').all_inner_texts()==['Total']+list(map(str,first_scores))
    step()
    assert page.locator('#next').is_visible()
    captures=page.locator('.hand.captured .card').evaluate_all('els=>els.map(e=>e.dataset.card)')
    assert len(captures)==14 and len(set(captures))==14
    restart()
    assert page.locator('.hand.captured .card').evaluate_all('els=>els.map(e=>e.dataset.card)')==captures
    page.keyboard.press('n')
    assert page.locator('.hand.captured').count()==0
    restart()
    assert 'Round 2' in page.locator('#round').inner_text()
    # Finish a real match via the live action journal, then inspect the completed
    # result before and after starting another match and reloading.
    def finish_match():
        return page.evaluate("""() => {
            cancel();paused=true;
            while(game.phase!=='end'){
                if(game.phase==='between'){nextRound();continue;}
                lastTrick=null;
                const p=game.actor,o=game.observe(p);
                const c=controllers[p]==='random'?E.randomCard(o,botRng[p]):controllers[p]==='heuristic'?E.heuristic(o):E.legal(o)[0];
                apply(c);
            }
            render();return game.scores.slice();
        }""")
    scores=finish_match()
    page.locator('#history-view').select_option('matches')
    assert page.locator('#history tbody tr').count()==1
    assert page.locator('#history tbody tr td').all_inner_texts()==['1']+list(map(str,scores))
    assert page.locator('#history tfoot .wins-row td').all_inner_texts()==['Wins']+['1' if x==min(scores) else '0' for x in scores]
    assert page.locator('#history table').evaluate("el => el.lastElementChild.tagName === 'TFOOT'")
    restart()
    assert page.evaluate('matchLog.length')==0 and page.locator('#history tbody tr').count()==1
    # N cannot skip the terminal trick animation, but can archive and start
    # a new match once the completed match is visible.
    page.keyboard.press('n')
    assert page.evaluate("game.phase==='end' && matchLog.length===0")
    step()
    assert page.evaluate("game.phase==='end' && !lastTrick")
    page.keyboard.press('N')
    page.locator('#pause').click()
    assert page.evaluate('matchLog.length')==1 and page.locator('#history tbody tr').count()==1
    assert page.evaluate('activeSeed')!=12345
    fresh_seed=page.evaluate('activeSeed')
    restart()
    assert page.evaluate('activeSeed')==fresh_seed
    page.locator('#new').click()
    page.locator('#pause').click()
    assert page.evaluate('matchLog.length')==1
    assert page.evaluate('activeSeed')!=fresh_seed
    # A different lineup has its own history. Switching back restores the previous record.
    page.locator('#player-settings summary').click()
    page.locator('#controller1').select_option('heuristic')
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    page.locator('#pause').click()
    assert page.locator('#history tbody tr').count()==0
    page.locator('#player-settings summary').click()
    page.locator('#controller1').select_option('random')
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    page.locator('#pause').click()
    assert page.locator('#history tbody tr').count()==1
    # Every tied winner receives full win credit. This fixture is only in test storage.
    page.evaluate("""() => {matchLog.push({controllers:controllers.slice(),seed:12345,scores:[45,45,80,102]});render();}""")
    assert page.locator('#history tbody tr').count()==2
    assert page.locator('#history .wins-row td').all_inner_texts()==['Wins']+[str(int(x==min(scores))+int(p<2)) for p,x in enumerate(scores)]
    restart()
    assert page.locator('#history tbody tr').count()==2
    # The compact history fits the smallest portrait and short landscape layouts.
    for width,height in [(320,568),(667,375),(1200,700)]:
        page.set_viewport_size({'width':width,'height':height})
        page.wait_for_timeout(50)
        assert page.evaluate("document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth")
        assert page.locator('#history').evaluate("e=>getComputedStyle(e).overflowY==='auto' && e.getBoundingClientRect().bottom<=innerHeight")
        assert page.locator('#history tbody tr').last.locator('td').first.inner_text()=='2'
    # Find legal forced-turn fixtures using only actual game actions. Verify
    # that autoplay uses the normal timer, pause prevents it, and Step works.
    def forced_fixture(kind):
        return page.evaluate("""kind => {
            cancel();paused=true;
            for(let seed=1;seed<=200;seed++){
                const g=new E.Game(),rng=new E.Rng(seed),moves=[];
                g.start(E.deal(rng));
                while(g.actor>=0){
                    const o=g.observe(g.actor),lm=E.legal(o);
                    const wanted=kind==='zero'?lm.length===1&&lm[0]===0:
                        kind==='follow'?lm.length===1&&o.hand.length>1&&lm[0]!==0:
                        kind==='last'?lm.length===1&&g.tricks===12:lm.length>1;
                    if(g.phase==='play'&&g.actor===0&&wanted){
                        game=g;human=0;controllers=['human','random','random','random'];
                        lastTrick=null;passReveal=false;queued=null;queueRejected=false;selection=[];roundLog=[];
                        journal=[moves];$('speed').value='70';render();schedule();
                        return lm[0];
                    }
                    const c=E.randomCard(o,rng);playMove(g,c);moves.push(c);
                }
            }
            throw Error('No forced-turn fixture: '+kind);
        }""",kind)

    c=forced_fixture('zero')
    assert c==0 and page.locator('#step').is_enabled()
    page.wait_for_timeout(150)
    assert page.evaluate('game.actor===human && game.history.length===0')
    page.locator('#pause').click()
    page.wait_for_function('(c)=>game.played[0].includes(c)',arg=c,timeout=2000)
    assert page.evaluate('(c)=>journal[0].includes(c)',c)
    for kind in ['follow','last']:
        c=forced_fixture(kind)
        assert page.locator('#step').is_enabled()
        if kind=='follow':
            # An illegal card is still disabled, despite identical face styling.
            illegal=page.locator('#seat0 button.card:disabled').first
            assert illegal.is_disabled()
            before=page.evaluate('JSON.stringify(game)')
            illegal.evaluate('e=>e.click()')
            assert page.evaluate('JSON.stringify(game)')==before
        step()
        assert page.evaluate('(c)=>paused && game.played[0].includes(c) && journal[0].at(-1)===c',c)
    c=forced_fixture('choice')
    assert page.locator('#step').is_disabled()
    before=page.evaluate('JSON.stringify(game)')
    page.locator('#pause').click()
    page.keyboard.press('n')
    page.wait_for_timeout(150)
    assert page.evaluate('JSON.stringify(game)')==before
    assert not errors, errors
    browser.close()
print('Saved-match and queued-play tests OK ('+('real reload' if URL else 'fresh document with stored snapshot')+')')
