#!/usr/bin/env python3
"""
Install the pip requirements of the Home Assistant integrations the dev config loads.

Home Assistant normally installs an integration's requirements the first time it
sets it up. When that fails (no network, a sandbox), it skips the integration,
and when the skipped one is `frontend`, Home Assistant starts in recovery mode
and ignores `packages:`, so the whole fake house disappears without a clear
error. Installing the requirements ahead of time avoids that.

The integrations are the top-level keys of config/configuration.yaml plus
Hearth's own dependencies, followed through their `dependencies` and
`after_dependencies`.

Usage: python scripts/install_component_requirements.py
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "configuration.yaml"
HEARTH_MANIFEST = ROOT / "custom_components" / "hearth" / "manifest.json"


class _IgnoreTagsLoader(yaml.SafeLoader):
    """Reads configuration.yaml without resolving !include and !secret."""


_IgnoreTagsLoader.add_multi_constructor("!", lambda _loader, _suffix, _node: None)


def _manifest(components_dir: Path, domain: str) -> dict:
    path = components_dir / domain / "manifest.json"
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> int:
    try:
        import homeassistant
    except ImportError:
        print("Home Assistant is not installed in this environment: nothing to do.")
        return 0

    components_dir = Path(homeassistant.__file__).parent / "components"
    config = yaml.load(CONFIG.read_text(encoding="utf-8"), Loader=_IgnoreTagsLoader)  # noqa: S506 (a SafeLoader subclass)
    hearth = json.loads(HEARTH_MANIFEST.read_text(encoding="utf-8"))

    pending = {key.split(" ")[0] for key in config or {}}
    pending |= set(hearth.get("dependencies", [])) | set(
        hearth.get("after_dependencies", [])
    )
    pending |= {"frontend", "lovelace"}

    seen: set[str] = set()
    requirements: set[str] = set()
    while pending:
        domain = pending.pop()
        if domain in seen:
            continue
        seen.add(domain)
        manifest = _manifest(components_dir, domain)
        requirements.update(manifest.get("requirements", []))
        pending |= set(manifest.get("dependencies", []))
        pending |= set(manifest.get("after_dependencies", []))

    if not requirements:
        print("No integration requirements to install.")
        return 0

    print(
        f"Installing {len(requirements)} requirements for {len(seen)} integrations..."
    )
    cmd = ["uv", "pip", "install", "--python", sys.executable, *sorted(requirements)]
    return subprocess.run(cmd, check=False).returncode  # noqa: S603


if __name__ == "__main__":
    sys.exit(main())
