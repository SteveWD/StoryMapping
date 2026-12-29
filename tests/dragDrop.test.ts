import { describe, expect, it } from 'vitest';
import { createDefaultStoryMap } from '../src/model/defaults';
import { addStory, getStoriesInCell, moveRelease, moveStep, moveStory } from '../src/model/operations';
import { computeReorderTargetIndex, computeStoryDropIndex, isStoryMoveNoOp } from '../src/ui/dragDrop';

describe('dragDrop index helpers', () => {
  it('computes accurate intra-cell and cross-cell story drop indices with moveStory()', () => {
    let map = createDefaultStoryMap();
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'A' }).map; // ST-001
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'B' }).map; // ST-002
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'C' }).map; // ST-003
    map = addStory(map, { stepId: 'STEP-02', releaseId: 'REL-01', title: 'D' }).map; // ST-004

    // Drag ST-001 downward after ST-002 -> [ST-002, ST-001, ST-003]
    const downIdx = computeStoryDropIndex(['ST-001', 'ST-002', 'ST-003'], 'ST-001', 'ST-002', 'after');
    map = moveStory(map, 'ST-001', { stepId: 'STEP-01', releaseId: 'REL-01', indexInCell: downIdx });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01').map((s) => s.id)).toEqual([
      'ST-002',
      'ST-001',
      'ST-003',
    ]);

    // Drag ST-003 upward before ST-002 -> [ST-003, ST-002, ST-001]
    const upIdx = computeStoryDropIndex(['ST-002', 'ST-001', 'ST-003'], 'ST-003', 'ST-002', 'before');
    map = moveStory(map, 'ST-003', { stepId: 'STEP-01', releaseId: 'REL-01', indexInCell: upIdx });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01').map((s) => s.id)).toEqual([
      'ST-003',
      'ST-002',
      'ST-001',
    ]);

    // Drag cross-cell ST-004 before ST-002 -> [ST-003, ST-004, ST-002, ST-001]
    const crossIdx = computeStoryDropIndex(['ST-003', 'ST-002', 'ST-001'], 'ST-004', 'ST-002', 'before');
    map = moveStory(map, 'ST-004', { stepId: 'STEP-01', releaseId: 'REL-01', indexInCell: crossIdx });
    expect(getStoriesInCell(map, 'STEP-01', 'REL-01').map((s) => s.id)).toEqual([
      'ST-003',
      'ST-004',
      'ST-002',
      'ST-001',
    ]);
  });

  it('computes accurate step and release reorder targets and ignores no-ops', () => {
    let map = createDefaultStoryMap(); // STEP-01, STEP-02, STEP-03; REL-01, REL-02
    const stepIds = map.steps.map((s) => s.id);

    // Dropping STEP-01 before STEP-02 is a no-op
    expect(computeReorderTargetIndex(stepIds, 'STEP-01', 'STEP-02', 'before')).toBeNull();
    // Dropping on self is a no-op
    expect(computeReorderTargetIndex(stepIds, 'STEP-02', 'STEP-02', 'after')).toBeNull();

    // Drag STEP-01 after STEP-02 -> [STEP-02, STEP-01, STEP-03]
    const idx1 = computeReorderTargetIndex(stepIds, 'STEP-01', 'STEP-02', 'after');
    expect(idx1).toBe(1);
    map = moveStep(map, 'STEP-01', idx1!);
    expect(map.steps.map((s) => s.id)).toEqual(['STEP-02', 'STEP-01', 'STEP-03']);

    // Drag STEP-03 before STEP-02 -> [STEP-03, STEP-02, STEP-01]
    const idx2 = computeReorderTargetIndex(
      map.steps.map((s) => s.id),
      'STEP-03',
      'STEP-02',
      'before',
    );
    expect(idx2).toBe(0);
    map = moveStep(map, 'STEP-03', idx2!);
    expect(map.steps.map((s) => s.id)).toEqual(['STEP-03', 'STEP-02', 'STEP-01']);

    // Drag REL-01 after REL-02 -> [REL-02, REL-01]
    const relIdx = computeReorderTargetIndex(
      map.releases.map((r) => r.id),
      'REL-01',
      'REL-02',
      'after',
    );
    expect(relIdx).toBe(1);
    map = moveRelease(map, 'REL-01', relIdx!);
    expect(map.releases.map((r) => r.id)).toEqual(['REL-02', 'REL-01']);
  });

  it('detects no-op story drops accurately', () => {
    let map = createDefaultStoryMap();
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'A' }).map; // ST-001
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'B' }).map; // ST-002
    map = addStory(map, { stepId: 'STEP-01', releaseId: 'REL-01', title: 'C' }).map; // ST-003

    // Dropping ST-001 before ST-002 keeps index 0 -> no-op
    const sameIdx = computeStoryDropIndex(['ST-001', 'ST-002', 'ST-003'], 'ST-001', 'ST-002', 'before');
    expect(isStoryMoveNoOp(map, 'ST-001', 'STEP-01', 'REL-01', sameIdx)).toBe(true);

    // Dropping last story onto same cell background -> no-op
    expect(isStoryMoveNoOp(map, 'ST-003', 'STEP-01', 'REL-01')).toBe(true);

    // Dropping first story onto same cell background moves it to end -> not a no-op
    expect(isStoryMoveNoOp(map, 'ST-001', 'STEP-01', 'REL-01')).toBe(false);

    // Moving to a different cell -> not a no-op
    expect(isStoryMoveNoOp(map, 'ST-003', 'STEP-02', 'REL-01')).toBe(false);
  });
});
