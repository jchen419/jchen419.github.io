"""Headless UI smoke test; pip install playwright and install Chromium first."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1200, 'height': 900})
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    if os.environ.get('HEARTS_URL'):
        page.goto(os.environ['HEARTS_URL'])
    else:
        root = Path(__file__).resolve().parent
        html = (root / 'index.html').read_text()
        html = html.replace('<link rel="stylesheet" href="style.css">', '<style>' + (root / 'style.css').read_text() + '</style>')
        for name in ['engine.js', 'neural/inference.js', 'neural/weights.js', 'app.js']:
            html = html.replace('<script src="' + name + '"></script>', '<script>' + (root / name).read_text() + '</script>')
        page.set_content(html)
    page.locator('#seed').fill('12345')
    page.locator('#new').click()
    page.locator('#pause').click()
    assert page.locator('#seat0 button.card').count() == 13
    assert page.locator('#seat1 .card.back').count() == 13
    assert page.locator('#seat1 .card:not(.back)').count() == 0
    assert page.locator('#confirm').is_disabled()
    for i in range(3):
        page.locator('#seat0 button.card').nth(i).click()
    assert page.locator('#confirm').is_enabled()
    page.locator('#seat0 button.card').nth(0).click()
    assert page.locator('#confirm').is_disabled()
    page.locator('#seat0 button.card').nth(0).click()
    page.locator('#confirm').click()
    assert page.locator('#confirm').is_hidden()
    for _ in range(9):
        page.locator('#step').click()
    assert page.locator('#seat0 .received').count() == 3
    # Hand containers stay vertically fixed, but their card rows compact.
    def geometry():
        return page.evaluate("""() => [...document.querySelectorAll('.hand')].map(el => {const b=el.getBoundingClientRect();return {y:b.y,height:b.height,cards:[...el.children].map(slot=>{const r=slot.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,n:slot.childElementCount}})}})""")
    fixed = geometry()
    previous_count = 52
    for _ in range(90):
        if page.locator('#next').is_visible():
            break
        if page.locator('#seat0 button.card:enabled').count():
            page.locator('#seat0 button.card:enabled').first.click()
        else:
            page.locator('#step').click()
        now = geometry()
        assert [(h['y'], h['height']) for h in now] == [(h['y'], h['height']) for h in fixed]
        count = sum(len(h['cards']) for h in now)
        assert previous_count - count in (0, 1)
        assert all(c['n'] == 1 for h in now for c in h['cards'])
        previous_count = count
    assert previous_count == 0
    assert page.locator('#next').is_visible()
    assert page.locator('#history tbody tr').count() == 1
    page.locator('#next').click()
    assert 'Round 2' in page.locator('#round').inner_text()
    page.locator('#controller1').select_option('human')
    page.locator('#new').click()
    assert 'at most one' in page.locator('#error').inner_text()
    page.locator('#controller0').select_option('heuristic')
    page.locator('#controller1').select_option('random')
    page.locator('#new').click()
    page.locator('#pause').click()
    assert 'Spectator' in page.locator('#mode').inner_text()
    assert page.locator('.hand .card:not(.back)').count() == 52
    for _ in range(100):
        if page.locator('#next').is_visible():
            break
        page.locator('#step').click()
    assert page.locator('#next').is_visible()
    assert page.locator('#history tbody tr').count() == 1
    # New match must cancel pending auto actions; invalid new match must not replace it.
    page.locator('#pause').click()
    page.locator('#controller0').select_option('human')
    page.locator('#new').click()
    page.wait_for_timeout(900)
    assert page.locator('#confirm').is_visible()
    assert page.locator('#seat0 button.card').count() == 13
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert page.locator('.table').evaluate('(el) => getComputedStyle(el).backgroundColor') == 'rgb(12, 144, 58)'
    assert page.locator('.hand-slot').count() == 52
    assert not errors, errors
    browser.close()
print('Browser UI smoke test OK (human pass/play, spectator, pause/step, reset, mobile width)')
