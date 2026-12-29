import {
  DEFAULT_STORY_ID_PREFIX,
  EXTRA_FIELDS,
  SCHEMA_VERSION,
  type Activity,
  type EntityKind,
  type Persona,
  type Release,
  type Step,
  type Story,
  type StoryMap,
  type StoryMapMeta,
  type ValidationIssue,
  type ValidationResult,
} from './types';
import { computeNextStoryNumber, isValidEntityId, isValidStoryIdPrefix } from './ids';

const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const ROOT_KNOWN_KEYS = new Set([
  '$schema',
  'schemaVersion',
  'meta',
  'personas',
  'activities',
  'steps',
  'releases',
  'stories',
]);

const META_KNOWN_KEYS = new Set([
  'title',
  'description',
  'storyIdPrefix',
  'nextStoryNumber',
  'updatedAt',
]);

const PERSONA_KNOWN_KEYS = new Set(['id', 'name', 'description', 'color']);
const ACTIVITY_KNOWN_KEYS = new Set(['id', 'title', 'description']);
const STEP_KNOWN_KEYS = new Set(['id', 'activityId', 'title', 'description']);
const RELEASE_KNOWN_KEYS = new Set(['id', 'title', 'description', 'color']);
const STORY_KNOWN_KEYS = new Set([
  'id',
  'stepId',
  'releaseId',
  'personaIds',
  'title',
  'description',
  'acceptanceCriteria',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildValidationResult(issues: ValidationIssue[]): ValidationResult {
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    issues,
  };
}

function collectUnknownFields(
  raw: Record<string, unknown>,
  knownKeys: ReadonlySet<string>,
  pathPrefix: string,
  issues: ValidationIssue[],
  entityKind?: EntityKind,
  entityId?: string,
): Record<string, unknown> | undefined {
  let extras: Record<string, unknown> | undefined;
  for (const key of Object.keys(raw)) {
    if (!knownKeys.has(key)) {
      if (!extras) extras = {};
      extras[key] = raw[key];
      issues.push({
        severity: 'warning',
        code: 'UNKNOWN_FIELD',
        message: `Unrecognized field "${key}" at ${pathPrefix ? `${pathPrefix}.${key}` : key} (preserved on save).`,
        path: pathPrefix ? `${pathPrefix}.${key}` : key,
        entityKind,
        entityId,
      });
    }
  }
  return extras;
}

function attachExtraFields<T extends { [EXTRA_FIELDS]?: Record<string, unknown> }>(
  target: T,
  extras: Record<string, unknown> | undefined,
): T {
  if (extras && Object.keys(extras).length > 0) {
    target[EXTRA_FIELDS] = extras;
  }
  return target;
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.length > 0 ? value : undefined;
}

/**
 * Validates referential integrity, ID uniqueness, counter monotonicity, and
 * field formats for an in-memory StoryMap.
 */
export function validateStoryMap(map: StoryMap): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (map.schemaVersion !== SCHEMA_VERSION) {
    issues.push({
      severity: 'error',
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported schemaVersion: ${String(map.schemaVersion)}. Expected ${SCHEMA_VERSION}.`,
      path: 'schemaVersion',
    });
  }

  if (!map.meta.title.trim()) {
    issues.push({
      severity: 'warning',
      code: 'INVALID_META_FIELD',
      message: 'Map title is empty.',
      path: 'meta.title',
    });
  }

  if (!isValidStoryIdPrefix(map.meta.storyIdPrefix)) {
    issues.push({
      severity: 'warning',
      code: 'INVALID_META_FIELD',
      message: `Invalid storyIdPrefix "${map.meta.storyIdPrefix}". Expected alphanumeric prefix starting with a letter.`,
      path: 'meta.storyIdPrefix',
    });
  }

  const requiredNext = computeNextStoryNumber(map.stories, map.meta.storyIdPrefix);
  if (
    !Number.isInteger(map.meta.nextStoryNumber) ||
    map.meta.nextStoryNumber < requiredNext
  ) {
    issues.push({
      severity: 'warning',
      code: 'NEXT_STORY_NUMBER_HEALED',
      message: `meta.nextStoryNumber (${String(map.meta.nextStoryNumber)}) is lower than required (${requiredNext}) for existing story IDs.`,
      path: 'meta.nextStoryNumber',
    });
  }

  const seenGlobalIds = new Map<string, { kind: EntityKind; path: string }>();

  const registerId = (id: string, kind: EntityKind, path: string): void => {
    if (!id.trim()) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `${kind} at ${path} is missing an ID.`,
        path,
        entityKind: kind,
      });
      return;
    }

    if (!isValidEntityId(id)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `${kind} "${id}" at ${path} has an invalid ID format. Expected alphanumeric characters, hyphens, or underscores starting with an alphanumeric character.`,
        path: `${path}.id`,
        entityKind: kind,
        entityId: id,
      });
    }

    const normalizedId = id.toUpperCase();
    const existing = seenGlobalIds.get(normalizedId);
    if (existing) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_ID',
        message: `Duplicate ID "${id}" at ${path} (already defined at ${existing.path}).`,
        path,
        entityKind: kind,
        entityId: id,
      });
    } else {
      seenGlobalIds.set(normalizedId, { kind, path });
    }
  };

  const personaIds = new Set<string>();
  map.personas.forEach((persona, index) => {
    const basePath = `personas[${index}]`;
    registerId(persona.id, 'persona', basePath);
    if (persona.id.trim()) {
      personaIds.add(persona.id);
    }
    if (!persona.name.trim()) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Persona "${persona.id || basePath}" has an empty name.`,
        path: `${basePath}.name`,
        entityKind: 'persona',
        entityId: persona.id,
      });
    }
    if (persona.color !== undefined && !HEX_COLOR_PATTERN.test(persona.color)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_COLOR',
        message: `Persona "${persona.id}" has an invalid hex color "${persona.color}".`,
        path: `${basePath}.color`,
        entityKind: 'persona',
        entityId: persona.id,
      });
    }
  });

  const activityIds = new Set<string>();
  map.activities.forEach((activity, index) => {
    const basePath = `activities[${index}]`;
    registerId(activity.id, 'activity', basePath);
    if (activity.id.trim()) {
      activityIds.add(activity.id);
    }
    if (!activity.title.trim()) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Activity "${activity.id || basePath}" has an empty title.`,
        path: `${basePath}.title`,
        entityKind: 'activity',
        entityId: activity.id,
      });
    }
  });

  const stepIds = new Set<string>();
  map.steps.forEach((step, index) => {
    const basePath = `steps[${index}]`;
    registerId(step.id, 'step', basePath);
    if (step.id.trim()) {
      stepIds.add(step.id);
    }
    if (!step.title.trim()) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Step "${step.id || basePath}" has an empty title.`,
        path: `${basePath}.title`,
        entityKind: 'step',
        entityId: step.id,
      });
    }
    if (step.activityId && !activityIds.has(step.activityId)) {
      issues.push({
        severity: 'warning',
        code: 'DANGLING_ACTIVITY_REF',
        message: `Step "${step.id}" references missing activity "${step.activityId}".`,
        path: `${basePath}.activityId`,
        entityKind: 'step',
        entityId: step.id,
        referencedId: step.activityId,
      });
    }
  });

  const releaseIds = new Set<string>();
  map.releases.forEach((release, index) => {
    const basePath = `releases[${index}]`;
    registerId(release.id, 'release', basePath);
    if (release.id.trim()) {
      releaseIds.add(release.id);
    }
    if (!release.title.trim()) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Release "${release.id || basePath}" has an empty title.`,
        path: `${basePath}.title`,
        entityKind: 'release',
        entityId: release.id,
      });
    }
    if (release.color !== undefined && !HEX_COLOR_PATTERN.test(release.color)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_COLOR',
        message: `Release "${release.id}" has an invalid hex color "${release.color}".`,
        path: `${basePath}.color`,
        entityKind: 'release',
        entityId: release.id,
      });
    }
  });

  map.stories.forEach((story, index) => {
    const basePath = `stories[${index}]`;
    registerId(story.id, 'story', basePath);
    if (!story.title.trim()) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Story "${story.id || basePath}" has an empty title.`,
        path: `${basePath}.title`,
        entityKind: 'story',
        entityId: story.id,
      });
    }
    if (!story.stepId || !stepIds.has(story.stepId)) {
      issues.push({
        severity: 'warning',
        code: 'DANGLING_STEP_REF',
        message: `Story "${story.id}" references missing step "${story.stepId}".`,
        path: `${basePath}.stepId`,
        entityKind: 'story',
        entityId: story.id,
        referencedId: story.stepId,
      });
    }
    if (!story.releaseId || !releaseIds.has(story.releaseId)) {
      issues.push({
        severity: 'warning',
        code: 'DANGLING_RELEASE_REF',
        message: `Story "${story.id}" references missing release "${story.releaseId}".`,
        path: `${basePath}.releaseId`,
        entityKind: 'story',
        entityId: story.id,
        referencedId: story.releaseId,
      });
    }
    if (story.personaIds && story.personaIds.length > 0) {
      const seenOnStory = new Set<string>();
      story.personaIds.forEach((pid, pIndex) => {
        if (seenOnStory.has(pid)) {
          issues.push({
            severity: 'warning',
            code: 'DUPLICATE_PERSONA_REF',
            message: `Story "${story.id}" lists persona "${pid}" more than once.`,
            path: `${basePath}.personaIds[${pIndex}]`,
            entityKind: 'story',
            entityId: story.id,
            referencedId: pid,
          });
        } else {
          seenOnStory.add(pid);
        }

        if (!personaIds.has(pid)) {
          issues.push({
            severity: 'warning',
            code: 'DANGLING_PERSONA_REF',
            message: `Story "${story.id}" references missing persona "${pid}".`,
            path: `${basePath}.personaIds[${pIndex}]`,
            entityKind: 'story',
            entityId: story.id,
            referencedId: pid,
          });
        }
      });
    }
    if (story.acceptanceCriteria && story.acceptanceCriteria.length > 0) {
      story.acceptanceCriteria.forEach((criterion, acIndex) => {
        if (!criterion.trim()) {
          issues.push({
            severity: 'warning',
            code: 'INVALID_ENTITY_ENTRY',
            message: `Story "${story.id}" has an empty acceptance criterion at index ${acIndex}.`,
            path: `${basePath}.acceptanceCriteria[${acIndex}]`,
            entityKind: 'story',
            entityId: story.id,
          });
        }
      });
    }
  });

  // Surface preserved unknown fields when validating in-memory maps as well.
  const warnExtras = (
    extras: Record<string, unknown> | undefined,
    pathPrefix: string,
    entityKind?: EntityKind,
    entityId?: string,
  ): void => {
    if (!extras) return;
    for (const key of Object.keys(extras)) {
      issues.push({
        severity: 'warning',
        code: 'UNKNOWN_FIELD',
        message: `Unrecognized field "${key}" at ${pathPrefix ? `${pathPrefix}.${key}` : key} (preserved on save).`,
        path: pathPrefix ? `${pathPrefix}.${key}` : key,
        entityKind,
        entityId,
      });
    }
  };

  warnExtras(map[EXTRA_FIELDS], '');
  warnExtras(map.meta[EXTRA_FIELDS], 'meta');
  map.personas.forEach((p, i) => warnExtras(p[EXTRA_FIELDS], `personas[${i}]`, 'persona', p.id));
  map.activities.forEach((a, i) =>
    warnExtras(a[EXTRA_FIELDS], `activities[${i}]`, 'activity', a.id),
  );
  map.steps.forEach((s, i) => warnExtras(s[EXTRA_FIELDS], `steps[${i}]`, 'step', s.id));
  map.releases.forEach((r, i) => warnExtras(r[EXTRA_FIELDS], `releases[${i}]`, 'release', r.id));
  map.stories.forEach((st, i) => warnExtras(st[EXTRA_FIELDS], `stories[${i}]`, 'story', st.id));

  return buildValidationResult(issues);
}

