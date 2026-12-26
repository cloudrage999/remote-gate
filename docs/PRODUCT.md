# Remote Gate: the product

Remote Gate gives people one controlled way into servers and desktops. Administrators register the machines and decide who may open what; people open terminals, files and Windows or VNC desktops in the browser, with nothing installed on their computer and without ever seeing the machines' passwords. Every session is recorded in the audit log and the session history; recordings are optional.

It is built on the App Base platform. Everything in the other pages of `docs/` (sign-in, Team Workspace, monitoring, configuration, backups, install) applies unchanged; this page describes what Remote Gate adds and how its security works.

## Tabs

| Tab | Who | What |
|---|---|---|
| Connect | everyone | the machines shared with you: Terminal, Files, Desktop buttons per machine; sessions open as tabs beside the list; a terminal tab can be split into up to 8 terminals side by side (any machine you have Terminal on), with zoom, keyboard moves between panes and optional typing in all panes at once |
| Servers | administrators | the inventory: Linux servers over SSH (also monitored: CPU, memory, disk, processes, services, logs, alerts), Windows (RDP) and VNC machines (reached only), jump hosts, host-key approval |
| Access | administrators | who may reach which machine and how (the grant matrix), networks for everyone and per person, live sessions with End |
| Sessions | administrators | the history of every session (who, which machine, from where, how long, how it ended, bytes in and out) with filters, and the recording when one was kept |
| Configuration › Servers | administrators | remote sessions on or off, recordings and how long they are kept, the access-check grace period, the audit policy |

## What a person may do: one permission model

Every path (ticket, WebSocket, desktop gateway parameters, what the browser may send to the gateway, every file endpoint) asks the same function (`_caps` / `_grant` in `backend/app/infra/remote.py`).

| Right | Means | Default |
|---|---|---|
| Terminal | an SSH shell | off |
| Desktop | an RDP or VNC desktop: screen, keyboard, mouse | off |
| Files | the server's files over SFTP: browse, download, upload, rename, delete, copy between servers | off |
| Drop files | files dropped onto a Windows desktop land in its session drive | off |
| Clipboard | copy and paste text between the person's computer and a desktop | off |
| Until | an optional end date; the session closes by itself when it passes | none |

Never possible, for anybody: copying files out of a desktop, printing from it, the microphone, SSH port forwarding, tunnels, agent or X11 forwarding. The gateway is told so explicitly, and the backend drops anything else the browser sends. Administrators may do everything a machine offers.

## Network limits and DNS

The machine's name is resolved once per connection. Every address it resolves to must be inside the networks for everyone and the person's own networks, and the connection then goes to that address, never to the name again: terminals, SFTP, the jump host and desktops alike. A DNS answer that changes between the check and the connection cannot redirect it. Host keys are checked against the fingerprint the administrator approved, whatever address the machine is reached on. One exception: an RDP machine with certificate checking on is passed to the gateway by name, because the certificate must match the name.

## While a session is open

- It is checked again every 15 seconds, and at once when an administrator changes any access. A removed grant, a passed end date, networks that no longer allow the machine, remote sessions switched off or the machine disabled: the session closes and the person is told why.
- When the check **cannot** be made (the database, name resolution or Redis does not answer), the session is not treated as allowed. It closes when that lasts longer than the grace period (default 30 s; 0 closes at once), and the audit log shows the failure, the recovery or the closing.
- An administrator's End closes it within about 2 seconds.

## What is recorded

| | Recorded |
|---|---|
| Session metadata | always: open and close with the session id, who, which machine, protocol, from which address, duration, how it ended, bytes in and out (Sessions tab, audit log) |
| File operations | always: uploads, downloads, renames, deletions, copies between servers, with size |
| Access changes | always: grants, networks, settings |
| Terminal output | when recordings are on: what the terminal **showed**, as asciicast v2, with window size changes |
| Terminal input | **never**. Keystrokes are not recorded. Commands appear in a recording only as far as the terminal echoed them; passwords typed at a prompt are not echoed and so never recorded |
| Desktop sessions | when recordings are on: the gateway's protocol stream, replayed in the Sessions tab with the same client that draws live desktops |

Recordings are kept for `keep_recordings_days` (default 30) and then deleted; the history rows stay. The opening of every session is written to the audit log before the session starts; with the default policy a session does not open when its opening cannot be stored in the database or the local audit spool.

## Several terminals in one tab

A terminal session tab is a workspace of panes (`frontend-src/src/features/remote/TerminalWorkspace.tsx`): split right or down, nested, up to 8; each pane is a normal terminal (its own ticket, access check, re-checks and audit events), so splitting gives nothing that opening the terminals one by one would not. Panes are placed from a split tree but rendered as siblings with stable keys, so splitting, closing or zooming never reconnects the terminals that stay.

Typing in all panes is done in the browser: the keys of a synced pane are sent to every connected synced pane over each pane's own connection. The server sees separate sessions, each with the person's own rights; a pane whose access was removed is closed as usual and drops out. It is off by default, marked in red while on, and every pane can be taken out.

## Product code

| Path | What |
|---|---|
| `frontend-src/src/app/product.tsx` | the tabs and the Configuration section |
| `frontend-src/src/features/gate/` | Connect, Servers, Access and Sessions tabs (they reuse the platform's Infrastructure and Remote Access screens) |
| `backend/app/infra/sessions.py` | session history, terminal recorder, recording download, retention |
| `backend/app/infra/remote.py` | shared with App Base, plus the hooks for history and recordings |

## Not done yet, and not verified

- Verified with the test kit: a simulated SSH server and a stand-in for guacd that models a Windows desktop. Not yet verified against real Windows machines and the real guacd on a Docker host.
- Not implemented: approval workflows (request access, approve, time-boxed), credential check-out, session sharing or shadowing, command filtering, SSO / LDAP, several instances in different networks behind one front end.
