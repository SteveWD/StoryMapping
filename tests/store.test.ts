import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultStoryMap } from '../src/model/defaults';
import {
  addActivity,
  addPersona,
  addStep,
  addStory,
  assignStepToActivity,
  deleteStep,
  deleteStory,
} from '../src/model/operations';
import { slugifyFilename } from '../src/io/fileService';
import {
  DRAFT_STORAGE_KEY,
  Store,
  storyMatchesFilters,
  UNASSIGNED_PERSONA_FILTER,
} from '../src/state/store';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe('store & filtering', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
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
      acceptanceCriteria: ['Prevents exporting empty line items'],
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

    // Search by description and acceptance criteria
    expect(storyMatchesFilters(s1.story, personasById, null, 'tax')).toBe(true);
    expect(storyMatchesFilters(s1.story, personasById, null, 'empty line items')).toBe(true);
    expect(storyMatchesFilters(s2.story, personasById, null, 'empty line items')).toBe(false);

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

  it('persists drafts via flushPendingDraft, restores them, and falls back on corrupted drafts', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);

    const store1 = new Store({
      initialMap: createDefaultStoryMap({ title: 'Draft Map' }),
      initialFileName: 'draft.json',
      restoreDraft: false,
      persistDraft: true,
    });

    const { map: withStory } = addStory(store1.getState().map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Unsaved work',
    });
    store1.commitMap(withStory);

    // Flush pending debounced timer immediately (as on pagehide/beforeunload)
    expect(storage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
    store1.flushPendingDraft();
    expect(storage.getItem(DRAFT_STORAGE_KEY)).not.toBeNull();
    store1.destroy();

    // New store restores the flushed draft
    const store2 = new Store({
      initialMap: createDefaultStoryMap({ title: 'Fallback Map' }),
      restoreDraft: true,
      persistDraft: true,
    });
    expect(store2.getState().map.meta.title).toBe('Draft Map');
    expect(store2.getState().fileName).toBe('draft.json');
    expect(store2.getState().dirty).toBe(true);
    expect(store2.getState().map.stories.map((s) => s.title)).toEqual(['Unsaved work']);
    store2.destroy();

    // Corrupted JSON in localStorage falls back cleanly to initialMap
    storage.setItem(DRAFT_STORAGE_KEY, '{ not valid json');
    const store3 = new Store({
      initialMap: createDefaultStoryMap({ title: 'Fallback After Bad JSON' }),
      restoreDraft: true,
      persistDraft: false,
    });
    expect(store3.getState().map.meta.title).toBe('Fallback After Bad JSON');
    store3.destroy();

    // Structurally invalid draft payload falls back cleanly to initialMap
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ mapJson: JSON.stringify({ schemaVersion: 99 }) }),
    );
    const store4 = new Store({
      initialMap: createDefaultStoryMap({ title: 'Fallback After Invalid Map' }),
      restoreDraft: true,
      persistDraft: false,
    });
    expect(store4.getState().map.meta.title).toBe('Fallback After Invalid Map');
    store4.destroy();
  });

  it('clears stale selectedEntity when the selected entity is deleted or undone', () => {
    const store = new Store({
      initialMap: createDefaultStoryMap({ title: 'Selection Cleanup' }),
      restoreDraft: false,
      persistDraft: false,
    });

    const added = addStory(store.getState().map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Temporary story',
    });
    store.commitMap(added.map);
    store.selectEntity({ kind: 'story', id: added.story.id });
    expect(store.getState().selectedEntity).toEqual({ kind: 'story', id: added.story.id });

    // Deleting the selected story clears selectedEntity
    store.commitMap(deleteStory(store.getState().map, added.story.id));
    expect(store.getState().selectedEntity).toBeNull();

    // Undo restores the story; re-select it, then undo again to remove it
    store.undo();
    store.selectEntity({ kind: 'story', id: added.story.id });
    expect(store.getState().selectedEntity).toEqual({ kind: 'story', id: added.story.id });

    store.undo();
    expect(store.getState().selectedEntity).toBeNull();

    store.destroy();
  });

  it('coordinates personaDrawerOpen, meta selection, and quickAdd cleanup', () => {
    const store = new Store({
      initialMap: createDefaultStoryMap({ title: 'Drawer State' }),
      restoreDraft: false,
      persistDraft: false,
    });

    // Opening meta selection closes persona drawer, and vice versa
    store.setPersonaDrawerOpen(true);
    expect(store.getState().personaDrawerOpen).toBe(true);
    store.selectEntity({ kind: 'meta' });
    expect(store.getState().personaDrawerOpen).toBe(false);
    expect(store.getState().selectedEntity).toEqual({ kind: 'meta' });

    store.setPersonaDrawerOpen(true);
    expect(store.getState().personaDrawerOpen).toBe(true);
    expect(store.getState().selectedEntity).toBeNull();

    // Quick-add story target is cleared if its step is deleted
    store.setQuickAdd({ kind: 'story', stepId: 'STEP-01', releaseId: 'REL-01' });
    expect(store.getState().quickAdd).toEqual({
      kind: 'story',
      stepId: 'STEP-01',
      releaseId: 'REL-01',
    });

    store.commitMap(deleteStep(store.getState().map, 'STEP-01'));
    expect(store.getState().quickAdd).toBeNull();

    store.destroy();
  });

  it('undoes atomic assignStepToActivity assignment and contiguous move in one step', () => {
    let initial = createDefaultStoryMap();
    initial = addActivity(initial, { title: 'Phase A' }).map; // ACT-01
    initial = assignStepToActivity(initial, 'STEP-01', 'ACT-01');
    initial = addStep(initial, { title: 'Late Step' }).map; // STEP-04

    const store = new Store({
      initialMap: initial,
      restoreDraft: false,
      persistDraft: false,
    });

    const grouped = assignStepToActivity(store.getState().map, 'STEP-04', 'ACT-01');
    store.commitMap(grouped);
    expect(store.getState().map.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-04:ACT-01',
      'STEP-02:-',
      'STEP-03:-',
    ]);

    // Single undo restores both original order and ungrouped activityId
    expect(store.undo()).toBe(true);
    expect(store.getState().map.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-02:-',
      'STEP-03:-',
      'STEP-04:-',
    ]);

    store.destroy();
  });
});
