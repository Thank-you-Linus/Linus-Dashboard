import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Helper before importing EntityResolver
// slug -> area_id, mirroring Helper's #slugToAreaIdMap reverse index.
const mockAreaIdBySlug: Record<string, string> = {};

vi.mock('../../src/Helper', () => ({
  Helper: {
    getAreaIdBySlug: (slug: string) => mockAreaIdBySlug[slug],
  },
}));

// Mock home-assistant-js-websocket
vi.mock('home-assistant-js-websocket', () => ({}));

describe('EntityResolver', () => {
  let EntityResolver: any;

  beforeEach(async () => {
    // Clear mocks
    Object.keys(mockAreaIdBySlug).forEach(k => delete mockAreaIdBySlug[k]);

    // Re-import (dynamic import bypasses cached mock issues)
    const mod = await import('../../src/utils/entityResolver');
    EntityResolver = mod.EntityResolver;
  });

  function makeHass(states: Record<string, any> = {}) {
    return { states } as any;
  }

  describe('native entities are named after area_id, not the name-derived slug', () => {
    // Regression: Danish "Køkken" has area_id "kokken", but slugify(name) keeps
    // the "ø" (no canonical NFD decomposition) and yields "køkken". Building the
    // entity_id from the slug pointed at an entity that does not exist, so the
    // area silently lost its light card entirely.
    it('resolves all_lights via area_id when the slug differs', () => {
      mockAreaIdBySlug['køkken'] = 'kokken';

      const resolver = new EntityResolver(makeHass({
        'light.hearth_all_lights_area_kokken': { state: 'on' },
      }));

      const result = resolver.resolveAllLights('køkken');
      expect(result.entity_id).toBe('light.hearth_all_lights_area_kokken');
      expect(result.source).toBe('native');
    });

    // HA keeps the original area_id when an area is renamed, so no name-based
    // slug can reproduce it — the registry lookup is the only correct source.
    it('resolves a renamed area via its original area_id', () => {
      mockAreaIdBySlug['kayas_værelse'] = 'kayas_rum';

      const resolver = new EntityResolver(makeHass({
        'binary_sensor.hearth_presence_detection_area_kayas_rum': { state: 'off' },
      }));

      const result = resolver.resolvePresenceSensor('kayas_værelse');
      expect(result.entity_id).toBe('binary_sensor.hearth_presence_detection_area_kayas_rum');
    });

    // The "group chips" half of the bug: a missed id here makes AggregateChip
    // fall back to client-side rendering, silently and permanently.
    it('resolves a device-class group entity via area_id', () => {
      mockAreaIdBySlug['køkken'] = 'kokken';

      const resolver = new EntityResolver(makeHass({
        'binary_sensor.hearth_motion_area_kokken': { state: 'off' },
      }));

      const result = resolver.resolveGroupEntity('binary_sensor', 'motion', 'køkken');
      expect(result.entity_id).toBe('binary_sensor.hearth_motion_area_kokken');
      expect(result.source).toBe('native');
    });
  });

  /**
   * Regression: the backend names its area-scope group entities from the real
   * `area_id`, while the frontend used to rebuild them from the slug derived
   * from the area *name*. On a renamed (or non-ASCII named) area the two
   * diverge and every group lookup silently missed.
   *
   * Real ha-test case: area_id "cuisine", name « Køkken » → slug "kokken".
   */
  describe('area_id / slug divergence (renamed or non-ASCII area name)', () => {
    const SLUG = 'kokken';
    const AREA_ID = 'cuisine';

    beforeEach(() => {
      mockAreaIdBySlug[SLUG] = AREA_ID;
    });

    it('resolveAllLights targets the area_id form, not the name slug', () => {
      const resolver = new EntityResolver(makeHass({
        [`light.hearth_all_lights_area_${AREA_ID}`]: { state: 'on' },
      }));

      const result = resolver.resolveAllLights(SLUG);

      expect(result.entity_id).toBe(`light.hearth_all_lights_area_${AREA_ID}`);
      expect(result.source).toBe('native');
    });

    it('resolvePresenceSensor targets the area_id form, not the name slug', () => {
      const resolver = new EntityResolver(makeHass({
        [`binary_sensor.hearth_presence_detection_area_${AREA_ID}`]: { state: 'on' },
      }));

      const result = resolver.resolvePresenceSensor(SLUG);

      expect(result.entity_id).toBe(
        `binary_sensor.hearth_presence_detection_area_${AREA_ID}`
      );
    });

    it('resolveGroupEntity targets the area_id form, not the name slug', () => {
      const resolver = new EntityResolver(makeHass({
        [`switch.hearth_all_switches_area_${AREA_ID}`]: { state: 'off' },
      }));

      const result = resolver.resolveGroupEntity('switch', 'all_switches', SLUG);

      expect(result.entity_id).toBe(`switch.hearth_all_switches_area_${AREA_ID}`);
    });

    it('never resolves the name-slug entity, even when it happens to exist', () => {
      const resolver = new EntityResolver(makeHass({
        [`light.hearth_all_lights_area_${SLUG}`]: { state: 'on' },
      }));

      // No area_id-named entity exists → nothing to resolve. Falling back to
      // the name slug is forbidden: a renamed area could otherwise resolve
      // another room's light group.
      expect(resolver.resolveAllLights(SLUG).entity_id).toBeNull();
    });

    it('returns null rather than guessing when the slug maps to no area_id', () => {
      delete mockAreaIdBySlug[SLUG];

      const resolver = new EntityResolver(makeHass({
        [`light.hearth_all_lights_area_${SLUG}`]: { state: 'on' },
        [`light.hearth_all_lights_area_${AREA_ID}`]: { state: 'on' },
      }));

      expect(resolver.resolveAllLights(SLUG).entity_id).toBeNull();
    });

    it('leaves floor-scope resolution on the raw floor_id', () => {
      const resolver = new EntityResolver(makeHass({
        'light.hearth_all_lights_floor_rez_de_chaussee': { state: 'on' },
        'binary_sensor.hearth_presence_detection_floor_rez_de_chaussee': { state: 'on' },
      }));

      expect(resolver.resolveAllLightsForFloor('rez_de_chaussee').entity_id)
        .toBe('light.hearth_all_lights_floor_rez_de_chaussee');
      expect(resolver.resolvePresenceSensorForFloor('rez_de_chaussee').entity_id)
        .toBe('binary_sensor.hearth_presence_detection_floor_rez_de_chaussee');
    });
  });

});
