import { describe, it, expect, vi, beforeAll } from 'vitest';

/**
 * TK-960 (issue #247): elements hidden from non-admin users. The backend
 * sends a non-admin the hidden entities (groups containing one included) as
 * `hidden_entity_ids`, and an admin nothing. Real Helper, registries served
 * by a fake callWS; the popup factory is stubbed (CommonJS require).
 */
vi.mock('home-assistant-js-websocket', () => ({}));

const popupConfigs: any[] = [];
vi.mock('../../src/services/PopupFactory', () => ({
  PopupFactory: {
    createPopup: vi.fn((config: any) => {
      popupConfigs.push(config);
      return { action: 'fire-dom-event', browser_mod: {} };
    }),
  },
}));

import { Helper } from '../../src/Helper';
import { AggregateChip } from '../../src/chips/AggregateChip';
import { ImageAreaCard } from '../../src/cards/ImageAreaCard';

const GLOBAL_LIGHTS = 'light.linus_dashboard_all_lights_global';
const SALON_LIGHTS = 'light.linus_dashboard_all_lights_area_salon';

const ENTITIES = [
  { entity_id: 'light.salon', area_id: 'salon', device_id: null, labels: [], platform: 'hue' },
  { entity_id: 'light.kitchen', area_id: 'kitchen', device_id: null, labels: [], platform: 'hue' },
  { entity_id: 'camera.door', area_id: 'salon', device_id: null, labels: [], platform: 'onvif' },
  { entity_id: 'camera.garage', area_id: null, device_id: 'dev_cam', labels: [], platform: 'onvif' },
  { entity_id: GLOBAL_LIGHTS, area_id: null, device_id: null, labels: [], platform: 'linus_dashboard' },
  { entity_id: SALON_LIGHTS, area_id: null, device_id: null, labels: [], platform: 'linus_dashboard' },
  { entity_id: 'sensor.salon_declared', area_id: 'salon', device_id: null, labels: [], platform: 'zha', original_device_class: 'temperature' },
  { entity_id: 'sensor.salon_other', area_id: 'salon', device_id: null, labels: [], platform: 'zha', original_device_class: 'temperature' },
];

function states(): Record<string, any> {
  return {
    'light.salon': { entity_id: 'light.salon', state: 'on', attributes: {} },
    'light.kitchen': { entity_id: 'light.kitchen', state: 'off', attributes: {} },
    'camera.door': { entity_id: 'camera.door', state: 'idle', attributes: {} },
    'camera.garage': { entity_id: 'camera.garage', state: 'idle', attributes: {} },
    [GLOBAL_LIGHTS]: {
      entity_id: GLOBAL_LIGHTS,
      state: 'on',
      attributes: { entity_id: ['light.salon', 'light.kitchen'], active_count: 1 },
    },
    [SALON_LIGHTS]: { entity_id: SALON_LIGHTS, state: 'on', attributes: { entity_id: ['light.salon'] } },
    'sensor.salon_declared': {
      entity_id: 'sensor.salon_declared', state: '20', attributes: { device_class: 'temperature' },
    },
    'sensor.salon_other': {
      entity_id: 'sensor.salon_other', state: '21', attributes: { device_class: 'temperature' },
    },
  };
}

async function initHelper(config: Record<string, unknown>): Promise<void> {
  const hass: any = {
    states: states(),
    localize: (key: string) => key,
    callWS: vi.fn(async ({ type }: { type: string }) => {
      switch (type) {
        case 'config/entity_registry/list':
          return ENTITIES.map(e => ({ ...e }));
        case 'config/area_registry/list':
          return [
            { area_id: 'salon', name: 'Salon', floor_id: 'ground', labels: [], temperature_entity_id: 'sensor.salon_declared' },
            { area_id: 'kitchen', name: 'Kitchen', floor_id: 'ground', labels: [] },
            { area_id: 'garage', name: 'Garage', floor_id: 'ground', labels: [] },
          ];
        case 'config/device_registry/list':
          return [{ id: 'dev_cam', area_id: 'garage', name: 'Garage camera', labels: [] }];
        case 'config/floor_registry/list':
          return [{ floor_id: 'ground', name: 'Ground', level: 0 }];
        case 'frontend/get_icons':
          return { resources: {} };
        case 'linus_dashboard/get_config':
          return config;
        default:
          return [];
      }
    }),
  };
  await Helper.initialize({ hass, config: { strategy: { options: {} } } } as any);
}

function showCamera(areaId: string): boolean[] {
  return new ImageAreaCard(areaId).getCard().map((card: any) => card.show_camera);
}

function salonTemperature(): string[] | undefined {
  return Helper.getEntityIds({ domain: 'sensor', device_class: 'temperature', area_slug: 'salon' });
}

function globalLightChipEntities(): string[] {
  const chip = new AggregateChip({ domain: 'light', scope: 'global' } as any);
  return (chip.getChip() as any).entity_id;
}

describe('non-admin with hidden entities', () => {
  beforeAll(async () => {
    await initHelper({
      excluded_domains: ['camera'],
      excluded_targets: { entity_id: ['light.salon', 'sensor.salon_declared'] },
      hidden_entity_ids: ['camera.door', 'camera.garage', 'light.salon', 'sensor.salon_declared', GLOBAL_LIGHTS, SALON_LIGHTS],
    });
  });

  it('drops hidden entities from the states and the entity list', () => {
    expect(Helper.getEntityState('light.salon')).toBeUndefined();
    expect(Helper.getEntityState('camera.door')).toBeUndefined();
    expect(Helper.entities['light.salon']).toBeUndefined();
    expect(Helper.entities['camera.door']).toBeUndefined();
  });

  it('keeps visible entities', () => {
    expect(Helper.getEntityState('light.kitchen')).toBeDefined();
    expect(Helper.getEntityIds({ domain: 'light' })).toEqual(['light.kitchen']);
  });

  it('hides the group containing a hidden member: the chip counts visible members only', () => {
    expect(Helper.getEntityState(GLOBAL_LIGHTS)).toBeUndefined();
    expect(globalLightChipEntities()).toEqual(['light.kitchen']);
    expect(popupConfigs.at(-1).dedicatedGroupEntity).toBeNull();
  });

  it('turns the camera off on the area card of an area holding a hidden camera only', () => {
    expect(showCamera('salon')).toEqual([false, false]);
    expect(showCamera('kitchen')).toEqual([true, true]);
  });

  it('takes the area of its device for a hidden camera with no area of its own', () => {
    expect(showCamera('garage')).toEqual([false, false]);
  });

  it('falls back to the visible sensors when the declared area sensor is hidden', () => {
    expect(salonTemperature()).toEqual(['sensor.salon_other']);
    const template = Helper.getSensorStateTemplate('temperature', 'salon');
    expect(template).toContain('sensor.salon_other');
    expect(template).not.toContain('sensor.salon_declared');
    const salon = Helper.areas['salon'];
    expect(Helper.getAreaEntities(salon, 'sensor', 'temperature').map(e => e.entity_id)).toEqual(['sensor.salon_other']);
  });

  it('resolves no hidden group through the entity resolver', async () => {
    await Helper.awaitDeferredInit();
    expect(Helper.entityResolver.resolveAllLights('salon').entity_id).toBeNull();
  });
});
