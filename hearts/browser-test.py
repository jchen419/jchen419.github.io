"""Headless UI smoke test; pip install playwright and install Chromium first."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1200, 'height': 700})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    if os.environ.get('HEARTS_URL'):
        page.goto(os.environ['HEARTS_URL'])
    else:
        root = Path(__file__).resolve().parent
        html = (root / 'index.html').read_text(encoding='utf-8')
        html = html.replace('<link rel="stylesheet" href="style.css">', '<style>' + (root / 'style.css').read_text(encoding='utf-8') + '</style>')
        for name in ['engine.js', 'neural/inference.js', 'neural/weights.js', 'neural/v2/inference.js', 'neural/weights-v2.js', 'app.js']:
            html = html.replace('<script src="' + name + '"></script>', '<script>' + (root / name).read_text(encoding='utf-8') + '</script>')
        # Inline pages lack an origin in the development sandbox. Supply the storage API
        # so gameplay tests exercise save writes without introducing a warning into layout.
        page.set_content('<script>Object.defineProperty(window,"localStorage",{value:new class{getItem(k){return this[k]??null}setItem(k,v){this[k]=v}}})</script>'+html)

    def settings():
        if not page.locator('#player-settings').evaluate('(el) => el.open'):
            page.locator('#player-settings summary').click()
        page.wait_for_function('''() => {const b=document.querySelector('#player-settings summary').getBoundingClientRect(),p=document.querySelector('.settings-panel').getBoundingClientRect();return Math.abs(p.top-b.bottom-4)<1 && p.left<=b.left+1 && p.right>=b.right-1 && p.left>=0 && p.right<=innerWidth+1}''')

    def start(human, width=1200):
        page.set_viewport_size({'width': width, 'height': 700 if width>=760 else 844})
        settings()
        page.locator('#speed').select_option('900')
        page.locator('#seed').fill('12345')
        for p in range(4):
            page.locator('#controller' + str(p)).select_option('human' if p == human else 'heuristic')
        # On a narrow screen the open popover may cover a wrapped toolbar button.
        page.locator('#player-settings summary').click()
        if human < 0:
            # Pause before the zero-delay spectator exchange can run.
            page.locator('#new').evaluate("(el) => {el.click();document.getElementById('pause').click()}")
        else:
            page.locator('#new').click()
            page.locator('#pause').click()
        assert not page.locator('#player-settings').evaluate('(el) => el.open')

    def step():
        assert page.locator('#step').is_enabled()
        page.locator('#step').evaluate('(el) => el.click()')

    def geometry():
        return page.evaluate('''() => [...document.querySelectorAll('.hand')].map(el => {
            const rect = e => {const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
            return {box:rect(el),captured:el.classList.contains('captured'),cards:[...el.children].map(slot => ({box:rect(slot),n:slot.childElementCount}))};
        })''')

    def check_rows():
        for i, hand in enumerate(geometry()):
            cards = hand['cards']
            assert all(c['n'] == 1 for c in cards)
            if cards:
                # DOM order: North, West, East, South. The side rows are rotated.
                axis = 1 if i in (0, 3) else 0
                assert max(c['box'][axis] for c in cards) - min(c['box'][axis] for c in cards) < .02
        assert page.evaluate('''() => [...document.querySelectorAll('.card-face')].every(e => Math.abs(e.offsetHeight/e.offsetWidth-1.4)<.07)''')
        assert page.evaluate("""() => [...document.querySelectorAll('.hand-slot .card-corner:not(.bottom)')].every(e => {
            const suit=e.querySelector('.card-suit'),rank=e.querySelector('.card-rank');
            return parseFloat(getComputedStyle(suit).fontSize)>parseFloat(getComputedStyle(rank).fontSize) && e.offsetLeft+e.offsetWidth<=e.closest('.card').offsetWidth+1;
        })""")
        assert page.evaluate("""() => [0,1,2,3].every(p=>{
            const el=document.querySelector('#seat'+p+' .seat-points');
            return game.raw[p]===0?!el:el&&el.textContent===' · '+game.raw[p];
        })""")
        # Move legality no longer changes a card's fill, border or opacity.
        # The amber received tint, selected outline and queue highlight remain.
        assert page.evaluate("""() => [...document.querySelectorAll('.hand button.card:not(.selected):not(.queued)')].every(e=>{
            const style=getComputedStyle(e.querySelector('.card-face'));
            return style.backgroundColor===(e.classList.contains('received')?'rgb(72, 59, 41)':'rgb(38, 51, 59)') &&
                style.borderTopColor==='rgb(130, 144, 149)' && getComputedStyle(e).opacity==='1';
        })""")
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight')

    # Check both palettes, suit colors and all face states, including queued
    # received cards. Toggling the theme must not alter the current match.
    assert page.evaluate("""() => {
        const table=document.querySelector('.table'),fixture=document.createElement('div');
        fixture.style.cssText='position:absolute;visibility:hidden';table.append(fixture);
        const luma=rgb=>{
            const v=rgb.match(/\\d+/g).slice(0,3).map(n=>{const s=Number(n)/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4});
            return .2126*v[0]+.7152*v[1]+.0722*v[2];
        };
        const contrast=(a,b)=>{a=luma(a);b=luma(b);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
        const box=$('dark-mode'),before=JSON.stringify({game,journal,paused,selection,queued,passReveal,lastTrick});
        try{
            for(const dark of [false,true]){
                box.checked=dark;box.dispatchEvent(new Event('change'));
                const theme=dark?'dark':'light',palette=dark?['rgb(38, 51, 59)','rgb(72, 59, 41)','rgb(33, 67, 78)','rgb(24, 70, 50)','rgb(130, 144, 149)']:['rgb(255, 253, 246)','rgb(255, 244, 217)','rgb(219, 247, 255)','rgb(12, 144, 58)','rgb(198, 207, 201)'];
                if(document.documentElement.getAttribute('data-board-theme')!==theme||localStorage.getItem(THEME_KEY)!==theme||getComputedStyle(table).backgroundColor!==palette[3])return false;
                for(const c of [0,13,26,39])for(const state of ['', 'received', 'selected', 'queued', 'received queued'])for(const disabled of [false,true]){
                    const el=card(c,()=>{},disabled);if(state)el.classList.add(...state.split(' '));fixture.append(el);
                    const bg=getComputedStyle(el.querySelector('.card-face')),ink=getComputedStyle(el);
                    const expected=state.includes('queued')?palette[2]:state==='received'?palette[1]:palette[0];
                    if(bg.backgroundColor!==expected||bg.borderTopColor!==palette[4]||contrast(ink.color,bg.backgroundColor)<4.5||ink.opacity!=='1')return false;
                    if(state.includes('queued')&&bg.outlineColor!=='rgb(113, 228, 255)')return false;
                    if(state==='selected'&&bg.outlineStyle==='none')return false;
                    el.remove();
                }
                const back=backCard();fixture.append(back);
                if(getComputedStyle(back.querySelector('.card-face')).backgroundImage==='none')return false;
                back.remove();
            }
            return before===JSON.stringify({game,journal,paused,selection,queued,passReveal,lastTrick});
        }finally{fixture.remove();setBoardTheme(true,true)}
    }""")
    assert not page.locator('#player-settings').evaluate('(el) => el.open')
    assert page.locator('.controls').evaluate("e => e.firstElementChild.id==='help' && e.lastElementChild.id==='new'")
    assert page.locator('#player-settings summary').inner_text()=='Options'
    assert page.locator('#player-settings #speed').count()==1
    assert not page.locator('#speed').is_visible()
    assert not page.locator('#dark-mode').is_visible()
    settings()
    theme_box=page.get_by_role('checkbox',name='Dark mode')
    assert theme_box.is_checked()
    theme_box.uncheck()
    assert page.locator('.table').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(12, 144, 58)'
    theme_box.check()
    assert page.locator('.table').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(24, 70, 50)'
    page.locator('#player-settings summary').click()
    assert page.locator('#pause .pause-icon').is_visible()
    assert not page.locator('#pause .resume-icon').is_visible()
    assert page.locator('#step .toolbar-icon').is_visible()
    page.locator('#player-settings summary').dblclick()
    assert page.evaluate('getSelection().toString()') == ''
    assert not page.locator('#player-settings').evaluate('(el) => el.open')
    page.locator('#help').click()
    assert page.locator('#help-dialog').is_visible()
    page.locator('#help-dialog h2').click()
    assert page.locator('#help-dialog').is_visible()
    assert page.locator('#help-dialog h3').all_inner_texts()==['Rules','Controls']
    assert page.locator('#help-close').is_visible()
    page.get_by_role('button',name='Close help',exact=True).click()
    assert not page.locator('#help-dialog').is_visible()
    page.locator('#help').click()
    page.mouse.click(2, 2)
    assert not page.locator('#help-dialog').is_visible()
    page.locator('#help').click()
    page.keyboard.press('Escape')
    assert not page.locator('#help-dialog').is_visible()
    settings()
    page.locator('#seed').click()
    assert page.locator('#player-settings').evaluate('(el) => el.open')
    page.locator('h1').click()
    assert not page.locator('#player-settings').evaluate('(el) => el.open')
    page.keyboard.press('p')
    assert page.locator('#pause').inner_text()=='Resume'
    assert page.get_by_role('button', name='Resume', exact=True).is_visible()
    assert page.locator('#pause .resume-icon').is_visible()
    assert not page.locator('#pause .pause-icon').is_visible()
    page.keyboard.press('P')
    assert page.locator('#pause').inner_text()=='Pause'
    assert page.locator('#pause .pause-icon').is_visible()
    assert not page.locator('#pause .resume-icon').is_visible()
    page.keyboard.press('n')
    assert 'Round 1' in page.locator('#round').inner_text()
    assert page.locator('.history-panel').bounding_box()['x'] > page.locator('.table').bounding_box()['x'] + page.locator('.table').bounding_box()['width'] - 1

    assert page.locator('#seat0 .seat-title').inner_text() == 'You'
    assert page.locator('h1 .title-heart').count()==1
    assert page.locator('link[rel="icon"]').get_attribute('href')=='heart.svg'
    settings()
    before=page.evaluate('JSON.stringify({game,activeSeed,deal:dealRng.s,journal})')
    old_seed=int(page.locator('#seed').input_value())
    page.locator('#reroll-seed').click()
    new_seed=int(page.locator('#seed').input_value())
    assert 1<=new_seed<=4294967295 and new_seed!=old_seed
    assert page.evaluate('JSON.stringify({game,activeSeed,deal:dealRng.s,journal})')==before
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    assert page.evaluate('activeSeed')==new_seed
    page.locator('#new').click()
    auto_seed=page.evaluate('activeSeed')
    assert auto_seed!=new_seed
    settings()
    page.locator('#seed').fill(str(auto_seed))
    # Explicitly enter even the same seed to replay its deal.
    page.locator('#seed').dispatch_event('input')
    page.keyboard.press('p')
    assert page.locator('#pause').inner_text()=='Pause'
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    assert page.evaluate('activeSeed')==auto_seed
    assert 'South' not in page.locator('body').inner_text()
    assert not page.locator('.seat-meta, .seat-controller, #broken').count()
    # Actual pointer clicks on every exposed card, including rotated side hands.
    # One full human round at each desktop seat, plus two representative mobile seats.
    for human, width in [(0, 1200), (1, 1200), (2, 1200), (3, 1200), (0, 390), (3, 390)]:
        start(human, width)
        while not page.locator('#confirm').is_visible():
            step()
        hand = page.locator(f'#seat{human} button.card')
        assert hand.count() == 13
        for p in range(4):
            if p != human:
                assert page.locator(f'#seat{p} .card.back').count() == 13
                assert page.locator(f'#seat{p} .card:not(.back)').count() == 0
        check_rows()
        assert page.locator('#confirm').is_disabled()
        assert page.locator('#pass-arrow').is_disabled()
        for i in range(13):
            card = hand.nth(i)
            card.click()
            assert card.get_attribute('aria-pressed') == 'true'
            assert card.evaluate('e=>new DOMMatrix(getComputedStyle(e).transform).m42 <= -9')
            card.click()
            assert card.get_attribute('aria-pressed') == 'false'
        for i in (0, 5, 12):
            hand.nth(i).click()
        assert page.locator('#confirm').is_enabled()
        assert page.locator('#pass-arrow').is_enabled()
        # Test both confirmation controls, including the rotated arrows.
        page.locator('#confirm' if human==0 and width==1200 else '#pass-arrow').click()
        assert page.locator('#pass-arrow').is_disabled()
        while page.evaluate("game.phase === 'pass'"):
            step()
        assert page.locator(f'#seat{human} .received').count() == 3
        assert page.evaluate('passReveal && game.history.length===0')
        assert page.locator('.pass-received').count() == 3
        assert page.locator(f'#seat{human} .hand').evaluate("""el => {
            const cards=[...el.querySelectorAll('.card')],incoming=game.observe(human).received;
            return cards.slice(-3).every((e,i)=>Number(e.dataset.card)===incoming[i]&&e.classList.contains('pass-received')&&new DOMMatrix(getComputedStyle(e).transform).m42<=-9);
        }""")
        for p in range(4):
            if p != human:
                assert page.locator(f'#seat{p} .back').count() == 13
                assert page.locator(f'#seat{p} .pass-received').count() == 0
        step()
        assert not page.evaluate('passReveal')
        assert page.evaluate("""() => [...document.querySelectorAll('#seat'+human+' .card')].map(e=>Number(e.dataset.card)).join()===game.observe(human).hand.join()""")
        assert page.locator(f'#seat{human} .selected, #seat{human} .queued').count() == 0
        assert page.locator(f'#seat{human} .received .card-face').evaluate_all("els=>els.every(e=>getComputedStyle(e).borderTopWidth==='1px' && getComputedStyle(e).outlineStyle==='none')")
        fixed = [h['box'] for h in geometry()]
        previous_count = 52
        for _ in range(90):
            if page.locator('#next').is_visible():
                break
            allowed = page.locator(f'#seat{human} button.card:enabled')
            if page.evaluate('!lastTrick && game.actor===human') and allowed.count():
                allowed.first.evaluate('(el) => el.click()')
            else:
                step()
            now = geometry()
            assert [h['box'] for h in now] == fixed
            count = sum(len(h['cards']) for h in now if not h['captured'])
            if previous_count - count > 1:
                assert count == 0
                assert page.evaluate("game.phase !== 'play' && game.raw.reduce((a,b)=>a+b,0)===26 && game.history.length===52")
            else:
                assert previous_count - count in (0, 1)
            previous_count = count
            check_rows()
        assert previous_count == 0 and page.locator('#next').is_visible()
        assert page.locator('#history tbody tr').count() == 1
        round_scores=page.evaluate('game.scores')
        assert page.locator('#history tbody tr td').all_inner_texts()[1:]==list(map(str,round_scores))
        assert page.locator('#history tfoot .total-row td').all_inner_texts()==['Total']+list(map(str,round_scores))
        assert 'Round complete' in page.locator('#status').inner_text()
        assert page.locator('.hand.captured').count()==4
        assert page.locator('.hand.captured .card').count()==14
        assert page.locator('.hand.captured button, .hand.captured .back').count()==0
        assert page.evaluate("""() => {
            const seen=[];
            for(let p=0;p<4;p++){
                const cards=[...document.querySelectorAll('#seat'+p+' .captured .card')].map(e=>Number(e.dataset.card));
                seen.push(...cards);
                if(cards.reduce((n,c)=>n+E.penalty(c),0)!==game.raw[p])return false;
                for(const c of cards){
                    const i=4*Math.floor(game.history.indexOf(c)/4);
                    const trick=game.history.slice(i,i+4);
                    if(game.seats[i+E.winningIndex(trick)]!==p)return false;
                }
            }
            return new Set(seen).size===14&&seen.every(c=>E.penalty(c)>0);
        }""")
        assert page.locator('#trick').is_hidden()
        assert page.locator('.center').evaluate('''el => {const a=el.getBoundingClientRect(), b=el.closest('.board').getBoundingClientRect();return Math.abs((a.top+a.bottom)-(b.top+b.bottom))<2}''')
        page.keyboard.press('n')
        assert 'Round 2' in page.locator('#round').inner_text()
        assert page.locator('.hand.captured').count()==0
        print(f'Human seat {human}, width {width}: full round OK', flush=True)

    # Find a reproducible deal whose last penalty trick precedes trick 13.
    # The accelerated UI must settle exactly as the full, normally played engine does.
    assert page.evaluate('''() => {
        cancel();paused=true;
        for(let seed=1;seed<=1000;seed++){
            const rng=new E.Rng(seed),deck=E.deal(rng),reference=new E.Game(),moves=[];
            reference.start(deck);
            while(reference.actor>=0){
                const c=E.randomCard(reference.observe(reference.actor),rng);
                const finalPoints=reference.phase==='play'&&reference.trick.length===3&&reference.tricks<12&&reference.raw.reduce((a,b)=>a+b,0)+reference.trick.concat(c).reduce((a,v)=>a+E.penalty(v),0)===26;
                if(finalPoints){
                    game=new E.Game();game.start(deck);for(const m of moves)game.act(m);
                    lastTrick=null;roundLog=[];
                    const prior=game.history.length;
                    reference.act(c);while(reference.actor>=0)reference.act(E.randomCard(reference.observe(reference.actor),rng));
                    apply(c);render();
                    return prior<51&&game.history.length===52&&game.phase===reference.phase&&game.raw.join()===reference.raw.join()&&game.scores.join()===reference.scores.join()&&roundLog.length===1&&lastTrick.points>0;
                }
                reference.act(c);moves.push(c);
            }
        }
        return false;
    }''')
    # Invalid settings must not replace the current game.
    start(0)
    settings()
    page.locator('#controller1').select_option('human')
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    assert 'at most one' in page.locator('#error').inner_text()
    start(-1)
    assert 'Spectator' in page.locator('#mode').inner_text()
    assert page.locator('.hand .card:not(.back)').count() == 52
    assert page.locator('#seat0 .seat-title').inner_text() == 'South'
    # All twelve selections in one spectator step; incoming groups remain
    # visible while paused, then sort in a second step without playing a card.
    assert page.evaluate("game.phase==='pass' && journal[0].length===0")
    step()
    assert page.evaluate("passReveal && game.phase==='play' && journal[0].length===12 && game.history.length===0")
    assert page.locator('.pass-received').count()==12
    assert page.evaluate("""() => [0,1,2,3].every(p=>{
        const cards=[...document.querySelectorAll('#seat'+p+' .hand .card')],o=game.observe(p);
        return cards.length===13&&cards.slice(0,10).map(e=>Number(e.dataset.card)).join()===o.hand.filter(c=>!o.received.includes(c)).join()&&cards.slice(-3).every((e,i)=>Number(e.dataset.card)===o.received[i]&&e.classList.contains('pass-received')&&new DOMMatrix(getComputedStyle(e).transform).m42<=-9);
    })""")
    page.wait_for_timeout(600)
    assert page.evaluate('passReveal && game.history.length===0')
    step()
    assert page.evaluate('!passReveal && game.history.length===0')
    assert page.locator('.pass-received').count()==0
    assert page.evaluate("""() => [0,1,2,3].every(p=>[...document.querySelectorAll('#seat'+p+' .hand .card')].map(e=>Number(e.dataset.card)).join()===game.observe(p).hand.join())""")
    # Even at Slow speed the exchange itself is immediate; only the received
    # display waits for the fixed half-second reveal before regular play.
    start(-1)
    page.locator('#pause').click()
    page.wait_for_function("passReveal", timeout=800)
    page.wait_for_function("!passReveal", timeout=1500)
    page.locator('#pause').click()
    assert page.evaluate("game.phase==='play' && game.history.length===0")
    for _ in range(100):
        if page.locator('#next').is_visible():
            break
        step()
    assert page.locator('#next').is_visible()
    assert page.locator('#history tbody tr').count() == 1
    page.locator('#pause').click()
    start(0, 390)
    page.wait_for_timeout(700)
    assert page.locator('#confirm').is_visible()
    assert page.locator('#seat0 button.card').count() == 13
    assert page.locator('.table').evaluate('(el) => getComputedStyle(el).backgroundColor') == 'rgb(24, 70, 50)'
    assert page.locator('.hand-slot').count() == 52
    assert page.locator('.history-panel').bounding_box()['y'] >= page.locator('.table').bounding_box()['y'] + page.locator('.table').bounding_box()['height']
    # Round-history values are score changes, not captured points on a moon.
    page.evaluate("""() => {
        const a=[6,6,7,7],b=E.settle(a,[26,0,0,0]);
        roundLog=[{round:1,raw:a,scores:a},{round:2,raw:[26,0,0,0],scores:b}];
        renderHistory();
    }""")
    assert page.locator('#history tbody tr').last.locator('td').all_inner_texts()==['2 ☾','0','26','26','26']
    assert page.locator('#history tfoot td').all_inner_texts()==['Total','6','32','33','33']
    page.evaluate("""() => {
        const a=[90,50,80,60],b=E.settle(a,[26,0,0,0]);
        roundLog=[{round:1,raw:[6,6,7,7],scores:a},{round:2,raw:[26,0,0,0],scores:b}];
        renderHistory();
    }""")
    assert page.locator('#history tbody tr').last.locator('td').all_inner_texts()==['2 ☾','-26','0','0','0']
    assert page.locator('#history tfoot td').all_inner_texts()==['Total','64','50','80','60']
    # Long histories scroll inside the panel; the page and both sticky rows
    # remain fixed, and ordinary game renders preserve a reader's position.
    page.evaluate('''() => {roundLog=Array.from({length:80},(_,i)=>({round:i+1,raw:[6,6,7,7],scores:[6*(i+1),6*(i+1),7*(i+1),7*(i+1)]}));renderHistory()}''')
    assert page.locator('#history-prev, #history-next').count()==0
    assert page.locator('#history tbody tr').count()==80
    widths=page.locator('#history th').evaluate_all('(els) => els.slice(1).map(e=>e.getBoundingClientRect().width)')
    assert max(widths)-min(widths)<.1
    assert page.locator('#history tbody tr').last.locator('td').first.inner_text()=='80'
    assert page.locator('#history tbody tr').first.locator('td').all_inner_texts()[1:]==['6','6','7','7']
    assert page.locator('#history tfoot td').all_inner_texts()==['Total','480','480','560','560']
    assert page.locator('#history').evaluate('e=>e.scrollHeight-e.clientHeight-e.scrollTop<=2')
    assert page.locator('#history').evaluate('e=>e.scrollHeight>e.clientHeight')
    page.locator('#history').evaluate('e=>e.scrollTop=0')
    page.locator('#history').hover()
    page.mouse.wheel(0,200)
    page.wait_for_function("document.getElementById('history').scrollTop>0")
    assert page.evaluate('scrollY===0')
    page.locator('#history').evaluate('e=>e.scrollTop=100')
    assert page.evaluate("""() => {
        const h=$('history'),table=h.firstElementChild,top=h.scrollTop;
        renderHistory();return h.firstElementChild===table&&h.scrollTop===top;
    }""")
    page.evaluate("""() => {roundLog.push({round:81,raw:[6,6,7,7],scores:[486,486,567,567]});renderHistory()}""")
    assert page.locator('#history').evaluate('e=>Math.abs(e.scrollTop-100)<=1')
    assert page.locator('#history tbody tr').count()==81
    assert page.locator('#history tfoot td').all_inner_texts()==['Total','486','486','567','567']
    page.locator('#history').evaluate('e=>e.scrollTop=e.scrollHeight')
    page.evaluate("""() => {roundLog.push({round:82,raw:[6,6,7,7],scores:[492,492,574,574]});renderHistory()}""")
    assert page.locator('#history').evaluate('e=>e.scrollHeight-e.clientHeight-e.scrollTop<=2')
    for width, height in [(320,568),(390,844),(667,375),(1024,600),(1366,768)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_timeout(30)
        check_rows()
        assert page.evaluate('''() => [...document.querySelectorAll('.hand')].every(el=>{const a=el.getBoundingClientRect(),b=el.closest('.board').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1})''')
        assert page.locator('#history').evaluate("""h=>{
            h.scrollTop=100;
            const box=h.getBoundingClientRect(),head=h.querySelector('th').getBoundingClientRect(),foot=h.querySelector('tfoot td').getBoundingClientRect();
            return h.scrollHeight>h.clientHeight&&Math.abs(head.top-box.top)<2&&Math.abs(foot.bottom-box.bottom)<2;
        }""")
        assert page.locator('.history-panel').evaluate("e=>Math.abs(e.getBoundingClientRect().bottom-document.querySelector('.workspace').getBoundingClientRect().bottom)<2")
        assert page.evaluate("document.documentElement.scrollHeight<=innerHeight&&scrollY===0")
    # Verify the short-screen help dialog scrolls independently and keeps X visible.
    page.set_viewport_size({'width':320,'height':568})
    page.locator('#help').click()
    assert page.locator('.help-content').evaluate('e=>e.scrollHeight>e.clientHeight')
    close_top=page.locator('#help-close').bounding_box()['y']
    page.locator('.help-content').evaluate('e=>e.scrollTop=e.scrollHeight')
    assert abs(page.locator('#help-close').bounding_box()['y']-close_top)<1
    page.locator('#help-close').click()
    assert not page.locator('#help-dialog').is_visible()
    # Compact mobile toolbar: no wrapping, no horizontal overflow, accessible
    # names remain available, and Options contains the live speed control.
    for width,height in [(320,568),(360,640),(390,844),(430,932),(760,1024),(667,375)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.evaluate("""() => {
            const title=document.querySelector('h1').getBoundingClientRect(),controls=[...document.querySelectorAll('.controls>.toolbar-button,#player-settings>summary')];
            const boxes=controls.map(e=>e.getBoundingClientRect());
            return boxes.length===5&&Math.max(...boxes.map(b=>b.top))-Math.min(...boxes.map(b=>b.top))<2&&boxes.every(b=>b.left>=title.right&&b.right<=innerWidth)&&controls.every(e=>e.getAttribute('aria-label')&&getComputedStyle(e.querySelector('.toolbar-label')).display==='none')&&document.documentElement.scrollWidth<=innerWidth;
        }""")
        if height>500:
            assert page.locator('.history-panel').bounding_box()['height']>=min(230,max(130,height*.25))-1
        settings()
        assert page.locator('#speed').is_visible()
        assert page.locator('.options-version').is_visible()
        page.locator('#speed').select_option('70')
        assert page.evaluate("$('speed').value==='70'")
        page.locator('#speed').select_option('900')
        page.locator('#player-settings summary').click()
        assert not page.locator('#speed').is_visible()
        assert page.get_by_role('button',name='New match',exact=True).is_visible()
    # A 14-card moon must fit the same hand geometry at every orientation.
    for width,height in [(320,568),(667,375),(1200,700)]:
        page.set_viewport_size({'width':width,'height':height})
        page.wait_for_timeout(30)
        for p in range(4):
            page.evaluate("""p => {
                const rows=Array.from({length:4},()=>[]);
                rows[p]=[E.QS,...Array.from({length:13},(_,i)=>39+i)];
                for(let q=0;q<4;q++)renderSeat(q,[],false,false,rows);
            }""",p)
            assert page.locator('#seat'+str(p)+' .full-capture .card').count()==14
            assert page.locator('#seat'+str(p)+' .hand').evaluate("""el=>{
                const b=el.getBoundingClientRect();
                return [...el.querySelectorAll('.card-face')].every(e=>{
                    const a=e.getBoundingClientRect();
                    return a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
                });
            }""")
    # Pass arrows point from the board center to the correct absolute recipient.
    # Test all human seats, spectator mode and hold rounds at both viewport sizes.
    for width,height in [(1200,700),(320,568)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.evaluate("""() => {
            cancel();paused=true;
            const arrow=$('pass-arrow'),rng=new E.Rng(71);
            for(let h=-1;h<4;h++)for(let round=0;round<4;round++){
                game=new E.Game();game.round=round-1;game.start(E.deal(rng));
                human=h;lastTrick=null;passReveal=false;selection=[];queued=null;render();
                if(game.phase!=='pass'){if(!arrow.hidden)return false;continue;}
                const target=((h>=0?h:game.actor)+game.direction)%4;
                if(arrow.hidden||Number(arrow.dataset.target)!==target)return false;
                const matrix=new DOMMatrix(getComputedStyle(arrow).transform);
                const vectors=[[0,1],[-1,0],[0,-1],[1,0]];
                if(Math.abs(-matrix.c-vectors[target][0])>.01||Math.abs(-matrix.d-vectors[target][1])>.01)return false;
                const a=arrow.getBoundingClientRect(),b=$('status').getBoundingClientRect();
                if(a.width<25||a.height<25||a.bottom>b.top+1)return false;
            }
            return true;
        }""")
        assert page.locator('#history table').evaluate('e=>parseFloat(getComputedStyle(e).fontSize)>=13')
    assert not errors, errors
    browser.close()
print('Browser UI smoke test OK (four seat orientations, exposed clicks, fixed hand areas, dialog, history panel, spectator, mobile)')
