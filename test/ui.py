"""Walks the front end with stubbed API replies.  python3 test/ui.py"""
import json, os, pathlib, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path('/tmp/shots'); SHOTS.mkdir(exist_ok=True)
FIXTURE = json.loads((ROOT / 'test/fixtures/topic.json').read_text())
RULES = {'proposals': [
    {'name': 'Adds the bottoms twice', 'say': 'You add.', 'fix': 'Do not.', 'rule': ['(a+c)/(b+b)'], 'ok': False, 'why': 'gives 1/2 for 1/2 + 1/3, but the student wrote 1/5'},
    {'name': 'Times on top, plus underneath', 'say': 'You multiply the tops and add the bottoms.', 'fix': 'Cut both fractions into same-size pieces, then add the tops.', 'rule': ['a*c/(b+d)'], 'ok': True, 'why': 'reproduces all 3 wrong answers'}]}
PORT = 4173
BASE = f'http://localhost:{PORT}'
FONTS = {}

# answer strategies, run inside the page against the real engine
ANSWER = """async ([kind, data]) => {
  const { skillById } = await import('/engine/skills.js');
  const { buildSkill } = await import('/engine/topic.js');
  const { compile } = await import('/engine/dsl.js');
  const { skillId, p } = window.__q;
  const s = skillId === 'topic' ? buildSkill(data) : skillById(skillId);
  if (kind === 'right') return s.solve(p);
  if (kind === 'weird') return compile(['a*c/(b+d)'], s.vars)(p);
  return s.bugs[0].predict(p);
}"""

def font(route):
    url = route.request.url
    if url not in FONTS:
        r = subprocess.run(['curl', '-sfL', '-m', '20', '-A', 'Mozilla/5.0 Chrome/120', url], capture_output=True)
        FONTS[url] = r.stdout if r.returncode == 0 else b''
    css = 'googleapis' in url
    route.fulfill(status=200, body=FONTS[url], headers={'content-type': 'text/css' if css else 'font/woff2', 'access-control-allow-origin': '*'})

def check(page, name):
    page.wait_for_timeout(750)
    page.evaluate('document.fonts.ready')
    over = page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    assert over <= 0, f'{name}: {over}px sideways scroll'
    small = page.evaluate("""[...document.querySelectorAll('button, input[type=text], textarea, summary')].filter(e => e.offsetParent && !e.closest('[inert]') && e.getBoundingClientRect().height < 43.5).map(e => e.outerHTML.slice(0, 80))""")
    assert not small, f'{name}: small targets {small}'
    page.screenshot(path=str(SHOTS / f'{name}.png'), full_page=True)

def respond(page, kind, data=None):
    ans = page.evaluate(ANSWER, [kind, data])
    for i, part in enumerate(ans.split('|')):
        page.fill(f'#a{i}', part)
    page.press('#a0', 'Enter')

def state(page):
    if page.locator('.flip').count(): return 'sealed'
    if page.locator('.rules').count(): return 'ask'
    h = page.locator('main h2').first.inner_text()
    if 'correct method' in h: return 'fine'
    if 'None of my rules' in h: return 'unknown'
    return 'other'

def diagnose(page, tag, kind, data=None):
    for i in range(14):
        s = state(page)
        if s != 'ask': return s
        if i < 2: check(page, f'{tag}-ask{i + 1}')
        respond(page, kind, data)
    raise AssertionError('never left ask')

def sealed_to_end(page, tag, kind, data=None):
    check(page, f'{tag}-sealed')
    if page.viewport_size['width'] >= 1000:
        for sel in ['.flip', '#question', '#a0']:
            b = page.locator(sel).bounding_box()
            assert b['y'] + b['height'] <= 720, f'{sel} below the fold: {b}'
    page.click('text=Peek'); check(page, f'{tag}-peek'); page.click('text=Hide it')
    respond(page, kind, data)
    page.wait_for_selector('.verdict')
    check(page, f'{tag}-called')
    assert page.inner_text('.verdict') == 'Called it.'
    assert page.locator('#you-wrote').inner_text() == page.locator('#i-wrote').inner_text()
    page.click('#next'); check(page, f'{tag}-rule')
    page.click('text=Try again')
    for i in range(3):
        if i == 0: check(page, f'{tag}-retest')
        # first one wrong on the second walk, so the clash is seen
        respond(page, kind if (tag == 'topic' and i == 0) else 'right', data)
        page.wait_for_selector('.mark')
        if i == 0: check(page, f'{tag}-retest-marked')
        page.click('#next')
    check(page, f'{tag}-score')
    score = page.inner_text('#score')
    assert 'Before:' in score and ('After: 2 of 3.' if tag == 'topic' else 'After: 3 of 3.') in score, score

