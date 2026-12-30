import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Title of the "devices" view.
 *
 * `Helper.localize` returns "translation not found" (or "") when Home
 * Assistant has no entry: the view must still be titled "Devices". Proven on
 * `buildDomainViewConfig`, the pure seam extracted from
 * `HearthStrategy.createDomainSubviews` — hearth-strategy itself registers a
 * custom element on load and is never imported by tests.
 */

let mockLocalize: (key: string) => string = () => 'translation not found';

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: () => true,
    debug: false,
    hearth_config: { excluded_domains: [], excluded_device_classes: [] },
    domains: {},
    areas: {},
    entities: {},
    icons: {},
    strategyOptions: { areas: {}, domains: {}, views: {} },
    localize: (key: string) => mockLocalize(key),
  },
}));

vi.mock('home-assistant-js-websocket', () => ({}));

import { getDomainTranslationKey, getViewTitle, localizeOr } from '../../src/utils';
import { buildDomainViewConfig } from '../../src/utils/domainViewConfig';

const TITLE_KEY = 'component.hearth.entity.text.devices_view.name';

describe('devices view title', () => {
  beforeEach(() => {
    mockLocalize = () => 'translation not found';
  });

  it('getDomainTranslationKey("devices", "_") is the devices_view key, not a missing HA component key', () => {
    expect(getDomainTranslationKey('devices', '_')).not.toBe('component.devices.entity_component._.name');
    expect(getDomainTranslationKey('devices', '_')).toBe(TITLE_KEY);
  });

  it('falls back to "Devices" when localize returns "translation not found"', () => {
    mockLocalize = () => 'translation not found';
    const view = buildDomainViewConfig('devices');
    expect(view).not.toBeNull();
    expect(view?.title).toBe('Devices');
    // Not a tab: the devices chip and the settings popup open it.
    expect(view?.subview).toBe(true);
    expect(view?.path).toBe('devices');
    expect(view?.icon).toBe('mdi:devices');
  });

  it('falls back to "Devices" when localize returns ""', () => {
    mockLocalize = () => '';
    expect(buildDomainViewConfig('devices')?.title).toBe('Devices');
  });

  it('uses the translation when it exists', () => {
    mockLocalize = (key) => (key === TITLE_KEY ? 'Appareils' : 'translation not found');
    expect(buildDomainViewConfig('devices')?.title).toBe('Appareils');
  });

  it('keeps Helper.localize unchanged for views without a fallback', () => {
    mockLocalize = () => 'translation not found';
    expect(getViewTitle('tags', 'tags', '_')).toBe('translation not found');
  });

  it('localizeOr returns the fallback on "" and "translation not found" only', () => {
    mockLocalize = () => '';
    expect(localizeOr('k', 'fb')).toBe('fb');
    mockLocalize = () => 'translation not found';
    expect(localizeOr('k', 'fb')).toBe('fb');
    mockLocalize = () => 'value';
    expect(localizeOr('k', 'fb')).toBe('value');
  });

  it('returns null for a view that is neither custom nor a domain view', () => {
    expect(buildDomainViewConfig('not-a-view')).toBeNull();
  });

  it('createDomainSubviews delegates to buildDomainViewConfig (source check)', () => {
    const source = readFileSync(resolve(__dirname, '../../src/hearth-strategy.ts'), 'utf8');
    const start = source.indexOf('private static createDomainSubviews');
    expect(start).toBeGreaterThan(-1);
    const body = source.slice(start, source.indexOf('\n  }\n', start));
    expect(body).toContain('buildDomainViewConfig(viewId)');
    expect(body).not.toContain('Helper.localize');
  });
});

describe('devices view translation keys', () => {
  // Enumerated on purpose (no regex extraction): every key the devices view uses.
  const KEYS = [
    'devices_view.name',
    'devices_view.state.title',
    'devices_view.state.no_devices',
    'devices_view.state.no_entities',
    'devices_view.state.open_in_ha',
    'settings_popup.state.entities',
  ];

  for (const lang of ['en', 'fr']) {
    it(`exist in ${lang}.json`, () => {
      const file = resolve(__dirname, `../../custom_components/hearth/translations/${lang}.json`);
      const json = JSON.parse(readFileSync(file, 'utf8'));
      for (const key of KEYS) {
        const value = key.split('.').reduce((node: any, part) => node?.[part], json.entity.text);
        expect(typeof value, `${lang}: entity.text.${key}`).toBe('string');
        expect(value.length, `${lang}: entity.text.${key}`).toBeGreaterThan(0);
      }
    });
  }
});
