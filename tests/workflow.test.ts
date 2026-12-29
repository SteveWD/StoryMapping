import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { createEmptyStoryMap } from '../src/model/defaults';
import {
  addActivity,
  addPersona,
  addRelease,
  addStep,
  addStory,
  clearDanglingActivityRefs,
  deduplicateStoryPersonaRefs,
  getOrphanStories,
  reassignAllOrphanStories,
  removeDanglingPersonaRefs,
  resolveDuplicateIds,
} from '../src/model/operations';
import { importStoryMap, serializeStoryMap } from '../src/model/serialize';
import { validateStoryMap } from '../src/model/validate';
import {
  reloadFromFileHandle,
  saveToFileHandle,
  type LocalFileHandle,
} from '../src/io/fileService';

const SCHEMA_URL = new URL('../schemas/storymap.schema.json', import.meta.url);

function createSchemaValidator() {
  const schema = JSON.parse(readFileSync(SCHEMA_URL, 'utf-8'));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  return ajv.compile(schema);
}

function createMockFileHandle(name: string, initialContent = ''): {
  handle: LocalFileHandle;
  getDiskContent: () => string;
  setDiskContent: (content: string) => void;
} {
  let diskContent = initialContent;

  const handle: LocalFileHandle = {
    kind: 'file',
    name,
    async queryPermission() {
      return 'granted';
    },
    async requestPermission() {
      return 'granted';
    },
    async getFile() {
      return {
        name,
        async text() {
          return diskContent;
        },
      } as unknown as File;
    },
    async createWritable() {
      let buffer = '';
      return {
        async write(data: string | Blob) {
          buffer += typeof data === 'string' ? data : await data.text();
        },
        async close() {
          diskContent = buffer;
        },
      };
    },
  };

  return {
    handle,
    getDiskContent: () => diskContent,
    setDiskContent: (content: string) => {
      diskContent = content;
    },
  };
}