def walk(browser, width, height, errors, reduced=False):
    w = f'{width}{"r" if reduced else ""}'
    ctx = browser.new_context(viewport={'width': width, 'height': height}, reduced_motion='reduce' if reduced else 'no-preference')
    page = ctx.new_page()
    expected = []
    page.on('console', lambda m: m.type in ('error', 'warning') and not (expected and 'Failed to load resource' in m.text) and errors.append(m.text))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://fonts.googleapis.com/**', font)
    page.route('https://fonts.gstatic.com/**', font)
    page.route('**/api/topic', lambda r: r.fulfill(json=FIXTURE))
    page.route('**/api/rule', lambda r: r.fulfill(json=RULES))
    page.goto(BASE); check(page, f'{w}-home')

    # 1 adds across
    page.click('[data-skill=fractions]')
    respond_bad = page.locator('#a0'); respond_bad.fill('banana'); respond_bad.press('Enter')
    assert page.inner_text('#hint') == 'Type a number, like 3, 2/5 or -4'
    assert diagnose(page, f'{w}-fractions', 'bug') == 'sealed'
    sealed_to_end(page, f'{w}-fractions', 'bug')
    page.click('text=Try another topic')
    assert page.locator('[role=alert]:not([hidden])').count() == 0, 'stray message on home'

    # 2 custom topic
    page.fill('#topic', 'distance while speeding up'); page.click('text=Build')
    page.wait_for_selector('text=Your problems, as I read them'); check(page, f'{w}-receipt')
    page.get_by_role('button', name='Start', exact=True).click()
    s = diagnose(page, f'{w}-topic', 'bug', FIXTURE['data'])
    assert s == 'sealed', (s, page.inner_text('main'))
    if not reduced and width == 1280:
        sealed_to_end(page, 'topic', 'bug', FIXTURE['data'])
    else:
        check(page, f'{w}-topic-sealed')
    page.click('#brand')

    # 3 correct student
    for skill in ['fractions', 'squares', 'brackets']:
        page.click(f'[data-skill={skill}]')
        assert diagnose(page, f'{w}-{skill}-right', 'right') == 'fine'
        check(page, f'{w}-fine'); page.click('text=Try another topic')

    # 4 no known rule
    page.click('[data-skill=fractions]')
    assert diagnose(page, f'{w}-weird', 'weird') == 'unknown'
    page.wait_for_selector('#proposals'); check(page, f'{w}-unknown')
    page.click('text=Seal a prediction')
    assert state(page) == 'sealed'
    check(page, f'{w}-ai-sealed')
    respond(page, 'weird'); page.wait_for_selector('.verdict'); check(page, f'{w}-ai-called')
    assert page.inner_text('.verdict') == 'Called it.'
    page.click('#brand')

    # 5 a miss goes back to asking, with multi-part answers
    for skill in ['squares', 'percents', 'equations', 'exponents']:
        page.click(f'[data-skill={skill}]')
        assert diagnose(page, f'{w}-{skill}', 'bug') == 'sealed', skill
        respond(page, 'right'); page.wait_for_selector('.verdict'); check(page, f'{w}-{skill}-missed')
        assert page.inner_text('.verdict') == 'Missed that one.'
        page.click('#next'); assert state(page) in ('ask', 'fine'), state(page)
        page.click('#brand')

    # 6 build fails: sentence shown, input kept
    expected.append(1)
    page.route('**/api/topic', lambda r: r.fulfill(status=503, json={'error': 'The AI is not answering right now.'}))
    page.fill('#topic', 'torque'); page.click('text=Build')
    page.wait_for_selector('[role=alert]:not([hidden])')
    assert page.inner_text('[role=alert]') == 'The AI is not answering right now.'
    assert page.input_value('#topic') == 'torque'
    check(page, f'{w}-error')
    ctx.close()
    print(f'ok {w}x{height}')

def main():
    env = dict(os.environ, PORT=str(PORT))
    server = subprocess.Popen(['node', str(ROOT / 'scripts/serve.js')], env=env, stdout=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try: socket.create_connection(('localhost', PORT), 0.2).close(); break
            except OSError: time.sleep(0.1)
        errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            walk(browser, 1280, 720, errors)
            walk(browser, 375, 740, errors)
            walk(browser, 1280, 720, errors, reduced=True)
            browser.close()
        assert not errors, errors
        print('fonts fetched:', sum(1 for v in FONTS.values() if v))
        print('PASS: no console errors, no sideways scroll')
    finally:
        server.terminate()

if __name__ == '__main__':
    main()
