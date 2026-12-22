import { describe, it, expect, vi, beforeEach } from 'vitest';

// Helper is only read for linus_dashboard_config.show_all_devices.
const helperMock = vi.hoisted(() => ({
  linus_dashboard_config: undefined as unknown,
}));

vi.mock('../../src/Helper', () => ({ Helper: helperMock }));

import { GroupedCard } from '../../src/cards/GroupedCard';

const cards = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ type: 'tile', entity: `light.l${i}` }));

describe('GroupedCard show_all_devices', () => {
  beforeEach(() => {
    helperMock.linus_dashboard_config = {};
  });

  it('keeps the swipe card when the option is off', () => {
    const card = new GroupedCard(cards(6)).getCard() as any;

    expect(card.type).toBe('custom:swipe-card');
  });

  it('keeps a horizontal stack for few cards when the option is off', () => {
    const card = new GroupedCard(cards(3)).getCard() as any;

    expect(card.type).toBe('horizontal-stack');
  });

  it('lays every card out two per row, in order, when the option is on', () => {
    helperMock.linus_dashboard_config = { show_all_devices: true };

    const card = new GroupedCard(cards(5)).getCard() as any;

    expect(card).toEqual({
      type: 'grid',
      columns: 2,
      square: false,
      cards: cards(5),
    });
  });

  it('gives a single card the full width when the option is on', () => {
    helperMock.linus_dashboard_config = { show_all_devices: true };

    const card = new GroupedCard(cards(1)).getCard() as any;

    expect(card.type).toBe('grid');
    expect(card.columns).toBe(1);
  });
});
