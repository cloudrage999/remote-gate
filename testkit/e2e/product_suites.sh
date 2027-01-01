# shellcheck shell=bash
# Remote Gate's own suites (sourced by testkit/e2e/run_all.sh, after the platform's).
"$PY" testkit/demo_seed.py > "$LOG/demo-seed.log" 2>&1 || echo "  !! demo seed failed: $LOG/demo-seed.log"
suite sessions-api     "$PY" testkit/sessions_check.py
suite connect-ui       python3 testkit/e2e/connect_ui.py
suite split-terminals  python3 testkit/e2e/split_terminal_ui.py
suite sessions-ui      python3 testkit/e2e/sessions_ui.py
suite command-history python3 testkit/e2e/command_history_ui.py