describe('Phase 4 recovery operations & agent round-trip workflow', () => {
  const validateAgainstSchema = createSchemaValidator();

  it('recovers duplicate IDs, dangling personas, dangling activities, and orphan stories cleanly', () => {
    const brokenJson = JSON.stringify({
      schemaVersion: 1,
      meta: {
        title: 'Agent Messy Edit',
        storyIdPrefix: 'APP',
        nextStoryNumber: 2,
      },
      personas: [
        { id: 'PER-01', name: 'Owner', color: '#3b82f6' },
        { id: 'per-01', name: 'Duplicate Owner', color: '#10b981' },
      ],
      activities: [{ id: 'ACT-01', title: 'Setup' }],
      steps: [
        { id: 'STEP-01', activityId: 'ACT-01', title: 'Create' },
        { id: 'STEP-02', activityId: 'ACT-99', title: 'Share' },
      ],
      releases: [
        { id: 'REL-01', title: 'MVP' },
        { id: 'REL-02', title: 'V2' },
      ],
      stories: [
        {
          id: 'APP-001',
          stepId: 'STEP-01',
          releaseId: 'REL-01',
          personaIds: ['PER-01', 'PER-99', 'PER-01'],
          title: 'First story',
        },
        {
          id: 'app-001',
          stepId: 'STEP-99',
          releaseId: 'REL-02',
          personaIds: ['PER-99'],
          title: 'Duplicate ID + orphan step + missing persona',
        },
      ],
    });

    const imported = importStoryMap(brokenJson);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.validation.warnings.length).toBeGreaterThan(0);
    expect(getOrphanStories(imported.map)).toHaveLength(1);

    // 1. Resolve duplicate IDs (keeps first occurrence, assigns unique IDs to collisions)
    const dupFixed = resolveDuplicateIds(imported.map);
    expect(dupFixed.renamed).toEqual([
      { kind: 'persona', oldId: 'per-01', newId: 'PER-02' },
      { kind: 'story', oldId: 'app-001', newId: 'APP-002' },
    ]);
    let healed = dupFixed.map;
    expect(healed.meta.nextStoryNumber).toBe(3);

    // 2. Deduplicate persona refs WITHOUT silently deleting dangling PER-99
    healed = deduplicateStoryPersonaRefs(healed);
    expect(healed.stories[0]?.personaIds).toEqual(['PER-01', 'PER-99']);
    expect(healed.stories[1]?.personaIds).toEqual(['PER-99']);

    // 3. Remove unresolved persona references explicitly
    healed = removeDanglingPersonaRefs(healed);
    expect(healed.stories[0]?.personaIds).toEqual(['PER-01']);
    expect(healed.stories[1]?.personaIds).toBeUndefined();

    // 4. Ungroup steps with missing activity references
    healed = clearDanglingActivityRefs(healed);
    expect(healed.steps[1]?.activityId).toBeUndefined();

    // 5. Reassign orphan stories (preserving valid releaseId REL-02 on APP-002)
    healed = reassignAllOrphanStories(healed, 'STEP-01', 'REL-01');
    expect(getOrphanStories(healed)).toHaveLength(0);
    const reassignedStory = healed.stories.find((s) => s.id === 'APP-002');
    expect(reassignedStory?.stepId).toBe('STEP-01');
    expect(reassignedStory?.releaseId).toBe('REL-02');

    // Final validation and schema conformance must be completely clean
    const finalValidation = validateStoryMap(healed);
    expect(finalValidation.issues).toEqual([]);

    const serializedObj = JSON.parse(serializeStoryMap(healed));
    expect(
      validateAgainstSchema(serializedObj),
      JSON.stringify(validateAgainstSchema.errors),
    ).toBe(true);
  });

  it('completes end-to-end workflow: create -> save to handle -> external agent edit -> reload -> re-save', async () => {
    // Step 1: Create map from scratch in browser model
    let map = createEmptyStoryMap({
      title: 'Project Atlas',
      storyIdPrefix: 'ATL',
      updatedAt: '2026-12-29T19:00:00Z',
    });
    const p1 = addPersona(map, { name: 'Developer', color: '#3b82f6' });
    map = p1.map;
    const a1 = addActivity(map, { title: 'Core Loop' });
    map = a1.map;
    const s1 = addStep(map, { title: 'Configure', activityId: a1.activity.id });
    map = s1.map;
    const s2 = addStep(map, { title: 'Run', activityId: a1.activity.id });
    map = s2.map;
    const r1 = addRelease(map, { title: 'MVP' });
    map = r1.map;
    const r2 = addRelease(map, { title: 'V1.1' });
    map = r2.map;

    map = addStory(map, {
      stepId: s1.step.id,
      releaseId: r1.release.id,
      personaIds: [p1.persona.id],
      title: 'Initialize config file',
      description: 'Generate starter configuration.',
    }).map;
    map = addStory(map, {
      stepId: s2.step.id,
      releaseId: r2.release.id,
      personaIds: [p1.persona.id],
      title: 'Execute pipeline locally',
    }).map;

    // Step 2: Save to local file handle (preserving timestamp)
    const { handle, getDiskContent, setDiskContent } = createMockFileHandle('storymap.json');
    const firstSave = await saveToFileHandle(handle, map, { updateTimestamp: false });
    expect(firstSave.mode).toBe('in-place');
    expect(firstSave.fileName).toBe('storymap.json');
    expect(validateAgainstSchema(JSON.parse(getDiskContent()))).toBe(true);

    // Step 3: Simulate external AI agent editing storymap.json on disk:
    // - moves ATL-002 to REL-01
    // - adds ATL-005 without description and without bumping nextStoryNumber
    const diskObj = JSON.parse(getDiskContent());
    diskObj.stories[1].releaseId = 'REL-01';
    diskObj.stories.push({
      id: 'ATL-005',
      stepId: 'STEP-01',
      releaseId: 'REL-02',
      personaIds: ['PER-01'],
      title: 'Validate config schema via CLI',
    });
    setDiskContent(`${JSON.stringify(diskObj, null, 2)}\n`);

    // Step 4: Reload from disk via File System Access handle
    const reloadedFile = await reloadFromFileHandle(handle);
    const imported = importStoryMap(reloadedFile.content);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    // Counter auto-healed from 3 -> 6 with a single non-blocking warning
    expect(imported.map.meta.nextStoryNumber).toBe(6);
    expect(imported.validation.warnings.map((w) => w.code)).toEqual(['NEXT_STORY_NUMBER_HEALED']);
    expect(imported.map.stories.map((s) => s.id)).toEqual(['ATL-001', 'ATL-002', 'ATL-005']);

    // Step 5: Re-save produces canonical, schema-valid JSON with stories grouped by step then release
    await saveToFileHandle(handle, imported.map, { updateTimestamp: false });
    const canonicalSaved = getDiskContent();
    const canonicalObj = JSON.parse(canonicalSaved);
    expect(
      validateAgainstSchema(canonicalObj),
      JSON.stringify(validateAgainstSchema.errors),
    ).toBe(true);
    expect(canonicalObj.meta.nextStoryNumber).toBe(6);
    expect(canonicalObj.stories.map((s: { id: string }) => s.id)).toEqual([
      'ATL-001', // STEP-01, REL-01
      'ATL-005', // STEP-01, REL-02
      'ATL-002', // STEP-02, REL-01
    ]);

    // Subsequent reload + re-save produces byte-for-byte identical output (zero diff)
    const reimported = importStoryMap(canonicalSaved);
    expect(reimported.ok).toBe(true);
    if (!reimported.ok) return;
    expect(reimported.validation.issues).toEqual([]);
    expect(serializeStoryMap(reimported.map)).toBe(canonicalSaved);
  });
});
