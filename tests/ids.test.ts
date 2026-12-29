import { describe, expect, it } from 'vitest';
import {
  allocateStoryId,
  computeNextStoryNumber,
  formatEntityId,
  formatStoryId,
  generateNextActivityId,
  generateNextEntityId,
  generateNextPersonaId,
  generateNextReleaseId,
  generateNextStepId,
  isEntityIdInUse,
  isValidEntityId,
  isValidStoryIdPrefix,
  normalizeStoryIdPrefix,
  parsePrefixedIdNumber,
} from '../src/model/ids';
import { createEmptyStoryMap } from '../src/model/defaults';

describe('ids', () => {
  it('validates and normalizes story ID prefixes', () => {
    expect(isValidStoryIdPrefix('ST')).toBe(true);
    expect(isValidStoryIdPrefix('INV')).toBe(true);
    expect(isValidStoryIdPrefix('APP2')).toBe(true);
    expect(isValidStoryIdPrefix('123')).toBe(false);
    expect(isValidStoryIdPrefix('')).toBe(false);
    expect(isValidStoryIdPrefix('ST-1')).toBe(false);

    expect(normalizeStoryIdPrefix('  inv ')).toBe('INV');
    expect(normalizeStoryIdPrefix('my-app!')).toBe('MYAPP');
    expect(normalizeStoryIdPrefix('123')).toBe('ST');
    expect(normalizeStoryIdPrefix('')).toBe('ST');
  });

  it('validates entity IDs against the canonical EntityId pattern', () => {
    expect(isValidEntityId('ST-001')).toBe(true);
    expect(isValidEntityId('PER_01')).toBe(true);
    expect(isValidEntityId('a')).toBe(true);
    expect(isValidEntityId('123-abc')).toBe(true);

    expect(isValidEntityId('')).toBe(false);
    expect(isValidEntityId('-ST-001')).toBe(false);
    expect(isValidEntityId('_ST-001')).toBe(false);
    expect(isValidEntityId('ST 001')).toBe(false);
    expect(isValidEntityId('ST/001')).toBe(false);
    expect(isValidEntityId('ST.001')).toBe(false);
  });

  it('formats story and entity IDs with appropriate zero padding', () => {
    expect(formatStoryId('ST', 1)).toBe('ST-001');
    expect(formatStoryId('INV', 42)).toBe('INV-042');
    expect(formatStoryId('ST', 1000)).toBe('ST-1000');

    expect(formatEntityId('PER', 1)).toBe('PER-01');
    expect(formatEntityId('STEP', 12)).toBe('STEP-12');
    expect(formatEntityId('REL', 100)).toBe('REL-100');
  });

  it('parses prefixed ID numbers case-insensitively', () => {
    expect(parsePrefixedIdNumber('ST-001', 'ST')).toBe(1);
    expect(parsePrefixedIdNumber('st-015', 'ST')).toBe(15);
    expect(parsePrefixedIdNumber('INV-007', 'ST')).toBeNull();
    expect(parsePrefixedIdNumber('ST-abc', 'ST')).toBeNull();
    expect(parsePrefixedIdNumber('ST-000', 'ST')).toBeNull();
  });

  it('computes monotonic nextStoryNumber and heals after external agent edits', () => {
    // Respects stored counter even when stories were deleted
    expect(computeNextStoryNumber([{ id: 'ST-001' }], 'ST', 5)).toBe(5);

    // Heals when an external agent adds a higher ID without incrementing nextStoryNumber
    expect(
      computeNextStoryNumber(
        [{ id: 'ST-001' }, { id: 'ST-015' }, { id: 'OTHER-099' }],
        'ST',
        2,
      ),
    ).toBe(16);

    // Defaults to 1 when empty and counter missing/invalid
    expect(computeNextStoryNumber([], 'ST', undefined)).toBe(1);
    expect(computeNextStoryNumber([], 'ST', 0)).toBe(1);
  });

  it('allocates sequential story IDs without reusing deleted or colliding IDs', () => {
    const map = createEmptyStoryMap({ storyIdPrefix: 'INV' });
    map.meta.nextStoryNumber = 4;
    map.stories = [
      { id: 'INV-001', stepId: 'STEP-01', releaseId: 'REL-01', title: 'First' },
      { id: 'INV-004', stepId: 'STEP-01', releaseId: 'REL-01', title: 'Agent added 4' },
    ];

    const firstAlloc = allocateStoryId(map);
    expect(firstAlloc).toEqual({ id: 'INV-005', nextStoryNumber: 6 });

    // Non-standard unpadded collision (INV-006 already exists in mixed case)
    map.stories.push({
      id: 'inv-005',
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Lowercase collision',
    });
    const secondAlloc = allocateStoryId(map);
    expect(secondAlloc).toEqual({ id: 'INV-006', nextStoryNumber: 7 });
  });

  it('generates sequential entity IDs across personas, activities, steps, and releases', () => {
    const map = createEmptyStoryMap();
    map.personas = [{ id: 'PER-01', name: 'Admin' }, { id: 'PER-04', name: 'Guest' }];
    map.activities = [{ id: 'ACT-02', title: 'Setup' }];
    map.steps = [{ id: 'STEP-01', title: 'Start' }];
    map.releases = [{ id: 'REL-09', title: 'MVP' }];

    expect(generateNextPersonaId(map)).toBe('PER-05');
    expect(generateNextActivityId(map)).toBe('ACT-03');
    expect(generateNextStepId(map)).toBe('STEP-02');
    expect(generateNextReleaseId(map)).toBe('REL-10');
    expect(generateNextEntityId('CUSTOM', ['CUSTOM-01', 'CUSTOM-02'])).toBe('CUSTOM-03');
  });

  it('checks entity ID conflicts case-insensitively across all collections', () => {
    const map = createEmptyStoryMap();
    map.personas = [{ id: 'PER-01', name: 'Admin' }];
    map.activities = [{ id: 'ACT-01', title: 'Setup' }];
    map.steps = [{ id: 'STEP-01', title: 'Start' }];
    map.releases = [{ id: 'REL-01', title: 'MVP' }];
    map.stories = [{ id: 'ST-001', stepId: 'STEP-01', releaseId: 'REL-01', title: 'One' }];

    expect(isEntityIdInUse(map, 'per-01')).toBe(true);
    expect(isEntityIdInUse(map, 'ACT-01')).toBe(true);
    expect(isEntityIdInUse(map, 'step-01')).toBe(true);
    expect(isEntityIdInUse(map, 'rel-01')).toBe(true);
    expect(isEntityIdInUse(map, 'st-001')).toBe(true);
    expect(isEntityIdInUse(map, 'ST-002')).toBe(false);

    // Excluding the entity itself allows keeping its own ID while still rejecting collisions with others
    expect(isEntityIdInUse(map, 'ST-001', { kind: 'story', id: 'ST-001' })).toBe(false);
    expect(isEntityIdInUse(map, 'STEP-01', { kind: 'story', id: 'ST-001' })).toBe(true);
  });
});
