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
    bad = [e for e in s.errors if 'favicon' not in e]
    if bad:
        print('console errors:', bad[:5])
shrink()
