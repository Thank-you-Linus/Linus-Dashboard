"""
The Security view's "Recent activity" template, rendered by Home Assistant.

The template is built in the browser by SecurityActivityCard.ts, so it is read
from there. It used to render nothing: Jinja drops a plain variable set in a
loop when the loop ends, and the events were collected that way.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import TYPE_CHECKING

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant.helpers.template import Template

if TYPE_CHECKING:
    from freezegun.api import FrozenDateTimeFactory
    from homeassistant.core import HomeAssistant

CARD = Path(__file__).parents[3] / "src/cards/SecurityActivityCard.ts"


def _template(entity_ids: list[str], names: dict[str, str], max_events: int) -> str:
    source = re.search(
        r"return `(\{% set security_entities.*?)`;", CARD.read_text(), re.DOTALL
    )
    assert source
    template = (
        source[1]
        .replace("${entityList}", ", ".join(f"'{e}'" for e in entity_ids))
        .replace("${customNames}", json.dumps(names))
        .replace("${this.maxEvents}", str(max_events))
    )
    assert "${" not in template
    return template


async def test_lists_the_latest_events_first(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    for entity_id, state in (
        ("lock.old", "locked"),
        ("lock.front", "unlocked"),
        ("lock.gone", "unavailable"),
        ("lock.back", "locked"),
    ):
        freezer.tick(60)
        hass.states.async_set(
            entity_id, state, {"friendly_name": f"Device {entity_id}"}
        )

    entity_ids = ["lock.front", "lock.old", "lock.gone", "lock.back", "lock.missing"]
    names = {"lock.front": 'Bob\'s "front" %} door'}
    rendered = Template(_template(entity_ids, names, 2), hass).async_render()

    assert rendered.splitlines() == [
        "Device lock.back: locked",
        'Bob\'s "front" %} door: unlocked',
    ]
