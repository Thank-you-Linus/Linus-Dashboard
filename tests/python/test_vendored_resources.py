"""Bundled copies of HACS cards are skipped when the user already has the card."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from homeassistant.components.lovelace.resources import ResourceStorageCollection

from custom_components.linus_dashboard import VENDORED_JS_FILES, utils

OWN_MUSHROOM = "/linus_dashboard_files/www/lovelace-mushroom/mushroom.js"


class FakeResources(ResourceStorageCollection):
    """Just enough of the lovelace resource collection for the helper."""

    def __init__(self, items: list[dict[str, Any]]) -> None:  # noqa: D107
        self.items = items
        self.deleted: list[str] = []

    async def async_get_info(self) -> dict[str, int]:
        return {"resources": len(self.items)}

    def async_items(self) -> list[dict[str, Any]]:
        return list(self.items)

    async def async_delete_item(self, item_id: str) -> None:
        self.deleted.append(item_id)


def _hass(resources: FakeResources) -> SimpleNamespace:
    return SimpleNamespace(data={"lovelace": SimpleNamespace(resources=resources)})


@pytest.mark.asyncio
async def test_no_other_copy_keeps_ours() -> None:
    resources = FakeResources([{"id": "1", "url": f"{OWN_MUSHROOM}?v=1.0.0"}])

    result = await utils.should_skip_vendored_resource(
        _hass(resources), "mushroom.js", OWN_MUSHROOM
    )

    assert result is None
    assert resources.deleted == []


@pytest.mark.asyncio
async def test_hacs_copy_wins_and_our_stale_entry_is_removed() -> None:
    hacs_url = "/hacsfiles/lovelace-mushroom/mushroom.js?hacstag=123"
    resources = FakeResources([
        {"id": "ours", "url": f"{OWN_MUSHROOM}?v=1.0.0"},
        {"id": "hacs", "url": hacs_url},
    ])

    result = await utils.should_skip_vendored_resource(
        _hass(resources), "mushroom.js", OWN_MUSHROOM
    )

    assert result == hacs_url
    assert resources.deleted == ["ours"]


@pytest.mark.asyncio
async def test_our_other_files_never_count_as_a_conflict() -> None:
    resources = FakeResources([
        {"id": "a", "url": "/linus_dashboard_files/www/other/mushroom.js"},
        {"id": "b", "url": ""},
    ])

    result = await utils.should_skip_vendored_resource(
        _hass(resources), "mushroom.js", OWN_MUSHROOM
    )

    assert result is None


def test_only_third_party_cards_are_vendored() -> None:
    assert "linus-strategy.js" not in VENDORED_JS_FILES
    assert "custom-elements-guard.js" not in VENDORED_JS_FILES
