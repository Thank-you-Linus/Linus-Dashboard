import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * SettingsPopup devices tile (TK-63): it opens the dashboard's devices tab and
 * counts what that tab shows.
 *
 * getDevicesForScope, devicesViewPath and isDevicesTabShown are the real ones:
 * only Helper is mocked, with the deviceSelector.test.ts pattern (mutable
 * records, `areas` indexed by slug, exclusions driven by Sets).
 *
 * Single import of SettingsPopup per file: it imports linus-strategy, which
 * calls `customElements.define` on load and throws if re-evaluated. No
 * `vi.resetModules()`; a new SettingsPopup is built in each test.
 */

const state = vi.hoisted(() => ({
  areas: {} as Record<string, any>,
  floors: [] as any[],
  devices: {} as Record<string, any>,
  entities: {} as Record<string, any>,
  areaOptions: {} as Record<string, any>,
  excludedDevices: new Set<string>(),
  exposedViews: ['home', 'security', 'devices'] as string[],
  dashboardConfig: {} as Record<string, any>,
}));

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: () => true,
    debug: false,
    get areas() { return state.areas; },
    get orderedFloors() { return state.floors; },
    get devices() { return state.devices; },
    get entities() { return state.entities; },
    get linus_dashboard_config() { return state.dashboardConfig; },
    floors: {},
    domains: {},
    strategyOptions: { areas: state.areaOptions, views: {}, domains: {}, debug: false },
    isFloorExcluded: () => false,
    isAreaExcluded: () => false,
    isDeviceExcluded: (id: string | undefined) => !!id && state.excludedDevices.has(id),
    getExposedViewIds: () => state.exposedViews,
    entityResolver: undefined,
    magicAreasDevices: {},
    getEntityState: () => ({ state: '0' }),
    localize: (key: string) => key,
    logError: vi.fn(),
  },
}));

vi.mock('home-assistant-js-websocket', () => ({}));

import { SettingsPopup } from '../../src/popups/SettingsPopup';
import { getDevicesForScope } from '../../src/utils/deviceSelector';
import { buildDomainViewConfig } from '../../src/utils/domainViewConfig';
import { Helper } from '../../src/Helper';

const DEVICES_SUFFIX = 'component.linus_dashboard.entity.text.settings_popup.state.devices';

function device(id: string, extra: Record<string, any> = {}): any {
  return {
    id, area_id: 'salon', name: id, name_by_user: null, model: null, manufacturer: 'Acme',
    entry_type: null, disabled_by: null, floor_id: 'rdc', entities: [`light.${id}`], ...extra,
  };
}

/** The devices chip of the popup's statistics chips card. */
function devicesChip(popup: SettingsPopup): any {
  const cards = (popup.getPopup() as any).browser_mod.data.content.cards;
  const chipsCard = cards.find((card: any) => card.type === 'custom:mushroom-chips-card');
  return chipsCard.chips.find((chip: any) => chip.icon === 'mdi:devices');
}

beforeEach(() => {
  for (const rec of [state.areas, state.devices, state.entities, state.areaOptions, state.dashboardConfig]) {
    Object.keys(rec).forEach(k => delete rec[k]);
  }
  state.floors.length = 0;
  state.excludedDevices.clear();
  state.exposedViews = ['home', 'security', 'devices'];

  // Salon: one kept device, one excluded device. A Magic Areas device sits in
  // Helper.devices only, outside every StrategyArea.devices, as Helper builds it.
  const lampe = device('lampe');
  const tvExclue = device('tv_exclue');
  const maSalon = device('ma_salon', { manufacturer: 'Magic Areas', entities: [] });
  state.areas.salon = { area_id: 'salon', slug: 'salon', name: 'Salon', floor_id: 'rdc', devices: ['lampe', 'tv_exclue'], entities: [] };
  state.floors.push({ floor_id: 'rdc', name: 'RDC', level: 0, areas_slug: ['salon'] });
  for (const d of [lampe, tvExclue, maSalon]) state.devices[d.id] = d;
  state.entities['light.lampe'] = { entity_id: 'light.lampe', platform: 'hue' };
  state.entities['light.tv_exclue'] = { entity_id: 'light.tv_exclue', platform: 'hue' };
  state.excludedDevices.add('tv_exclue');
});

describe('SettingsPopup devices tile', () => {
  it('closes the popup, then navigates to the devices tab path', () => {
    const chip = devicesChip(new SettingsPopup());
    const sequence = chip.tap_action.browser_mod.data.sequence;

    expect(chip.tap_action.action).toBe('fire-dom-event');
    expect(chip.tap_action.browser_mod.service).toBe('browser_mod.sequence');
    expect(sequence.map((step: any) => step.service)).toEqual(['browser_mod.close_popup', 'browser_mod.navigate']);
    // The very path the strategy registers for the root devices tab.
    expect(sequence[1].data.path).toBe('devices');
    expect(sequence[1].data.path).toBe(buildDomainViewConfig('devices')?.path);
  });

  it('no longer links to the Home Assistant devices page', () => {
    const popup = new SettingsPopup();
    expect(JSON.stringify(popup.getPopup())).not.toContain('/config/devices/dashboard');
  });

  it('counts the devices the devices tab shows, not every registered device', () => {
    const chip = devicesChip(new SettingsPopup());
    const shown = getDevicesForScope({ scope: 'global' }).length;

    expect(shown).toBe(1);
    expect(Object.keys(Helper.devices).length).toBe(3);
    expect(chip.content).toBe(`${shown} ${DEVICES_SUFFIX}`);
    expect(chip.content).not.toBe(`${Object.keys(Helper.devices).length} ${DEVICES_SUFFIX}`);
  });

  it('is inert when the devices tab is hidden', () => {
    state.exposedViews = ['home', 'security'];
    expect(devicesChip(new SettingsPopup()).tap_action).toEqual({ action: 'none' });
  });

  it('is inert when the devices tab is not built (excluded domain)', () => {
    state.dashboardConfig.excluded_domains = ['devices'];
    expect(devicesChip(new SettingsPopup()).tap_action).toEqual({ action: 'none' });
  });

  it('keeps its count, icon and color when inert', () => {
    state.exposedViews = ['home'];
    const chip = devicesChip(new SettingsPopup());
    expect(chip.content).toBe(`1 ${DEVICES_SUFFIX}`);
    expect(chip.icon).toBe('mdi:devices');
    expect(chip.icon_color).toBe('purple');
  });
});
