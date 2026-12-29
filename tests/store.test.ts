import { describe, expect, it } from 'vitest';
import { createDefaultStoryMap } from '../src/model/defaults';
import { addPersona, addStory } from '../src/model/operations';
import { slugifyFilename } from '../src/io/fileService';
import {
  Store,
  storyMatchesFilters,
  UNASSIGNED_PERSONA_FILTER,
} from '../src/state/store';

describe('store & filtering', () => {
  it('filters stories by story ID, persona name, persona ID, text, and unassigned state', () => {
    let map = createDefaultStoryMap({ storyIdPrefix: 'INV' });
    const p1 = addPersona(map, { name: 'Freelancer', color: '#3b82f6' });
    map = p1.map;
    const p2 = addPersona(map, { name: 'Accountant', color: '#8b5cf6' });
    map = p2.map;

    const s1 = addStory(map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      personaIds: [p1.persona.id],
      title: 'Create invoice PDF',
      description: 'Include tax calculation',
    });
    map = s1.map;

    const s2 = addStory(map, {
      stepId: 'STEP-02',
      releaseId: 'REL-01',
      title: 'Multi-currency conversion',
    });
    map = s2.map;

    const personasById = new Map(map.personas.map((p) => [p.id, p]));

    // Search by story ID
    expect(storyMatchesFilters(s1.story, personasById, null, 'inv-001')).toBe(true);
    expect(storyMatchesFilters(s2.story, personasById, null, 'inv-001')).toBe(false);

    // Search by persona name and ID
    expect(storyMatchesFilters(s1.story, personasById, null, 'freelancer')).toBe(true);
    expect(storyMatchesFilters(s1.story, personasById, null, 'PER-01')).toBe(true);
    expect(storyMatchesFilters(s2.story, personasById, null, 'freelancer')).toBe(false);

    // Search by description
    expect(storyMatchesFilters(s1.story, personasById, null, 'tax')).toBe(true);

    // Persona dropdown filter
    expect(storyMatchesFilters(s1.story, personasById, p1.persona.id, '')).toBe(true);
    expect(storyMatchesFilters(s1.story, personasById, p2.persona.id, '')).toBe(false);

    // Unassigned filter
    expect(storyMatchesFilters(s1.story, personasById, UNASSIGNED_PERSONA_FILTER, '')).toBe(false);
    expect(storyMatchesFilters(s2.story, personasById, UNASSIGNED_PERSONA_FILTER, '')).toBe(true);
  });

  it('supports undo/redo, release collapse, and theme toggling', () => {
    const initial = createDefaultStoryMap({ title: 'Store Test' });
    const store = new Store({
      initialMap: initial,
      restoreDraft: false,
      persistDraft: false,
    });

    expect(store.getState().themePreference).toBe('system');
    const startResolved = store.getState().resolvedTheme;
    store.toggleTheme();
    expect(store.getState().resolvedTheme).not.toBe(startResolved);
    expect(store.getState().themePreference).toBe(store.getState().resolvedTheme);

    // Commit a change and undo/redo
    const { map: nextMap } = addStory(store.getState().map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Added story',
    });
    store.commitMap(nextMap);
    expect(store.getState().map.stories).toHaveLength(1);
    expect(store.getState().dirty).toBe(true);

    expect(store.undo()).toBe(true);
    expect(store.getState().map.stories).toHaveLength(0);

    expect(store.redo()).toBe(true);
    expect(store.getState().map.stories).toHaveLength(1);

    // Release collapse toggle
    store.toggleReleaseCollapsed('REL-01');
    expect(store.getState().collapsedReleaseIds).toEqual(['REL-01']);
    store.toggleReleaseCollapsed('REL-01');
    expect(store.getState().collapsedReleaseIds).toEqual([]);

    store.destroy();
  });

  it('slugifies map titles cleanly into .storymap.json filenames', () => {
    expect(slugifyFilename('Invoice Tracker')).toBe('invoice-tracker.storymap.json');
    expect(slugifyFilename('  My App v2.0!  ')).toBe('my-app-v2-0.storymap.json');
    expect(slugifyFilename('   ')).toBe('storymap.storymap.json');
  });
});
