"""
The bundled browser_mod.js must not raise a page error without Browser Mod (TK-914).

The bundled copy of Browser Mod's frontend subscribes to `browser_mod/connect` on load.
Without the Browser Mod integration, Home Assistant answers `unknown_command` and the
unhandled rejection surfaced as a page error on every Linus Dashboard view. Popups keep
working without the integration: browser_mod.js runs them in the frontend.

The fix is a local patch of that third-party file. Updating browser_mod.js from upstream
drops it, and this test then fails: apply the patch again (see the `Linus Dashboard
patch (TK-914)` comment in the file).
"""

import re
from pathlib import Path

BROWSER_MOD_JS = (
    Path(__file__).parents[2]
    / "custom_components"
    / "linus_dashboard"
    / "www"
    / "browser_mod.js"
)


def _connect_subscription() -> str:
    """Return the `browser_mod/connect` subscription call, up to its closing `;`."""
    source = BROWSER_MOD_JS.read_text(encoding="utf-8")
    match = re.search(
        r"subscribeMessage\([^;]*?type: 'browser_mod/connect'[^;]*;", source, re.DOTALL
    )
    assert match, "browser_mod/connect subscription not found in browser_mod.js"
    return match.group(0)


def test_connect_subscription_catches_unknown_command() -> None:
    """The subscription's rejection is caught when the integration is missing."""
    call = _connect_subscription()
    assert ".catch(" in call, call
    assert "'unknown_command'" in call, call


def test_other_connect_errors_are_rethrown() -> None:
    """Only `unknown_command` is silenced: any other error is thrown again."""
    call = _connect_subscription()
    # The guard throws when the code is NOT unknown_command: an inverted `===`
    # would throw exactly the rejection this patch exists to drop.
    assert re.search(r"'unknown_command'\s*!==", call), call
    assert "throw " in call, call
