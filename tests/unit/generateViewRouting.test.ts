import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * generateView routing and devices subview registration (TK-62).
 *
 * Single import of src/linus-strategy on purpose: it calls
 * `customElements.define`, which throws if the module is re-evaluated (see
 * settingsPopupImport.test.ts). The strategy class is not exported, so it is
 * reached through `customElements.get`.
 *
 * AreaView, FloorView and DevicesView are mocked with constructor spies: this
 * file tests which view a set of options reaches, not what the view renders.
 */

const { areaViewSpy, floorViewSpy, devicesViewSpy } = vi.hoisted(() => ({
  areaViewSpy: vi.fn(),
  floorViewSpy: vi.fn(),
  devicesViewSpy: vi.fn(),
}));

const salon = { area_id: 'area_123', slug: 'salon', name: 'Salon', floor_id: 'rdc', devices: [], entities: [] };
const rdc = { floor_id: 'rdc', name: 'Rez-de-chaussée', level: 0, areas_slug: ['salon'] };
const orphans = { area_id: 'undisclosed', slug: 'undisclosed', name: 'Undisclosed', floor_id: null, devices: [], entities: [] };

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: () => true,
    initialize: vi.fn(),
    awaitDeferredInit: vi.fn(async () => undefined),
    debug: false,
    get strategyOptions() { return { areas: {}, domains: {}, views: { devices: { hidden: false } } }; },
    linus_dashboard_config: {},
    get orderedAreas() { return [salon, orphans]; },
    get orderedFloors() { return [rdc]; },
    get areas() { return { salon, undisclosed: orphans }; },
    getExposedViewIds: () => [],
    isAreaExcluded: () => false,
    isFloorExcluded: () => false,
    logError: vi.fn(),
    localize: () => 'translation not found',
  },
}));

vi.mock('home-assistant-js-websocket', () => ({}));
vi.mock('../../src/version-check', () => ({ initVersionCheck: vi.fn(async () => undefined) }));
vi.mock('../../src/embedLovelace', () => ({
  processEmbeddedViews: vi.fn(async (_hass: unknown, cards: unknown) => cards),
  loadEmbeddedDashboard: vi.fn(),
  applyEmbeddedViewMetadata: vi.fn(),
}));

vi.mock('../../src/views/AreaView', () => ({
  AreaView: class {
    constructor(area: unknown) { areaViewSpy(area); }
    async getView() { return { title: 'area-view' }; }
  },
}));

vi.mock('../../src/views/FloorView', () => ({
  FloorView: class {
    constructor(floor: unknown) { floorViewSpy(floor); }
    async getView() { return { title: 'floor-view' }; }
  },
}));

vi.mock('../../src/views/DevicesView', () => ({
  DevicesView: class {
    constructor(options: unknown) { devicesViewSpy(options); }
    async getView() { return { title: 'devices-view' }; }
  },
}));

import '../../src/linus-strategy';
import { devicesViewPath } from '../../src/utils/deviceSelector';

const strategy = customElements.get('ll-strategy-linus-strategy') as any;

function generateView(options: Record<string, unknown>) {
  return strategy.generateView({ view: { strategy: { type: 'custom:linus-strategy', options } }, hass: {} });
}

beforeEach(() => {
  areaViewSpy.mockClear();
  floorViewSpy.mockClear();
  devicesViewSpy.mockClear();
});

describe('devicesViewPath', () => {
  it('gives the root tab path for the global scope', () => {
    expect(devicesViewPath('global')).toBe('devices');
  });

  it('prefixes scoped paths, so the undisclosed area and floor do not collide', () => {
    expect(devicesViewPath('area', 'undisclosed')).toBe('devices-area-undisclosed');
    expect(devicesViewPath('floor', 'undisclosed')).toBe('devices-floor-undisclosed');
  });
});

