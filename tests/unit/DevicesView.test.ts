import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * DevicesView and DeviceCard (TK-61).
 *
 * Helper is mocked with the getter pattern of deviceSelector.test.ts. The real
 * deviceSelector is used; ControllerCard and the chips are mocked.
 */

const mockAreas: Record<string, any> = {};
const mockFloors: any[] = [];
const mockDevices: Record<string, any> = {};
const mockEntities: Record<string, any> = {};
const mockAreaOptions: Record<string, any> = {};

const LOCALIZED: Record<string, string> = {
  'component.linus_dashboard.entity.text.devices_view.state.entity': 'entité',
  'component.linus_dashboard.entity.text.devices_view.state.entities': 'entités',
  'component.linus_dashboard.entity.text.devices_view.state.no_area': 'Sans pièce',
  'component.linus_dashboard.entity.text.devices_view.name': 'Appareils',
  'component.linus_dashboard.entity.text.devices_view.state.no_devices': 'Aucun appareil trouvé',
  'component.linus_dashboard.entity.text.devices_view.state.no_entities': "Cet appareil n'a aucune entité",
  'component.linus_dashboard.entity.text.devices_view.state.open_in_ha': 'Ouvrir dans Home Assistant',
};

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: vi.fn(() => true),
    debug: false,
    get areas() { return mockAreas; },
    get orderedFloors() { return mockFloors; },
    get floors() { return Object.fromEntries(mockFloors.map(f => [f.floor_id, f])); },
    get devices() { return mockDevices; },
    get entities() { return mockEntities; },
    get strategyOptions() { return { areas: mockAreaOptions, domains: {}, views: {}, debug: false }; },
    isFloorExcluded: () => false,
    isAreaExcluded: () => false,
    isDeviceExcluded: () => false,
    logError: vi.fn(),
    localize: (key: string) => LOCALIZED[key] ?? 'translation not found',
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
  UnavailableChip: class { getChip() { return { type: 'fake-unavailable-chip' }; } },
}));

vi.mock('../../src/chips/RefreshChip', () => ({
  RefreshChip: class { getChip() { return { type: 'fake-refresh-chip' }; } },
}));

import { DevicesView } from '../../src/views/DevicesView';
import { DeviceCard } from '../../src/cards/DeviceCard';
import { getDeviceName } from '../../src/utils';
import { getDeviceEntityIds, getDevicesForScope } from '../../src/utils/deviceSelector';

function device(id: string, extra: Record<string, any> = {}): any {
  return {
    id,
    area_id: null,
    name: `Device ${id}`,
    name_by_user: null,
    model: null,
    manufacturer: 'Acme',
    entry_type: null,
    disabled_by: null,
    floor_id: null,
    entities: [`light.${id}`],
    ...extra,
  };
}

function addEntity(entity_id: string, platform = 'hue') {
  mockEntities[entity_id] = { entity_id, platform };
}

function addDevice(dev: any) {
  mockDevices[dev.id] = dev;
  for (const entityId of dev.entities) {
    if (!mockEntities[entityId]) addEntity(entityId);
  }
  return dev;
}

function addArea(slug: string, deviceIds: string[], floorId: string, extra: Record<string, any> = {}) {
  mockAreas[slug] = { slug, area_id: slug, name: `Area ${slug}`, icon: 'mdi:sofa', floor_id: floorId, devices: deviceIds, entities: [], ...extra };
  let floor = mockFloors.find(f => f.floor_id === floorId);
  if (!floor) {
    floor = { floor_id: floorId, name: `Floor ${floorId}`, icon: 'mdi:home-floor-0', level: 0, areas_slug: [] };
    mockFloors.push(floor);
  }
  floor.areas_slug.push(slug);
}

/** Every device card of a view config, whatever the grouping (stacks, swipe). */
function collectDeviceCards(node: any): any[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(collectDeviceCards);
  const found: any[] = [];
  if (node.type === 'custom:mushroom-template-card' && node.hold_action?.navigation_path?.startsWith('/config/devices/device/')) {
    found.push(node);
  }
  if (Array.isArray(node.cards)) found.push(...collectDeviceCards(node.cards));
  return found;
}

function renderedDeviceIds(view: any): string[] {
  return collectDeviceCards(view.sections)
    .map(card => card.hold_action.navigation_path.replace('/config/devices/device/', ''))
    .sort();
}

beforeEach(() => {
  for (const record of [mockAreas, mockDevices, mockEntities, mockAreaOptions]) {
    Object.keys(record).forEach(k => delete record[k]);
  }
  mockFloors.length = 0;
});

