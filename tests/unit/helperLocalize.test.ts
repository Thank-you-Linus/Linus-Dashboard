import { describe, it, expect, vi, beforeAll } from 'vitest';

/**
 * Helper.localize passes placeholder values on to Home Assistant's localize: Home Assistant returns
 * a "Translation error" text for a {placeholder} that gets no value (the version mismatch
 * notification's help line carries {url}).
 */
vi.mock('home-assistant-js-websocket', () => ({}));

import { Helper } from '../../src/Helper';

const STRINGS: Record<string, string> = {
  'component.hearth.entity.text.version_check.state.troubleshooting': 'Need help? {url}',
};

// Mimics Home Assistant's localize: fills placeholders, errors on a missing value.
function haLocalize(key: string, values?: Record<string, string>): string {
  const template = STRINGS[key];
  if (template === undefined) return '';
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    if (!values || !(name in values)) return `Translation error: ${name} missing`;
    return values[name]!;
  });
}

describe('Helper.localize', () => {
  beforeAll(async () => {
    const hass: any = {
      states: {},
      localize: haLocalize,
      callWS: vi.fn(async ({ type }: { type: string }) => {
        if (type === 'frontend/get_icons') return { resources: {} };
        if (type === 'hearth/get_config') return {};
        return [];
      }),
    };
    await Helper.initialize({ hass, config: { strategy: { options: {} } } } as any);
  });

  it('fills a placeholder with the value given', () => {
    expect(
      Helper.localize('component.hearth.entity.text.version_check.state.troubleshooting', { url: 'https://example.org' }),
    ).toBe('Need help? https://example.org');
  });

  it('leaves Home Assistant\'s error when no value is given', () => {
    expect(Helper.localize('component.hearth.entity.text.version_check.state.troubleshooting')).toContain('Translation error');
  });
});
