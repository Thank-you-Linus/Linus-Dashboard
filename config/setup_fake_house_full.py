#!/usr/bin/env python3
"""
Full bootstrap for the fake house test environment: areas, floors, native
"Random" sensor/binary_sensor helpers, and area assignment for every fake
house entity.

Run this once after a fresh `homeassistant/home-assistant` container's first
boot + admin account creation, so a new developer's HA test env ends up
identical to the reference one. Safe to re-run (idempotent): every step
checks current state before creating/assigning anything.

Why this exists / supersedes older scripts:
- `config/.storage/*` (area_registry, entity_registry, config_entries) is
  gitignored (see config/*.gitignore rule) and is per-instance runtime state,
  so none of this can be committed directly — it must be reconstructed via
  the HA API on each fresh instance.
- The old `setup_fake_house.sh` used the REST endpoint
  `PATCH /api/config/entity_registry/{entity_id}`, which does not exist on
  recent HA core versions (returns 404) — entity registry writes must go
  through the websocket API (`config/entity_registry/update`). This script
  replaces it.
- Areas/floors must also go through the websocket API
  (`config/area_registry/create`, `config/floor_registry/create`) — there is
  no REST equivalent.

Usage:
    HA_TOKEN=<long-lived-token> python3 setup_fake_house_full.py
    # or
    python3 setup_fake_house_full.py <token>

Requires: Python 3 stdlib + `websockets` (pip install websockets).
"""

import asyncio
import json
import os
import sys
import time
import urllib.error
import urllib.request

import websockets

HA_URL = os.environ.get("HA_URL", "http://localhost:8123")
HA_WS_URL = (
    HA_URL.replace("https://", "wss://").replace("http://", "ws://") + "/api/websocket"
)
TOKEN = os.environ.get("HA_TOKEN") or (sys.argv[1] if len(sys.argv) > 1 else None)

if not TOKEN:
    print("ERROR: Provide HA_TOKEN env var or pass token as argument")
    sys.exit(1)

# ── Areas ────────────────────────────────────────────────────────────────
AREAS = [
    {"area_id": "living_room", "name": "Living Room", "icon": "mdi:sofa"},
    {"area_id": "bedroom", "name": "Bedroom", "icon": "mdi:bed"},
    {"area_id": "kitchen", "name": "Kitchen", "icon": "mdi:silverware-fork-knife"},
    {"area_id": "office", "name": "Office", "icon": "mdi:desk"},
    {"area_id": "bathroom", "name": "Bathroom", "icon": "mdi:shower"},
    {"area_id": "hallway", "name": "Hallway", "icon": "mdi:door"},
]

# ── Floors ───────────────────────────────────────────────────────────────
FLOORS = [
    {
        "name": "Ground floor",
        "level": 0,
        "areas": ["living_room", "kitchen", "hallway"],
    },
    {"name": "First floor", "level": 1, "areas": ["bedroom", "office", "bathroom"]},
]

# ── Random helper entities (sensor / binary_sensor) ────────────────────
RANDOM_SENSORS = [
    {
        "name": "Temperature Living Room",
        "device_class": "temperature",
        "unit_of_measurement": "°C",
        "minimum": 18,
        "maximum": 26,
        "area": "living_room",
    },
    {
        "name": "Temperature Bedroom",
        "device_class": "temperature",
        "unit_of_measurement": "°C",
        "minimum": 16,
        "maximum": 24,
        "area": "bedroom",
    },
    {
        "name": "Temperature Kitchen",
        "device_class": "temperature",
        "unit_of_measurement": "°C",
        "minimum": 18,
        "maximum": 28,
        "area": "kitchen",
    },
    {
        "name": "Temperature Office",
        "device_class": "temperature",
        "unit_of_measurement": "°C",
        "minimum": 17,
        "maximum": 25,
        "area": "office",
    },
    {
        "name": "Humidity Living Room",
        "device_class": "humidity",
        "unit_of_measurement": "%",
        "minimum": 35,
        "maximum": 65,
        "area": "living_room",
    },
    {
        "name": "Humidity Bedroom",
        "device_class": "humidity",
        "unit_of_measurement": "%",
        "minimum": 40,
        "maximum": 70,
        "area": "bedroom",
    },
    {
        "name": "Humidity Kitchen",
        "device_class": "humidity",
        "unit_of_measurement": "%",
        "minimum": 45,
        "maximum": 80,
        "area": "kitchen",
    },
    {
        "name": "Humidity Office",
        "device_class": "humidity",
        "unit_of_measurement": "%",
        "minimum": 30,
        "maximum": 60,
        "area": "office",
    },
    {
        "name": "Humidity Bathroom",
        "device_class": "humidity",
        "unit_of_measurement": "%",
        "minimum": 50,
        "maximum": 95,
        "area": "bathroom",
    },
    {
        "name": "Illuminance Living Room",
        "device_class": "illuminance",
        "unit_of_measurement": "lx",
        "minimum": 0,
        "maximum": 800,
        "area": "living_room",
    },
    {
        "name": "Illuminance Office",
        "device_class": "illuminance",
        "unit_of_measurement": "lx",
        "minimum": 0,
        "maximum": 800,
        "area": "office",
    },
]

