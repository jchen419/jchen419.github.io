"""Headless UI smoke test; pip install playwright and install Chromium first."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1200, 'height': 950})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    if os.environ.get('HEARTS_URL'):
        page.goto(os.environ['HEARTS_URL'])
    else:
        root = Path(__file__).resolve().parent
        html = (root / 'index.html').read_text(encoding='utf-8')
        html = html.replace('<link rel="stylesheet" href="style.css">', '<style>' + (root / 'style.css').read_text(encoding='utf-8') + '</style>')
        for name in ['engine.js', 'neural/inference.js', 'neural/weights.js', 'app.js']:
            html = html.replace('<script src="' + name + '"></script>', '<script>' + (root / name).read_text(encoding='utf-8') + '</script>')
        page.set_content(html)

    def settings():
        if not page.locator('#player-settings').evaluate('(el) => el.open'):
            page.locator('#player-settings summary').click()

    def start(human, width=1200):
        page.set_viewport_size({'width': width, 'height': 950})
        settings()
        page.locator('#seed').fill('12345')
        for p in range(4):
            page.locator('#controller' + str(p)).select_option('human' if p == human else 'heuristic')
        # On a narrow screen the open popover may cover a wrapped toolbar button.
        page.locator('#player-settings summary').click()
        page.locator('#new').click()
        page.locator('#pause').click()
        assert not page.locator('#player-settings').evaluate('(el) => el.open')

    def step():
        assert page.locator('#step').is_enabled()
        page.locator('#step').evaluate('(el) => el.click()')

    def geometry():
        return page.evaluate('''() => [...document.querySelectorAll('.hand')].map(el => {
            const rect = e => {const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
            return {box:rect(el),cards:[...el.children].map(slot => ({box:rect(slot),n:slot.childElementCount}))};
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
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    assert not page.locator('#player-settings').evaluate('(el) => el.open')
    page.locator('#help').click()
    assert page.locator('#help-dialog').is_visible()
    page.keyboard.press('Escape')
    assert not page.locator('#help-dialog').is_visible()
    assert page.locator('.history-panel').bounding_box()['x'] > page.locator('.table').bounding_box()['x'] + page.locator('.table').bounding_box()['width'] - 1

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
        for i in range(13):
            card = hand.nth(i)
            card.click()
            assert card.get_attribute('aria-pressed') == 'true'
            card.click()
            assert card.get_attribute('aria-pressed') == 'false'
        for i in (0, 5, 12):
            hand.nth(i).click()
        assert page.locator('#confirm').is_enabled()
        page.locator('#confirm').click()
        while page.evaluate("game.phase === 'pass'"):
            step()
        assert page.locator(f'#seat{human} .received').count() == 3
        fixed = [h['box'] for h in geometry()]
        previous_count = 52
        for _ in range(90):
            if page.locator('#next').is_visible():
                break
            allowed = page.locator(f'#seat{human} button.card:enabled')
            if allowed.count():
                allowed.first.evaluate('(el) => el.click()')
            else:
                step()
            now = geometry()
            assert [h['box'] for h in now] == fixed
            count = sum(len(h['cards']) for h in now)
            assert previous_count - count in (0, 1)
            previous_count = count
            check_rows()
        assert previous_count == 0 and page.locator('#next').is_visible()
        assert page.locator('#history tbody tr').count() == 1
        page.locator('#next').click()
        assert 'Round 2' in page.locator('#round').inner_text()
        print(f'Human seat {human}, width {width}: full round OK', flush=True)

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
    assert page.locator('.table').evaluate('(el) => getComputedStyle(el).backgroundColor') == 'rgb(12, 144, 58)'
    assert page.locator('.hand-slot').count() == 52
    assert page.locator('.history-panel').bounding_box()['y'] >= page.locator('.table').bounding_box()['y'] + page.locator('.table').bounding_box()['height']
    page.set_viewport_size({'width': 320, 'height': 950})
    check_rows()
    assert not errors, errors
    browser.close()
print('Browser UI smoke test OK (four seat orientations, exposed clicks, fixed hand areas, dialog, history panel, spectator, mobile)')
