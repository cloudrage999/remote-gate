"""Remote Gate's own tab is guarded like the platform's: its API belongs to the 'connect' tab."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
os.environ.setdefault("ENVIRONMENT", "development")
import tab_access  # noqa: E402


def test_the_product_tab_owns_its_api():
    assert "connect" in tab_access.TABS
    for p in ("/api/remote/servers", "/api/remote/servers/4/files", "/api/remote/servers/4/ticket", "/api/remote/transfer"):
        assert tab_access.tab_of("GET", p) == "connect", p
    assert tab_access.tab_of("GET", "/api/remotex") is None


def test_the_administrators_parts_are_not_tied_to_the_connect_tab():
    for p in ("/api/infra/servers", "/api/infra/access/grant", "/api/infra/access/sessions"):
        assert tab_access.tab_of("GET", p) is None, p          # administrators only anyway (require_admin)
