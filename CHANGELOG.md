# Changelog

All notable changes to Remote Gate. Dates are release dates on `develop`. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased (2027-01-01)

### Fixed
- **"Failed to fetch dynamically imported module" after an update**: a page opened before the server was updated asked for code files that no longer exist. Every part loaded on first use now goes through `lib/lazyLoad.ts`, which reloads the page once when that happens (never in a loop) and otherwise shows a "needs a page reload" box. The page is sent with `Cache-Control: no-cache` (backend and nginx, also as `/static/index.html`), the content-hashed code files as immutable. From Market Simulator.

### Added
- **Refused attempts are kept**: a session or Files opening that is refused (no grant, outside the allowed networks, sessions off, host key not approved) is a row in the session history with the reason, and an audit entry. Sessions whose connection failed are marked failed.
- **Connect › My activity**: your own sessions, refused attempts and file actions, with CSV export.
- **Sessions › Audit**: everything done in remote access (sessions, refusals, file actions, recordings viewed, every change to servers, grants, networks and settings), filterable, with CSV export. The session history has outcome filters and CSV export too.
- **Command history**: the command lines typed in remote terminals (never what is typed at a password prompt). In a terminal, **Ctrl+Shift+R** searches your own history and puts a command on the prompt without running it; **Sessions › Commands** shows everybody's, for administrators.

### Fixed
- A terminal ticket is asked for a size inside what the server accepts (a very large window was refused).

### Changed (test kit)
- The crawl comes back to tabs of a nested group that were hidden after a sibling was opened, instead of reporting them as unclickable.

## Unreleased

### Added
- GitHub Actions (`.github/`): CI on every push to `main` / `develop` and on pull requests (backend ruff and pytest with Redis; front end typecheck, lint, contrast checks and build; `bash -n` and shellcheck errors on every shell script; a vulnerability report of the Python and npm dependencies), a release workflow for `v*` tags (the same checks, then the source with the built front end and its SHA-256 on a GitHub release), Dependabot, issue templates and a pull request template.

### Fixed
- `ci/test-frontend.sh` typechecked nothing: `tsc --noEmit` on the root `tsconfig.json`, which only holds project references. It now checks `tsconfig.app.json`.
- `testkit/env.sh` (and `testkit/e2e/product_suites.sh`) declare their shell, so shellcheck reads them.

### Added
- Several terminals in one session tab, like a tiling terminal (Tilix, Terminator): split a pane right or down (up to 8), drag the bars between panes, zoom one pane and back with the others still connected, close a pane, move between panes with Alt+Shift+arrows, open a pane on another server, and optionally type into several terminals at once (off by default, marked in red, each pane can be taken out). Each pane is an ordinary terminal session with its own access check and audit events.
- The server refuses the API of a tab an administrator turned off for a person (403 `tab_off`); turning Connect off stops new terminals, files and desktops for that person. Before, the tab was only hidden.

### Changed
- Admin Panel: the separate Tab access grid is replaced by a **Tabs** button in each person's row of User Management.
- Configuration › System is now **Settings**: every setting in plain words, in groups, with its value and unit, whether it is the default, and a dialog made for its kind; `REDIS_URL` is no longer editable there (an install setting, `docker/.env`). Configuration › Infrastructure secrets is now **Secrets**.

### Fixed
- A terminal in a small window or pane could not open: its session ticket asked for less than the minimum size and was refused (422). A hidden terminal no longer shrinks the remote terminal to the minimum size.

### Security
- Remote Access connects to the address the access check vetted, never to the name again: SSH terminals, SFTP, jump hosts and VNC / RDP desktops (RDP with certificate checking on excepted, documented). A DNS answer that changes between check and connection can no longer redirect a session. Kept-open SFTP connections are reused only for the same vetted address.
- An open remote session whose access cannot be checked (database, DNS or Redis not answering) is no longer treated as allowed: it is closed after `revalidation_grace_s` (default 30 s), with audit events for the failure, the recovery or the closing.
- Files into a desktop and the clipboard are separate grant rights, enforced in guacd's parameters and in what the backend forwards from the browser. Before, every desktop grant could drop files into the session drive. Existing grants keep their clipboard; files into the desktop must now be granted explicitly. Downloads, printing and audio input are refused explicitly.
- Audit events are written durably (retried, then spooled to disk and replayed) and hash-chained; `GET /api/admin/audit/verify` finds changed, inserted or deleted rows. Every request has a correlation id (`X-Request-ID`) recorded with its events. A remote session opens only when its opening is recorded (`audit_policy`).

### Added
- Monitoring shows the audit trail state; `GET /api/admin/audit/health`; Prometheus `remotegate_audit_spool_pending`, `remotegate_audit_events`.
- Migration `0001_audit_chain`. Platform migrations use 0001-0499, products 0500 and up.

### Changed
- Documentation is now Markdown in `docs/` (installation, user guide, architecture, API, configuration, security model, threat model, backup and recovery, testing, development, troubleshooting, ADRs), shipped with every release package. The Word/PDF generator and the PDFs are removed.
- README rewritten with screenshots of the current UI.
- The WebSocket manager batches nothing by default; a product registers the message types it wants batched (`BATCHABLE_TYPES`).
- Browser storage keys and the Grafana cookie use the platform prefix (`remotegate.*`, `remotegate_grafana`), which `new-product.py` renames per product.
- Install and update scripts use the `APP_` prefix for their tuning variables (`APP_HEALTH_TIMEOUT`, `APP_KEEP_IMAGES`, …).
- The local test stack uses its own database role (`app`/`app` by default, `KIT_PG_USER`/`KIT_PG_PASSWORD`).

### Removed
- Leftovers from the application Remote Gate was extracted from: message-type names, sample data, styles, password-list entries, wheel checksums of unused clients, a test for a chart module that is not in the platform.
- The shipped default database password and its rotation path. Development uses the placeholder `change-me`, which the backend refuses outside `ENVIRONMENT=development`.

### Fixed
- An existing database volume with no `POSTGRES_PASSWORD` in `docker/.env` now stops the install with instructions, instead of continuing with a password that cannot match.
- `ci/test-frontend.sh` called two scripts that do not exist in the platform; it now runs the terminal model check and the contrast check.

## 2026-12-19

### Changed
- Installer, updater, native installer, preflight, secrets, resource sizing, backup, DR and CI reduced to the platform's own services (backends, PostgreSQL, Redis, guacd, nginx, monitoring).
- Test kit: ports, database and Redis from the environment; database created from `schema.sql`; tabs read from the page.
- The first administrator joins the Administrators team group at sign-in.

## 2026-12-18

### Added
- `scripts/new-product.py`: turns a copy of Remote Gate into a new product (identity, brand, CSP hash).

### Changed
- Identity: Remote Gate everywhere (containers, volumes, metrics, units, Grafana dashboards, `remotegate_db`).
- Terminal: full screen, font size, scrollback, block cursor; keeps drawing after a remount.
- Team Workspace: group scope at the end of the section bar.

## 2026-12-11 – 2026-12-12

### Added
- Initial platform, extracted from an earlier internal application: accounts and sign-in (password policy, lockout, captcha, TOTP), Team Workspace, Monitoring with the Infrastructure Center and Remote Access, Configuration, Admin Panel, Logs, Personalise, offline install and update, backups and disaster recovery.
