import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { createDefaultStoryMap, createEmptyStoryMap } from '../src/model/defaults';
import {
  addActivity,
  addPersona,
  addStory,
  updateStep,
  updateStory,
} from '../src/model/operations';
import { importStoryMap, serializeStoryMap } from '../src/model/serialize';

const SCHEMA_URL = new URL('../schemas/storymap.schema.json', import.meta.url);
const SAMPLE_URL = new URL('../examples/sample-storymap.json', import.meta.url);

function createSchemaValidator() {
  const schema = JSON.parse(readFileSync(SCHEMA_URL, 'utf-8'));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  return ajv.compile(schema);
}

describe('serialize & schema conformance', () => {
  const validateAgainstSchema = createSchemaValidator();

  it('round-trips examples/sample-storymap.json byte-for-byte identically', () => {
    const originalText = readFileSync(SAMPLE_URL, 'utf-8');
    const imported = importStoryMap(originalText);

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const reserialized = serializeStoryMap(imported.map);
    expect(reserialized).toBe(originalText);
    expect(reserialized.endsWith('\n')).toBe(true);
  });

  it('validates examples/sample-storymap.json and generated maps against Draft 2020-12 JSON Schema', () => {
    const sampleObj = JSON.parse(readFileSync(SAMPLE_URL, 'utf-8'));
    expect(validateAgainstSchema(sampleObj), JSON.stringify(validateAgainstSchema.errors)).toBe(
      true,
    );

    const emptySerialized = JSON.parse(serializeStoryMap(createEmptyStoryMap()));
    expect(
      validateAgainstSchema(emptySerialized),
      JSON.stringify(validateAgainstSchema.errors),
    ).toBe(true);

    let richMap = createDefaultStoryMap({ title: 'Schema Test', storyIdPrefix: 'TST' });
    const p1 = addPersona(richMap, { name: 'Builder', description: 'Uses the tool' });
    richMap = p1.map;
    const a1 = addActivity(richMap, { title: 'Phase 1' });
    richMap = a1.map;
    richMap = updateStep(richMap, 'STEP-01', { activityId: a1.activity.id });
    richMap = addStory(richMap, {
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      personaIds: [p1.persona.id],
      title: 'First story',
      description: 'Context for the story',
      acceptanceCriteria: ['Criterion one', 'Criterion two'],
    }).map;

    const richObj = JSON.parse(serializeStoryMap(richMap));
    expect(validateAgainstSchema(richObj), JSON.stringify(validateAgainstSchema.errors)).toBe(true);
    expect(richObj.stories[0].acceptanceCriteria).toEqual(['Criterion one', 'Criterion two']);
    expect(richObj.releases[0].color).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('rejects schema-violating documents in JSON Schema validation', () => {
    const invalidColor = {
      schemaVersion: 1,
      meta: { title: 'Bad', storyIdPrefix: 'ST', nextStoryNumber: 1 },
      personas: [{ id: 'PER-01', name: 'Bad Color', color: 'blue' }],
      steps: [],
      releases: [],
      stories: [],
    };
    expect(validateAgainstSchema(invalidColor)).toBe(false);

    const unknownField = {
      schemaVersion: 1,
      meta: { title: 'Bad', storyIdPrefix: 'ST', nextStoryNumber: 1 },
      steps: [],
      releases: [],
      stories: [],
      bogus: true,
    };
    expect(validateAgainstSchema(unknownField)).toBe(false);
  });

  it('groups stories deterministically by step order then release order while preserving intra-cell and orphan order', () => {
    const map = createDefaultStoryMap();
    // Insert stories in scrambled order across steps, releases, and orphans
    map.stories = [
      { id: 'ST-001', stepId: 'STEP-99', releaseId: 'REL-01', title: 'Orphan 1' },
      { id: 'ST-002', stepId: 'STEP-02', releaseId: 'REL-02', title: 'S2 R2' },
      { id: 'ST-003', stepId: 'STEP-01', releaseId: 'REL-01', title: 'S1 R1 first' },
      { id: 'ST-004', stepId: 'STEP-01', releaseId: 'REL-02', title: 'S1 R2' },
      { id: 'ST-005', stepId: 'STEP-01', releaseId: 'REL-01', title: 'S1 R1 second' },
      { id: 'ST-006', stepId: 'STEP-02', releaseId: 'REL-01', title: 'S2 R1' },
      { id: 'ST-007', stepId: 'STEP-01', releaseId: 'REL-99', title: 'Orphan 2' },
    ];

    const serialized = JSON.parse(serializeStoryMap(map));
    expect(serialized.stories.map((s: { id: string }) => s.id)).toEqual([
      'ST-003',
      'ST-005',
      'ST-004',
      'ST-006',
      'ST-002',
      'ST-001',
      'ST-007',
    ]);
  });

  it('always writes personas and activities arrays while omitting empty optional fields', () => {
    const empty = createEmptyStoryMap({ title: 'Clean', updatedAt: '2026-12-29T18:00:00Z' });
    const parsed = JSON.parse(serializeStoryMap(empty, { updatedAt: null }));

    expect(parsed).toEqual({
      schemaVersion: 1,
      meta: {
        title: 'Clean',
        storyIdPrefix: 'ST',
        nextStoryNumber: 1,
      },
      personas: [],
      activities: [],
      steps: [],
      releases: [],
      stories: [],
    });
    expect('updatedAt' in parsed.meta).toBe(false);
  });

  it('preserves unknown extra fields deterministically across import, edit, and export', () => {
    const input = JSON.stringify({
      schemaVersion: 1,
      zRootExtra: 1,
      aRootExtra: 2,
      meta: {
        title: 'Extra Test',
        storyIdPrefix: 'ST',
        nextStoryNumber: 2,
        customMeta: 'keep-me',
      },
      steps: [{ id: 'STEP-01', title: 'Step 1', customStep: true }],
      releases: [{ id: 'REL-01', title: 'MVP' }],
      stories: [
        {
          id: 'ST-001',
          stepId: 'STEP-01',
          releaseId: 'REL-01',
          title: 'Original title',
          status: 'todo',
          estimate: 3,
        },
      ],
    });

    const imported = importStoryMap(input);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const edited = updateStory(imported.map, 'ST-001', { title: 'Updated title' });
    const exportedText = serializeStoryMap(edited);
    const exported = JSON.parse(exportedText);

    expect(Object.keys(exported).slice(-2)).toEqual(['aRootExtra', 'zRootExtra']);
    expect(exported.meta.customMeta).toBe('keep-me');
    expect(exported.steps[0].customStep).toBe(true);
    expect(exported.stories[0]).toEqual({
      id: 'ST-001',
      stepId: 'STEP-01',
      releaseId: 'REL-01',
      title: 'Updated title',
      estimate: 3,
      status: 'todo',
    });
  });
});