describe('DevicesView', () => {
  it('renders grid sections of device template cards with no entity key (AC1)', async () => {
    const lamp = addDevice(device('lamp', { name: 'Lamp', name_by_user: 'Salon lamp' }));
    const plug = addDevice(device('plug', { name: 'Smart plug', entities: ['switch.plug', 'sensor.plug_power'] }));
    addArea('salon', ['lamp', 'plug'], 'ground');

    const view = await new DevicesView().getView();

    expect(view.sections?.length).toBe(1);
    for (const section of view.sections ?? []) expect(section.type).toBe('grid');

    const cards = collectDeviceCards(view.sections);
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.type).toBe('custom:mushroom-template-card');
      expect(card).not.toHaveProperty('entity');
      expect(card.secondary).toMatch(/^\d+ entités?$/);
    }

    const byId = (id: string) => cards.find(c => c.hold_action.navigation_path.endsWith(`/${id}`));
    expect(byId('lamp').primary).toBe(getDeviceName(lamp));
    expect(byId('lamp').primary).toBe('Salon lamp');
    expect(byId('plug').primary).toBe(getDeviceName(plug));
    expect(byId('plug').primary).toBe('Smart plug');
    expect(byId('lamp').secondary).toBe('1 entité');
    expect(byId('plug').secondary).toBe('2 entités');
    for (const card of cards) {
      expect(card.primary).not.toBe('lamp');
      expect(card.primary).not.toBe('plug');
    }
  });

  it('groups by floor, then area, with titles from getFloorName/getAreaName', async () => {
    addDevice(device('a'));
    addDevice(device('b'));
    addArea('salon', ['a'], 'ground');
    addArea('bureau', ['b'], 'first');

    const view = await new DevicesView().getView();

    expect(view.sections).toHaveLength(2);
    const [ground] = view.sections as any[];
    expect(ground.cards[0]).toMatchObject({ type: 'fake-controller-card', title: 'Floor ground', titleNavigate: 'ground' });
    expect(ground.cards[1]).toMatchObject({ type: 'fake-controller-card', subtitle: 'Area salon', subtitleNavigate: 'salon' });
  });

  it('sets no navigation on undisclosed floor and area headings', async () => {
    addDevice(device('orphan'));
    addArea('undisclosed', ['orphan'], 'undisclosed', { area_id: 'undisclosed' });

    const view = await new DevicesView().getView();
    const headings = (view.sections as any[])[0].cards.filter((c: any) => c.type === 'fake-controller-card');
    for (const heading of headings) {
      expect(heading).not.toHaveProperty('titleNavigate');
      expect(heading).not.toHaveProperty('subtitleNavigate');
    }
  });

  it('shows a grey card when there is no device', async () => {
    addArea('salon', [], 'ground');

    const view = await new DevicesView().getView();

    expect(view.sections).toHaveLength(1);
    const card = (view.sections as any[])[0].cards[0];
    expect(card).toMatchObject({ type: 'custom:mushroom-template-card', primary: 'Aucun appareil trouvé', icon_color: 'grey' });
  });

  it('renders exactly the devices of getDevicesForScope({scope:"global"}), undisclosed area included', async () => {
    addDevice(device('a'));
    addDevice(device('orphan'));
    addDevice(device('off', { disabled_by: 'user' }));
    addArea('salon', ['a', 'off'], 'ground');
    addArea('undisclosed', ['orphan'], 'undisclosed', { area_id: 'undisclosed' });

    const expected = getDevicesForScope({ scope: 'global' }).map(d => d.id).sort();
    expect(expected).toEqual(['a', 'orphan']);
    expect(renderedDeviceIds(await new DevicesView().getView())).toEqual(expected);
  });

  it('drops the undisclosed area devices on both sides when that area is hidden', async () => {
    addDevice(device('a'));
    addDevice(device('orphan'));
    addArea('salon', ['a'], 'ground');
    addArea('undisclosed', ['orphan'], 'undisclosed', { area_id: 'undisclosed' });
    mockAreaOptions.undisclosed = { hidden: true };

    const expected = getDevicesForScope({ scope: 'global' }).map(d => d.id).sort();
    expect(expected).toEqual(['a']);
    expect(renderedDeviceIds(await new DevicesView().getView())).toEqual(expected);
  });

  it('shows one full-width card per device, however many devices an area has', async () => {
    const ids = ['d1', 'd2', 'd3', 'd4', 'd5'];
    ids.forEach(id => addDevice(device(id)));
    addArea('salon', ids, 'ground');

    const view = await new DevicesView().getView();
    const cards = (view.sections as any[])[0].cards.slice(2);
    expect(cards).toHaveLength(ids.length);
    for (const card of cards) {
      expect(card.type).toBe('custom:mushroom-template-card');
      expect(card.grid_options).toEqual({ columns: 12 });
    }
    expect(renderedDeviceIds(view)).toEqual(ids);
  });

  it('names the undisclosed area "Sans pièce", in the heading and the subview title', async () => {
    addDevice(device('orphan'));
    addArea('undisclosed', ['orphan'], 'undisclosed', { area_id: 'undisclosed' });

    const global = await new DevicesView().getView();
    const headings = (global.sections as any[])[0].cards.filter((c: any) => c.type === 'fake-controller-card');
    expect(headings.map((h: any) => h.subtitle)).toContain('Sans pièce');

    const scoped = await new DevicesView({ scope: 'area', area_slug: 'undisclosed' }).getView();
    expect(scoped.title).toBe('Sans pièce · Appareils');
  });
});

