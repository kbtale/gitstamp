import { describe, expect, it } from 'vitest';
import {
  activeArtwork,
  activePreviewYear,
  buildPreviewScene,
  createInitialState,
  loadArtConfigIntoMap,
  SHOWCASE_DEMO_MATRIX
} from '../studio-state';
import { emptyMatrix } from '../matrix-utils';
import { STARTER_PRESETS } from '../starter-presets';

describe('studio-state discriminated unions', () => {
  it('starts anonymous sessions in demo selection without queuing any artwork', () => {
    const state = createInitialState({
      clientId: 'client',
      appSlug: 'gitstamp-art',
      currentYear: 2026,
      hasStoredSession: false
    });

    expect(state.selection).toEqual({ kind: 'demo' });
    expect(state.artworks.size).toBe(0);
    expect(activeArtwork(state)).toBeNull();
    expect(activePreviewYear(state)).toBe(2026);

    const scene = buildPreviewScene(state, emptyMatrix(24));
    expect(scene.kind).toBe('profile-demo');
    if (scene.kind === 'profile-demo') {
      expect(scene.matrix).toEqual(SHOWCASE_DEMO_MATRIX);
    }
  });

  it('starts stored sessions in idle state so returning users never flash demo text', () => {
    const state = createInitialState({
      clientId: 'client',
      appSlug: 'gitstamp-art',
      currentYear: 2026,
      hasStoredSession: true
    });

    expect(state.selection).toEqual({ kind: 'idle', targetYear: 2026 });
    expect(buildPreviewScene(state, emptyMatrix(24))).toEqual({ kind: 'profile-empty' });
  });

  it('loads multi-year art.json into independent per-year artworks and matches starter presets', () => {
    const heart = STARTER_PRESETS.find((p) => p.id === 'heart')!;
    const loaded = loadArtConfigIntoMap(
      {
        authorName: 'octocat',
        authorEmail: '1+octocat@users.noreply.github.com',
        mode: 'bicolor',
        matrix: heart.matrix,
        years: [2026, 2025],
        patterns: {
          '2026': { type: 'rolling', matrix: heart.matrix },
          '2025': { type: 'calendar', matrix: emptyMatrix(10) }
        },
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      2026
    );

    expect(loaded.size).toBe(2);
    expect(loaded.get(2026)?.name).toBe(heart.name);
    expect(loaded.get(2026)?.source).toEqual({ kind: 'preset', presetId: heart.id });
    expect(loaded.get(2025)?.name).toBe('2025 Art');
    expect(loaded.get(2025)?.source).toEqual({ kind: 'custom' });
  });
});
