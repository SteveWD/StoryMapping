import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXTRA_FIELDS } from '../src/model/types';
import { importStoryMap } from '../src/model/serialize';
import { parseRawStoryMap, validateStoryMap } from '../src/model/validate';

const SAMPLE_URL = new URL('../examples/sample-storymap.json', import.meta.url);

describe('validate', () => {
  it('validates the sample story map cleanly with zero errors and zero warnings', () => {
    const sampleJson = readFileSync(SAMPLE_URL, 'utf-8');
    const result = importStoryMap(sampleJson);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.validation.valid).toBe(true);
    expect(result.validation.errors).toEqual([]);
    expect(result.validation.warnings).toEqual([]);
    expect(validateStoryMap(result.map).issues).toEqual([]);
  });

  it('allows omitting optional personas and activities arrays cleanly', () => {
    const minimalJson = JSON.stringify({
      schemaVersion: 1,
      meta: {
        title: 'Minimal Map',
        storyIdPrefix: 'ST',
        nextStoryNumber: 2,
      },
      steps: [{ id: 'STEP-01', title: 'Step 1' }],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [{ id: 'ST-001', stepId: 'STEP-01', releaseId: 'REL-01', title: 'Story 1' }],
    });

    const result = importStoryMap(minimalJson);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.map.personas).toEqual([]);
    expect(result.map.activities).toEqual([]);
    expect(result.validation.issues).toEqual([]);
  });

  it('blocks load on hard errors: malformed JSON, non-object root, bad schemaVersion, missing arrays', () => {
    const badJson = importStoryMap('{ not valid json');
    expect(badJson.ok).toBe(false);
    expect(badJson.validation.errors.map((e) => e.code)).toContain('INVALID_JSON');

    const arrayRoot = importStoryMap('[]');
    expect(arrayRoot.ok).toBe(false);
    expect(arrayRoot.validation.errors.map((e) => e.code)).toContain('INVALID_ROOT');

    const wrongVersion = parseRawStoryMap({
      schemaVersion: 2,
      meta: { title: 'V2', storyIdPrefix: 'ST', nextStoryNumber: 1 },
      steps: [],
      releases: [],
      stories: [],
    });
    expect(wrongVersion.map).toBeUndefined();
    expect(wrongVersion.validation.valid).toBe(false);
    expect(wrongVersion.validation.errors.map((e) => e.code)).toContain(
      'UNSUPPORTED_SCHEMA_VERSION',
    );

    const missingArrays = parseRawStoryMap({
      schemaVersion: 1,
      meta: { title: 'Broken', storyIdPrefix: 'ST', nextStoryNumber: 1 },
      steps: [],
    });
    expect(missingArrays.map).toBeUndefined();
    expect(missingArrays.validation.errors.map((e) => e.code)).toEqual([
      'MISSING_REQUIRED_COLLECTION',
      'MISSING_REQUIRED_COLLECTION',
    ]);
  });

  it('recovers and emits warnings for duplicate IDs, dangling references, and low nextStoryNumber', () => {
    const messyJson = JSON.stringify({
      schemaVersion: 1,
      meta: {
        title: 'Agent Edited Map',
        storyIdPrefix: 'ST',
        nextStoryNumber: 2,
      },
      personas: [
        { id: 'PER-01', name: 'User', color: 'not-a-hex' },
        { id: 'PER-01', name: 'Duplicate Persona', color: '#10b981' },
      ],
      activities: [{ id: 'ACT-01', title: 'Onboarding' }],
      steps: [
        { id: 'STEP-01', activityId: 'ACT-99', title: 'Sign Up' },
      ],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [
        {
          id: 'ST-015',
          stepId: 'STEP-99',
          releaseId: 'REL-99',
          personaIds: ['PER-01', 'PER-99', 'PER-01'],
          title: 'Orphan story with dangling refs',
        },
      ],
    });

    const result = importStoryMap(messyJson);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Auto-healed counter
    expect(result.map.meta.nextStoryNumber).toBe(16);

    // Data preserved despite warnings
    expect(result.map.stories).toHaveLength(1);
    expect(result.map.stories[0]?.id).toBe('ST-015');

    const warningCodes = result.validation.warnings.map((w) => w.code);
    expect(warningCodes).toContain('NEXT_STORY_NUMBER_HEALED');
    expect(warningCodes).toContain('DUPLICATE_ID');
    expect(warningCodes).toContain('INVALID_COLOR');
    expect(warningCodes).toContain('DANGLING_ACTIVITY_REF');
    expect(warningCodes).toContain('DANGLING_STEP_REF');
    expect(warningCodes).toContain('DANGLING_RELEASE_REF');
    expect(warningCodes).toContain('DANGLING_PERSONA_REF');
    expect(warningCodes).toContain('DUPLICATE_PERSONA_REF');
  });

  it('flags and preserves unknown extra fields from external agent annotations', () => {
    const annotatedJson = JSON.stringify({
      schemaVersion: 1,
      customRootTag: 'agent-v1',
      meta: {
        title: 'Annotated Map',
        storyIdPrefix: 'ST',
        nextStoryNumber: 2,
        owner: 'team-a',
      },
      steps: [{ id: 'STEP-01', title: 'Build' }],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [
        {
          id: 'ST-001',
          stepId: 'STEP-01',
          releaseId: 'REL-01',
          title: 'Initial story',
          status: 'in-progress',
        },
      ],
    });

    const result = importStoryMap(annotatedJson);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const unknownWarnings = result.validation.warnings.filter((w) => w.code === 'UNKNOWN_FIELD');
    expect(unknownWarnings).toHaveLength(3);
    expect(result.map[EXTRA_FIELDS]).toEqual({ customRootTag: 'agent-v1' });
    expect(result.map.meta[EXTRA_FIELDS]).toEqual({ owner: 'team-a' });
    expect(result.map.stories[0]?.[EXTRA_FIELDS]).toEqual({ status: 'in-progress' });
  });

  it('heals missing meta object and skips non-object entity entries with warnings', () => {
    const result = parseRawStoryMap({
      schemaVersion: 1,
      steps: ['bad-step', { id: 'STEP-01', title: 'Valid Step' }],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [null],
    });

    expect(result.validation.valid).toBe(true);
    expect(result.map).toBeDefined();
    expect(result.map?.meta.title).toBe('Untitled Story Map');
    expect(result.map?.meta.storyIdPrefix).toBe('ST');
    expect(result.map?.steps).toHaveLength(1);
    expect(result.map?.stories).toHaveLength(0);

    const codes = result.validation.warnings.map((w) => w.code);
    expect(codes).toContain('MISSING_META');
    expect(codes).toContain('INVALID_ENTITY_ENTRY');
  });

  it('flags invalid EntityId formats and detects case-insensitive duplicate IDs', () => {
    const result = parseRawStoryMap({
      schemaVersion: 1,
      meta: { title: 'ID Checks', storyIdPrefix: 'ST', nextStoryNumber: 3 },
      personas: [
        { id: 'PER-01', name: 'One' },
        { id: 'per-01', name: 'Case Collision' },
      ],
      steps: [{ id: 'STEP 01', title: 'Invalid space in ID' }],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [
        { id: 'ST-001', stepId: 'STEP 01', releaseId: 'REL-01', title: 'First' },
        { id: 'st-001', stepId: 'STEP 01', releaseId: 'REL-01', title: 'Case duplicate' },
      ],
    });

    expect(result.validation.valid).toBe(true);
    const invalidIdWarnings = result.validation.warnings.filter(
      (w) => w.code === 'INVALID_ENTITY_ENTRY' && w.path === 'steps[0].id',
    );
    expect(invalidIdWarnings).toHaveLength(1);

    const dupWarnings = result.validation.warnings.filter((w) => w.code === 'DUPLICATE_ID');
    expect(dupWarnings).toHaveLength(2);
    expect(dupWarnings.map((w) => w.entityId)).toEqual(['per-01', 'st-001']);
  });

  it('recovers gracefully from non-array personas, activities, and personaIds', () => {
    const result = parseRawStoryMap({
      schemaVersion: 1,
      meta: { title: 'Non-Array Recovery', storyIdPrefix: 'ST', nextStoryNumber: 2 },
      personas: { id: 'PER-01', name: 'Not an array' },
      activities: 'not-an-array',
      steps: [{ id: 'STEP-01', title: 'Start' }],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [
        {
          id: 'ST-001',
          stepId: 'STEP-01',
          releaseId: 'REL-01',
          personaIds: 'PER-01',
          title: 'Story with non-array personaIds',
        },
      ],
    });

    expect(result.validation.valid).toBe(true);
    expect(result.map?.personas).toEqual([]);
    expect(result.map?.activities).toEqual([]);
    expect(result.map?.stories[0]?.personaIds).toBeUndefined();

    const collectionWarnings = result.validation.warnings.filter(
      (w) => w.code === 'INVALID_COLLECTION_TYPE',
    );
    expect(collectionWarnings.map((w) => w.path)).toEqual(['personas', 'activities']);
    expect(
      result.validation.warnings.some(
        (w) => w.code === 'INVALID_ENTITY_ENTRY' && w.path === 'stories[0].personaIds',
      ),
    ).toBe(true);
  });

  it('validates Release.color and recovers gracefully from invalid acceptanceCriteria', () => {
    const result = parseRawStoryMap({
      schemaVersion: 1,
      meta: { title: 'Phase 5 Validation', storyIdPrefix: 'ST', nextStoryNumber: 3 },
      steps: [{ id: 'STEP-01', title: 'Start' }],
      releases: [{ id: 'REL-01', title: 'MVP', color: 'not-a-hex' }],
      stories: [
        {
          id: 'ST-001',
          stepId: 'STEP-01',
          releaseId: 'REL-01',
          title: 'Mixed criteria array',
          acceptanceCriteria: ['  Valid criterion  ', '', 42],
        },
        {
          id: 'ST-002',
          stepId: 'STEP-01',
          releaseId: 'REL-01',
          title: 'Non-array criteria',
          acceptanceCriteria: 'should be an array',
        },
      ],
    });

    expect(result.validation.valid).toBe(true);
    expect(result.map?.stories[0]?.acceptanceCriteria).toEqual(['Valid criterion']);
    expect(result.map?.stories[1]?.acceptanceCriteria).toBeUndefined();

    expect(
      result.validation.warnings.some(
        (w) => w.code === 'INVALID_COLOR' && w.path === 'releases[0].color',
      ),
    ).toBe(true);
    expect(
      result.validation.warnings.filter(
        (w) => w.code === 'INVALID_ENTITY_ENTRY' && w.path?.includes('acceptanceCriteria'),
      ),
    ).toHaveLength(3);
  });
});
