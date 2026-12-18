"""Connect as a plain user: terminal (output, font size keeps the session), files, desktop."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import ui
ADMIN = (ui.USER, ui.PW); ui.USER, ui.PW = 'dana', os.environ.get('KIT_DANA_PW', 'Dana#Pass2026')
out = '/tmp/e2e/connect'; os.makedirs(out, exist_ok=True)
res = []
with ui.Session() as s:
    pg = s.login()
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('app:navigate', { detail: 'connect' }))"); pg.wait_for_timeout(1500)
    card = pg.locator('div.card-neo', has_text='web-01').first
    card.get_by_role('button', name='Terminal').click(); pg.wait_for_timeout(3000)
    pg.mouse.click(700, 500); pg.wait_for_timeout(300)
    pg.keyboard.type('echo hello-from-$((40+2))'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    txt = pg.locator('.terminal-screen').first.inner_text()
    res.append(('terminal runs a command', 'hello-from-42' in txt))
    pg.get_by_role('button', name='Larger text').click(); pg.wait_for_timeout(800)
    pg.mouse.click(700, 500); pg.keyboard.type('echo still-$((5*5))'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    txt = pg.locator('.terminal-screen').first.inner_text()
    res.append(('font size change keeps the session', 'still-25' in txt and 'connected' in pg.locator('body').inner_text()))
    pg.screenshot(path=f'{out}/terminal.png')
    pg.screenshot(path=f'{out}/terminal.png')
    pg.get_by_role('tab', name='Servers').first.click(); pg.wait_for_timeout(800)
    pg.locator('div.card-neo', has_text='web-02').first.get_by_role('button', name='Files').click(); pg.wait_for_timeout(2500)
    pg.screenshot(path=f'{out}/files.png')
    res.append(('files view lists entries', pg.locator('text=Download').count() > 0 or pg.locator('[role=row]').count() > 0))
    pg.get_by_role('tab', name='Servers').first.click(); pg.wait_for_timeout(800)
    pg.locator('div.card-neo', has_text='finance-desk').first.get_by_role('button', name='Desktop').click(); pg.wait_for_timeout(4000)
    pg.screenshot(path=f'{out}/desktop.png')
    res.append(('desktop canvas drawn', pg.locator('canvas').count() > 0))
    res.append(('no console errors', not s.errors))
for n, good in res: print('PASS' if good else 'FAIL', n)
bad = sum(not g for _, g in res)
print('connect UI: all passed' if not bad else f'connect UI: {bad} failed'); sys.exit(1 if bad else 0)