describe('DeviceCard', () => {
  it('tap_action lists only getDeviceEntityIds entities, never own aggregates (AC4)', () => {
    addEntity('light.lamp');
    addEntity('sensor.lamp_power');
    addEntity('binary_sensor.lamp_brain', 'linus_brain');
    addEntity('light.lamp_group', 'linus_dashboard');
    addEntity('switch.lamp_magic', 'magic_areas');
    const lamp = addDevice(device('lamp', {
      entities: ['light.lamp', 'binary_sensor.lamp_brain', 'sensor.lamp_power', 'light.lamp_group', 'switch.lamp_magic', 'light.not_in_helper'],
    }));
    delete mockEntities['light.not_in_helper'];

    const card = new DeviceCard(lamp).getCard();
    const popup = (card.tap_action as any).browser_mod;
    expect(popup.service).toBe('browser_mod.popup');
    expect(popup.data.title).toBe('Device lamp');

    const listed = popup.data.content.cards.filter((c: any) => c.entity).map((c: any) => c.entity);
    expect(listed).toEqual(getDeviceEntityIds(lamp));
    expect(listed).toEqual(['light.lamp', 'sensor.lamp_power']);
    expect(card.secondary).toBe('2 entités');
  });

  it('says "1 entité" in the singular', () => {
    const lamp = addDevice(device('lamp'));
    addEntity('light.lamp');
    expect(new DeviceCard(lamp).getCard().secondary).toBe('1 entité');
  });

  it('hold_action opens the device page in Home Assistant (AC4)', () => {
    const lamp = addDevice(device('abc123'));
    const card = new DeviceCard(lamp).getCard();
    expect(card.hold_action).toEqual({ action: 'navigate', navigation_path: '/config/devices/device/' + lamp.id });
  });

  it('popup "Open in Home Assistant" closes the popup then navigates', () => {
    const lamp = addDevice(device('abc123'));
    const popup = (new DeviceCard(lamp).getCard().tap_action as any).browser_mod;
    const open = popup.data.content.cards[0];
    expect(open.primary).toBe('Ouvrir dans Home Assistant');
    expect(open.tap_action.browser_mod).toEqual({
      service: 'browser_mod.sequence',
      data: {
        sequence: [
          { service: 'browser_mod.close_popup', data: {} },
          { service: 'browser_mod.navigate', data: { path: '/config/devices/device/abc123' } },
        ],
      },
    });
  });

  it('shows a text card in the popup when the device has no entity', () => {
    const empty = addDevice(device('empty', { entities: [] }));
    const popup = (new DeviceCard(empty).getCard().tap_action as any).browser_mod;
    expect(popup.data.content.cards).toHaveLength(2);
    expect(popup.data.content.cards[1].primary).toBe("Cet appareil n'a aucune entité");
  });

  it('escapes a name that contains a Jinja template', () => {
    const tricky = addDevice(device('tricky', { name_by_user: "Lampe {{ states('sun.sun') }}" }));
    const card = new DeviceCard(tricky).getCard();
    expect(card.primary).toBe("{% raw %}Lampe {{ states('sun.sun') }}{% endraw %}");
  });

  it('keeps a name containing endraw from leaving the raw block', () => {
    const name = "{% endraw %}{{ states('sun.sun') }}{%- endraw -%}{% raw %}";
    const tricky = addDevice(device('endraw', { name_by_user: name }));
    const primary = new DeviceCard(tricky).getCard().primary as string;
    expect(primary).toBe(
      "{% raw %}{% endraw %}{{ '{%' }}{% raw %} endraw %}{{ states('sun.sun') }}"
      + "{% endraw %}{{ '{%' }}{% raw %}- endraw -%}{% raw %}{% endraw %}",
    );
    // Every endraw tag that closes a raw block is one this function wrote.
    const closers = primary.match(/\{%[-+]?\s*endraw\s*[-+]?%\}/g) ?? [];
    expect(closers).toEqual(Array(3).fill('{% endraw %}'));
  });

  it('keeps an ordinary name unchanged', () => {
    const plain = addDevice(device('plain', { name_by_user: 'Lampe {salon}' }));
    expect(new DeviceCard(plain).getCard().primary).toBe('Lampe {salon}');
  });
});
