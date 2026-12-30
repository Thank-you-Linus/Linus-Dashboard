"""The embedded dashboards can be reordered in the options, and keep that order."""

from __future__ import annotations

import asyncio

import pytest

from custom_components.hearth.config_flow import HearthEditFlow
from custom_components.hearth.const import CONF_EMBEDDED_DASHBOARDS


def _view(title: str, index: int) -> dict:
    return {
        "value": f"mine|{index}|",
        "label": f"Mine > {title}",
        "dashboard": "mine",
        "view_index": index,
        "view_title": title,
        "view_path": "",
        "view_icon": "mdi:eye",
    }


@pytest.fixture
def flow(mock_hass, mock_config_entry, monkeypatch):
    edit_flow = HearthEditFlow(mock_config_entry)
    edit_flow.hass = mock_hass

    async def fake_views():
        return [_view("Cameras", 0), _view("Energy", 1)]

    async def fake_options():
        return []

    monkeypatch.setattr(edit_flow, "_get_available_dashboard_views", fake_views)
    monkeypatch.setattr(edit_flow, "_get_domain_options", fake_options)
    monkeypatch.setattr(edit_flow, "_get_integration_options", fake_options)
    monkeypatch.setattr(edit_flow, "_get_device_class_options", fake_options)
    return edit_flow


def test_the_frontend_is_told_to_allow_reordering(flow):
    schema = asyncio.run(flow._build_form_schema()).schema

    select = schema[CONF_EMBEDDED_DASHBOARDS].serialize()["selector"]["select"]

    assert select["reorder"] is True
    assert select["multiple"] is True
    # The frontend only offers dragging in the dropdown.
    assert select["mode"] == "dropdown"


def test_the_submitted_order_is_saved(flow):
    order = ["Mine > Energy", "Mine > Cameras"]

    asyncio.run(flow.async_step_init({CONF_EMBEDDED_DASHBOARDS: order}))

    saved = flow._pending[CONF_EMBEDDED_DASHBOARDS]
    assert [view["title"] for view in saved] == ["Energy", "Cameras"]
