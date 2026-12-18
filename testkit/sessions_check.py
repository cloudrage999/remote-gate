"""Session history and terminal recordings over the API and the terminal WebSocket (needs demo_seed.py and the user dana)."""
import json, time, asyncio
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, websockets
DANA_PW = os.environ.get('KIT_DANA_PW', 'Dana#Pass2026')
fails = 0
def ok(c, m):
    global fails; fails += not c; print(('PASS ' if c else 'FAIL ') + m)
a = lib.Api(); a.login(); c = a.call
d = lib.Api(); d.tok = d.call('POST', '/api/auth/login', {'username': 'dana', 'password': DANA_PW})['access_token']
c('PUT', '/api/infra/settings', {'record_sessions': True, 'keep_recordings_days': 30})
sid = next(s['id'] for s in d.call('GET', '/api/remote/servers')['servers'] if s['name'] == 'web-01')
tk = d.call('POST', f'/api/remote/servers/{sid}/ticket', {'protocol': 'ssh', 'width': 900, 'height': 400})
async def term():
    async with websockets.connect(f"{lib.WS}/ws/remote/{sid}?ticket={tk['ticket']}") as w:
        buf = b''
        async def until(pat, t=8):
            nonlocal buf
            end = time.time() + t
            while pat.encode() not in buf and time.time() < end:
                try: m = await asyncio.wait_for(w.recv(), end - time.time())
                except asyncio.TimeoutError: break
                if isinstance(m, bytes): buf += m
            return pat.encode() in buf
        await until('$ ')
        await w.send(json.dumps({'type': 'resize', 'cols': 100, 'rows': 30}))
        await w.send(b'echo RECORDED-$((6*7))\r'); ok(await until('RECORDED-42'), 'command ran')
        # the prompt text must not occur in the command line itself (its echo), or the "password" is typed too early
        await w.send(b'P=pass; read -s -p "${P}word: " S; echo\r'); await until('password: ')
        await asyncio.sleep(0.3)
        await w.send(b'hunter2-typed\r'); await asyncio.sleep(0.5)
        live = c('GET', '/api/infra/access/history')['sessions'][0]
        ok(live['ended'] is None and live['username'] == 'dana' and live['recording'] == 'terminal', f"open session listed, recording on: {live}")
asyncio.run(term()); time.sleep(1.5)
h = c('GET', '/api/infra/access/history')
s0 = h['sessions'][0]
ok(s0['ended'] and s0['end_reason'] == 'closed' and s0['bytes_out'] > 0 and s0['bytes_in'] > 0 and s0['server'] == 'web-01', f"closed with times and bytes: {s0}")
ok(h['week']['n'] >= 1 and h['week']['recorded'] >= 1, f"week summary {h['week']}")
text = a.call('GET', f"/api/infra/access/sessions/{s0['id']}/recording", raw=True).decode()
lines = text.splitlines()
ok(lines and json.loads(lines[0]).get('version') == 2, 'asciicast v2 header')
ok('RECORDED-42' in text, 'output is in the recording')
ok('"r", "100x30"' in text, 'resize is in the recording')
ok('hunter2-typed' not in text, 'a password typed at a silent prompt is NOT in the recording')
ok(d.call('GET', '/api/infra/access/history').get('_error') == 403, 'a user cannot read the history')
ok(d.call('GET', f"/api/infra/access/sessions/{s0['id']}/recording").get('_error') == 403, 'a user cannot fetch a recording')
ok(c('GET', '/api/infra/access/sessions/../../etc/recording').get('_error') in (404, 405), 'no path tricks')
f = c('GET', '/api/infra/access/history?q=web-01&protocol=ssh'); ok(all(x['server'] == 'web-01' and x['protocol'] == 'ssh' for x in f['sessions']), 'filters')
print('sessions: all checks passed' if not fails else f'sessions: {fails} failed'); sys.exit(1 if fails else 0)
