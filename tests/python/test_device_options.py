"""
Device list of the options flow (excluded targets), on old and new device
registries.

Recent Home Assistant iterates `device_registry.devices` as device entries,
gives a device a single `config_entry_id`, and reports using `devices` as a
mapping or reading `DeviceEntry.config_entries` as deprecated. Older versions
iterate `devices` as device ids and only have `config_entries`. The new-style
fakes below fail on any deprecated use.
"""

from __future__ import annotations

import asyncio

import pytest
from homeassistant.helpers import device_registry as dr

from custom_components.linus_dashboard.config_flow import (
    LinusDashboardEditFlow,
    _device_has_config_entry,
)


class _NewDevice:
    """A recent DeviceEntry: config_entry_id, no config_entries."""

    def __init__(self, device_id, name, manufacturer, config_entry_id="entry"):
        self.id = device_id
        self.name = name
        self.manufacturer = manufacturer
        self.config_entry_id = config_entry_id

    @property
    def config_entries(self):
        raise AssertionError("DeviceEntry.config_entries is deprecated")


class _NewDevicesView:
    """Recent `devices`: iterating yields entries, any mapping use is deprecated."""

    def __init__(self, devices):
        self._devices = devices

    def __iter__(self):
        return iter(self._devices)

    def __getattr__(self, name):
        raise AssertionError(f"devices.{name} is deprecated")

    def __getitem__(self, key):
        raise AssertionError("devices[...] is deprecated")


class _OldDevice:
    """An older DeviceEntry: config_entries only."""

    def __init__(self, device_id, name, manufacturer, config_entries=("entry",)):
        self.id = device_id
        self.name = name
        self.manufacturer = manufacturer
        self.config_entries = set(config_entries)


class _Registry:
    def __init__(self, devices):
        self.devices = devices

    def async_get(self, device_id):
        if isinstance(self.devices, dict):
            return self.devices.get(device_id)
        return None


def _options(monkeypatch, mock_hass, mock_config_entry, registry):
    monkeypatch.setattr(dr, "async_get", lambda _hass: registry)
    flow = LinusDashboardEditFlow(mock_config_entry)
    flow.hass = mock_hass
    return asyncio.run(flow._get_device_options())


EXPECTED = [
    {"value": "hue", "label": "Bridge (Signify)"},
    {"value": "lamp", "label": "Lamp (IKEA)"},
]


def test_new_registry_lists_devices_without_deprecated_access(
    monkeypatch, mock_hass, mock_config_entry
):
    registry = _Registry(
        _NewDevicesView([
            _NewDevice("lamp", "Lamp", "IKEA"),
            _NewDevice("hue", "Bridge", "Signify"),
            _NewDevice("core", "Core", "Home Assistant"),
            _NewDevice("orphan", "Orphan", "Acme", config_entry_id=None),
            _NewDevice("unnamed", None, "Acme"),
        ])
    )

    assert _options(monkeypatch, mock_hass, mock_config_entry, registry) == EXPECTED


def test_old_registry_still_lists_devices(monkeypatch, mock_hass, mock_config_entry):
    devices = [
        _OldDevice("lamp", "Lamp", "IKEA"),
        _OldDevice("hue", "Bridge", "Signify"),
        _OldDevice("core", "Core", "Home Assistant"),
        _OldDevice("orphan", "Orphan", "Acme", config_entries=()),
    ]
    # Older `devices`: a dict of device id -> entry, iterated as ids.
    registry = _Registry({device.id: device for device in devices})

    assert _options(monkeypatch, mock_hass, mock_config_entry, registry) == EXPECTED


@pytest.mark.parametrize("config_entry_id", [None, "entry"])
def test_has_config_entry_reads_config_entry_id_when_present(config_entry_id):
    device = _NewDevice("d", "D", "M", config_entry_id=config_entry_id)
    assert _device_has_config_entry(device) is (config_entry_id is not None)
