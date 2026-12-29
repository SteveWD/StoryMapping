import {
  EXTRA_FIELDS,
  type Activity,
  type EntityKind,
  type Persona,
  type Release,
  type Step,
  type Story,
  type StoryMap,
} from './types';
import {
  allocateStoryId,
  computeNextStoryNumber,
  ENTITY_ID_PREFIXES,
  formatEntityId,
  generateNextActivityId,
  generateNextPersonaId,
  generateNextReleaseId,
  generateNextStepId,
  normalizeStoryIdPrefix,
  parsePrefixedIdNumber,
} from './ids';
import { pickNextPersonaColor, pickNextReleaseColor } from './defaults';

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

function reorderArray<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (items.length <= 1) return [...items];
  const from = clampIndex(fromIndex, items.length);
  const to = clampIndex(toIndex, items.length);
  if (from === to) return [...items];

  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) {
    next.splice(to, 0, moved);
  }
  return next;
}

function cleanOptionalText(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizePersonaIds(personaIds: readonly string[] | undefined): string[] | undefined {
  if (!personaIds || personaIds.length === 0) return undefined;
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const rawId of personaIds) {
    const id = rawId.trim();
    if (id.length > 0 && !seen.has(id)) {
      seen.add(id);
      cleaned.push(id);
    }
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeAcceptanceCriteria(
  criteria: readonly string[] | undefined,
): string[] | undefined {
  if (!criteria || criteria.length === 0) return undefined;
  const cleaned: string[] = [];
  for (const entry of criteria) {
    const trimmed = entry.trim();
    if (trimmed.length > 0) {
      cleaned.push(trimmed);
    }
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function copyExtraFields<T extends { [EXTRA_FIELDS]?: Record<string, unknown> }>(
  source: T,
  target: T,
): T {
  const extras = source[EXTRA_FIELDS];
  if (extras && Object.keys(extras).length > 0) {
    target[EXTRA_FIELDS] = { ...extras };
  }
  return target;
}

// ---------------------------------------------------------------------------
// Map Metadata
// ---------------------------------------------------------------------------

export interface UpdateMetaPatch {
  title?: string;
  description?: string | null;
  storyIdPrefix?: string;
}

export function updateMeta(map: StoryMap, patch: UpdateMetaPatch): StoryMap {
  const nextPrefix =
    patch.storyIdPrefix !== undefined
      ? normalizeStoryIdPrefix(patch.storyIdPrefix)
      : map.meta.storyIdPrefix;

  const nextStoryNumber = computeNextStoryNumber(
    map.stories,
    nextPrefix,
    nextPrefix === map.meta.storyIdPrefix ? map.meta.nextStoryNumber : 1,
  );

  const nextMeta = copyExtraFields(map.meta, {
    title: patch.title !== undefined ? patch.title.trim() || map.meta.title : map.meta.title,
    storyIdPrefix: nextPrefix,
    nextStoryNumber,
  });

  const nextDescription =
    patch.description === null
      ? undefined
      : patch.description !== undefined
        ? cleanOptionalText(patch.description)
        : map.meta.description;
  if (nextDescription !== undefined) {
    nextMeta.description = nextDescription;
  }

  if (map.meta.updatedAt !== undefined) {
    nextMeta.updatedAt = map.meta.updatedAt;
  }

  return copyExtraFields(map, {
    ...map,
    meta: nextMeta,
  });
}

// ---------------------------------------------------------------------------
// Personas
// ---------------------------------------------------------------------------

export interface AddPersonaInput {
  id?: string;
  name: string;
  description?: string;
  color?: string;
}

export function addPersona(
  map: StoryMap,
  input: AddPersonaInput,
): { map: StoryMap; persona: Persona } {
  const id = input.id?.trim() || generateNextPersonaId(map);
  const persona: Persona = {
    id,
    name: input.name.trim(),
  };

  const description = cleanOptionalText(input.description);
  if (description !== undefined) {
    persona.description = description;
  }

  const color =
    input.color === undefined
      ? pickNextPersonaColor(map.personas)
      : cleanOptionalText(input.color);
  if (color !== undefined) {
    persona.color = color;
  }

  return {
    persona,
    map: copyExtraFields(map, {
      ...map,
      personas: [...map.personas, persona],
    }),
  };
}

export interface UpdatePersonaPatch {
  name?: string;
  description?: string | null;
  color?: string | null;
}

export function updatePersona(
  map: StoryMap,
  personaId: string,
  patch: UpdatePersonaPatch,
): StoryMap {
  let changed = false;
  const personas = map.personas.map((persona) => {
    if (persona.id !== personaId) return persona;
    changed = true;

    const updated: Persona = copyExtraFields(persona, {
      id: persona.id,
      name: patch.name !== undefined ? patch.name.trim() || persona.name : persona.name,
    });

    const nextDescription =
      patch.description === null
        ? undefined
        : patch.description !== undefined
          ? cleanOptionalText(patch.description)
          : persona.description;
    if (nextDescription !== undefined) {
      updated.description = nextDescription;
    }

    const nextColor =
      patch.color === null
        ? undefined
        : patch.color !== undefined
          ? cleanOptionalText(patch.color)
          : persona.color;
    if (nextColor !== undefined) {
      updated.color = nextColor;
    }

    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, { ...map, personas });
}

export function reorderPersonas(map: StoryMap, fromIndex: number, toIndex: number): StoryMap {
  return copyExtraFields(map, {
    ...map,
    personas: reorderArray(map.personas, fromIndex, toIndex),
  });
}

/**
 * Deletes a persona and removes any references to it from all stories.
 */
export function deletePersona(map: StoryMap, personaId: string): StoryMap {
  const nextPersonas = map.personas.filter((p) => p.id !== personaId);
  let storiesChanged = false;

  const nextStories = map.stories.map((story) => {
    if (!story.personaIds || !story.personaIds.includes(personaId)) {
      return story;
    }
    storiesChanged = true;
    const remaining = story.personaIds.filter((pid) => pid !== personaId);
    const updated: Story = copyExtraFields(story, {
      id: story.id,
      stepId: story.stepId,
      releaseId: story.releaseId,
      title: story.title,
    });
    if (remaining.length > 0) {
      updated.personaIds = remaining;
    }
    if (story.description !== undefined) {
      updated.description = story.description;
    }
    if (story.acceptanceCriteria && story.acceptanceCriteria.length > 0) {
      updated.acceptanceCriteria = [...story.acceptanceCriteria];
    }
    return updated;
  });

  if (nextPersonas.length === map.personas.length && !storiesChanged) {
    return map;
  }

  return copyExtraFields(map, {
    ...map,
    personas: nextPersonas,
    stories: nextStories,
  });
}

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

export interface AddActivityInput {
  id?: string;
  title: string;
  description?: string;
}

export function addActivity(
  map: StoryMap,
  input: AddActivityInput,
): { map: StoryMap; activity: Activity } {
  const id = input.id?.trim() || generateNextActivityId(map);
  const activity: Activity = {
    id,
    title: input.title.trim(),
  };
  const description = cleanOptionalText(input.description);
  if (description !== undefined) {
    activity.description = description;
  }

  return {
    activity,
    map: copyExtraFields(map, {
      ...map,
      activities: [...map.activities, activity],
    }),
  };
}

export interface UpdateActivityPatch {
  title?: string;
  description?: string | null;
}

export function updateActivity(
  map: StoryMap,
  activityId: string,
  patch: UpdateActivityPatch,
): StoryMap {
  let changed = false;
  const activities = map.activities.map((activity) => {
    if (activity.id !== activityId) return activity;
    changed = true;

    const updated: Activity = copyExtraFields(activity, {
      id: activity.id,
      title: patch.title !== undefined ? patch.title.trim() || activity.title : activity.title,
    });

    const nextDescription =
      patch.description === null
        ? undefined
        : patch.description !== undefined
          ? cleanOptionalText(patch.description)
          : activity.description;
    if (nextDescription !== undefined) {
      updated.description = nextDescription;
    }

    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, { ...map, activities });
}

export function reorderActivities(map: StoryMap, fromIndex: number, toIndex: number): StoryMap {
  return copyExtraFields(map, {
    ...map,
    activities: reorderArray(map.activities, fromIndex, toIndex),
  });
}

/**
 * Deletes an activity and ungroups any backbone steps that referenced it.
 */
export function deleteActivity(map: StoryMap, activityId: string): StoryMap {
  const nextActivities = map.activities.filter((a) => a.id !== activityId);
  let stepsChanged = false;

  const nextSteps = map.steps.map((step) => {
    if (step.activityId !== activityId) return step;
    stepsChanged = true;
    const updated: Step = copyExtraFields(step, {
      id: step.id,
      title: step.title,
    });
    if (step.description !== undefined) {
      updated.description = step.description;
    }
    return updated;
  });

  if (nextActivities.length === map.activities.length && !stepsChanged) {
    return map;
  }

  return copyExtraFields(map, {
    ...map,
    activities: nextActivities,
    steps: nextSteps,
  });
}

// ---------------------------------------------------------------------------
// Backbone Steps
// ---------------------------------------------------------------------------

export interface AddStepInput {
  id?: string;
  title: string;
  description?: string;
  activityId?: string;
  insertAt?: number;
}

export function addStep(map: StoryMap, input: AddStepInput): { map: StoryMap; step: Step } {
  const id = input.id?.trim() || generateNextStepId(map);
  const step: Step = {
    id,
    title: input.title.trim(),
  };

  const activityId = cleanOptionalText(input.activityId);
  if (activityId !== undefined) {
    step.activityId = activityId;
  }

  const description = cleanOptionalText(input.description);
  if (description !== undefined) {
    step.description = description;
  }

  const nextSteps = [...map.steps];
  if (input.insertAt !== undefined && input.insertAt >= 0 && input.insertAt <= nextSteps.length) {
    nextSteps.splice(input.insertAt, 0, step);
  } else {
    nextSteps.push(step);
  }

  return {
    step,
    map: copyExtraFields(map, {
      ...map,
      steps: nextSteps,
    }),
  };
}

export interface UpdateStepPatch {
  title?: string;
  description?: string | null;
  activityId?: string | null;
}

export function updateStep(map: StoryMap, stepId: string, patch: UpdateStepPatch): StoryMap {
  let changed = false;
  const steps = map.steps.map((step) => {
    if (step.id !== stepId) return step;
    changed = true;

    const updated: Step = copyExtraFields(step, {
      id: step.id,
      title: patch.title !== undefined ? patch.title.trim() || step.title : step.title,
    });

    const nextActivityId =
      patch.activityId === null
        ? undefined
        : patch.activityId !== undefined
          ? cleanOptionalText(patch.activityId)
          : step.activityId;
    if (nextActivityId !== undefined) {
      updated.activityId = nextActivityId;
    }

    const nextDescription =
      patch.description === null
        ? undefined
        : patch.description !== undefined
          ? cleanOptionalText(patch.description)
          : step.description;
    if (nextDescription !== undefined) {
      updated.description = nextDescription;
    }

    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, { ...map, steps });
}

export function reorderSteps(map: StoryMap, fromIndex: number, toIndex: number): StoryMap {
  return copyExtraFields(map, {
    ...map,
    steps: reorderArray(map.steps, fromIndex, toIndex),
  });
}

export function moveStep(map: StoryMap, stepId: string, toIndex: number): StoryMap {
  const fromIndex = map.steps.findIndex((step) => step.id === stepId);
  if (fromIndex === -1) return map;
  return reorderSteps(map, fromIndex, toIndex);
}

/**
 * Atomically assigns (or clears) `step.activityId`. When assigning to an
 * activity that already has steps elsewhere in the backbone, slides the step
 * immediately after that activity's last step so the activity stays a single
 * contiguous header. Also reunites a step belonging to a split (non-contiguous)
 * activity span. Returns the original map on no-op.
 */
export function assignStepToActivity(
  map: StoryMap,
  stepId: string,
  activityId: string | null,
): StoryMap {
  const stepIndex = map.steps.findIndex((step) => step.id === stepId);
  if (stepIndex === -1) return map;

  const currentStep = map.steps[stepIndex]!;
  const currentActivityId = cleanOptionalText(currentStep.activityId);
  const nextActivityId = activityId === null ? undefined : cleanOptionalText(activityId);

  if (currentActivityId === nextActivityId) {
    if (nextActivityId === undefined) {
      return map;
    }
    const matchingIndices: number[] = [];
    map.steps.forEach((step, idx) => {
      if (cleanOptionalText(step.activityId) === nextActivityId) {
        matchingIndices.push(idx);
      }
    });
    const isContiguous =
      matchingIndices.length <= 1 ||
      matchingIndices[matchingIndices.length - 1]! - matchingIndices[0]! + 1 ===
        matchingIndices.length;
    if (isContiguous) {
      return map;
    }
  }

  const updatedStep: Step = copyExtraFields(currentStep, {
    id: currentStep.id,
    title: currentStep.title,
  });
  if (nextActivityId !== undefined) {
    updatedStep.activityId = nextActivityId;
  }
  if (currentStep.description !== undefined) {
    updatedStep.description = currentStep.description;
  }

  const remaining = map.steps.filter((step) => step.id !== stepId);

  let insertIndex = stepIndex;
  if (nextActivityId !== undefined) {
    let lastMatchIndex = -1;
    for (let i = 0; i < remaining.length; i += 1) {
      if (cleanOptionalText(remaining[i]?.activityId) === nextActivityId) {
        lastMatchIndex = i;
      }
    }
    if (lastMatchIndex !== -1) {
      insertIndex = lastMatchIndex + 1;
    }
  }

  const nextSteps = [...remaining];
  nextSteps.splice(Math.max(0, Math.min(insertIndex, nextSteps.length)), 0, updatedStep);

  return copyExtraFields(map, {
    ...map,
    steps: nextSteps,
  });
}

/**
 * Adds a new backbone step already assigned to `activityId`, inserted directly
 * after that activity's last existing step (or appended if the activity has no steps).
 */
export function addStepToActivity(
  map: StoryMap,
  input: { title: string; activityId: string; description?: string; id?: string },
): { map: StoryMap; step: Step } {
  let lastMatchIndex = -1;
  for (let i = 0; i < map.steps.length; i += 1) {
    if (map.steps[i]?.activityId === input.activityId) {
      lastMatchIndex = i;
    }
  }
  return addStep(map, {
    id: input.id,
    title: input.title,
    description: input.description,
    activityId: input.activityId,
    insertAt: lastMatchIndex !== -1 ? lastMatchIndex + 1 : undefined,
  });
}

export interface DeleteStepOptions {
  reassignToStepId?: string;
}

/**
 * Deletes a backbone step. Stories in the deleted step are either reassigned
 * to `reassignToStepId` or deleted alongside the step. Never decrements
 * `meta.nextStoryNumber`.
 */
export function deleteStep(
  map: StoryMap,
  stepId: string,
  options: DeleteStepOptions = {},
): StoryMap {
  const nextSteps = map.steps.filter((step) => step.id !== stepId);
  if (nextSteps.length === map.steps.length) return map;

  const targetStepId =
    options.reassignToStepId &&
    options.reassignToStepId !== stepId &&
    nextSteps.some((step) => step.id === options.reassignToStepId)
      ? options.reassignToStepId
      : undefined;

  const nextStories = targetStepId
    ? map.stories.map((story) =>
        story.stepId === stepId
          ? copyExtraFields(story, { ...story, stepId: targetStepId })
          : story,
      )
    : map.stories.filter((story) => story.stepId !== stepId);

  return copyExtraFields(map, {
    ...map,
    steps: nextSteps,
    stories: nextStories,
  });
}

// ---------------------------------------------------------------------------
// Releases
// ---------------------------------------------------------------------------

export interface AddReleaseInput {
  id?: string;
  title: string;
  description?: string;
  color?: string;
  insertAt?: number;
}

export function addRelease(
  map: StoryMap,
  input: AddReleaseInput,
): { map: StoryMap; release: Release } {
  const id = input.id?.trim() || generateNextReleaseId(map);
  const release: Release = {
    id,
    title: input.title.trim(),
  };

  const description = cleanOptionalText(input.description);
  if (description !== undefined) {
    release.description = description;
  }

  const color =
    input.color === undefined
      ? pickNextReleaseColor(map.releases)
      : cleanOptionalText(input.color);
  if (color !== undefined) {
    release.color = color;
  }

  const nextReleases = [...map.releases];
  if (
    input.insertAt !== undefined &&
    input.insertAt >= 0 &&
    input.insertAt <= nextReleases.length
  ) {
    nextReleases.splice(input.insertAt, 0, release);
  } else {
    nextReleases.push(release);
  }

  return {
    release,
    map: copyExtraFields(map, {
      ...map,
      releases: nextReleases,
    }),
  };
}

export interface UpdateReleasePatch {
  title?: string;
  description?: string | null;
  color?: string | null;
}

export function updateRelease(
  map: StoryMap,
  releaseId: string,
  patch: UpdateReleasePatch,
): StoryMap {
  let changed = false;
  const releases = map.releases.map((release) => {
    if (release.id !== releaseId) return release;
    changed = true;

    const updated: Release = copyExtraFields(release, {
      id: release.id,
      title: patch.title !== undefined ? patch.title.trim() || release.title : release.title,
    });

    const nextDescription =
      patch.description === null
        ? undefined
        : patch.description !== undefined
          ? cleanOptionalText(patch.description)
          : release.description;
    if (nextDescription !== undefined) {
      updated.description = nextDescription;
    }

    const nextColor =
      patch.color === null
        ? undefined
        : patch.color !== undefined
          ? cleanOptionalText(patch.color)
          : release.color;
    if (nextColor !== undefined) {
      updated.color = nextColor;
    }

    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, { ...map, releases });
}

export function reorderReleases(map: StoryMap, fromIndex: number, toIndex: number): StoryMap {
  return copyExtraFields(map, {
    ...map,
    releases: reorderArray(map.releases, fromIndex, toIndex),
  });
}

export function moveRelease(map: StoryMap, releaseId: string, toIndex: number): StoryMap {
  const fromIndex = map.releases.findIndex((release) => release.id === releaseId);
  if (fromIndex === -1) return map;
  return reorderReleases(map, fromIndex, toIndex);
}

export interface DeleteReleaseOptions {
  reassignToReleaseId?: string;
}

/**
 * Deletes a release slice. Stories in the deleted release are either reassigned
 * to `reassignToReleaseId` or deleted alongside the release. Never decrements
 * `meta.nextStoryNumber`.
 */
export function deleteRelease(
  map: StoryMap,
  releaseId: string,
  options: DeleteReleaseOptions = {},
): StoryMap {
  const nextReleases = map.releases.filter((release) => release.id !== releaseId);
  if (nextReleases.length === map.releases.length) return map;

  const targetReleaseId =
    options.reassignToReleaseId &&
    options.reassignToReleaseId !== releaseId &&
    nextReleases.some((release) => release.id === options.reassignToReleaseId)
      ? options.reassignToReleaseId
      : undefined;

  const nextStories = targetReleaseId
    ? map.stories.map((story) =>
        story.releaseId === releaseId
          ? copyExtraFields(story, { ...story, releaseId: targetReleaseId })
          : story,
      )
    : map.stories.filter((story) => story.releaseId !== releaseId);

  return copyExtraFields(map, {
    ...map,
    releases: nextReleases,
    stories: nextStories,
  });
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

function insertStoryIntoCell(
  stories: readonly Story[],
  story: Story,
  indexInCell?: number,
): Story[] {
  const cellIndices: number[] = [];
  stories.forEach((existing, index) => {
    if (existing.stepId === story.stepId && existing.releaseId === story.releaseId) {
      cellIndices.push(index);
    }
  });

  const next = [...stories];
  if (cellIndices.length === 0) {
    next.push(story);
    return next;
  }

  if (indexInCell === undefined || indexInCell >= cellIndices.length) {
    const lastCellIndex = cellIndices[cellIndices.length - 1]!;
    next.splice(lastCellIndex + 1, 0, story);
    return next;
  }

  const targetSlot = Math.max(0, indexInCell);
  const insertGlobalIndex = cellIndices[targetSlot]!;
  next.splice(insertGlobalIndex, 0, story);
  return next;
}

export interface AddStoryInput {
  id?: string;
  stepId: string;
  releaseId: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string[];
  personaIds?: string[];
  insertAtInCell?: number;
}

export function addStory(map: StoryMap, input: AddStoryInput): { map: StoryMap; story: Story } {
  let id: string;
  let nextStoryNumber: number;

  if (input.id?.trim()) {
    id = input.id.trim();
    nextStoryNumber = computeNextStoryNumber(
      [...map.stories, { id }],
      map.meta.storyIdPrefix,
      map.meta.nextStoryNumber,
    );
  } else {
    const allocated = allocateStoryId(map);
    id = allocated.id;
    nextStoryNumber = allocated.nextStoryNumber;
  }

  const story: Story = {
    id,
    stepId: input.stepId.trim(),
    releaseId: input.releaseId.trim(),
    title: input.title.trim(),
  };

  const personaIds = normalizePersonaIds(input.personaIds);
  if (personaIds !== undefined) {
    story.personaIds = personaIds;
  }

  const description = cleanOptionalText(input.description);
  if (description !== undefined) {
    story.description = description;
  }

  const acceptanceCriteria = normalizeAcceptanceCriteria(input.acceptanceCriteria);
  if (acceptanceCriteria !== undefined) {
    story.acceptanceCriteria = acceptanceCriteria;
  }

  const nextStories = insertStoryIntoCell(map.stories, story, input.insertAtInCell);
  const nextMeta = copyExtraFields(map.meta, {
    ...map.meta,
    nextStoryNumber,
  });

  return {
    story,
    map: copyExtraFields(map, {
      ...map,
      meta: nextMeta,
      stories: nextStories,
    }),
  };
}

export interface UpdateStoryPatch {
  id?: string;
  title?: string;
  description?: string | null;
  acceptanceCriteria?: string[] | null;
  stepId?: string;
  releaseId?: string;
  personaIds?: string[] | null;
}

export function updateStory(map: StoryMap, storyId: string, patch: UpdateStoryPatch): StoryMap {
  let changed = false;
  let idChanged = false;
  const relocatedStories: Story[] = [];

  const mappedStories = map.stories.map((story) => {
    if (story.id !== storyId) return story;
    changed = true;

    const nextId = patch.id !== undefined ? patch.id.trim() || story.id : story.id;
    if (nextId !== story.id) {
      idChanged = true;
    }

    const nextStepId = patch.stepId !== undefined ? patch.stepId.trim() : story.stepId;
    const nextReleaseId = patch.releaseId !== undefined ? patch.releaseId.trim() : story.releaseId;

    const updated: Story = copyExtraFields(story, {
      id: nextId,
      stepId: nextStepId,
      releaseId: nextReleaseId,
      title: patch.title !== undefined ? patch.title.trim() || story.title : story.title,
    });

    const nextPersonaIds =
      patch.personaIds === null
        ? undefined
        : patch.personaIds !== undefined
          ? normalizePersonaIds(patch.personaIds)
          : story.personaIds
            ? [...story.personaIds]
            : undefined;
    if (nextPersonaIds !== undefined) {
      updated.personaIds = nextPersonaIds;
    }

    const nextDescription =
      patch.description === null
        ? undefined
        : patch.description !== undefined
          ? cleanOptionalText(patch.description)
          : story.description;
    if (nextDescription !== undefined) {
      updated.description = nextDescription;
    }

    const nextCriteria =
      patch.acceptanceCriteria === null
        ? undefined
        : patch.acceptanceCriteria !== undefined
          ? normalizeAcceptanceCriteria(patch.acceptanceCriteria)
          : story.acceptanceCriteria
            ? [...story.acceptanceCriteria]
            : undefined;
    if (nextCriteria !== undefined) {
      updated.acceptanceCriteria = nextCriteria;
    }

    if (nextStepId !== story.stepId || nextReleaseId !== story.releaseId) {
      relocatedStories.push(updated);
    }

    return updated;
  });

  if (!changed) return map;

  let stories = mappedStories;
  if (relocatedStories.length > 0) {
    const relocatedSet = new Set<Story>(relocatedStories);
    let remaining = mappedStories.filter((story) => !relocatedSet.has(story));
    for (const movedStory of relocatedStories) {
      remaining = insertStoryIntoCell(remaining, movedStory);
    }
    stories = remaining;
  }

  const nextMeta = idChanged
    ? copyExtraFields(map.meta, {
        ...map.meta,
        nextStoryNumber: computeNextStoryNumber(
          stories,
          map.meta.storyIdPrefix,
          map.meta.nextStoryNumber,
        ),
      })
    : map.meta;

  return copyExtraFields(map, {
    ...map,
    meta: nextMeta,
    stories,
  });
}

export function setStoryPersonas(
  map: StoryMap,
  storyId: string,
  personaIds: readonly string[],
): StoryMap {
  return updateStory(map, storyId, { personaIds: [...personaIds] });
}

export function assignPersonaToStory(map: StoryMap, storyId: string, personaId: string): StoryMap {
  const story = map.stories.find((s) => s.id === storyId);
  if (!story) return map;
  const trimmed = personaId.trim();
  if (!trimmed) return map;
  if (story.personaIds?.includes(trimmed)) return map;
  return setStoryPersonas(map, storyId, [...(story.personaIds ?? []), trimmed]);
}

export function unassignPersonaFromStory(
  map: StoryMap,
  storyId: string,
  personaId: string,
): StoryMap {
  const story = map.stories.find((s) => s.id === storyId);
  if (!story || !story.personaIds?.includes(personaId)) return map;
  return setStoryPersonas(
    map,
    storyId,
    story.personaIds.filter((pid) => pid !== personaId),
  );
}

export interface MoveStoryTarget {
  stepId: string;
  releaseId: string;
  indexInCell?: number;
}

/**
 * Moves a story to a target (stepId, releaseId) cell and optional vertical index
 * within that cell (or reorders within its current cell).
 */
export function moveStory(map: StoryMap, storyId: string, target: MoveStoryTarget): StoryMap {
  const existing = map.stories.find((s) => s.id === storyId);
  if (!existing) return map;

  const remaining = map.stories.filter((s) => s.id !== storyId);
  const moved: Story = copyExtraFields(existing, {
    ...existing,
    stepId: target.stepId.trim(),
    releaseId: target.releaseId.trim(),
  });
  if (existing.personaIds) {
    moved.personaIds = [...existing.personaIds];
  }
  if (existing.acceptanceCriteria) {
    moved.acceptanceCriteria = [...existing.acceptanceCriteria];
  }

  const nextStories = insertStoryIntoCell(remaining, moved, target.indexInCell);
  return copyExtraFields(map, {
    ...map,
    stories: nextStories,
  });
}

/**
 * Deletes a story without decrementing `meta.nextStoryNumber` so IDs are never reused.
 */
export function deleteStory(map: StoryMap, storyId: string): StoryMap {
  const nextStories = map.stories.filter((s) => s.id !== storyId);
  if (nextStories.length === map.stories.length) return map;
  return copyExtraFields(map, {
    ...map,
    stories: nextStories,
  });
}

// ---------------------------------------------------------------------------
// Query Helpers
// ---------------------------------------------------------------------------

export function getStoriesInCell(map: StoryMap, stepId: string, releaseId: string): Story[] {
  return map.stories.filter((story) => story.stepId === stepId && story.releaseId === releaseId);
}

export function getOrphanStories(map: StoryMap): Story[] {
  const stepIds = new Set(map.steps.map((s) => s.id));
  const releaseIds = new Set(map.releases.map((r) => r.id));
  return map.stories.filter(
    (story) => !stepIds.has(story.stepId) || !releaseIds.has(story.releaseId),
  );
}

export function getStoryCountForPersona(map: StoryMap, personaId: string): number {
  return map.stories.reduce(
    (count, story) => (story.personaIds?.includes(personaId) ? count + 1 : count),
    0,
  );
}

// ---------------------------------------------------------------------------
// Recovery Operations (for manual / external agent edits)
// ---------------------------------------------------------------------------

/**
 * Reassigns all orphan stories to valid step/release targets while preserving
 * valid stepId or releaseId values that already exist on each story.
 */
export function reassignAllOrphanStories(
  map: StoryMap,
  fallbackStepId: string,
  fallbackReleaseId: string,
): StoryMap {
  const validSteps = new Set(map.steps.map((s) => s.id));
  const validReleases = new Set(map.releases.map((r) => r.id));
  if (!validSteps.has(fallbackStepId) || !validReleases.has(fallbackReleaseId)) {
    return map;
  }

  let nextMap = map;
  for (const story of map.stories) {
    const stepOk = validSteps.has(story.stepId);
    const releaseOk = validReleases.has(story.releaseId);
    if (stepOk && releaseOk) continue;

    nextMap = moveStory(nextMap, story.id, {
      stepId: stepOk ? story.stepId : fallbackStepId,
      releaseId: releaseOk ? story.releaseId : fallbackReleaseId,
    });
  }

  return nextMap;
}

/**
 * Removes duplicate persona IDs within each story's `personaIds` while preserving
 * first-seen order and leaving dangling persona references untouched.
 */
export function deduplicateStoryPersonaRefs(map: StoryMap): StoryMap {
  let changed = false;

  const nextStories = map.stories.map((story) => {
    if (!story.personaIds || story.personaIds.length <= 1) return story;

    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const pid of story.personaIds) {
      if (!seen.has(pid)) {
        seen.add(pid);
        deduped.push(pid);
      }
    }

    if (deduped.length === story.personaIds.length) return story;

    changed = true;
    const updated: Story = copyExtraFields(story, {
      id: story.id,
      stepId: story.stepId,
      releaseId: story.releaseId,
      title: story.title,
      personaIds: deduped,
    });
    if (story.description !== undefined) {
      updated.description = story.description;
    }
    if (story.acceptanceCriteria && story.acceptanceCriteria.length > 0) {
      updated.acceptanceCriteria = [...story.acceptanceCriteria];
    }
    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, {
    ...map,
    stories: nextStories,
  });
}

/**
 * Removes dangling persona references (either a specific `targetPersonaId` or
 * all undefined persona IDs) from all stories, omitting `personaIds` when empty.
 */
export function removeDanglingPersonaRefs(
  map: StoryMap,
  targetPersonaId?: string,
): StoryMap {
  const validPersonas = new Set(map.personas.map((p) => p.id));
  let changed = false;

  const nextStories = map.stories.map((story) => {
    if (!story.personaIds || story.personaIds.length === 0) return story;

    const filtered = story.personaIds.filter((pid) => {
      const isDangling = !validPersonas.has(pid);
      if (targetPersonaId !== undefined) {
        return !(pid === targetPersonaId && isDangling);
      }
      return !isDangling;
    });

    if (filtered.length === story.personaIds.length) return story;

    changed = true;
    const updated: Story = copyExtraFields(story, {
      id: story.id,
      stepId: story.stepId,
      releaseId: story.releaseId,
      title: story.title,
    });
    if (filtered.length > 0) {
      updated.personaIds = filtered;
    }
    if (story.description !== undefined) {
      updated.description = story.description;
    }
    if (story.acceptanceCriteria && story.acceptanceCriteria.length > 0) {
      updated.acceptanceCriteria = [...story.acceptanceCriteria];
    }
    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, {
    ...map,
    stories: nextStories,
  });
}

/**
 * Clears dangling `activityId` references on steps (for a specific missing
 * `targetActivityId` or all missing activity IDs).
 */
export function clearDanglingActivityRefs(
  map: StoryMap,
  targetActivityId?: string,
): StoryMap {
  const validActivities = new Set(map.activities.map((a) => a.id));
  let changed = false;

  const nextSteps = map.steps.map((step) => {
    if (!step.activityId) return step;
    const isDangling = !validActivities.has(step.activityId);
    const shouldClear =
      targetActivityId !== undefined
        ? step.activityId === targetActivityId && isDangling
        : isDangling;
    if (!shouldClear) return step;

    changed = true;
    const updated: Step = copyExtraFields(step, {
      id: step.id,
      title: step.title,
    });
    if (step.description !== undefined) {
      updated.description = step.description;
    }
    return updated;
  });

  if (!changed) return map;
  return copyExtraFields(map, {
    ...map,
    steps: nextSteps,
  });
}

export interface DuplicateIdResolution {
  kind: EntityKind;
  oldId: string;
  newId: string;
}

function allocateGloballyUniqueEntityId(
  prefix: string,
  usedUpper: Set<string>,
  padLength = 2,
): string {
  let maxNumber = 0;
  for (const id of usedUpper) {
    const parsed = parsePrefixedIdNumber(id, prefix);
    if (parsed !== null && parsed > maxNumber) {
      maxNumber = parsed;
    }
  }

  let candidate = maxNumber + 1;
  let nextId = formatEntityId(prefix, candidate, padLength);
  while (usedUpper.has(nextId.toUpperCase())) {
    candidate += 1;
    nextId = formatEntityId(prefix, candidate, padLength);
  }
  usedUpper.add(nextId.toUpperCase());
  return nextId;
}

/**
 * Resolves case-insensitive duplicate IDs across all collections by keeping the
 * first occurrence intact and assigning fresh, globally unique IDs to colliding
 * subsequent entries. Story renames advance `meta.nextStoryNumber` monotonically.
 */
export function resolveDuplicateIds(map: StoryMap): {
  map: StoryMap;
  renamed: DuplicateIdResolution[];
} {
  const usedUpper = new Set<string>();
  const allExistingUpper = new Set<string>();

  for (const p of map.personas) if (p.id.trim()) allExistingUpper.add(p.id.toUpperCase());
  for (const a of map.activities) if (a.id.trim()) allExistingUpper.add(a.id.toUpperCase());
  for (const s of map.steps) if (s.id.trim()) allExistingUpper.add(s.id.toUpperCase());
  for (const r of map.releases) if (r.id.trim()) allExistingUpper.add(r.id.toUpperCase());
  for (const st of map.stories) if (st.id.trim()) allExistingUpper.add(st.id.toUpperCase());

  const renamed: DuplicateIdResolution[] = [];

  const personas = map.personas.map((persona) => {
    const upper = persona.id.toUpperCase();
    if (persona.id.trim() && !usedUpper.has(upper)) {
      usedUpper.add(upper);
      return persona;
    }
    const newId = allocateGloballyUniqueEntityId(ENTITY_ID_PREFIXES.persona, allExistingUpper, 2);
    usedUpper.add(newId.toUpperCase());
    renamed.push({ kind: 'persona', oldId: persona.id, newId });
    return copyExtraFields(persona, { ...persona, id: newId });
  });

  const activities = map.activities.map((activity) => {
    const upper = activity.id.toUpperCase();
    if (activity.id.trim() && !usedUpper.has(upper)) {
      usedUpper.add(upper);
      return activity;
    }
    const newId = allocateGloballyUniqueEntityId(ENTITY_ID_PREFIXES.activity, allExistingUpper, 2);
    usedUpper.add(newId.toUpperCase());
    renamed.push({ kind: 'activity', oldId: activity.id, newId });
    return copyExtraFields(activity, { ...activity, id: newId });
  });

  const steps = map.steps.map((step) => {
    const upper = step.id.toUpperCase();
    if (step.id.trim() && !usedUpper.has(upper)) {
      usedUpper.add(upper);
      return step;
    }
    const newId = allocateGloballyUniqueEntityId(ENTITY_ID_PREFIXES.step, allExistingUpper, 2);
    usedUpper.add(newId.toUpperCase());
    renamed.push({ kind: 'step', oldId: step.id, newId });
    return copyExtraFields(step, { ...step, id: newId });
  });

  const releases = map.releases.map((release) => {
    const upper = release.id.toUpperCase();
    if (release.id.trim() && !usedUpper.has(upper)) {
      usedUpper.add(upper);
      return release;
    }
    const newId = allocateGloballyUniqueEntityId(ENTITY_ID_PREFIXES.release, allExistingUpper, 2);
    usedUpper.add(newId.toUpperCase());
    renamed.push({ kind: 'release', oldId: release.id, newId });
    return copyExtraFields(release, { ...release, id: newId });
  });

  let nextStoryNumber = map.meta.nextStoryNumber;
  const workingStories: Story[] = [];

  for (const story of map.stories) {
    const upper = story.id.toUpperCase();
    if (story.id.trim() && !usedUpper.has(upper)) {
      usedUpper.add(upper);
      workingStories.push(story);
      continue;
    }

    let allocated = allocateStoryId({
      meta: { ...map.meta, nextStoryNumber },
      stories: [...map.stories, ...workingStories],
    });
    while (allExistingUpper.has(allocated.id.toUpperCase())) {
      allocated = allocateStoryId({
        meta: { ...map.meta, nextStoryNumber: allocated.nextStoryNumber },
        stories: [...map.stories, ...workingStories],
      });
    }

    nextStoryNumber = allocated.nextStoryNumber;
    allExistingUpper.add(allocated.id.toUpperCase());
    usedUpper.add(allocated.id.toUpperCase());
    renamed.push({ kind: 'story', oldId: story.id, newId: allocated.id });
    workingStories.push(copyExtraFields(story, { ...story, id: allocated.id }));
  }

  if (renamed.length === 0) {
    return { map, renamed };
  }

  const nextMeta = copyExtraFields(map.meta, {
    ...map.meta,
    nextStoryNumber: computeNextStoryNumber(
      workingStories,
      map.meta.storyIdPrefix,
      nextStoryNumber,
    ),
  });

  return {
    renamed,
    map: copyExtraFields(map, {
      ...map,
      meta: nextMeta,
      personas,
      activities,
      steps,
      releases,
      stories: workingStories,
    }),
  };
}