RANDOM_BINARY_SENSORS = [
    {"name": "Motion Living Room", "device_class": "motion", "area": "living_room"},
    {"name": "Motion Bedroom", "device_class": "motion", "area": "bedroom"},
    {"name": "Motion Kitchen", "device_class": "motion", "area": "kitchen"},
    {"name": "Motion Office", "device_class": "motion", "area": "office"},
    {"name": "Motion Bathroom", "device_class": "motion", "area": "bathroom"},
    {"name": "Motion Hallway", "device_class": "motion", "area": "hallway"},
    {"name": "Door Hallway", "device_class": "door", "area": "hallway"},
]

# ── Every other fake_house.yaml entity → area (lights, covers, climate,
#    fans, switches, media_players — everything not covered by the Random
#    helpers above) ────────────────────────────────────────────────────
OTHER_ENTITY_AREAS = {
    "light.hallway_light": "hallway",
    "cover.gate": "hallway",
    "cover.garage_door": "hallway",
    "light.bedroom_light": "bedroom",
    "light.bedroom_bedside": "bedroom",
    "cover.shutter_bedroom": "bedroom",
    "climate.thermostat_bedroom": "bedroom",
    "media_player.speaker_bedroom": "bedroom",
    "light.kitchen_light": "kitchen",
    "light.kitchen_worktop": "kitchen",
    "cover.shutter_kitchen": "kitchen",
    "switch.dishwasher": "kitchen",
    "switch.hood_kitchen": "kitchen",
    "light.office_light": "office",
    "light.office_desk_lamp": "office",
    "cover.shutter_office": "office",
    "fan.fan_office": "office",
    "media_player.screen_office": "office",
    "light.bathroom": "bathroom",
    "fan.extractor_bathroom": "bathroom",
    "light.living_room_main": "living_room",
    "light.living_room_decor": "living_room",
    "light.living_room_lamp": "living_room",
    "cover.shutter_living_room": "living_room",
    "climate.thermostat_living_room": "living_room",
    "media_player.tv_living_room": "living_room",
    "media_player.speaker_living_room": "living_room",
    "media_player.amplifier_living_room": "living_room",
}