/**
 * Parses and validates an untrusted JSON object into a normalized StoryMap.
 * Only structural hard errors (non-object root, unsupported schemaVersion,
 * missing required top-level arrays) block loading. All other issues are reported
 * as recoverable warnings while preserving data.
 */
export function parseRawStoryMap(raw: unknown): {
  map?: StoryMap;
  validation: ValidationResult;
} {
  const issues: ValidationIssue[] = [];

  if (!isRecord(raw)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ROOT',
      message: 'Story map JSON root must be an object.',
    });
    return { validation: buildValidationResult(issues) };
  }

  if (raw.schemaVersion !== SCHEMA_VERSION) {
    issues.push({
      severity: 'error',
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported or missing schemaVersion: ${String(raw.schemaVersion)}. Expected ${SCHEMA_VERSION}.`,
      path: 'schemaVersion',
    });
  }

  for (const requiredArray of ['steps', 'releases', 'stories'] as const) {
    if (!Array.isArray(raw[requiredArray])) {
      issues.push({
        severity: 'error',
        code: 'MISSING_REQUIRED_COLLECTION',
        message: `Required top-level array "${requiredArray}" is missing or not an array.`,
        path: requiredArray,
      });
    }
  }

  if (issues.some((issue) => issue.severity === 'error')) {
    return { validation: buildValidationResult(issues) };
  }

  const rootExtras = collectUnknownFields(raw, ROOT_KNOWN_KEYS, '', issues);

  // Normalize personas (optional)
  const personas: Persona[] = [];
  if (raw.personas !== undefined) {
    if (!Array.isArray(raw.personas)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_COLLECTION_TYPE',
        message: '"personas" must be an array; ignoring invalid value.',
        path: 'personas',
      });
    } else {
      raw.personas.forEach((item, index) => {
        const path = `personas[${index}]`;
        if (!isRecord(item)) {
          issues.push({
            severity: 'warning',
            code: 'INVALID_ENTITY_ENTRY',
            message: `Skipped non-object persona at ${path}.`,
            path,
            entityKind: 'persona',
          });
          return;
        }
        const id = typeof item.id === 'string' ? item.id.trim() : '';
        const name = typeof item.name === 'string' ? item.name : '';
        const persona: Persona = { id, name };
        const description = normalizeOptionalString(item.description);
        if (description !== undefined) persona.description = description;
        const color = normalizeOptionalString(item.color);
        if (color !== undefined) persona.color = color;

        const extras = collectUnknownFields(item, PERSONA_KNOWN_KEYS, path, issues, 'persona', id);
        personas.push(attachExtraFields(persona, extras));
      });
    }
  }

  // Normalize activities (optional)
  const activities: Activity[] = [];
  if (raw.activities !== undefined) {
    if (!Array.isArray(raw.activities)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_COLLECTION_TYPE',
        message: '"activities" must be an array; ignoring invalid value.',
        path: 'activities',
      });
    } else {
      raw.activities.forEach((item, index) => {
        const path = `activities[${index}]`;
        if (!isRecord(item)) {
          issues.push({
            severity: 'warning',
            code: 'INVALID_ENTITY_ENTRY',
            message: `Skipped non-object activity at ${path}.`,
            path,
            entityKind: 'activity',
          });
          return;
        }
        const id = typeof item.id === 'string' ? item.id.trim() : '';
        const title = typeof item.title === 'string' ? item.title : '';
        const activity: Activity = { id, title };
        const description = normalizeOptionalString(item.description);
        if (description !== undefined) activity.description = description;

        const extras = collectUnknownFields(
          item,
          ACTIVITY_KNOWN_KEYS,
          path,
          issues,
          'activity',
          id,
        );
        activities.push(attachExtraFields(activity, extras));
      });
    }
  }

  // Normalize steps (required array)
  const steps: Step[] = [];
  (raw.steps as unknown[]).forEach((item, index) => {
    const path = `steps[${index}]`;
    if (!isRecord(item)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Skipped non-object step at ${path}.`,
        path,
        entityKind: 'step',
      });
      return;
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title : '';
    const step: Step = { id, title };
    const activityId = normalizeOptionalString(item.activityId);
    if (activityId !== undefined) step.activityId = activityId.trim();
    const description = normalizeOptionalString(item.description);
    if (description !== undefined) step.description = description;

    const extras = collectUnknownFields(item, STEP_KNOWN_KEYS, path, issues, 'step', id);
    steps.push(attachExtraFields(step, extras));
  });

  // Normalize releases (required array)
  const releases: Release[] = [];
  (raw.releases as unknown[]).forEach((item, index) => {
    const path = `releases[${index}]`;
    if (!isRecord(item)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Skipped non-object release at ${path}.`,
        path,
        entityKind: 'release',
      });
      return;
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title : '';
    const release: Release = { id, title };
    const description = normalizeOptionalString(item.description);
    if (description !== undefined) release.description = description;
    const color = normalizeOptionalString(item.color);
    if (color !== undefined) release.color = color;

    const extras = collectUnknownFields(item, RELEASE_KNOWN_KEYS, path, issues, 'release', id);
    releases.push(attachExtraFields(release, extras));
  });

  // Normalize stories (required array)
  const stories: Story[] = [];
  (raw.stories as unknown[]).forEach((item, index) => {
    const path = `stories[${index}]`;
    if (!isRecord(item)) {
      issues.push({
        severity: 'warning',
        code: 'INVALID_ENTITY_ENTRY',
        message: `Skipped non-object story at ${path}.`,
        path,
        entityKind: 'story',
      });
      return;
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const stepId = typeof item.stepId === 'string' ? item.stepId.trim() : '';
    const releaseId = typeof item.releaseId === 'string' ? item.releaseId.trim() : '';
    const title = typeof item.title === 'string' ? item.title : '';
    const story: Story = { id, stepId, releaseId, title };

    if (item.personaIds !== undefined) {
      if (Array.isArray(item.personaIds)) {
        const validPersonaIds: string[] = [];
        item.personaIds.forEach((pid, pIndex) => {
          if (typeof pid === 'string' && pid.trim().length > 0) {
            validPersonaIds.push(pid.trim());
          } else {
            issues.push({
              severity: 'warning',
              code: 'INVALID_ENTITY_ENTRY',
              message: `Ignored invalid personaId entry at ${path}.personaIds[${pIndex}].`,
              path: `${path}.personaIds[${pIndex}]`,
              entityKind: 'story',
              entityId: id,
            });
          }
        });
        if (validPersonaIds.length > 0) {
          story.personaIds = validPersonaIds;
        }
      } else {
        issues.push({
          severity: 'warning',
          code: 'INVALID_ENTITY_ENTRY',
          message: `Story "${id || path}" has non-array personaIds; ignoring invalid value.`,
          path: `${path}.personaIds`,
          entityKind: 'story',
          entityId: id,
        });
      }
    }

    const description = normalizeOptionalString(item.description);
    if (description !== undefined) story.description = description;

    if (item.acceptanceCriteria !== undefined) {
      if (Array.isArray(item.acceptanceCriteria)) {
        const validCriteria: string[] = [];
        item.acceptanceCriteria.forEach((entry, acIndex) => {
          if (typeof entry === 'string' && entry.trim().length > 0) {
            validCriteria.push(entry.trim());
          } else {
            issues.push({
              severity: 'warning',
              code: 'INVALID_ENTITY_ENTRY',
              message: `Ignored invalid acceptanceCriteria entry at ${path}.acceptanceCriteria[${acIndex}].`,
              path: `${path}.acceptanceCriteria[${acIndex}]`,
              entityKind: 'story',
              entityId: id,
            });
          }
        });
        if (validCriteria.length > 0) {
          story.acceptanceCriteria = validCriteria;
        }
      } else {
        issues.push({
          severity: 'warning',
          code: 'INVALID_ENTITY_ENTRY',
          message: `Story "${id || path}" has non-array acceptanceCriteria; ignoring invalid value.`,
          path: `${path}.acceptanceCriteria`,
          entityKind: 'story',
          entityId: id,
        });
      }
    }

    const extras = collectUnknownFields(item, STORY_KNOWN_KEYS, path, issues, 'story', id);
    stories.push(attachExtraFields(story, extras));
  });

  // Normalize meta (recoverable if missing or partially malformed)
  let rawMeta: Record<string, unknown> = {};
  if (!isRecord(raw.meta)) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_META',
      message: 'Missing or invalid "meta" object; healed with defaults.',
      path: 'meta',
    });
  } else {
    rawMeta = raw.meta;
  }

  const metaExtras = collectUnknownFields(rawMeta, META_KNOWN_KEYS, 'meta', issues);

  let title = typeof rawMeta.title === 'string' ? rawMeta.title.trim() : '';
  if (!title) {
    issues.push({
      severity: 'warning',
      code: 'INVALID_META_FIELD',
      message: 'Missing or empty meta.title; defaulted to "Untitled Story Map".',
      path: 'meta.title',
    });
    title = 'Untitled Story Map';
  }

  let storyIdPrefix =
    typeof rawMeta.storyIdPrefix === 'string' ? rawMeta.storyIdPrefix.trim() : '';
  if (!storyIdPrefix || !isValidStoryIdPrefix(storyIdPrefix)) {
    issues.push({
      severity: 'warning',
      code: 'INVALID_META_FIELD',
      message: `Missing or invalid meta.storyIdPrefix (${String(rawMeta.storyIdPrefix)}); defaulted to "${DEFAULT_STORY_ID_PREFIX}".`,
      path: 'meta.storyIdPrefix',
    });
    storyIdPrefix = DEFAULT_STORY_ID_PREFIX;
  }

  const rawNextNumber = rawMeta.nextStoryNumber;
  const computedNext = computeNextStoryNumber(
    stories,
    storyIdPrefix,
    typeof rawNextNumber === 'number' ? rawNextNumber : undefined,
  );
  if (
    typeof rawNextNumber !== 'number' ||
    !Number.isInteger(rawNextNumber) ||
    rawNextNumber < 1 ||
    rawNextNumber < computedNext
  ) {
    issues.push({
      severity: 'warning',
      code: 'NEXT_STORY_NUMBER_HEALED',
      message: `Auto-healed meta.nextStoryNumber from ${String(rawNextNumber)} to ${computedNext}.`,
      path: 'meta.nextStoryNumber',
    });
  }

  const meta: StoryMapMeta = {
    title,
    storyIdPrefix,
    nextStoryNumber: computedNext,
  };
  const metaDescription = normalizeOptionalString(rawMeta.description);
  if (metaDescription !== undefined) meta.description = metaDescription;
  const updatedAt = normalizeOptionalString(rawMeta.updatedAt);
  if (updatedAt !== undefined) meta.updatedAt = updatedAt;
  attachExtraFields(meta, metaExtras);

  const map: StoryMap = {
    schemaVersion: SCHEMA_VERSION,
    meta,
    personas,
    activities,
    steps,
    releases,
    stories,
  };

  if (typeof raw.$schema === 'string' && raw.$schema.trim().length > 0) {
    map.$schema = raw.$schema.trim();
  }
  attachExtraFields(map, rootExtras);

  // Run in-memory referential & uniqueness validation and merge without duplicating UNKNOWN_FIELD warnings
  const postValidation = validateStoryMap(map);
  const existingKeys = new Set(
    issues.map((issue) => `${issue.code}:${issue.path ?? ''}:${issue.entityId ?? ''}`),
  );
  for (const issue of postValidation.issues) {
    const key = `${issue.code}:${issue.path ?? ''}:${issue.entityId ?? ''}`;
    if (!existingKeys.has(key)) {
      issues.push(issue);
      existingKeys.add(key);
    }
  }

  return {
    map,
    validation: buildValidationResult(issues),
  };
}
