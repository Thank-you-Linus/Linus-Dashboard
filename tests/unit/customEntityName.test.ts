import { describe, it, expect, vi } from 'vitest';

const helperMock = vi.hoisted(() => ({
  isInitialized: () => true,
  entities: {
    'light.named': { entity_id: 'light.named', name: 'Chandelier', original_name: 'Switch 1' },
    'light.unnamed': { entity_id: 'light.unnamed', name: null, original_name: 'Switch 2' },
    'light.blank': { entity_id: 'light.blank', name: ' ', original_name: null },
  } as Record<string, any>,
}));

vi.mock('../../src/Helper', () => ({ Helper: helperMock }));

import { AbstractCard } from '../../src/cards/AbstractCard';
import { SectionBuilder } from '../../src/builders/SectionBuilder';

class TestCard extends AbstractCard {
  constructor(entity_id: string, options: Record<string, unknown> = {}) {
    super(helperMock.entities[entity_id]);
    this.config = { ...this.config, type: 'tile', ...options } as any;
  }
}

const cardName = (entity_id: string, options = {}) => (new TestCard(entity_id, options).getCard() as any).name;

// Since Home Assistant 2026.11, a card without a name shows "<device> <entity>".
describe('names set by the user', () => {
  it('are the name of the entity card', () => {
    expect(cardName('light.named')).toBe('Chandelier');
  });

  it('are left to Home Assistant when the user set none', () => {
    expect(cardName('light.unnamed')).toBeUndefined();
    expect(cardName('light.blank')).toBeUndefined();
  });

  it('give way to a name set in the card options', () => {
    expect(cardName('light.named', { name: 'Other' })).toBe('Other');
  });

  it('are the name of the tiles built from entity ids', () => {
    const tiles = SectionBuilder.buildSection({ entity_ids: ['light.named', 'light.unnamed'] });

    expect(tiles.map(tile => tile.name)).toEqual(['Chandelier', undefined]);
  });
});
