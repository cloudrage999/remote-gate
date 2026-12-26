# Remote Gate

One controlled way into your servers and desktops. Administrators register the machines and decide who may open what; people open terminals, files and Windows or VNC desktops in the browser, with nothing installed on their computer and without ever seeing a machine's password. Every session is checked while it is open, written to the audit log and kept in the session history, with an optional recording.

Built on [App Base](docs/ARCHITECTURE.md) (FastAPI, React and TypeScript, PostgreSQL, Redis, nginx, Apache Guacamole's `guacd` for desktops; one Docker Compose stack, installed offline).

![Connect: the machines shared with you, one button per way you may open each](docs/images/rg_connect.png)

## What it does

| | |
|---|---|
| Connect | terminals (SSH) and files (SFTP) of Linux servers of any distribution, Windows (RDP) and VNC desktops, in browser tabs; up to 8 terminals side by side in one tab (split, zoom, move with the keyboard, optionally type in all of them at once); drag and drop between your computer, a server and another server |
| Servers | the inventory, with jump hosts and host-key approval; Linux servers are also monitored over SSH with nothing installed on them: CPU, memory, disk, processes, services, logs, alerts |
| Access | a grant per person and machine: Terminal, Desktop, Files, Drop files, Clipboard, optionally until a date; networks for everyone and per person |
| Sessions | every session with who, which machine, from where, how long and how it ended; live sessions with End; recordings played back in the browser |
| Safety | the name is resolved once and the connection goes to the address that was checked; open sessions are checked again every 15 seconds and closed when access is removed or can no longer be checked; copying files out of a desktop, printing, the microphone, port forwarding and tunnels are never possible; sessions do not open when their opening cannot be audited (configurable) |

<table>
<tr>
<td><img src="docs/images/rg_access.png" alt="Access: who can reach which machine and how"></td>
<td><img src="docs/images/rg_sessions.png" alt="Sessions: the history, with recordings"></td>
</tr>
<tr>
<td><img src="docs/images/rg_servers.png" alt="Servers: the inventory, with CPU, memory and disk for Linux servers"></td>
<td><img src="docs/images/rg_split.png" alt="Three terminals side by side, typing in all of them"></td>
</tr>
</table>

And everything the platform brings: sign-in with optional two-step verification, roles, a hash-chained audit log, Team Workspace, monitoring, configuration, encrypted backups, offline install and update with rollback.

How the permission model, the network limits and the checks during a session work is in [docs/PRODUCT.md](docs/PRODUCT.md).

## Not included yet

- Approval workflows (asking for access and having it approved), checking credentials out, just-in-time access.
- Single sign-on (OIDC, SAML) or LDAP; accounts are local.
- Running on more than one host.
- Verified here only against simulated SSH servers and a stand-in desktop gateway; not yet against real Windows machines and a real `guacd`.

## Quick start

Development: `scripts/linux/dev-setup.sh` (or the macOS / Windows script), then https://localhost. Without Docker: `bash testkit/stack.sh up`, then `python3 testkit/demo_seed.py` for simulated Linux servers and desktops shared with the test user `dana`. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Server: build one package with `./make-release.sh`, carry it to the server, run `sudo ./install.sh --dir /opt/remotegate --host <name>`. See [docs/INSTALL.md](docs/INSTALL.md).

## Documentation

| | |
|---|---|
| [The product](docs/PRODUCT.md) | tabs, the permission model, network limits and DNS, checks during a session, recordings, what is not done |
| [User guide](docs/USER-GUIDE.md) | every tab, with screenshots |
| [Installation](docs/INSTALL.md) · [Configuration](docs/CONFIGURATION.md) · [Backup and recovery](docs/BACKUP-RECOVERY.md) | operations |
| [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Development](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) | for contributors |
| [Security model](docs/SECURITY-MODEL.md) · [Threat model](docs/THREAT-MODEL.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) | |
| [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Changelog](CHANGELOG.md) | |

## Status

Tested here: backend unit and integration tests against PostgreSQL and Redis (including the grant model, address pinning, re-checks during a session and the audit policy), the browser suites against the local stack with simulated SSH servers and a stand-in desktop gateway (connecting, files, desktops, negative checks for clipboard and dropped files, sessions and recordings), and the install, update and backup scripts against a simulated Docker daemon. Not yet verified: a full install on a real Docker host, real Windows and VNC machines, load on production hardware.
