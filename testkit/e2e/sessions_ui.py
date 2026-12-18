"""Sessions: a recorded desktop session by dana, then the administrator plays the terminal and desktop recordings."""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import ui
out = '/tmp/e2e/sessions'; os.makedirs(out, exist_ok=True)
fails = 0
def ok(c, m):
    global fails; fails += not c; print(('PASS ' if c else 'FAIL ') + m)
ADMIN = (ui.USER, ui.PW)
# 1. Dana: a desktop session with some typing (recorded: record_sessions is on)
ui.USER, ui.PW = 'dana', os.environ.get('KIT_DANA_PW', 'Dana#Pass2026')
with ui.Session() as s:
    pg = s.login(); pg.wait_for_timeout(1500)
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('app:navigate', { detail: 'connect' }))"); pg.wait_for_timeout(1500)
    pg.locator('div.card-neo', has_text='finance-desk').first.get_by_role('button', name='Desktop').click(); pg.wait_for_timeout(3500)
    pg.mouse.click(800, 520); pg.keyboard.type('Quarterly report ready', delay=60); pg.keyboard.press('Enter'); pg.keyboard.type('second line', delay=60)
    pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{out}/dana-desktop.png')
    pg.get_by_role('tab', name='Servers').first.click(); pg.wait_for_timeout(500)
    pg.locator('[aria-label^="Close finance-desk"]').first.click(); pg.wait_for_timeout(1500)
# 2. admin: Sessions tab, history, play both recordings
ui.USER, ui.PW = ADMIN
with ui.Session() as s:
    pg = s.login(); pg.wait_for_timeout(1500)
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('app:navigate', { detail: 'sessions' }))"); pg.wait_for_timeout(2500)
    pg.screenshot(path=f'{out}/history.png')
    body = pg.locator('body').inner_text()
    ok('finance-desk' in body and 'web-01' in body, 'history lists both sessions')
    ok('Recording on' in body, 'recording state shown')
    row = pg.locator('tr', has_text='web-01').filter(has=pg.get_by_role('button', name='Play')).first
    row.get_by_role('button', name='Play').click(); pg.wait_for_timeout(3500)
    dlg = pg.get_by_role('dialog')
    ok('ops@sim-' in dlg.inner_text(), 'terminal recording plays (the shell prompt is on screen)')
    ok('hunter2' not in dlg.inner_text(), 'no typed password in the replay')
    pg.screenshot(path=f'{out}/play-terminal.png')
    dlg.get_by_role('button', name='Back to the start').click(); pg.wait_for_timeout(300)
    pos = float(dlg.locator('input[aria-label="Position"]').input_value())
    ok(pos < 1, f'back to the start: position {pos} s (playback goes on from there)')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(600)
    row = pg.locator('tr', has_text='finance-desk').filter(has=pg.get_by_role('button', name='Play')).first
    row.get_by_role('button', name='Play').click(); pg.wait_for_timeout(5000)
    dlg = pg.get_by_role('dialog')
    canv = dlg.locator('canvas').first
    ok(canv.count() > 0, 'desktop replay draws a canvas')
    px = pg.evaluate("() => { const c = document.querySelector('[role=dialog] canvas'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4000) if (d[i] + d[i+1] + d[i+2] > 30) n++; return n }")
    ok(px > 10, f'desktop replay has a picture ({px} lit samples)')
    pg.screenshot(path=f'{out}/play-desktop.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
    pg.get_by_role('tab', name='Live now').click(); pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{out}/live.png')
    ok(not s.errors, f'no console errors {s.errors[:4]}')
print('sessions UI: all passed' if not fails else f'sessions UI: {fails} failed'); sys.exit(1 if fails else 0)
