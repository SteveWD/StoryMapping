import {
  EXTRA_FIELDS,
  SCHEMA_VERSION,
  type Activity,
  type ImportResult,
  type Persona,
  type Release,
  type Step,
  type Story,
  type StoryMap,
  type StoryMapMeta,
} from './types';
import { computeNextStoryNumber } from './ids';
import { buildValidationResult, parseRawStoryMap } from './validate';

export interface SerializeOptions {
  /**
   * Override `meta.updatedAt` in the exported output:
   * - `string`: use the given ISO-8601 timestamp
   * - `null`: omit `meta.updatedAt`
   * - `undefined`: preserve existing `meta.updatedAt`
   */
  updatedAt?: string | null;
}

function appendSortedExtras(
  target: Record<string, unknown>,
  extras: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!extras) return target;
  const keys = Object.keys(extras).sort();
  for (const key of keys) {
    if (!(key in target) && extras[key] !== undefined) {
      target[key] = extras[key];
    }
  }
  return target;
}

function serializeMeta(meta: StoryMapMeta, nextStoryNumber: number, options: SerializeOptions) {
  const out: Record<string, unknown> = {
    title: meta.title,
  };
  if (meta.description !== undefined && meta.description.length > 0) {
    out.description = meta.description;
  }
  out.storyIdPrefix = meta.storyIdPrefix;
  out.nextStoryNumber = nextStoryNumber;

  const updatedAt =
    options.updatedAt === null
      ? undefined
      : options.updatedAt !== undefined
        ? options.updatedAt
        : meta.updatedAt;
  if (updatedAt !== undefined && updatedAt.length > 0) {
    out.updatedAt = updatedAt;
  }

  return appendSortedExtras(out, meta[EXTRA_FIELDS]);
}

function serializePersona(persona: Persona): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: persona.id,
    name: persona.name,
  };
  if (persona.description !== undefined && persona.description.length > 0) {
    out.description = persona.description;
  }
  if (persona.color !== undefined && persona.color.length > 0) {
    out.color = persona.color;
  }
  return appendSortedExtras(out, persona[EXTRA_FIELDS]);
}

function serializeActivity(activity: Activity): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: activity.id,
    title: activity.title,
  };
  if (activity.description !== undefined && activity.description.length > 0) {
    out.description = activity.description;
  }
  return appendSortedExtras(out, activity[EXTRA_FIELDS]);
}

function serializeStep(step: Step): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: step.id,
  };
  if (step.activityId !== undefined && step.activityId.length > 0) {
    out.activityId = step.activityId;
  }
  out.title = step.title;
  if (step.description !== undefined && step.description.length > 0) {
    out.description = step.description;
  }
  return appendSortedExtras(out, step[EXTRA_FIELDS]);
}

function serializeRelease(release: Release): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: release.id,
    title: release.title,
  };
  if (release.description !== undefined && release.description.length > 0) {
    out.description = release.description;
  }
  if (release.color !== undefined && release.color.length > 0) {
    out.color = release.color;
  }
  return appendSortedExtras(out, release[EXTRA_FIELDS]);
}

function serializeStory(story: Story): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: story.id,
    stepId: story.stepId,
    releaseId: story.releaseId,
  };
  if (story.personaIds && story.personaIds.length > 0) {
    out.personaIds = [...story.personaIds];
  }
  out.title = story.title;
  if (story.description !== undefined && story.description.length > 0) {
    out.description = story.description;
  }
  if (story.acceptanceCriteria && story.acceptanceCriteria.length > 0) {
    out.acceptanceCriteria = [...story.acceptanceCriteria];
  }
  return appendSortedExtras(out, story[EXTRA_FIELDS]);
}

/**
 * Returns stories ordered deterministically by step order, then release order,
 * preserving relative order within each (stepId, releaseId) cell. Orphan stories
 * (referencing missing steps or releases) are preserved at the end in original order.
 */
export function orderStoriesCanonically(map: StoryMap): Story[] {
  const stepOrder = new Map<string, number>();
  map.steps.forEach((step, index) => stepOrder.set(step.id, index));

  const releaseOrder = new Map<string, number>();
  map.releases.forEach((release, index) => releaseOrder.set(release.id, index));

  const placed: Array<{ story: Story; stepIdx: number; releaseIdx: number; origIdx: number }> = [];
  const orphans: Story[] = [];

  map.stories.forEach((story, origIdx) => {
    const stepIdx = stepOrder.get(story.stepId);
    const releaseIdx = releaseOrder.get(story.releaseId);
    if (stepIdx !== undefined && releaseIdx !== undefined) {
      placed.push({ story, stepIdx, releaseIdx, origIdx });
    } else {
      orphans.push(story);
    }
  });

  placed.sort((a, b) => {
    if (a.stepIdx !== b.stepIdx) return a.stepIdx - b.stepIdx;
    if (a.releaseIdx !== b.releaseIdx) return a.releaseIdx - b.releaseIdx;
    return a.origIdx - b.origIdx;
  });

  return [...placed.map((entry) => entry.story), ...orphans];
}

/**
 * Converts a StoryMap into a plain JSON-ready object with canonical key order
 * and deterministic story grouping.
 */
export function toCanonicalJsonObject(
  map: StoryMap,
  options: SerializeOptions = {},
): Record<string, unknown> {
  const orderedStories = orderStoriesCanonically(map);
  const nextStoryNumber = computeNextStoryNumber(
    orderedStories,
    map.meta.storyIdPrefix,
    map.meta.nextStoryNumber,
  );

  const root: Record<string, unknown> = {};
  if (map.$schema !== undefined && map.$schema.length > 0) {
    root.$schema = map.$schema;
  }
  root.schemaVersion = SCHEMA_VERSION;
  root.meta = serializeMeta(map.meta, nextStoryNumber, options);
  root.personas = map.personas.map(serializePersona);
  root.activities = map.activities.map(serializeActivity);
  root.steps = map.steps.map(serializeStep);
  root.releases = map.releases.map(serializeRelease);
  root.stories = orderedStories.map(serializeStory);

  return appendSortedExtras(root, map[EXTRA_FIELDS]);
}

/**
 * Serializes a StoryMap into deterministic, git-friendly JSON (2-space indent,
 * stable key order, canonical story grouping, trailing newline).
 */
export function serializeStoryMap(map: StoryMap, options: SerializeOptions = {}): string {
  const canonical = toCanonicalJsonObject(map, options);
  return `${JSON.stringify(canonical, null, 2)}\n`;
}

/**
 * Parses and validates a JSON string into a StoryMap.
 */
export function importStoryMap(jsonText: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      validation: buildValidationResult([
        {
          severity: 'error',
          code: 'INVALID_JSON',
          message: `Failed to parse JSON: ${detail}`,
        },
      ]),
    };
  }

  const { map, validation } = parseRawStoryMap(parsed);
  if (!map || !validation.valid) {
    return {
      ok: false,
      validation,
    };
  }

  return {
    ok: true,
    map,
    validation,
  };
}
