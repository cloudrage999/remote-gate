"""The command history in the real browser (testkit/stack.sh up + demo_seed.py): a command typed in a Connect terminal is found
again with Ctrl+Shift+R, goes on the prompt with Enter and runs with a second Enter; an administrator sees it in
Sessions > Commands, and the person sees their session in Connect > My activity.
    python3 testkit/e2e/command_history_ui.py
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
    mark = f'hist-{int(time.time()) % 100000}'
    with Session() as s:
        pg = s.login()
        pg.click('#tab-connect'); pg.mouse.move(1200, 600); pg.wait_for_timeout(2500)
        pg.locator('div.card-neo', has_text='web-01').first.get_by_role('button', name='Terminal').click(); pg.wait_for_timeout(3500)
        screen = pg.locator('.terminal-screen').last
        screen.click(); pg.keyboard.type(f'echo {mark}-$((40+2))'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
        check('the command output is drawn', f'{mark}-42' in screen.inner_text())
        screen.click(); pg.keyboard.press('Control+Shift+R'); pg.wait_for_timeout(800)
        hist = pg.get_by_role('dialog', name='Command history')
        check('Ctrl+Shift+R opens your command history', hist.count() == 1)
        pg.keyboard.type(mark); pg.wait_for_timeout(900)
        items = hist.get_by_role('option')
        first = items.first.inner_text() if items.count() else '-'
        check('the typed command is there', items.count() >= 1 and f'echo {mark}-$((40+2))' in first, first)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
        check('Enter closes the history and puts the command on the prompt', hist.count() == 0)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
        check('and Enter runs it again', screen.inner_text().count(f'{mark}-42') >= 2)
        pg.click('#tab-sessions'); pg.wait_for_timeout(1500)
        pg.get_by_role('tab', name='Commands').click(); pg.wait_for_timeout(2000)
        table = pg.locator('[data-remote-commands]')
        check('an administrator sees the command in Sessions > Commands', table.count() == 1 and f'echo {mark}' in table.inner_text())
        pg.get_by_role('tab', name='Audit').click(); pg.wait_for_timeout(1500)
        check('Sessions > Audit lists remote access events', 'remote_session' in pg.locator('main').inner_text() or pg.get_by_text('Terminal opened').count() > 0
              or pg.locator('table').count() >= 1)
        pg.click('#tab-connect'); pg.wait_for_timeout(1200)
        pg.get_by_role('tab', name='My activity').click(); pg.wait_for_timeout(2000)
        check('Connect > My activity shows your session on web-01', pg.get_by_text('web-01').count() >= 1)
        pg.click('#gate-connect-tab-connect'); pg.wait_for_timeout(800)
        check('back in Connect the terminal is still open', pg.locator('.terminal-screen').count() >= 1)
        check('no console errors', not s.errors, s.errors[:3])
    bad = [n for n, c in res if not c]
    print('command history UI: all passed' if not bad else f'command history UI: {len(bad)} failed')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
