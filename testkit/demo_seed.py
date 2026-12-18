"""Demo machines for Remote Gate (backend with REMOTE_SIM=1): Linux over SSH (simulated), Windows RDP and VNC desktops
# (the fake desktop gateway), grants for the user "dana" (created by
the seed script of the dev setup). Idempotent: run it again any time."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
a = lib.Api(); a.login(); c = a.call
c('PUT', '/api/infra/settings', {'allow_terminal': True})
have = {s['name']: s for s in c('GET', '/api/infra/servers')}
L = [('web-01', '10.20.0.11', ['web', 'prod']), ('web-02', '10.20.0.12', ['web', 'prod']), ('db-primary', '10.20.0.21', ['database', 'prod']),
     ('build-agent', '10.20.0.31', ['ci']), ('legacy-billing', '10.20.0.41', ['legacy'])]
ids = {}
for name, host, tags in L:
    if name in have: ids[name] = have[name]['id']; continue
    body = {'name': name, 'transport': 'ssh', 'host': host, 'port': 22, 'username': 'ops', 'password': 'pw', 'os_family': 'linux', 'monitor': True,
            'protocols': ['ssh'], 'tags': tags, 'profile': 'legacy' if 'legacy' in tags else 'modern'}
    t = c('POST', '/api/infra/test', body)
    s = c('POST', '/api/infra/servers', body); ids[name] = s['id']
    c('POST', f"/api/infra/servers/{s['id']}/host-key", {'fingerprint': t['host_key'], 'algorithm': t['host_key_alg']})
for name, proto, port, tags in [('finance-desk', 'rdp', 4822, ['windows', 'finance']), ('design-mac', 'vnc', 4822, ['design']), ('ops-jumpbox', 'rdp', 4822, ['windows', 'ops'])]:
    if name in have: ids[name] = have[name]['id']; continue
    s = c('POST', '/api/infra/servers', {'name': name, 'transport': 'ssh', 'host': '127.0.0.1', 'username': 'CORP\\desk', 'password': 'pw',
          'os_family': 'windows' if proto == 'rdp' else 'other', 'monitor': False, 'protocols': [proto], f'{proto}_port': port, 'tags': tags})
    ids[name] = s.get('id') or print(s)
us = c('GET', '/api/admin/users'); us = us.get('users', us) if isinstance(us, dict) else us
dana = next(x for x in us if x['username'] == 'dana')
for n, pr, files in [('web-01', ['ssh'], True), ('web-02', ['ssh'], True), ('build-agent', ['ssh'], False), ('finance-desk', ['rdp'], False), ('design-mac', ['vnc'], False)]:
    c('PUT', '/api/infra/access/grant', {'user_id': dana['id'], 'server_id': ids[n], 'protocols': pr, 'files': files})
print('servers', ids)
