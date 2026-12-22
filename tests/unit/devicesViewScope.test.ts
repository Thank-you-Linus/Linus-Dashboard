import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * DevicesView in area and floor scope (TK-62).
 *
 * Real deviceSelector, Helper mocked with the getter pattern of
 * DevicesView.test.ts. This file checks that the view passes its scope on and
 * keeps to it; the scope filtering itself is tested in deviceSelector.test.ts.
 */

const { unavailableChipOptions } = vi.hoisted(() => ({ unavailableChipOptions: [] as any[] }));

const mockAreas: Record<string, any> = {};
const mockFloors: any[] = [];
const mockDevices: Record<string, any> = {};
const mockEntities: Record<string, any> = {};
const excludedDevices = new Set<string>();
const excludedAreas = new Set<string>();
const areaOptions: Record<string, any> = {};

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: vi.fn(() => true),
    debug: false,
    get areas() { return mockAreas; },
    get orderedFloors() { return mockFloors; },
    get devices() { return mockDevices; },
    get entities() { return mockEntities; },
    get strategyOptions() { return { areas: areaOptions, domains: {}, views: {}, debug: false }; },
    isFloorExcluded: () => false,
    isAreaExcluded: (id: string) => excludedAreas.has(id),
    isDeviceExcluded: (id: string) => excludedDevices.has(id),
    logError: vi.fn(),
    localize: (key: string) => ({
      'component.linus_dashboard.entity.text.devices_view.name': 'Appareils',
      'component.linus_dashboard.entity.text.devices_view.state.no_devices': 'Aucun appareil trouvé',
    } as Record<string, string>)[key] ?? 'translation not found',
  },
}));

vi.mock('home-assistant-js-websocket', () => ({}));

vi.mock('../../src/cards/ControllerCard', () => ({
  ControllerCard: class {
    options: any;
    constructor(options: any) { this.options = options; }
    createCard() { return [{ type: 'fake-controller-card', ...this.options }]; }
  },
}));

vi.mock('../../src/chips/UnavailableChip', () => ({
  UnavailableChip: class {
    constructor(options: unknown) { unavailableChipOptions.push(options); }
    getChip() { return { type: 'fake-unavailable-chip' }; }
  },
}));

vi.mock('../../src/chips/RefreshChip', () => ({
  RefreshChip: class { getChip() { return { type: 'fake-refresh-chip' }; } },
}));

import { DevicesView } from '../../src/views/DevicesView';
import { getDevicesForScope } from '../../src/utils/deviceSelector';

function addDevice(id: string, extra: Record<string, any> = {}) {
  mockDevices[id] = { id, name: `Device ${id}`, name_by_user: null, entry_type: null, disabled_by: null, entities: [`light.${id}`], ...extra };
  mockEntities[`light.${id}`] = { entity_id: `light.${id}`, platform: 'hue' };
}

function addArea(slug: string, areaId: string, deviceIds: string[], floorId: string) {
  mockAreas[slug] = { slug, area_id: areaId, name: `Area ${slug}`, icon: 'mdi:sofa', floor_id: floorId, devices: deviceIds, entities: [] };
  let floor = mockFloors.find(f => f.floor_id === floorId);
  if (!floor) {
    floor = { floor_id: floorId, name: `Floor ${floorId}`, icon: 'mdi:home-floor-0', level: 0, areas_slug: [] };
    mockFloors.push(floor);
  }
  floor.areas_slug.push(slug);
}

function renderedDeviceIds(node: any): string[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(renderedDeviceIds).sort();
  const found: string[] = [];
  const path = node.hold_action?.navigation_path;
  if (typeof path === 'string' && path.startsWith('/config/devices/device/')) {
    found.push(path.replace('/config/devices/device/', ''));
  }
  if (Array.isArray(node.cards)) found.push(...renderedDeviceIds(node.cards));
  return found.sort();
}