def api(method, path, body=None):
    # HA_URL is developer-controlled (env var / CLI default), never external
    # input, so the http(s)-only scheme here is not attacker-influenced.
    url = f"{HA_URL}{path}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)  # noqa: S310
    req.add_header("Authorization", f"Bearer {TOKEN}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req) as resp:  # noqa: S310
            raw = resp.read()
            return resp.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except json.JSONDecodeError:
            return e.code, raw.decode(errors="replace")


def wait_for_ha():
    print(f"Waiting for HA at {HA_URL}...")
    for _ in range(60):
        status, _ = api("GET", "/api/")
        if status == 200:
            print("HA is ready\n")
            return
        time.sleep(3)
    print("ERROR: HA never became ready")
    sys.exit(1)


def existing_random_titles():
    status, entries = api("GET", "/api/config/config_entries/entry")
    if status != 200:
        print("FAIL listing config entries:", entries)
        sys.exit(1)
    return {e["title"] for e in entries if e["domain"] == "random"}


def create_random_entity(entity_type, name, extra_fields):
    status, flow = api("POST", "/api/config/config_entries/flow", {"handler": "random"})
    if status != 200:
        print(f"FAIL start flow for {name}:", flow)
        return False
    flow_id = flow["flow_id"]
    status, step = api(
        "POST",
        f"/api/config/config_entries/flow/{flow_id}",
        {"next_step_id": entity_type},
    )
    if status != 200:
        print(f"FAIL menu step for {name}:", step)
        return False
    form = {"name": name, **extra_fields}
    status, result = api("POST", f"/api/config/config_entries/flow/{flow_id}", form)
    if status != 200 or result.get("type") != "create_entry":
        print(f"FAIL create_entry for {name}:", result)
        return False
    print(f"CREATED: {name} ({entity_type})")
    return True


def slug(name):
    return name.lower().replace(" ", "_").replace("é", "e").replace("è", "e")


class WS:
    """Thin wrapper auto-incrementing the `id` field HA's websocket API requires on every message."""

    def __init__(self, ws):
        self.ws = ws
        self.msg_id = 1

    async def call(self, payload):
        payload["id"] = self.msg_id
        self.msg_id += 1
        await self.ws.send(json.dumps(payload))
        return json.loads(await self.ws.recv())


async def bootstrap_ws():
    async with websockets.connect(HA_WS_URL, max_size=10_000_000) as raw_ws:
        msg = json.loads(await raw_ws.recv())
        assert msg["type"] == "auth_required"
        await raw_ws.send(json.dumps({"type": "auth", "access_token": TOKEN}))
        auth_result = json.loads(await raw_ws.recv())
        if auth_result["type"] != "auth_ok":
            print("AUTH FAILED", auth_result)
            sys.exit(1)
        ws = WS(raw_ws)

        print("--- Areas ---")
        resp = await ws.call({"type": "config/area_registry/list"})
        existing_areas = {a["area_id"] for a in resp["result"]}
        for area in AREAS:
            if area["area_id"] in existing_areas:
                print(f"SKIP (exists): area {area['area_id']}")
                continue
            resp = await ws.call({
                "type": "config/area_registry/create",
                "name": area["name"],
                "icon": area["icon"],
            })
            if resp.get("success"):
                got_id = resp["result"]["area_id"]
                status = (
                    "OK"
                    if got_id == area["area_id"]
                    else f"WARNING: got id '{got_id}', expected '{area['area_id']}'"
                )
                print(f"CREATED: area {area['name']} -> {got_id} ({status})")
            else:
                print(f"FAIL creating area {area['name']}:", resp)

        print("\n--- Floors ---")
        resp = await ws.call({"type": "config/floor_registry/list"})
        existing_floors = {f["name"]: f["floor_id"] for f in resp["result"]}
        floor_id_by_name = {}
        for floor in FLOORS:
            if floor["name"] in existing_floors:
                floor_id_by_name[floor["name"]] = existing_floors[floor["name"]]
                print(f"SKIP (exists): floor {floor['name']}")
                continue
            resp = await ws.call({
                "type": "config/floor_registry/create",
                "name": floor["name"],
                "level": floor["level"],
            })
            if resp.get("success"):
                fid = resp["result"]["floor_id"]
                floor_id_by_name[floor["name"]] = fid
                print(f"CREATED: floor {floor['name']} -> {fid}")
            else:
                print(f"FAIL creating floor {floor['name']}:", resp)

        print("\n--- Floor <-> Area assignment ---")
        for floor in FLOORS:
            fid = floor_id_by_name.get(floor["name"])
            if not fid:
                continue
            for area_id in floor["areas"]:
                resp = await ws.call({
                    "type": "config/area_registry/update",
                    "area_id": area_id,
                    "floor_id": fid,
                })
                print(
                    f"{'OK' if resp.get('success') else 'FAIL'}: area {area_id} -> floor {floor['name']}"
                )

        print("\n--- Entity area assignment ---")
        assignments = dict(OTHER_ENTITY_AREAS)
        for s in RANDOM_SENSORS:
            assignments[f"sensor.{slug(s['name'])}"] = s["area"]
        for b in RANDOM_BINARY_SENSORS:
            assignments[f"binary_sensor.{slug(b['name'])}"] = b["area"]

        for entity_id, area_id in assignments.items():
            resp = await ws.call({
                "type": "config/entity_registry/update",
                "entity_id": entity_id,
                "area_id": area_id,
            })
            print(
                f"{'OK' if resp.get('success') else 'FAIL'}: {entity_id} -> {area_id}"
                + ("" if resp.get("success") else f" ({resp})")
            )


def bootstrap_random_entities():
    print("--- Random sensor/binary_sensor helpers ---")
    existing = existing_random_titles()
    for s in RANDOM_SENSORS:
        if s["name"] in existing:
            print(f"SKIP (exists): {s['name']}")
            continue
        create_random_entity(
            "sensor",
            s["name"],
            {
                "minimum": s["minimum"],
                "maximum": s["maximum"],
                "device_class": s["device_class"],
                "unit_of_measurement": s["unit_of_measurement"],
            },
        )
    for b in RANDOM_BINARY_SENSORS:
        if b["name"] in existing:
            print(f"SKIP (exists): {b['name']}")
            continue
        create_random_entity(
            "binary_sensor", b["name"], {"device_class": b["device_class"]}
        )


def main():
    wait_for_ha()
    bootstrap_random_entities()
    print()
    asyncio.run(bootstrap_ws())
    print("\nDone.")


if __name__ == "__main__":
    main()
