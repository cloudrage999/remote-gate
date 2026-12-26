"""Screenshots of Remote Gate's own tabs for the README, from the running test stack.

    python3 testkit/demo_seed.py && python3 testkit/sessions_check.py      # machines, grants and a session history
    python3 testkit/product_screenshots.py [output folder, default docs/images]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from screenshots import shrink  # noqa: E402
from ui import Session  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)

with Session() as s:
    pg = s.login()
    for tab, name, wait in (('connect', 'rg_connect', 3000), ('servers', 'rg_servers', 5000), ('access', 'rg_access', 3000), ('sessions', 'rg_sessions', 3500)):
        pg.click(f'#tab-{tab}'); pg.mouse.move(1200, 600); pg.wait_for_timeout(wait)
        pg.screenshot(path=f'{OUT}/{name}.png'); print('  ', name)
    # three terminals: web-01 on the left, web-01 and web-02 on the right, typing in all of them
    pg.click('#tab-connect'); pg.mouse.move(1200, 600); pg.wait_for_timeout(2000)
    pg.locator('div.card-neo', has_text='web-01').first.get_by_role('button', name='Terminal').click(); pg.wait_for_timeout(3000)
    ws = pg.locator('[data-terminal-workspace]').last
    ws.get_by_role('button', name='Split right (Alt+Shift+R)').first.click(); pg.wait_for_timeout(2500)
    ws.locator('[data-pane]').nth(1).get_by_role('button', name='Split down (Alt+Shift+D)').click(); pg.wait_for_timeout(2500)
    ws.locator('[data-pane]').nth(2).get_by_label('Server of this pane').select_option(label='web-02'); pg.wait_for_timeout(2500)
    ws.get_by_role('button', name='Type in all panes').click(); pg.wait_for_timeout(300)
    ws.locator('.terminal-screen').nth(0).click()
    for cmd in ('uptime', 'df -h /'):
        pg.keyboard.type(cmd); pg.keyboard.press('Enter'); pg.wait_for_timeout(900)
    pg.mouse.move(1200, 120); pg.wait_for_timeout(500)
    pg.screenshot(path=f'{OUT}/rg_split.png'); print('   rg_split')
    bad = [e for e in s.errors if 'favicon' not in e]
    if bad:
        print('console errors:', bad[:5])
shrink()