beforeEach(() => {
  for (const record of [mockAreas, mockDevices, mockEntities]) {
    Object.keys(record).forEach(k => delete record[k]);
  }
  mockFloors.length = 0;
  excludedDevices.clear();
  excludedAreas.clear();
  Object.keys(areaOptions).forEach(k => delete areaOptions[k]);
  unavailableChipOptions.length = 0;

  // "salon" has slug !== area_id; it holds an excluded and a disabled device.
  ['tv', 'lamp', 'hidden', 'off', 'oven', 'bed'].forEach(id => addDevice(id));
  mockDevices.off.disabled_by = 'user';
  excludedDevices.add('hidden');
  addArea('salon', 'area_8f2c', ['tv', 'lamp', 'hidden', 'off'], 'rdc');
  addArea('cuisine', 'cuisine', ['oven'], 'rdc');
  addArea('chambre', 'chambre', ['bed'], 'etage');
});

describe('DevicesView scope', () => {
  it('area scope: only the devices of that area, by slug, exclusions applied', async () => {
    const view = await new DevicesView({ scope: 'area', area_slug: 'salon' }).getView();

    const expected = getDevicesForScope({ scope: 'area', area_slug: 'salon' }).map(d => d.id).sort();
    expect(expected).toEqual(['lamp', 'tv']);
    expect(renderedDeviceIds(view.sections)).toEqual(expected);
  });

  it('floor scope: only the devices of that floor, exclusions applied', async () => {
    const view = await new DevicesView({ scope: 'floor', floor_id: 'rdc' }).getView();

    const expected = getDevicesForScope({ scope: 'floor', floor_id: 'rdc' }).map(d => d.id).sort();
    expect(expected).toEqual(['lamp', 'oven', 'tv']);
    expect(renderedDeviceIds(view.sections)).toEqual(expected);
    expect(view.sections).toHaveLength(1);
  });

  it('without options: global scope, every kept device, root tab', async () => {
    const view = await new DevicesView().getView();
    expect(renderedDeviceIds(view.sections)).toEqual(['bed', 'lamp', 'oven', 'tv']);
    expect(view.subview).toBe(false);
    expect(view.title).toBe('Appareils');
  });

  it('scoped views are subviews titled with their area or floor name', async () => {
    const areaView = await new DevicesView({ scope: 'area', area_slug: 'salon' }).getView();
    expect(areaView.subview).toBe(true);
    expect(areaView.title).toBe('Area salon · Appareils');

    const floorView = await new DevicesView({ scope: 'floor', floor_id: 'etage' }).getView();
    expect(floorView.subview).toBe(true);
    expect(floorView.title).toBe('Floor etage · Appareils');
  });

  it('scopes the unavailable chip to the areas of the view', async () => {
    await new DevicesView({ scope: 'area', area_slug: 'salon' }).getView();
    await new DevicesView({ scope: 'floor', floor_id: 'rdc' }).getView();
    await new DevicesView({ scope: 'floor', floor_id: 'unknown' }).getView();
    await new DevicesView().getView();
    expect(unavailableChipOptions).toEqual([
      { area_slug: ['salon'] },
      { area_slug: ['salon', 'cuisine'] },
      { area_slug: [] },
      {},
    ]);
  });

  it('leaves hidden and excluded areas out of the unavailable chip, as out of the list', async () => {
    addDevice('grenier_lamp');
    addArea('grenier', 'grenier', ['grenier_lamp'], 'rdc');
    addDevice('cave_lamp');
    addArea('cave', 'area_cave', ['cave_lamp'], 'rdc');
    areaOptions.grenier = { hidden: true };
    excludedAreas.add('area_cave');

    const view = await new DevicesView({ scope: 'floor', floor_id: 'rdc' }).getView();
    expect(unavailableChipOptions).toEqual([{ area_slug: ['salon', 'cuisine'] }]);
    expect(renderedDeviceIds(view.sections)).toEqual(['lamp', 'oven', 'tv']);

    unavailableChipOptions.length = 0;
    await new DevicesView({ scope: 'area', area_slug: 'grenier' }).getView();
    expect(unavailableChipOptions).toEqual([{ area_slug: [] }]);
  });

  it('an area without kept device shows the empty state', async () => {
    addArea('cave', 'cave', [], 'rdc');
    const view = await new DevicesView({ scope: 'area', area_slug: 'cave' }).getView();
    expect(renderedDeviceIds(view.sections)).toEqual([]);
    expect((view.sections as any[])[0].cards[0]).toMatchObject({ primary: 'Aucun appareil trouvé' });
  });
});
