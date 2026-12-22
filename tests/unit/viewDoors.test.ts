import { describe, it, expect, vi } from 'vitest';

/**
 * The "devices" root tab needs three doors that agree on the exact same string
 * (TK-61): CUSTOM_VIEWS, configurationDefaults.views and VIEWS_ICONS.
 *
 * Helper is mocked: configurationDefaults imports chips and popups, which
 * import Helper.
 */

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: () => true,
    localize: () => 'translation not found',
    strategyOptions: { areas: {}, domains: {}, views: {} },
  },
}));

vi.mock('home-assistant-js-websocket', () => ({}));

import { CUSTOM_VIEWS, VIEWS_ICONS } from '../../src/variables';
import { configurationDefaults } from '../../src/configurationDefaults';

/**
 * CUSTOM_VIEWS entries known to have no key in configurationDefaults.views.
 *
 * "security-details": the config declares `securityDetails` instead, so the
 * two never meet and SecurityDetailsView (abstract, protected constructor, no
 * other reference in src/) is unreachable dead code. Excluded here rather than
 * fixed, so this PR does not wire a dead view; wiring or deleting it is a
 * separate follow-up (TK-61, 2026-10-23).
 */
const KNOWN_DEAD = ['security-details'];

describe('devices view doors', () => {
  it('lists "devices" in CUSTOM_VIEWS', () => {
    expect(CUSTOM_VIEWS.includes('devices')).toBe(true);
  });

  it('gives "devices" an icon in VIEWS_ICONS, so it is a root tab and not a hidden subview', () => {
    expect('devices' in VIEWS_ICONS).toBe(true);
    expect((VIEWS_ICONS as Record<string, string>).devices).toBe('mdi:devices');
  });

  it('exposes "devices" in configurationDefaults.views', () => {
    expect(configurationDefaults.views.devices.hidden).toBe(false);
  });

  it('declares every CUSTOM_VIEWS entry as a configurationDefaults.views key', () => {
    const viewKeys = Object.keys(configurationDefaults.views);
    const missing = CUSTOM_VIEWS.filter(viewId => !viewKeys.includes(viewId));
    expect(missing).toEqual(KNOWN_DEAD);
  });
});
