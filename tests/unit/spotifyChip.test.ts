import { describe, it, expect, vi, beforeEach } from 'vitest';

const ENTITY_ID = 'media_player.spotify_julien';
const mockEntityStates: Record<string, any> = {};

vi.mock('../../src/Helper', () => ({
  Helper: {
    isInitialized: () => true,
    getEntityState: (entityId: string) => mockEntityStates[entityId],
  },
}));
vi.mock('home-assistant-js-websocket', () => ({}));

import { SpotifyChip } from '../../src/chips/SpotifyChip';

/** The cards of the popup's stack-in-card, in order. */
function popupCards(): any[] {
  const config: any = new SpotifyChip(ENTITY_ID).getChip();
  return config.tap_action.browser_mod.data.content.cards[0].cards;
}

/** Every speaker button of the popup, row by row. */
function speakerRows(): any[][] {
  const swipe = popupCards().find((card) => card.type === 'custom:swipe-card');
  return swipe ? swipe.cards.map((row: any) => row.cards) : [];
}

describe('SpotifyChip speaker buttons', () => {
  beforeEach(() => {
    for (const key of Object.keys(mockEntityStates)) delete mockEntityStates[key];
  });

  it('moves playback with media_player.select_source on the Spotify entity, without Spotcast', () => {
    mockEntityStates[ENTITY_ID] = {
      entity_id: ENTITY_ID,
      attributes: { source_list: ['Kitchen', 'Living room'] },
    };

    const buttons = speakerRows().flat();

    expect(buttons.map((button) => button.tap_action)).toEqual([
      {
        action: 'call-service',
        service: 'media_player.select_source',
        target: { entity_id: ENTITY_ID },
        data: { source: 'Kitchen' },
      },
      {
        action: 'call-service',
        service: 'media_player.select_source',
        target: { entity_id: ENTITY_ID },
        data: { source: 'Living room' },
      },
    ]);
    expect(JSON.stringify(popupCards())).not.toContain('spotcast.start');
  });

  it('lays the speakers out in rows of three', () => {
    mockEntityStates[ENTITY_ID] = {
      entity_id: ENTITY_ID,
      attributes: { source_list: ['A', 'B', 'C', 'D'] },
    };

    expect(speakerRows().map((row) => row.map((button) => button.secondary))).toEqual([
      ['A', 'B', 'C'],
      ['D'],
    ]);
  });

  it('builds the chip without a speaker row when the entity has no source_list', () => {
    mockEntityStates[ENTITY_ID] = { entity_id: ENTITY_ID, attributes: {} };

    expect(popupCards().map((card) => card.type)).toEqual([
      'custom:mushroom-media-player-card',
      'custom:spotify-card',
    ]);
  });

  it('builds the chip without a speaker row when source_list is empty', () => {
    mockEntityStates[ENTITY_ID] = { entity_id: ENTITY_ID, attributes: { source_list: [] } };

    expect(popupCards().map((card) => card.type)).toEqual([
      'custom:mushroom-media-player-card',
      'custom:spotify-card',
    ]);
  });

  it('builds the chip without a speaker row when the entity has no state yet', () => {
    expect(popupCards().map((card) => card.type)).toEqual([
      'custom:mushroom-media-player-card',
      'custom:spotify-card',
    ]);
  });
});