describe('generateView routing', () => {
  it('routes {area} to AreaView, unchanged', async () => {
    expect(await generateView({ area: salon })).toEqual({ title: 'area-view' });
    expect(areaViewSpy).toHaveBeenCalledWith(salon);
    expect(devicesViewSpy).not.toHaveBeenCalled();
  });

  it('routes {floor} to FloorView, unchanged', async () => {
    expect(await generateView({ floor: rdc })).toEqual({ title: 'floor-view' });
    expect(floorViewSpy).toHaveBeenCalledWith(rdc);
    expect(devicesViewSpy).not.toHaveBeenCalled();
  });

  it('routes {viewId:"devices", area} to DevicesView in area scope, by slug', async () => {
    expect(await generateView({ viewId: 'devices', area: salon })).toEqual({ title: 'devices-view' });
    expect(areaViewSpy).not.toHaveBeenCalled();
    expect(devicesViewSpy).toHaveBeenCalledWith(expect.objectContaining({ scope: 'area', area_slug: 'salon', floor_id: undefined }));
  });

  it('routes {viewId:"devices", floor} to DevicesView in floor scope', async () => {
    expect(await generateView({ viewId: 'devices', floor: rdc })).toEqual({ title: 'devices-view' });
    expect(floorViewSpy).not.toHaveBeenCalled();
    expect(devicesViewSpy).toHaveBeenCalledWith(expect.objectContaining({ scope: 'floor', floor_id: 'rdc', area_slug: undefined }));
  });

  it('routes {viewId:"devices"} to DevicesView in global scope', async () => {
    expect(await generateView({ viewId: 'devices' })).toEqual({ title: 'devices-view' });
    expect(devicesViewSpy).toHaveBeenCalledWith(expect.objectContaining({ scope: 'global', hidden: false }));
  });
});

describe('devices subview registration', () => {
  async function dashboardViews(): Promise<any[]> {
    const { views } = await strategy.generateDashboard({ config: { views: [] }, hass: {} });
    return views;
  }

  it('registers the area devices subview under its slug, with {viewId:"devices", area}', async () => {
    const entry = (await dashboardViews()).find(v => v.path === devicesViewPath('area', salon.slug));
    expect(entry).toBeDefined();
    expect(entry.path).toBe('devices-area-salon');
    expect(entry.subview).toBe(true);
    expect(entry.strategy.options).toEqual({ viewId: 'devices', area: salon });
    expect(entry.strategy.options.area).toBe(salon);
    expect(entry.strategy.options).not.toHaveProperty('floor');

    await generateView(entry.strategy.options);
    expect(devicesViewSpy).toHaveBeenCalledWith(expect.objectContaining({ scope: 'area', area_slug: 'salon' }));
  });

  it('titles the devices subview of the undisclosed area "No area", never "Area not found."', async () => {
    const entry = (await dashboardViews()).find(v => v.path === devicesViewPath('area', 'undisclosed'));
    expect(entry).toBeDefined();
    expect(entry.title.startsWith('No area · ')).toBe(true);
  });

  it('registers the floor devices subview under its id, with {viewId:"devices", floor}', async () => {
    const entry = (await dashboardViews()).find(v => v.path === devicesViewPath('floor', rdc.floor_id));
    expect(entry).toBeDefined();
    expect(entry.path).toBe('devices-floor-rdc');
    expect(entry.subview).toBe(true);
    expect(entry.strategy.options).toEqual({ viewId: 'devices', floor: rdc });
    expect(entry.strategy.options).not.toHaveProperty('area');

    await generateView(entry.strategy.options);
    expect(devicesViewSpy).toHaveBeenCalledWith(expect.objectContaining({ scope: 'floor', floor_id: 'rdc' }));
  });

  it('keeps the area and floor subviews themselves on their own paths', async () => {
    const views = await dashboardViews();
    expect(views.find(v => v.path === 'salon')?.strategy.options).toEqual({ area: salon });
    expect(views.find(v => v.path === 'rdc')?.strategy.options).toEqual({ floor: rdc });
  });
});
