"""Chromium smoke test of both neural controllers, using fixtures or actual exports."""
import base64
import os
from pathlib import Path
import struct
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


def fixture(version):
    if version == 1:
        np = 104564
        header = struct.pack('<8s7I3Q', b'HEARTSW1', 1, 1, 725, 128, 64, 52, np, 42, 123, 1)
        payload = header + bytes(4 * (np - 52)) + struct.pack('<52f', *range(52))
        variable = 'HeartsWeights'
    else:
        np = 50321
        header = struct.pack('<8s7I3Q', b'HEARTSW2', 1, 2, 725, 64, 32, 52, np, 42, 123, 1)
        payload = header + bytes(4 * np)  # tied logits: lowest legal card
        variable = 'HeartsWeights2'
    return 'globalThis.' + variable + ' = "' + base64.b64encode(payload).decode('ascii') + '";'


def html(w1, w2):
    text = (ROOT / 'index.html').read_text(encoding='utf-8')
    text = text.replace('<link rel="stylesheet" href="style.css">', '<style>' + (ROOT / 'style.css').read_text(encoding='utf-8') + '</style>')
    replacements = {'neural/weights.js': w1, 'neural/weights-v2.js': w2}
    for name in ['engine.js', 'neural/inference.js', 'neural/weights.js', 'neural/v2/inference.js', 'neural/weights-v2.js', 'app.js']:
        js = replacements[name] if name in replacements else (ROOT / name).read_text(encoding='utf-8')
        text = text.replace('<script src="' + name + '"></script>', '<script>' + js + '</script>')
    return '<script>Object.defineProperty(window,"localStorage",{value:new class{getItem(k){return this[k]??null}setItem(k,v){this[k]=v}}})</script>' + text


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None, args=['--no-sandbox'])
    errors = []
    for version in (1, 2):
        var = 'HeartsWeights' if version == 1 else 'HeartsWeights2'
        for invalid in ['globalThis.' + var + ' = null;', 'globalThis.' + var + ' = "invalid";', '']:
            page = browser.new_page(viewport={'width': 1200, 'height': 900})
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_content(html(invalid, fixture(2)) if version == 1 else html(fixture(1), invalid))
            assert 'unavailable' in page.locator('#neural-status').inner_text()
            page.locator('#player-settings summary').click()
            page.locator('#controller0').select_option('neural' if version == 1 else 'neural2')
            page.locator('#player-settings summary').click()
            page.locator('#new').click()
            assert 'Cannot start neural' in page.locator('#error').inner_text()
            assert page.locator('#seat0 .seat-title').inner_text() == 'You'
            page.close()
    w1 = Path(sys.argv[1]).read_text(encoding='ascii') if len(sys.argv) > 1 else fixture(1)
    w2 = Path(sys.argv[2]).read_text(encoding='ascii') if len(sys.argv) > 2 else fixture(2)
    page = browser.new_page(viewport={'width': 1200, 'height': 900})
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content(html(w1, w2))
    assert 'unavailable' not in page.locator('#neural-status').inner_text()
    page.locator('#player-settings summary').click()
    page.locator('#seed').fill('12345')
    for p in range(4):
        page.locator('#controller' + str(p)).select_option('neural' if p % 2 == 0 else 'neural2')
    page.locator('#player-settings summary').click()
    # Start paused before any timer can consume an initial pass decision.
    page.evaluate("() => {$('new').click();$('pause').click();}")
    assert 'Spectator' in page.locator('#mode').inner_text()
    assert page.evaluate("controllers.join() === 'neural,neural2,neural,neural2'")
    decisions = [0, 0]
    for _ in range(100):
        if page.locator('#next').is_visible():
            break
        expected = page.evaluate('''() => {
            if(lastTrick || game.actor<0)return null;
            const p=game.actor,o=game.observe(p),model=p%2?neural2:neural,c=model.choose(o);
            if(model.meta.games==='123' && model.meta.seed==='42' && model.meta.step==='1' && c!==(p%2?Math.min(...Hearts.legal(o)):Math.max(...Hearts.legal(o))))throw Error('fixture ranking mismatch');
            return {p,c,phase:game.phase,n:game.history.length,selected:o.selected.length};
        }''')
        page.locator('#step').evaluate('(el) => el.click()')
        if expected:
            decisions[expected['p'] % 2] += 1
            assert page.evaluate('''x => x.phase==='pass' ?
                (game.phase==='pass' ? game.observe(x.p).selected.includes(x.c) : game.observe(x.p).sent.includes(x.c)) :
                game.history[x.n]===x.c && (game.history.length===x.n+1 || (game.phase!=='play' && game.raw.reduce((a,b)=>a+b,0)===26 && game.history.length===52))''', expected)
    assert min(decisions) > 0
    assert page.locator('#next').is_visible()
    assert page.locator('#history tbody tr').count() == 1
    assert not page.locator('#error').inner_text()
    # Both versions can play against a human without revealing other hands.
    page.locator('#player-settings summary').click()
    page.locator('#controller0').select_option('human')
    page.locator('#player-settings summary').click()
    page.locator('#new').click()
    assert page.locator('#seat1 .card.back').count() == 13
    assert page.locator('#seat0 button.card').count() == 13
    assert not errors, errors
    browser.close()
print('Neural Chromium smoke test OK (both schemas, missing/incompatible weights, actual moves, spectator, human)')
