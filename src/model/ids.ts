import {
  DEFAULT_STORY_ID_PREFIX,
  type EntityKind,
  type Story,
  type StoryMap,
} from './types';

export const ENTITY_ID_PREFIXES = {
  persona: 'PER',
  activity: 'ACT',
  step: 'STEP',
  release: 'REL',
} as const;

const STORY_PREFIX_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,11}$/;
const ENTITY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidStoryIdPrefix(prefix: string): boolean {
  return STORY_PREFIX_PATTERN.test(prefix);
}

export function isValidEntityId(id: string): boolean {
  return ENTITY_ID_PATTERN.test(id);
}

/**
 * Normalizes a user-provided story ID prefix to uppercase alphanumeric form.
 * Falls back to DEFAULT_STORY_ID_PREFIX ("ST") if empty or invalid.
 */
export function normalizeStoryIdPrefix(prefix: string): string {
  const cleaned = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned || !/^[A-Z]/.test(cleaned)) {
    return DEFAULT_STORY_ID_PREFIX;
  }
  return cleaned.slice(0, 12);
}

export function formatStoryId(prefix: string, number: number): string {
  const safeNum = Math.max(1, Math.floor(number));
  return `${prefix}-${String(safeNum).padStart(3, '0')}`;
}

export function formatEntityId(prefix: string, number: number, padLength = 2): string {
  const safeNum = Math.max(1, Math.floor(number));
  return `${prefix}-${String(safeNum).padStart(padLength, '0')}`;
}

/**
 * Parses the numeric suffix of a prefixed ID (case-insensitive on the prefix).
 * Example: parsePrefixedIdNumber("INV-015", "INV") -> 15.
 */
export function parsePrefixedIdNumber(id: string, prefix: string): number | null {
  if (!id || !prefix) return null;
  const regex = new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`, 'i');
  const match = regex.exec(id.trim());
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

/**
 * Computes the next monotonic story number for a given prefix, respecting both
 * the stored `currentNext` counter and any higher IDs present in `stories`
 * (e.g., stories added externally by an AI agent).
 */
export function computeNextStoryNumber(
  stories: readonly Pick<Story, 'id'>[],
  prefix: string,
  currentNext?: number,
): number {
  let maxNumber = 0;
  for (const story of stories) {
    const parsed = parsePrefixedIdNumber(story.id, prefix);
    if (parsed !== null && parsed > maxNumber) {
      maxNumber = parsed;
    }
  }

  const storedNext =
    typeof currentNext === 'number' && Number.isInteger(currentNext) && currentNext >= 1
      ? currentNext
      : 1;

  return Math.max(storedNext, maxNumber + 1);
}

/**
 * Allocates the next unused monotonic story ID and returns the updated counter.
 */
export function allocateStoryId(map: Pick<StoryMap, 'meta' | 'stories'>): {
  id: string;
  nextStoryNumber: number;
} {
  const prefix = map.meta.storyIdPrefix || DEFAULT_STORY_ID_PREFIX;
  const existingUpper = new Set(map.stories.map((story) => story.id.toUpperCase()));

  let candidate = computeNextStoryNumber(map.stories, prefix, map.meta.nextStoryNumber);
  let id = formatStoryId(prefix, candidate);

  while (existingUpper.has(id.toUpperCase())) {
    candidate += 1;
    id = formatStoryId(prefix, candidate);
  }

  return {
    id,
    nextStoryNumber: candidate + 1,
  };
}

/**
 * Generates the next unused sequential ID for personas, activities, steps, or releases.
 */
export function generateNextEntityId(
  prefix: string,
  existingIds: Iterable<string>,
  padLength = 2,
): string {
  const existingUpper = new Set<string>();
  let maxNumber = 0;

  for (const id of existingIds) {
    existingUpper.add(id.toUpperCase());
    const parsed = parsePrefixedIdNumber(id, prefix);
    if (parsed !== null && parsed > maxNumber) {
      maxNumber = parsed;
    }
  }

  let candidate = maxNumber + 1;
  let nextId = formatEntityId(prefix, candidate, padLength);
  while (existingUpper.has(nextId.toUpperCase())) {
    candidate += 1;
    nextId = formatEntityId(prefix, candidate, padLength);
  }

  return nextId;
}

export function generateNextPersonaId(map: Pick<StoryMap, 'personas'>): string {
  return generateNextEntityId(
    ENTITY_ID_PREFIXES.persona,
    map.personas.map((p) => p.id),
  );
}

export function generateNextActivityId(map: Pick<StoryMap, 'activities'>): string {
  return generateNextEntityId(
    ENTITY_ID_PREFIXES.activity,
    map.activities.map((a) => a.id),
  );
}

export function generateNextStepId(map: Pick<StoryMap, 'steps'>): string {
  return generateNextEntityId(
    ENTITY_ID_PREFIXES.step,
    map.steps.map((s) => s.id),
  );
}

export function generateNextReleaseId(map: Pick<StoryMap, 'releases'>): string {
  return generateNextEntityId(
    ENTITY_ID_PREFIXES.release,
    map.releases.map((r) => r.id),
  );
}

/**
 * Checks case-insensitively whether `candidateId` is already used by any entity
 * across personas, activities, steps, releases, or stories (matching `validateStoryMap`).
 */
export function isEntityIdInUse(
  map: Pick<StoryMap, 'personas' | 'activities' | 'steps' | 'releases' | 'stories'>,
  candidateId: string,
  exclude?: { kind: EntityKind; id: string },
): boolean {
  const target = candidateId.trim().toUpperCase();
  if (!target) return false;

  const collections: Array<{ kind: EntityKind; items: readonly { id: string }[] }> = [
    { kind: 'persona', items: map.personas },
    { kind: 'activity', items: map.activities },
    { kind: 'step', items: map.steps },
    { kind: 'release', items: map.releases },
    { kind: 'story', items: map.stories },
  ];

  for (const { kind, items } of collections) {
    for (const item of items) {
      if (exclude && exclude.kind === kind && item.id === exclude.id) {
        continue;
      }
      if (item.id.toUpperCase() === target) {
        return true;
      }
    }
  }

  return false;
}
