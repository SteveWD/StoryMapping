import {
  DEFAULT_STORY_ID_PREFIX,
  SCHEMA_VERSION,
  type Persona,
  type Release,
  type StoryMap,
} from './types';
import { normalizeStoryIdPrefix } from './ids';

const SAFE_HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const PERSONA_COLOR_PALETTE = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#8b5cf6', // violet
  '#f59e0b', // amber
  '#ef4444', // red
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#84cc16', // lime
] as const;

export const RELEASE_COLOR_PALETTE = [
  '#2563eb', // royal blue
  '#0d9488', // teal
  '#d97706', // amber
  '#7c3aed', // violet
  '#e11d48', // rose
  '#16a34a', // green
  '#0284c7', // sky
  '#ea580c', // orange
] as const;

export function pickNextPersonaColor(existingPersonas: readonly Pick<Persona, 'color'>[]): string {
  const usedColors = new Set(
    existingPersonas
      .map((p) => p.color?.toLowerCase())
      .filter((color): color is string => Boolean(color)),
  );

  for (const color of PERSONA_COLOR_PALETTE) {
    if (!usedColors.has(color.toLowerCase())) {
      return color;
    }
  }

  return PERSONA_COLOR_PALETTE[existingPersonas.length % PERSONA_COLOR_PALETTE.length]!;
}

export function pickNextReleaseColor(existingReleases: readonly Pick<Release, 'color'>[]): string {
  const usedColors = new Set(
    existingReleases
      .map((r) => r.color?.toLowerCase())
      .filter((color): color is string => Boolean(color)),
  );

  for (const color of RELEASE_COLOR_PALETTE) {
    if (!usedColors.has(color.toLowerCase())) {
      return color;
    }
  }

  return RELEASE_COLOR_PALETTE[existingReleases.length % RELEASE_COLOR_PALETTE.length]!;
}

/**
 * Returns the effective hex accent color for a release slice, falling back
 * deterministically to `RELEASE_COLOR_PALETTE` when `release.color` is unset
 * or invalid.
 */
export function getEffectiveReleaseColor(
  release: Pick<Release, 'color'>,
  index: number,
): string {
  if (release.color && SAFE_HEX_COLOR.test(release.color)) {
    return release.color;
  }
  const safeIdx = Math.abs(index) % RELEASE_COLOR_PALETTE.length;
  return RELEASE_COLOR_PALETTE[safeIdx]!;
}

export interface CreateStoryMapOptions {
  title?: string;
  description?: string;
  storyIdPrefix?: string;
  updatedAt?: string;
  $schema?: string;
}

/**
 * Creates a completely empty story map with zero personas, activities, steps,
 * releases, and stories.
 */
export function createEmptyStoryMap(options: CreateStoryMapOptions = {}): StoryMap {
  const title = options.title?.trim() || 'Untitled Story Map';
  const storyIdPrefix = options.storyIdPrefix
    ? normalizeStoryIdPrefix(options.storyIdPrefix)
    : DEFAULT_STORY_ID_PREFIX;

  const map: StoryMap = {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      title,
      storyIdPrefix,
      nextStoryNumber: 1,
      updatedAt: options.updatedAt ?? new Date().toISOString(),
    },
    personas: [],
    activities: [],
    steps: [],
    releases: [],
    stories: [],
  };

  if (options.$schema) {
    map.$schema = options.$schema;
  }
  if (options.description?.trim()) {
    map.meta.description = options.description.trim();
  }

  return map;
}

/**
 * Creates a ready-to-author starter story map with initial backbone steps and
 * release slices so the 2D board is immediately usable.
 */
export function createDefaultStoryMap(options: CreateStoryMapOptions = {}): StoryMap {
  const map = createEmptyStoryMap({
    title: options.title ?? 'New Story Map',
    description: options.description,
    storyIdPrefix: options.storyIdPrefix,
    updatedAt: options.updatedAt,
    $schema: options.$schema,
  });

  map.steps = [
    { id: 'STEP-01', title: 'Discover' },
    { id: 'STEP-02', title: 'Onboard' },
    { id: 'STEP-03', title: 'Core Workflow' },
  ];

  map.releases = [
    {
      id: 'REL-01',
      title: 'MVP',
      description: 'Minimum viable release',
      color: RELEASE_COLOR_PALETTE[0],
    },
    {
      id: 'REL-02',
      title: 'Release 2',
      color: RELEASE_COLOR_PALETTE[1],
    },
  ];

  return map;
}
