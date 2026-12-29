import { describe, expect, it } from 'vitest';
import {
  createDefaultStoryMap,
  createEmptyStoryMap,
  getEffectiveReleaseColor,
  RELEASE_COLOR_PALETTE,
} from '../src/model/defaults';
import {
  addActivity,
  addPersona,
  addRelease,
  addStep,
  addStepToActivity,
  addStory,
  assignPersonaToStory,
  assignStepToActivity,
  deleteActivity,
  deletePersona,
  deleteRelease,
  deleteStep,
  deleteStory,
  getOrphanStories,
  getStoriesInCell,
  getStoryCountForPersona,
  moveRelease,
  moveStep,
  moveStory,
  reorderActivities,
  reorderPersonas,
  setStoryPersonas,
  unassignPersonaFromStory,
  updateActivity,
  updateMeta,
  updatePersona,
  updateRelease,
  updateStep,
  updateStory,
} from '../src/model/operations';

describe('operations', () => {
  it('updates map metadata immutably and adjusts nextStoryNumber when prefix changes', () => {
    const initial = createDefaultStoryMap({ title: 'Initial', storyIdPrefix: 'ST' });
    const withStory = addStory(initial, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'A story',
      id: 'APP-007',
    }).map;

    const updated = updateMeta(withStory, {
      title: 'Renamed Map',
      description: 'New context',
      storyIdPrefix: 'app',
    });

    expect(withStory.meta.title).toBe('Initial');
    expect(updated.meta.title).toBe('Renamed Map');
    expect(updated.meta.description).toBe('New context');
    expect(updated.meta.storyIdPrefix).toBe('APP');
    expect(updated.meta.nextStoryNumber).toBe(8);

    const clearedDesc = updateMeta(updated, { description: null });
    expect(clearedDesc.meta.description).toBeUndefined();
  });

  it('supports persona CRUD, assignment, counting, and cleanup on delete', () => {
    let map = createDefaultStoryMap();

    const p1 = addPersona(map, { name: 'Freelancer', description: 'Creates invoices' });
    map = p1.map;
    expect(p1.persona.id).toBe('PER-01');
    expect(p1.persona.color).toMatch(/^#[0-9a-fA-F]{6}$/);

    const p2 = addPersona(map, { name: 'Client', color: '#10b981' });
    map = p2.map;
    expect(p2.persona.id).toBe('PER-02');
    expect(p2.persona.color).toBe('#10b981');

    map = updatePersona(map, 'PER-01', { name: 'Solo Freelancer', description: null });
    expect(map.personas[0]?.name).toBe('Solo Freelancer');
    expect(map.personas[0]?.description).toBeUndefined();

    map = reorderPersonas(map, 0, 1);
    expect(map.personas.map((p) => p.id)).toEqual(['PER-02', 'PER-01']);

    const s1 = addStory(map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Story 1',
      personaIds: ['PER-01', 'PER-02', 'PER-01'],
    });
    map = s1.map;
    expect(s1.story.personaIds).toEqual(['PER-01', 'PER-02']);

    const s2 = addStory(map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Story 2',
    });
    map = s2.map;
    expect(s2.story.personaIds).toBeUndefined();

    map = assignPersonaToStory(map, s2.story.id, 'PER-01');
    expect(getStoryCountForPersona(map, 'PER-01')).toBe(2);

    map = unassignPersonaFromStory(map, s1.story.id, 'PER-02');
    expect(map.stories.find((s) => s.id === s1.story.id)?.personaIds).toEqual(['PER-01']);

    map = setStoryPersonas(map, s1.story.id, ['PER-01', 'PER-02']);
    expect(map.stories.find((s) => s.id === s1.story.id)?.personaIds).toEqual([
      'PER-01',
      'PER-02',
    ]);

    // Deleting PER-01 removes it from both stories; s2 should have personaIds omitted
    map = deletePersona(map, 'PER-01');
    expect(map.personas.map((p) => p.id)).toEqual(['PER-02']);
    expect(map.stories.find((s) => s.id === s1.story.id)?.personaIds).toEqual(['PER-02']);
    expect(map.stories.find((s) => s.id === s2.story.id)?.personaIds).toBeUndefined();
    expect('personaIds' in (map.stories.find((s) => s.id === s2.story.id) ?? {})).toBe(false);
  });

  it('supports activity CRUD and ungroups steps when an activity is deleted', () => {
    let map = createDefaultStoryMap();
    const a1 = addActivity(map, { title: 'Acquisition' });
    map = a1.map;
    const a2 = addActivity(map, { title: 'Activation' });
    map = a2.map;

    map = updateActivity(map, a1.activity.id, { title: 'Discovery', description: 'Top funnel' });
    expect(map.activities[0]).toEqual({
      id: 'ACT-01',
      title: 'Discovery',
      description: 'Top funnel',
    });

    map = reorderActivities(map, 1, 0);
    expect(map.activities.map((a) => a.id)).toEqual(['ACT-02', 'ACT-01']);

    map = updateStep(map, 'STEP-01', { activityId: 'ACT-01' });
    expect(map.steps[0]?.activityId).toBe('ACT-01');

    map = deleteActivity(map, 'ACT-01');
    expect(map.activities.map((a) => a.id)).toEqual(['ACT-02']);
    expect(map.steps[0]?.activityId).toBeUndefined();
  });

  it('supports step CRUD, reordering, and deleting with story reassignment or cascade', () => {
    let map = createDefaultStoryMap();
    const added = addStep(map, { title: 'Retention', insertAt: 1 });
    map = added.map;
    expect(map.steps.map((s) => s.id)).toEqual(['STEP-01', 'STEP-04', 'STEP-02', 'STEP-03']);

    map = moveStep(map, 'STEP-04', 3);
    expect(map.steps.map((s) => s.id)).toEqual(['STEP-01', 'STEP-02', 'STEP-03', 'STEP-04']);

    map = addStory(map, { stepId: 'STEP-04', releaseId: 'REL-01', title: 'S1' }).map;
    map = addStory(map, { stepId: 'STEP-03', releaseId: 'REL-01', title: 'S2' }).map;
    expect(map.meta.nextStoryNumber).toBe(3);

    // Reassign STEP-04 stories to STEP-03 on delete
    const reassigned = deleteStep(map, 'STEP-04', { reassignToStepId: 'STEP-03' });
    expect(reassigned.steps.map((s) => s.id)).toEqual(['STEP-01', 'STEP-02', 'STEP-03']);
    expect(reassigned.stories.map((s) => s.stepId)).toEqual(['STEP-03', 'STEP-03']);

    // Cascade delete stories in STEP-03 without decrementing nextStoryNumber
    const cascaded = deleteStep(reassigned, 'STEP-03');
    expect(cascaded.stories).toHaveLength(0);
    expect(cascaded.meta.nextStoryNumber).toBe(3);
  });

  it('supports release CRUD, reordering, and deleting with reassignment or cascade', () => {
    let map = createDefaultStoryMap();
    const added = addRelease(map, { title: 'Beta', insertAt: 1 });
    map = added.map;
    expect(map.releases.map((r) => r.id)).toEqual(['REL-01', 'REL-03', 'REL-02']);

    map = updateRelease(map, 'REL-03', { title: 'Private Beta', description: 'Early adopters' });
    expect(map.releases[1]?.title).toBe('Private Beta');

    map = moveRelease(map, 'REL-03', 2);
    expect(map.releases.map((r) => r.id)).toEqual(['REL-01', 'REL-02', 'REL-03']);

    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-03', title: 'Beta story' }).map;

    const reassigned = deleteRelease(map, 'REL-03', { reassignToReleaseId: 'REL-02' });
    expect(reassigned.stories[0]?.releaseId).toBe('REL-02');

    const deleted = deleteRelease(reassigned, 'REL-02');
    expect(deleted.stories).toHaveLength(0);
    expect(deleted.meta.nextStoryNumber).toBe(2);
  });

  it('keeps story IDs monotonic across additions, deletions, and explicit overrides', () => {
    let map = createDefaultStoryMap();

    const s1 = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'One' });
    map = s1.map;
    const s2 = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'Two' });
    map = s2.map;
    expect(s1.story.id).toBe('ST-001');
    expect(s2.story.id).toBe('ST-002');
    expect(map.meta.nextStoryNumber).toBe(3);

    // Delete ST-002; next story must be ST-003, never reusing ST-002
    map = deleteStory(map, 'ST-002');
    const s3 = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'Three' });
    map = s3.map;
    expect(s3.story.id).toBe('ST-003');
    expect(map.meta.nextStoryNumber).toBe(4);

    // Explicit ID override to ST-010 bumps nextStoryNumber to 11
    map = updateStory(map, 'ST-003', { id: 'ST-010' });
    expect(map.meta.nextStoryNumber).toBe(11);
  });

  it('moves stories across cells and reorders precisely within a cell', () => {
    let map = createDefaultStoryMap();

    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'A' }).map; // ST-001
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'B' }).map; // ST-002
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'C' }).map; // ST-003
    map = addStory(map, { stepId: 'STEP-02', releaseId: 'REL-01', title: 'D' }).map; // ST-004

    // Reorder within cell: move C to top (index 0)
    map = moveStory(map, 'ST-003', { stepId: 'STEP-01', releaseId: 'REL-01', indexInCell: 0 });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01').map((s) => s.id)).toEqual([
      'ST-003',
      'ST-001',
      'ST-002',
    ]);

    // Move C to middle (index 1 -> between A and B)
    map = moveStory(map, 'ST-003', { stepId: 'STEP-01', releaseId: 'REL-01', indexInCell: 1 });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01').map((s) => s.id)).toEqual([
      'ST-001',
      'ST-003',
      'ST-002',
    ]);

    // Move across cells: move ST-003 to (STEP-02, REL-01) at index 0 (above D)
    map = moveStory(map, 'ST-003', { stepId: 'STEP-02', releaseId: 'REL-01', indexInCell: 0 });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01').map((s) => s.id)).toEqual([
      'ST-001',
      'ST-002',
    ]);
    expect(getStoriesInCell(map, 'STEP-02', 'REL-01').map((s) => s.id)).toEqual([
      'ST-003',
      'ST-004',
    ]);
  });

  it('repositions a story cleanly into the target cell when updateStory changes placement', () => {
    let map = createDefaultStoryMap();
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'A' }).map; // ST-001
    map = addStory(map, { stepId: 'STEP-02', releaseId: 'REL-01', title: 'B' }).map; // ST-002
    map = addStory(map, { stepId: 'STEP-02', releaseId: 'REL-01', title: 'C' }).map; // ST-003

    // Moving ST-001 from STEP-01 to STEP-02 via updateStory should place it at the end of (STEP-02, REL-01)
    map = updateStory(map, 'ST-001', { stepId: 'STEP-02', title: 'A moved' });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01')).toEqual([]);
    expect(getStoriesInCell(map, 'STEP-02', 'REL-01').map((s) => s.id)).toEqual([
      'ST-002',
      'ST-003',
      'ST-001',
    ]);
    expect(map.stories.find((s) => s.id === 'ST-001')?.title).toBe('A moved');
  });

  it('detects orphan stories cleanly', () => {
    const map = createEmptyStoryMap();
    map.steps = [{ id: 'STEP-01', title: 'Valid Step' }];
    map.releases = [{ id: 'REL-01', title: 'MVP' }];
    map.stories = [
      { id: 'ST-001', stepId: 'STEP-01', releaseId: 'REL-01', title: 'Valid' },
      { id: 'ST-002', stepId: 'STEP-99', releaseId: 'REL-01', title: 'Missing step' },
      { id: 'ST-003', stepId: 'STEP-01', releaseId: 'REL-99', title: 'Missing release' },
    ];

    expect(getOrphanStories(map).map((s) => s.id)).toEqual(['ST-002', 'ST-003']);
  });

  it('supports story acceptanceCriteria CRUD and preserves criteria across moves and persona deletion', () => {
    let map = createDefaultStoryMap();
    const p1 = addPersona(map, { name: 'User' });
    map = p1.map;

    const s1 = addStory(map, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      personaIds: [p1.persona.id],
      title: 'Auth',
      description: 'Context for login',
      acceptanceCriteria: ['  Rejects bad password  ', '', 'Starts session'],
    });
    map = s1.map;
    expect(s1.story.acceptanceCriteria).toEqual(['Rejects bad password', 'Starts session']);

    // Preserved across moveStory and deletePersona
    map = moveStory(map, s1.story.id, { stepId: 'STEP-02', releaseId: 'REL-01' });
    map = deletePersona(map, p1.persona.id);
    expect(map.stories[0]?.acceptanceCriteria).toEqual(['Rejects bad password', 'Starts session']);

    // Updating and clearing acceptanceCriteria
    map = updateStory(map, s1.story.id, {
      acceptanceCriteria: ['Updated criterion', '   '],
    });
    expect(map.stories[0]?.acceptanceCriteria).toEqual(['Updated criterion']);

    map = updateStory(map, s1.story.id, { acceptanceCriteria: [] });
    expect(map.stories[0]?.acceptanceCriteria).toBeUndefined();
    expect('acceptanceCriteria' in (map.stories[0] ?? {})).toBe(false);
  });

  it('assigns and updates Release colors with deterministic palette fallbacks', () => {
    let map = createEmptyStoryMap();
    const r1 = addRelease(map, { title: 'MVP' });
    map = r1.map;
    const r2 = addRelease(map, { title: 'V2' });
    map = r2.map;
    const r3 = addRelease(map, { title: 'Custom', color: '#ff00aa' });
    map = r3.map;

    expect(r1.release.color).toBe(RELEASE_COLOR_PALETTE[0]);
    expect(r2.release.color).toBe(RELEASE_COLOR_PALETTE[1]);
    expect(r3.release.color).toBe('#ff00aa');

    map = updateRelease(map, r3.release.id, { color: null });
    expect(map.releases[2]?.color).toBeUndefined();
    expect(getEffectiveReleaseColor(map.releases[2]!, 2)).toBe(RELEASE_COLOR_PALETTE[2]);
  });

  it('groups steps into activities contiguously and supports addStepToActivity', () => {
    let map = createEmptyStoryMap();
    map = addActivity(map, { title: 'Setup' }).map; // ACT-01
    map = addActivity(map, { title: 'Empty Activity' }).map; // ACT-02
    map = addStep(map, { title: 'S1', activityId: 'ACT-01' }).map; // STEP-01
    map = addStep(map, { title: 'S2' }).map; // STEP-02
    map = addStep(map, { title: 'S3' }).map; // STEP-03
    map = addStep(map, { title: 'S4' }).map; // STEP-04

    // Assigning non-adjacent STEP-04 to ACT-01 slides it right after STEP-01
    const grouped = assignStepToActivity(map, 'STEP-04', 'ACT-01');
    expect(grouped.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-04:ACT-01',
      'STEP-02:-',
      'STEP-03:-',
    ]);

    // No-op drop onto current activity returns exact same map reference
    expect(assignStepToActivity(grouped, 'STEP-04', 'ACT-01')).toBe(grouped);

    // Assigning STEP-03 to empty ACT-02 keeps STEP-03 at its current position
    const assignedToEmpty = assignStepToActivity(grouped, 'STEP-03', 'ACT-02');
    expect(assignedToEmpty.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-04:ACT-01',
      'STEP-02:-',
      'STEP-03:ACT-02',
    ]);

    // Ungrouping clears activityId without reordering; ungrouping again is a no-op
    const ungrouped = assignStepToActivity(assignedToEmpty, 'STEP-04', null);
    expect(ungrouped.steps.find((s) => s.id === 'STEP-04')?.activityId).toBeUndefined();
    expect(assignStepToActivity(ungrouped, 'STEP-04', null)).toBe(ungrouped);

    // addStepToActivity inserts directly after the activity's last existing step
    const addedToAct1 = addStepToActivity(grouped, { title: 'S5', activityId: 'ACT-01' });
    expect(addedToAct1.map.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-04:ACT-01',
      'STEP-05:ACT-01',
      'STEP-02:-',
      'STEP-03:-',
    ]);

    // Split (non-contiguous) activity span can be reunited by assigning the split step to its activity
    const splitMap = moveStep(grouped, 'STEP-04', 3); // [STEP-01:ACT-01, STEP-02:-, STEP-03:-, STEP-04:ACT-01]
    expect(splitMap.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-02:-',
      'STEP-03:-',
      'STEP-04:ACT-01',
    ]);
    const reunited = assignStepToActivity(splitMap, 'STEP-04', 'ACT-01');
    expect(reunited).not.toBe(splitMap);
    expect(reunited.steps.map((s) => `${s.id}:${s.activityId ?? '-'}`)).toEqual([
      'STEP-01:ACT-01',
      'STEP-04:ACT-01',
      'STEP-02:-',
      'STEP-03:-',
    ]);
  });
});
