import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * DevicesChip and its three hooks: AreaView, FloorView, HomeView (TK-62).
 *
 * getDevicesForScope is mocked to control the count; devicesViewPath stays
 * real, so the chip's navigation path is compared with the very function the
 * strategy uses to register the subviews. Every other chip of the views is
 * mocked to a fake chip.
 */

const { devicesInScope, fakeChip } = vi.hoisted(() => ({
  devicesInScope: { count: 0, calls: [] as any[], exposedViews: ['devices'] as string[] },
  fakeChip: (type: string) => class { getChip() { return { type, icon: `mdi:${type}` }; } },
}));

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: () => true,
    debug: false,
    strategyOptions: { home_view: { hidden: [] }, chips: {}, areas: {}, domains: {}, views: {} },
    linus_dashboard_config: {},
    domains: {},
    getExposedViewIds: () => devicesInScope.exposedViews,
    logError: vi.fn(),
    localize: () => 'translation not found',
  },
}));

vi.mock('home-assistant-js-websocket', () => ({}));

vi.mock('../../src/utils/deviceSelector', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/deviceSelector')>();
  return {
    ...actual,
    getDevicesForScope: (options: any) => {
      devicesInScope.calls.push(options);
      return Array.from({ length: devicesInScope.count }, (_, i) => ({ id: `d${i}` }));
    },
  };
});

vi.mock('../../src/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils')>();
  return {
    ...actual,
    createAreaScopeChips: () => [{ type: 'fake-area-scope-chip' }],
    createFloorScopeChips: () => [{ type: 'fake-floor-scope-chip' }],
    createGlobalScopeChips: () => [{ type: 'fake-global-scope-chip' }],
  };
});

vi.mock('../../src/factories/ChipFactory', () => ({
  ChipFactory: { createChip: vi.fn(async () => ({ type: 'fake-factory-chip' })) },
}));

vi.mock('../../src/chips/UnavailableChip', () => ({ UnavailableChip: fakeChip('unavailable') }));
vi.mock('../../src/chips/RefreshChip', () => ({ RefreshChip: fakeChip('refresh') }));
vi.mock('../../src/chips/SecurityChip', () => ({ SecurityChip: fakeChip('security') }));
vi.mock('../../src/chips/TagsChip', () => ({ TagsChip: fakeChip('tags') }));
vi.mock('../../src/chips/WeatherChip', () => ({ WeatherChip: fakeChip('weather') }));
vi.mock('../../src/chips/SettingsChip', () => ({ SettingsChip: fakeChip('settings') }));
vi.mock('../../src/popups/SettingsPopup', () => ({ SettingsPopup: class { getPopup() { return {}; } } }));

import { DevicesChip } from '../../src/chips/DevicesChip';
import { devicesViewPath } from '../../src/utils/deviceSelector';
import { navigateTo } from '../../src/utils';
import { AreaView } from '../../src/views/AreaView';
import { FloorView } from '../../src/views/FloorView';
import { HomeView } from '../../src/views/HomeView';
import { buildDomainViewConfig } from '../../src/utils/domainViewConfig';

const salon: any = { area_id: 'area_8f2c', slug: 'salon', name: 'Salon', floor_id: 'rdc', devices: [], entities: [] };
const rdc: any = { floor_id: 'rdc', name: 'Rez-de-chaussée', level: 0, areas_slug: ['salon'] };

/** Chips of a view's badges, unwrapped from their mushroom-chips-card. */
function chipsOf(badges: any[]): any[] {
  return badges.flatMap(badge => badge.chips ?? []);
}

function devicesChipsOf(badges: any[]): any[] {
  return chipsOf(badges).filter(chip => chip.icon === 'mdi:devices' || chip.icon === '');
}

beforeEach(() => {
  devicesInScope.count = 0;
  devicesInScope.calls.length = 0;
  devicesInScope.exposedViews = ['devices'];
});

describe('DevicesChip', () => {
  it('follows the empty chip contract when the scope has no device', () => {
    const chip = new DevicesChip({ scope: 'area', area_slug: 'salon' }).getChip() as any;
    expect(chip).toEqual({ type: 'template', icon: '', content: '', tap_action: { action: 'none' } });
  });

  it.each([
    [{ scope: 'area' as const, area_slug: 'salon' }, 'devices-area-salon'],
    [{ scope: 'floor' as const, floor_id: 'rdc' }, 'devices-floor-rdc'],
    [{ scope: 'global' as const }, 'devices'],
  ])('counts the devices of %o and navigates to %s', (options, path) => {
    devicesInScope.count = 3;
    const chip = new DevicesChip(options).getChip() as any;

    expect(devicesInScope.calls).toEqual([options]);
    expect(chip).toMatchObject({ type: 'template', icon: 'mdi:devices', icon_color: 'purple', content: '3' });
    const id = options.scope === 'area' ? options.area_slug : options.scope === 'floor' ? options.floor_id : undefined;
    expect(chip.tap_action).toEqual(navigateTo(devicesViewPath(options.scope, id)));
    expect(chip.tap_action).toEqual({ action: 'navigate', navigation_path: path });
  });
});

describe('global devices chip and the devices tab', () => {
  it('navigates to the very path the devices tab is registered at', () => {
    expect(buildDomainViewConfig('devices')?.path).toBe(devicesViewPath('global'));
  });

  it('is not added to HomeView when the devices tab is hidden', async () => {
    devicesInScope.count = 2;
    devicesInScope.exposedViews = [];
    const result = await new HomeView().createSectionBadges();
    expect(chipsOf(result).filter(chip => chip.icon === 'mdi:devices')).toEqual([]);
  });
});

describe('DevicesChip hooks', () => {
  const views: [string, () => Promise<any[]>, any][] = [
    ['AreaView', () => new AreaView(salon).createSectionBadges(), { scope: 'area', area_slug: 'salon' }],
    ['FloorView', () => new FloorView(rdc).createSectionBadges(), { scope: 'floor', floor_id: 'rdc' }],
    ['HomeView', () => new HomeView().createSectionBadges(), { scope: 'global' }],
  ];

  it.each(views)('%s does not add the empty devices chip', async (_name, badges, scope) => {
    devicesInScope.count = 0;
    const result = await badges();
    expect(devicesInScope.calls).toEqual([scope]);
    expect(devicesChipsOf(result)).toEqual([]);
    expect(chipsOf(result).some(chip => chip.icon === '')).toBe(false);
  });

  it.each(views)('%s adds the devices chip of its scope, before the refresh chip', async (_name, badges, scope) => {
    devicesInScope.count = 2;
    const chips = chipsOf(await badges());
    const devices = chips.filter(chip => chip.icon === 'mdi:devices');

    expect(devices).toHaveLength(1);
    const id = scope.scope === 'area' ? scope.area_slug : scope.scope === 'floor' ? scope.floor_id : undefined;
    expect(devices[0].tap_action).toEqual(navigateTo(devicesViewPath(scope.scope, id)));
    const types = chips.map(chip => chip.icon);
    expect(types.indexOf('mdi:devices')).toBeLessThan(types.indexOf('mdi:refresh'));
  });
});
