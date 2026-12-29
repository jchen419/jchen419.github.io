"""Test neural selection, missing/corrupt weights, and actual decisions in Chromium.
Uses a synthetic model by default; pass an exported weights.js to test that model.
"""
import base64
import os
from pathlib import Path
import struct
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
NP = 104564


def fixture():
    # Monotonically increasing output biases make the highest legal card win.
    header = struct.pack('<8s7I3Q', b'HEARTSW1', 1, 1, 725, 128, 64, 52, NP, 42, 123, 1)
    payload = header + bytes(4 * (NP - 52)) + struct.pack('<52f', *range(52))
    return 'globalThis.HeartsWeights = "' + base64.b64encode(payload).decode('ascii') + '";'


def html(weights):
    text = (ROOT / 'index.html').read_text(encoding='utf-8')
    text = text.replace('<link rel="stylesheet" href="style.css">', '<style>' + (ROOT / 'style.css').read_text(encoding='utf-8') + '</style>')
    for name in ['engine.js', 'neural/inference.js', 'neural/weights.js', 'app.js']:
        js = weights if name == 'neural/weights.js' else (ROOT / name).read_text(encoding='utf-8')
        text = text.replace('<script src="' + name + '"></script>', '<script>' + js + '</script>')
    return text


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None, args=['--no-sandbox'])
    errors = []
    for invalid in ['globalThis.HeartsWeights = null;', 'globalThis.HeartsWeights = "invalid";', '']:
        page = browser.new_page(viewport={'width': 1200, 'height': 900})
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content(html(invalid))
        assert 'unavailable' in page.locator('#neural-status').inner_text()
        page.locator('#player-settings summary').click()
        page.locator('#controller0').select_option('neural')
        page.locator('#player-settings summary').click()
        page.locator('#new').click()
        assert 'Cannot start neural match' in page.locator('#error').inner_text()
        assert page.locator('#seat0 .seat-title').inner_text() == 'You'
        page.close()
    # Use a fresh document to avoid redeclaring the app's top-level lexical variables.
    page = browser.new_page(viewport={'width': 1200, 'height': 900})
    page.on('pageerror', lambda error: errors.append(str(error)))
    weights = Path(sys.argv[1]).read_text(encoding='ascii') if len(sys.argv) > 1 else fixture()
    page.set_content(html(weights))
    assert 'Neural v0.1' in page.locator('#neural-status').inner_text()
    page.locator('#player-settings summary').click()
    page.locator('#seed').fill('12345')
    for p in range(4):
        page.locator('#controller' + str(p)).select_option('neural')
    page.locator('#new').click()
    page.locator('#pause').click()
    assert 'Spectator' in page.locator('#mode').inner_text()
    assert page.evaluate("controllers.every(c=>c==='neural')")
    # Verify a complete round's actual controller actions against the loaded model.
    for _ in range(100):
        if page.locator('#next').is_visible():
            break
        expected = page.evaluate('''() => {
            if(lastTrick || game.actor<0)return null;
            const p=game.actor,o=game.observe(p),c=neural.choose(o);
            if(neural.meta.games==='123' && neural.meta.seed==='42' && neural.meta.step==='1' && %s && c!==Math.max(...Hearts.legal(o)))throw Error('fixture ranking mismatch');
            return {p,c,phase:game.phase,n:game.history.length,selected:o.selected.length};
        }''' % ('false' if len(sys.argv)>1 else 'true'))
        page.locator('#step').evaluate('(el) => el.click()')
        if expected:
            assert page.evaluate('''x => x.phase==='pass' ?
                (game.phase==='pass' ? game.observe(x.p).selected.includes(x.c) : game.observe(x.p).sent.includes(x.c)) :
                game.history[x.n]===x.c && (game.history.length===x.n+1 || (game.phase!=='play' && game.raw.reduce((a,b)=>a+b,0)===26 && game.history.length===52))''', expected)
    assert page.locator('#next').is_visible()
    assert page.locator('#history tbody tr').count() == 1
    assert not page.locator('#error').inner_text()
    # A human can also play against neural bots with hidden opponent hands.
    page.locator('#player-settings summary').click()
    page.locator('#controller0').select_option('human')
    page.locator('#new').click()
    assert page.locator('#seat1 .card.back').count() == 13
    assert page.locator('#seat0 button.card').count() == 13
    assert not errors, errors
    browser.close()
print('Neural Chromium smoke test OK (missing/incompatible weights, actual moves, spectator, human)')
