"""Split terminals in Connect (Tilix-style), in the real browser on the test stack (testkit/stack.sh up + demo_seed.py):
split right and down, each pane its own connected session, typing goes to the focused pane only, Alt+Shift shortcuts,
zoom keeps the others connected, a divider resizes, a pane can switch server, synchronised input reaches every synced pane
and a pane taken out of it, closing panes, the session tab says how many terminals it holds.
    python3 testkit/e2e/split_terminal_ui.py
"""
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from ui import Session  # noqa: E402

res = []


def check(name, cond, extra=''):
    res.append((name, bool(cond)))
    print(('  ok   ' if cond else '  FAIL ') + name + ('' if cond else f'  {extra}'))


def main():
    with Session() as s:
        pg = s.login()
        pg.click('#tab-connect'); pg.mouse.move(1200, 600); pg.wait_for_timeout(2500)
        pg.locator('div.card-neo', has_text='web-01').first.get_by_role('button', name='Terminal').click(); pg.wait_for_timeout(3500)
        ws = pg.locator('[data-terminal-workspace]').last
        panes = ws.locator('[data-pane]')
        connected = lambda: ws.get_by_text('connected', exact=True).count()     # noqa: E731
        screens = lambda: ws.locator('.terminal-screen')                          # noqa: E731
        check('one pane, connected', panes.count() == 1 and connected() == 1, (panes.count(), connected()))

        screens().nth(0).click(); pg.keyboard.type('echo before-split'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1000)
        ws.get_by_role('button', name='Split right (Alt+Shift+R)').first.click(); pg.wait_for_timeout(3500)
        check('the first terminal keeps its session when split (its screen is still there)', 'before-split' in screens().nth(0).inner_text())
        check('Split right: two panes side by side, both connected', panes.count() == 2 and connected() == 2, (panes.count(), connected()))
        b0, b1 = panes.nth(0).bounding_box(), panes.nth(1).bounding_box()
        check('side by side', b1['x'] > b0['x'] + b0['width'] - 5 and abs(b1['y'] - b0['y']) < 5, (b0, b1))
        check('the session tab says 2 terminals', pg.get_by_role('tab', name='2 terminals').count() + pg.locator('[role=tab]', has_text='2 terminals').count() > 0)

        screens().nth(0).click(); pg.keyboard.type('echo only-left-1'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
        t0, t1 = screens().nth(0).inner_text(), screens().nth(1).inner_text()
        check('typing goes to the focused pane only', 'only-left-1' in t0 and 'only-left-1' not in t1, (t0[-120:], t1[-120:]))

        screens().nth(1).click(); pg.keyboard.type('echo keep-right'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1000)
        pg.keyboard.press('Alt+Shift+D'); pg.wait_for_timeout(3500)
        check('the pane split down keeps its session too', 'keep-right' in screens().nth(1).inner_text())
        check('Alt+Shift+D splits the focused pane down: three panes, all connected', panes.count() == 3 and connected() == 3, (panes.count(), connected()))
        b1, b2 = panes.nth(1).bounding_box(), panes.nth(2).bounding_box()
        check('the new pane is under the one it came from', b2['y'] > b1['y'] + b1['height'] - 5 and abs(b2['x'] - b1['x']) < 5, (b1, b2))
        focused = pg.evaluate("() => document.activeElement?.closest('[data-pane]')?.dataset.pane")
        check('focus moves to the new pane', focused == panes.nth(2).get_attribute('data-pane'), focused)
        pg.keyboard.press('Alt+Shift+ArrowLeft'); pg.wait_for_timeout(400)
        focused = pg.evaluate("() => document.activeElement?.closest('[data-pane]')?.dataset.pane")
        check('Alt+Shift+Left moves to the pane on the left', focused == panes.nth(0).get_attribute('data-pane'), focused)

        # resize with the divider between left and right
        sep = ws.locator('[role=separator][aria-orientation=vertical]').first
        sb = sep.bounding_box(); w0 = panes.nth(0).bounding_box()['width']
        pg.mouse.move(sb['x'] + sb['width'] / 2, sb['y'] + sb['height'] / 2); pg.mouse.down()
        pg.mouse.move(sb['x'] - 150, sb['y'] + sb['height'] / 2, steps=8); pg.mouse.up(); pg.wait_for_timeout(600)
        w1 = panes.nth(0).bounding_box()['width']
        check('dragging the divider makes the left pane narrower', w1 < w0 - 100, (w0, w1))

        # zoom: one pane fills the area, the others stay connected
        panes.nth(0).get_by_role('button', name='Zoom this pane (Alt+Shift+Z)').click(); pg.wait_for_timeout(800)
        vis = pg.evaluate("() => [...document.querySelectorAll('[data-terminal-workspace] [data-pane]')].filter(e => e.offsetParent).length")
        check('zoom shows one pane', vis == 1, vis)
        ws.get_by_role('button', name='Show all panes (Alt+Shift+Z)').click(); pg.wait_for_timeout(1000)
        check('back to three panes, all still connected', connected() == 3, connected())
        screens().nth(2).click(); pg.keyboard.type('echo after-zoom'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1000)
        check('a pane that was hidden still works', 'after-zoom' in screens().nth(2).inner_text())

        # synchronised input
        ws.get_by_role('button', name='Type in all panes').click(); pg.wait_for_timeout(400)
        check('the warning says how many terminals receive the typing', 'goes to 3 connected terminals' in ws.inner_text(), ws.inner_text()[:200])
        screens().nth(0).click(); pg.keyboard.type('echo sync-all-3'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
        got = [('sync-all-3' in screens().nth(i).inner_text()) for i in range(3)]
        check('typed once, run in all three', all(got), got)
        panes.nth(2).get_by_role('button', name='in sync').click(); pg.wait_for_timeout(300)
        check('a pane taken out says "alone" and the count drops', 'goes to 2 connected terminals' in ws.inner_text() and panes.nth(2).get_by_role('button', name='alone').count() == 1)
        screens().nth(1).click(); pg.keyboard.type('echo sync-two'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
        got = [('sync-two' in screens().nth(i).inner_text()) for i in range(3)]
        check('then only the two synced panes get it', got == [True, True, False], got)
        screens().nth(2).click(); pg.keyboard.type('echo alone-3'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
        got = [('alone-3' in screens().nth(i).inner_text()) for i in range(3)]
        check('and the pane taken out types alone', got == [False, False, True], got)
        pg.keyboard.press('Alt+Shift+S'); pg.wait_for_timeout(400)
        check('Alt+Shift+S turns synchronised input off', ws.get_by_role('button', name='Type in all panes').count() == 1)
        screens().nth(0).click(); pg.keyboard.type('echo solo-again'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
        got = [('solo-again' in screens().nth(i).inner_text()) for i in range(3)]
        check('with it off, typing is per pane again', got == [True, False, False], got)

        # switch a pane to another server
        sel = panes.nth(1).get_by_label('Server of this pane')
        sel.select_option(label='web-02'); pg.wait_for_timeout(3500)
        moved = [k for k in range(panes.count()) if '10.20.0.12' in screens().nth(k).inner_text()]
        check('a pane opens on another server (its prompt shows web-02), all still connected', len(moved) == 1 and connected() == 3, (moved, connected()))

        # close panes
        panes.nth(2).get_by_role('button', name='Close this pane (Alt+Shift+X)').click(); pg.wait_for_timeout(800)
        check('Close removes the pane; its sibling takes the space', panes.count() == 2 and connected() == 2)
        screens().nth(1).click(); pg.keyboard.press('Alt+Shift+X'); pg.wait_for_timeout(800)
        check('Alt+Shift+X closes the focused pane; one left, full width again', panes.count() == 1 and ws.locator('[role=separator]').count() == 0)
        check('the last pane has no close button', panes.nth(0).get_by_role('button', name='Close this pane (Alt+Shift+X)').count() == 0)

        # the limit
        for i in range(7):                     # split the biggest pane each time, alternating right and down
            areas = [(b['width'] * b['height'], k) for k, b in ((k, panes.nth(k).bounding_box()) for k in range(panes.count()))]
            big = max(areas)[1]
            name = 'Split right (Alt+Shift+R)' if i % 2 == 0 else 'Split down (Alt+Shift+D)'
            panes.nth(big).get_by_role('button', name=name).click(); pg.wait_for_timeout(300)
        pg.wait_for_timeout(3000)
        check('at most 8 panes; Split is then disabled', panes.count() == 8 and ws.get_by_role('button', name='Split right (Alt+Shift+R)').first.is_disabled(), panes.count())
        over = pg.evaluate("""() => [...document.querySelectorAll('[data-terminal-workspace] [data-pane]')].some(p => {
            const r = p.getBoundingClientRect(); return [...p.querySelectorAll('button, select')].some(b => { const q = b.getBoundingClientRect();
            return q.width && (q.right > r.right + 1 || q.left < r.left - 1 || q.bottom > r.bottom + 1) }) })""")
        check('with 8 panes no control sticks out of its pane', not over)
        s.shot('split_terminals')
        errs = [e for e in s.errors if 'favicon' not in e]
        check('no errors in the browser', not errs, errs[:3])
    failed = [n for n, ok in res if not ok]
    print(f'\n{len(res) - len(failed)} passed, {len(failed)} failed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    t = time.time(); main()
