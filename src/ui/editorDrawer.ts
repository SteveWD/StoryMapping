import type { Persona, Story, StoryMap } from '../model/types';
import { getEffectiveReleaseColor, RELEASE_COLOR_PALETTE } from '../model/defaults';
import {
  computeNextStoryNumber,
  formatStoryId,
  isEntityIdInUse,
  isValidEntityId,
  normalizeStoryIdPrefix,
} from '../model/ids';
import { getStoriesInCell } from '../model/operations';
import type { SelectedEntity } from '../state/store';
import { createColorPicker } from './personaDrawer';

const SAFE_HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export interface EditorDrawerHandle {
  element: HTMLElement;
  flushPendingEdits: () => void;
}

export interface EditorDrawerOptions {
  focusNewCriterion?: boolean;
}

export interface EditorDrawerActions {
  isPointerDown?: () => boolean;
  onClose: () => void;
  onCopyStoryId: (storyId: string) => void;
  onOpenPersonaManager: () => void;
  onUpdateMeta: (patch: {
    title?: string;
    description?: string | null;
    storyIdPrefix?: string;
  }) => void;
  onUpdateStory: (
    storyId: string,
    patch: {
      id?: string;
      title?: string;
      description?: string | null;
      acceptanceCriteria?: string[] | null;
      stepId?: string;
      releaseId?: string;
      personaIds?: string[] | null;
    },
    options?: { refocusNewCriterion?: boolean },
  ) => void;
  onMoveStory: (storyId: string, stepId: string, releaseId: string, indexInCell?: number) => void;
  onDeleteStory: (storyId: string) => void;
  onQuickCreatePersonaForStory: (storyId: string, name: string) => void;
  onUpdateStep: (
    stepId: string,
    patch: { title?: string; description?: string | null; activityId?: string | null },
  ) => void;
  onMoveStep: (stepId: string, toIndex: number) => void;
  onDeleteStep: (stepId: string, reassignToStepId?: string) => void;
  onUpdateRelease: (
    releaseId: string,
    patch: { title?: string; description?: string | null; color?: string | null },
  ) => void;
  onMoveRelease: (releaseId: string, toIndex: number) => void;
  onDeleteRelease: (releaseId: string, reassignToReleaseId?: string) => void;
  onUpdateActivity: (
    activityId: string,
    patch: { title?: string; description?: string | null },
  ) => void;
  onReorderActivities: (fromIndex: number, toIndex: number) => void;
  onDeleteActivity: (activityId: string) => void;
}

interface SubEditorResult {
  body: HTMLElement;
  flushPendingEdits: () => void;
}

function createTextField(
  label: string,
  value: string,
  options: { placeholder?: string; required?: boolean; monospace?: boolean } = {},
): { field: HTMLLabelElement; input: HTMLInputElement } {
  const field = document.createElement('label');
  field.className = 'form-field';

  const span = document.createElement('span');
  span.textContent = label;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = options.monospace ? 'text-input text-input-mono' : 'text-input';
  input.value = value;
  if (options.placeholder) input.placeholder = options.placeholder;
  if (options.required) input.required = true;

  field.append(span, input);
  return { field, input };
}

function createTextareaField(
  label: string,
  value: string,
  options: { placeholder?: string; rows?: number } = {},
): { field: HTMLLabelElement; textarea: HTMLTextAreaElement } {
  const field = document.createElement('label');
  field.className = 'form-field';

  const span = document.createElement('span');
  span.textContent = label;

  const textarea = document.createElement('textarea');
  textarea.className = 'textarea-input';
  textarea.rows = options.rows ?? 4;
  textarea.value = value;
  if (options.placeholder) textarea.placeholder = options.placeholder;

  field.append(span, textarea);
  return { field, textarea };
}

/**
 * Creates a blur handler for drawer text inputs that:
 * - ignores focus transitions staying inside the drawer (drawer buttons/selects flush explicitly),
 * - defers flushing until after pointerup/click when a mouse/pointer click is in progress
 *   so rebuilding `boardSlot` during `mousedown`/`blur` never swallows clicks on board cards,
 * - flushes immediately on keyboard Tab blur outside the drawer.
 */
function createDrawerBlurHandler(
  body: HTMLElement,
  actions: EditorDrawerActions,
  flush: () => void,
): (event: FocusEvent) => void {
  let deferredScheduled = false;

  return (event: FocusEvent) => {
    const related = event.relatedTarget as Node | null;
    const drawer = body.closest('.editor-drawer');
    if (related && drawer?.contains(related)) {
      return;
    }

    if (actions.isPointerDown?.()) {
      if (deferredScheduled) return;
      deferredScheduled = true;
      const runAfterPointer = () => {
        setTimeout(() => {
          deferredScheduled = false;
          if (body.isConnected) {
            flush();
          }
        }, 0);
      };
      window.addEventListener('pointerup', runAfterPointer, { once: true, capture: true });
      window.addEventListener('pointercancel', runAfterPointer, { once: true, capture: true });
      return;
    }

    flush();
  };
}

function createDangerSection(
  triggerLabel: string,
  buildConfirmContent: (cancel: () => void) => HTMLElement,
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'drawer-section drawer-danger-section';

  function renderIdle(): void {
    section.replaceChildren();
    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.className = 'btn btn-ghost btn-sm btn-danger-text';
    triggerBtn.textContent = triggerLabel;
    triggerBtn.addEventListener('click', () => {
      section.replaceChildren(buildConfirmContent(renderIdle));
    });
    section.append(triggerBtn);
  }

  renderIdle();
  return section;
}

function renderMetaEditor(map: StoryMap, actions: EditorDrawerActions): SubEditorResult {
  const container = document.createElement('div');
  container.className = 'inspector-body';

  const form = document.createElement('form');
  form.className = 'drawer-form';

  const { field: titleField, input: titleInput } = createTextField('Map Title', map.meta.title, {
    required: true,
    placeholder: 'Project or story map name',
  });

  const { field: descField, textarea: descInput } = createTextareaField(
    'Description',
    map.meta.description ?? '',
    { placeholder: 'High-level project context or goals (optional)', rows: 3 },
  );

  const { field: prefixField, input: prefixInput } = createTextField(
    'Story ID Prefix',
    map.meta.storyIdPrefix,
    { required: true, placeholder: 'ST', monospace: true },
  );

  const prefixPreview = document.createElement('p');
  prefixPreview.className = 'form-hint';

  const updatePrefixPreview = () => {
    const normalized = normalizeStoryIdPrefix(prefixInput.value);
    const nextNum = computeNextStoryNumber(
      map.stories,
      normalized,
      normalized === map.meta.storyIdPrefix ? map.meta.nextStoryNumber : 1,
    );
    prefixPreview.textContent = `Next generated ID: ${formatStoryId(normalized, nextNum)}`;
  };
  updatePrefixPreview();
  prefixInput.addEventListener('input', updatePrefixPreview);

  let savedTitle = map.meta.title;
  let savedDesc = map.meta.description ?? '';
  let savedPrefix = map.meta.storyIdPrefix;

  const flushPendingEdits = () => {
    const nextTitle = titleInput.value.trim();
    const nextDesc = descInput.value.trim();
    const nextPrefix = normalizeStoryIdPrefix(prefixInput.value);

    const titleChanged = nextTitle.length > 0 && nextTitle !== savedTitle;
    const descChanged = nextDesc !== savedDesc;
    const prefixChanged = nextPrefix !== savedPrefix;

    if (!titleChanged && !descChanged && !prefixChanged) return;

    if (titleChanged) savedTitle = nextTitle;
    if (descChanged) savedDesc = nextDesc;
    if (prefixChanged) savedPrefix = nextPrefix;

    actions.onUpdateMeta({
      ...(titleChanged ? { title: nextTitle } : {}),
      ...(descChanged ? { description: nextDesc || null } : {}),
      ...(prefixChanged ? { storyIdPrefix: nextPrefix } : {}),
    });
  };

  const handleBlur = createDrawerBlurHandler(container, actions, flushPendingEdits);
  titleInput.addEventListener('blur', handleBlur);
  descInput.addEventListener('blur', handleBlur);
  prefixInput.addEventListener('blur', handleBlur);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Save Map Settings';

  form.append(titleField, descField, prefixField, prefixPreview, saveBtn);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.focus();
      return;
    }
    flushPendingEdits();
  });

  container.append(form);
  return { body: container, flushPendingEdits };
}

function renderStoryEditor(
  map: StoryMap,
  story: Story,
  actions: EditorDrawerActions,
  options: EditorDrawerOptions = {},
): SubEditorResult {
  const body = document.createElement('div');
  body.className = 'inspector-body';

  let savedTitle = story.title;
  let savedDesc = story.description ?? '';
  let savedCriteria = [...(story.acceptanceCriteria ?? [])];
  let draftCriteria = [...savedCriteria];

  // Forward-declared text inputs populated below
  const { field: titleField, input: titleInput } = createTextField('Title', story.title, {
    required: true,
    placeholder: 'Concise summary of user capability or outcome',
  });

  const { field: descField, textarea: descInput } = createTextareaField(
    'Description',
    story.description ?? '',
    { placeholder: 'Context, user intent, and background notes (optional)…', rows: 4 },
  );

  const newCriterionInput = document.createElement('input');
  newCriterionInput.type = 'text';
  newCriterionInput.className = 'text-input';
  newCriterionInput.placeholder = 'Add acceptance criterion…';
  newCriterionInput.setAttribute('aria-label', 'New acceptance criterion');

  const normalizeCriteriaList = (items: readonly string[]): string[] =>
    items.map((item) => item.trim()).filter((item) => item.length > 0);

  const criteriaEqual = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((val, idx) => val === b[idx]);

  const getPendingTextPatch = (): {
    title?: string;
    description?: string | null;
    acceptanceCriteria?: string[] | null;
  } => {
    const nextTitle = titleInput.value.trim();
    const nextDesc = descInput.value.trim();
    const pendingNewCriterion = newCriterionInput.value.trim();
    const combinedCriteria = pendingNewCriterion
      ? [...draftCriteria, pendingNewCriterion]
      : draftCriteria;
    const nextCriteria = normalizeCriteriaList(combinedCriteria);

    const patch: {
      title?: string;
      description?: string | null;
      acceptanceCriteria?: string[] | null;
    } = {};
    if (nextTitle.length > 0 && nextTitle !== savedTitle) {
      patch.title = nextTitle;
    }
    if (nextDesc !== savedDesc) {
      patch.description = nextDesc || null;
    }
    if (!criteriaEqual(nextCriteria, savedCriteria)) {
      patch.acceptanceCriteria = nextCriteria.length > 0 ? nextCriteria : null;
    }
    return patch;
  };

  const markTextSynced = (patch: {
    title?: string;
    description?: string | null;
    acceptanceCriteria?: string[] | null;
  }) => {
    if (patch.title !== undefined) savedTitle = patch.title;
    if (patch.description !== undefined) savedDesc = patch.description ?? '';
    if (patch.acceptanceCriteria !== undefined) {
      savedCriteria = patch.acceptanceCriteria ? [...patch.acceptanceCriteria] : [];
      draftCriteria = [...savedCriteria];
      newCriterionInput.value = '';
    }
  };

  const flushPendingEdits = () => {
    const patch = getPendingTextPatch();
    if (Object.keys(patch).length === 0) return;
    markTextSynced(patch);
    actions.onUpdateStory(story.id, patch);
  };

  // ID row + optional explicit ID override
  const idSection = document.createElement('div');
  idSection.className = 'drawer-id-section';

  const idRow = document.createElement('div');
  idRow.className = 'inspector-id-row';

  const idBadge = document.createElement('button');
  idBadge.type = 'button';
  idBadge.className = 'story-id-badge story-id-badge-lg';
  idBadge.textContent = story.id;
  idBadge.title = `Click to copy ${story.id}`;
  idBadge.addEventListener('click', () => actions.onCopyStoryId(story.id));

  const overrideToggle = document.createElement('button');
  overrideToggle.type = 'button';
  overrideToggle.className = 'btn btn-ghost btn-sm';
  overrideToggle.textContent = 'Override ID';

  idRow.append(idBadge, overrideToggle);
  idSection.append(idRow);

  const overrideSlot = document.createElement('div');
  overrideSlot.hidden = true;

  const overrideForm = document.createElement('form');
  overrideForm.className = 'inline-override-form';

  const idInput = document.createElement('input');
  idInput.type = 'text';
  idInput.className = 'text-input text-input-mono';
  idInput.value = story.id;
  idInput.setAttribute('aria-label', 'Override story ID');

  const applyIdBtn = document.createElement('button');
  applyIdBtn.type = 'submit';
  applyIdBtn.className = 'btn btn-secondary btn-sm';
  applyIdBtn.textContent = 'Apply';

  const idError = document.createElement('p');
  idError.className = 'form-error';
  idError.hidden = true;

  overrideForm.append(idInput, applyIdBtn);
  overrideForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const candidate = idInput.value.trim();
    if (candidate === story.id) {
      overrideSlot.hidden = true;
      idError.hidden = true;
      return;
    }
    if (!isValidEntityId(candidate)) {
      idError.textContent = 'ID must start with a letter/number and use only A-Z, 0-9, -, or _.';
      idError.hidden = false;
      return;
    }
    if (isEntityIdInUse(map, candidate, { kind: 'story', id: story.id })) {
      idError.textContent = `ID "${candidate}" is already used by another entity in this map.`;
      idError.hidden = false;
      return;
    }
    idError.hidden = true;
    overrideSlot.hidden = true;
    const textPatch = getPendingTextPatch();
    markTextSynced(textPatch);
    actions.onUpdateStory(story.id, { ...textPatch, id: candidate });
  });

  overrideToggle.addEventListener('click', () => {
    overrideSlot.hidden = !overrideSlot.hidden;
    if (!overrideSlot.hidden) {
      idInput.value = story.id;
      idError.hidden = true;
      idInput.focus();
      idInput.select();
    }
  });

  overrideSlot.append(overrideForm, idError);
  idSection.append(overrideSlot);
  body.append(idSection);

  // Title & Description form
  const form = document.createElement('form');
  form.className = 'drawer-form';

  const handleFieldBlur = createDrawerBlurHandler(body, actions, flushPendingEdits);
  titleInput.addEventListener('blur', handleFieldBlur);
  descInput.addEventListener('blur', handleFieldBlur);
  descInput.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      flushPendingEdits();
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!titleInput.value.trim()) {
      titleInput.focus();
      return;
    }
    flushPendingEdits();
  });

  const saveTextBtn = document.createElement('button');
  saveTextBtn.type = 'submit';
  saveTextBtn.className = 'btn btn-secondary btn-sm';
  saveTextBtn.textContent = 'Save text changes';

  form.append(titleField, descField, saveTextBtn);
  body.append(form);

  // Dedicated Acceptance Criteria list editor
  const criteriaSection = document.createElement('section');
  criteriaSection.className = 'drawer-section';

  const criteriaHeader = document.createElement('div');
  criteriaHeader.className = 'drawer-section-header';

  const criteriaHeading = document.createElement('h3');
  criteriaHeading.textContent = 'Acceptance Criteria';

  const criteriaCountPill = document.createElement('span');
  criteriaCountPill.className = 'count-pill';
  criteriaCountPill.textContent = String(draftCriteria.length);

  criteriaHeader.append(criteriaHeading, criteriaCountPill);
  criteriaSection.append(criteriaHeader);

  const criteriaList = document.createElement('ul');
  criteriaList.className = 'criteria-list';

  function commitCriteriaChange(
    nextList: string[],
    commitOptions?: { refocusNewCriterion?: boolean },
  ): void {
    draftCriteria = [...nextList];
    const normalized = normalizeCriteriaList(draftCriteria);
    const textPatch = getPendingTextPatch();
    textPatch.acceptanceCriteria = normalized.length > 0 ? normalized : null;
    markTextSynced(textPatch);
    actions.onUpdateStory(story.id, textPatch, commitOptions);
  }

  function renderCriteriaRows(): void {
    criteriaList.replaceChildren();
    criteriaCountPill.textContent = String(draftCriteria.length);

    if (draftCriteria.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'criteria-empty';
      empty.textContent = 'No acceptance criteria yet. Add verifiable outcomes below.';
      criteriaList.append(empty);
      return;
    }

    draftCriteria.forEach((criterion, index) => {
      const row = document.createElement('li');
      row.className = 'criteria-item';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'text-input criteria-input';
      input.value = criterion;
      input.setAttribute('aria-label', `Acceptance criterion ${index + 1}`);
      input.addEventListener('input', () => {
        draftCriteria[index] = input.value;
      });
      input.addEventListener('blur', handleFieldBlur);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          flushPendingEdits();
        }
      });

      const controls = document.createElement('div');
      controls.className = 'criteria-item-controls';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-ghost btn-xs';
      upBtn.textContent = '↑';
      upBtn.title = 'Move criterion up';
      upBtn.setAttribute('aria-label', `Move criterion ${index + 1} up`);
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => {
        const next = [...draftCriteria];
        const [moved] = next.splice(index, 1);
        if (moved !== undefined) next.splice(index - 1, 0, moved);
        commitCriteriaChange(next);
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-ghost btn-xs';
      downBtn.textContent = '↓';
      downBtn.title = 'Move criterion down';
      downBtn.setAttribute('aria-label', `Move criterion ${index + 1} down`);
      downBtn.disabled = index === draftCriteria.length - 1;
      downBtn.addEventListener('click', () => {
        const next = [...draftCriteria];
        const [moved] = next.splice(index, 1);
        if (moved !== undefined) next.splice(index + 1, 0, moved);
        commitCriteriaChange(next);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-ghost btn-xs btn-danger-text';
      removeBtn.textContent = '×';
      removeBtn.title = 'Remove criterion';
      removeBtn.setAttribute('aria-label', `Remove criterion ${index + 1}`);
      removeBtn.addEventListener('click', () => {
        const next = draftCriteria.filter((_, idx) => idx !== index);
        commitCriteriaChange(next);
      });

      controls.append(upBtn, downBtn, removeBtn);
      row.append(input, controls);
      criteriaList.append(row);
    });
  }

  renderCriteriaRows();
  criteriaSection.append(criteriaList);

  const addCriterionForm = document.createElement('form');
  addCriterionForm.className = 'inline-override-form';

  newCriterionInput.addEventListener('blur', handleFieldBlur);

  const addCriterionBtn = document.createElement('button');
  addCriterionBtn.type = 'submit';
  addCriterionBtn.className = 'btn btn-secondary btn-sm';
  addCriterionBtn.textContent = '+ Add';

  addCriterionForm.append(newCriterionInput, addCriterionBtn);
  addCriterionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = newCriterionInput.value.trim();
    if (!value) {
      newCriterionInput.focus();
      return;
    }
    newCriterionInput.value = '';
    commitCriteriaChange([...draftCriteria, value], { refocusNewCriterion: true });
  });

  if (options.focusNewCriterion) {
    queueMicrotask(() => newCriterionInput.focus());
  }

  criteriaSection.append(addCriterionForm);
  body.append(criteriaSection);

  // Placement selectors
  const placementSection = document.createElement('section');
  placementSection.className = 'drawer-section';
  const placementHeading = document.createElement('h3');
  placementHeading.textContent = 'Placement';

  const placementGrid = document.createElement('div');
  placementGrid.className = 'drawer-two-col';

  const stepField = document.createElement('label');
  stepField.className = 'form-field';
  const stepLabel = document.createElement('span');
  stepLabel.textContent = 'Backbone Step';
  const stepSelect = document.createElement('select');
  stepSelect.className = 'select-input select-full';

  const stepExists = map.steps.some((s) => s.id === story.stepId);
  if (!stepExists) {
    const missingOpt = document.createElement('option');
    missingOpt.value = story.stepId;
    missingOpt.textContent = `⚠ Missing (${story.stepId || 'none'})`;
    stepSelect.append(missingOpt);
  }
  for (const step of map.steps) {
    const opt = document.createElement('option');
    opt.value = step.id;
    opt.textContent = `${step.title} (${step.id})`;
    stepSelect.append(opt);
  }
  stepSelect.value = story.stepId;
  stepSelect.addEventListener('change', () => {
    if (stepSelect.value !== story.stepId) {
      const textPatch = getPendingTextPatch();
      markTextSynced(textPatch);
      actions.onUpdateStory(story.id, { ...textPatch, stepId: stepSelect.value });
    }
  });
  stepField.append(stepLabel, stepSelect);

  const releaseField = document.createElement('label');
  releaseField.className = 'form-field';
  const releaseLabel = document.createElement('span');
  releaseLabel.textContent = 'Release Slice';
  const releaseSelect = document.createElement('select');
  releaseSelect.className = 'select-input select-full';

  const releaseExists = map.releases.some((r) => r.id === story.releaseId);
  if (!releaseExists) {
    const missingOpt = document.createElement('option');
    missingOpt.value = story.releaseId;
    missingOpt.textContent = `⚠ Missing (${story.releaseId || 'none'})`;
    releaseSelect.append(missingOpt);
  }
  for (const release of map.releases) {
    const opt = document.createElement('option');
    opt.value = release.id;
    opt.textContent = `${release.title} (${release.id})`;
    releaseSelect.append(opt);
  }
  releaseSelect.value = story.releaseId;
  releaseSelect.addEventListener('change', () => {
    if (releaseSelect.value !== story.releaseId) {
      const textPatch = getPendingTextPatch();
      markTextSynced(textPatch);
      actions.onUpdateStory(story.id, { ...textPatch, releaseId: releaseSelect.value });
    }
  });
  releaseField.append(releaseLabel, releaseSelect);

  placementGrid.append(stepField, releaseField);
  placementSection.append(placementHeading, placementGrid);

  // Keyboard-accessible move controls
  const stepIndex = map.steps.findIndex((s) => s.id === story.stepId);
  const releaseIndex = map.releases.findIndex((r) => r.id === story.releaseId);
  const cellStories = getStoriesInCell(map, story.stepId, story.releaseId);
  const indexInCell = cellStories.findIndex((s) => s.id === story.id);
  const isOrphan = stepIndex === -1 || releaseIndex === -1;

  const moveRow = document.createElement('div');
  moveRow.className = 'move-controls-grid';

  const makeMoveBtn = (label: string, title: string, disabled: boolean, onClick: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.textContent = label;
    btn.title = title;
    btn.disabled = disabled;
    btn.addEventListener('click', () => {
      flushPendingEdits();
      onClick();
    });
    return btn;
  };

  moveRow.append(
    makeMoveBtn(
      '↑ Priority Up',
      'Move story higher in this cell',
      isOrphan || indexInCell <= 0,
      () => actions.onMoveStory(story.id, story.stepId, story.releaseId, indexInCell - 1),
    ),
    makeMoveBtn(
      '↓ Priority Down',
      'Move story lower in this cell',
      isOrphan || indexInCell === -1 || indexInCell >= cellStories.length - 1,
      () => actions.onMoveStory(story.id, story.stepId, story.releaseId, indexInCell + 1),
    ),
    makeMoveBtn(
      '← Prev Step',
      'Move story to previous backbone step',
      isOrphan || stepIndex <= 0,
      () => actions.onMoveStory(story.id, map.steps[stepIndex - 1]!.id, story.releaseId),
    ),
    makeMoveBtn(
      '→ Next Step',
      'Move story to next backbone step',
      isOrphan || stepIndex >= map.steps.length - 1,
      () => actions.onMoveStory(story.id, map.steps[stepIndex + 1]!.id, story.releaseId),
    ),
    makeMoveBtn(
      '⇑ Earlier Release',
      'Move story up to previous release slice',
      isOrphan || releaseIndex <= 0,
      () => actions.onMoveStory(story.id, story.stepId, map.releases[releaseIndex - 1]!.id),
    ),
    makeMoveBtn(
      '⇓ Later Release',
      'Move story down to next release slice',
      isOrphan || releaseIndex >= map.releases.length - 1,
      () => actions.onMoveStory(story.id, story.stepId, map.releases[releaseIndex + 1]!.id),
    ),
  );

  placementSection.append(moveRow);
  body.append(placementSection);

  // Personas multi-select chip picker + quick create shortcut
  const personaSection = document.createElement('section');
  personaSection.className = 'drawer-section';

  const personaHeaderRow = document.createElement('div');
  personaHeaderRow.className = 'drawer-section-header';

  const personaHeading = document.createElement('h3');
  personaHeading.textContent = 'Personas';

  const managePersonasBtn = document.createElement('button');
  managePersonasBtn.type = 'button';
  managePersonasBtn.className = 'btn btn-ghost btn-sm';
  managePersonasBtn.textContent = 'Manage…';
  managePersonasBtn.addEventListener('click', () => {
    flushPendingEdits();
    actions.onOpenPersonaManager();
  });

  personaHeaderRow.append(personaHeading, managePersonasBtn);
  personaSection.append(personaHeaderRow);

  const currentPersonaIds = story.personaIds ?? [];
  const definedPersonaMap = new Map<string, Persona>(map.personas.map((p) => [p.id, p]));

  const pickerRow = document.createElement('div');
  pickerRow.className = 'persona-picker-list';

  for (const persona of map.personas) {
    const assigned = currentPersonaIds.includes(persona.id);
    const chipBtn = document.createElement('button');
    chipBtn.type = 'button';
    chipBtn.className = 'persona-toggle-chip';
    chipBtn.setAttribute('aria-pressed', String(assigned));
    if (assigned) chipBtn.classList.add('selected');
    if (persona.color && SAFE_HEX_COLOR.test(persona.color)) {
      chipBtn.style.setProperty('--persona-color', persona.color);
    }

    const dot = document.createElement('span');
    dot.className = 'persona-dot';
    const label = document.createElement('span');
    label.textContent = persona.name;
    chipBtn.append(dot, label);

    chipBtn.addEventListener('click', () => {
      const nextIds = assigned
        ? currentPersonaIds.filter((pid) => pid !== persona.id)
        : [...currentPersonaIds, persona.id];
      const textPatch = getPendingTextPatch();
      markTextSynced(textPatch);
      actions.onUpdateStory(story.id, {
        ...textPatch,
        personaIds: nextIds.length > 0 ? nextIds : null,
      });
    });

    pickerRow.append(chipBtn);
  }

  // Unresolved persona IDs on this story (one-click clear)
  const unresolvedIds = currentPersonaIds.filter((pid) => !definedPersonaMap.has(pid));
  for (const missingId of unresolvedIds) {
    const badBtn = document.createElement('button');
    badBtn.type = 'button';
    badBtn.className = 'persona-toggle-chip persona-chip-unresolved';
    badBtn.title = `Unresolved persona "${missingId}" — click to remove`;
    badBtn.textContent = `? ${missingId} ×`;
    badBtn.addEventListener('click', () => {
      const nextIds = currentPersonaIds.filter((pid) => pid !== missingId);
      const textPatch = getPendingTextPatch();
      markTextSynced(textPatch);
      actions.onUpdateStory(story.id, {
        ...textPatch,
        personaIds: nextIds.length > 0 ? nextIds : null,
      });
    });
    pickerRow.append(badBtn);
  }

  if (map.personas.length === 0 && unresolvedIds.length === 0) {
    const none = document.createElement('p');
    none.className = 'inspector-muted';
    none.textContent = 'No personas defined yet. Create one below.';
    personaSection.append(none);
  } else {
    personaSection.append(pickerRow);
  }

  // Quick-add persona right on the spot
  const quickPersonaForm = document.createElement('form');
  quickPersonaForm.className = 'inline-override-form';

  const quickPersonaInput = document.createElement('input');
  quickPersonaInput.type = 'text';
  quickPersonaInput.className = 'text-input';
  quickPersonaInput.placeholder = 'New persona name…';
  quickPersonaInput.setAttribute('aria-label', 'Create and assign new persona');

  const quickPersonaBtn = document.createElement('button');
  quickPersonaBtn.type = 'submit';
  quickPersonaBtn.className = 'btn btn-secondary btn-sm';
  quickPersonaBtn.textContent = '+ Add';

  quickPersonaForm.append(quickPersonaInput, quickPersonaBtn);
  quickPersonaForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = quickPersonaInput.value.trim();
    if (!name) {
      quickPersonaInput.focus();
      return;
    }
    quickPersonaInput.value = '';
    flushPendingEdits();
    actions.onQuickCreatePersonaForStory(story.id, name);
  });

  personaSection.append(quickPersonaForm);
  body.append(personaSection);

  // Safe Delete Story
  body.append(
    createDangerSection('Delete Story', (cancel) => {
      const box = document.createElement('div');
      box.className = 'danger-confirm-box';

      const msg = document.createElement('p');
      msg.textContent = `Delete story ${story.id}? Its ID will not be reused.`;

      const row = document.createElement('div');
      row.className = 'form-actions';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-danger btn-sm';
      confirmBtn.textContent = 'Delete story';
      confirmBtn.addEventListener('click', () => actions.onDeleteStory(story.id));

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', cancel);

      row.append(confirmBtn, cancelBtn);
      box.append(msg, row);
      return box;
    }),
  );

  return { body, flushPendingEdits };
}

function renderStepEditor(
  map: StoryMap,
  stepId: string,
  actions: EditorDrawerActions,
): SubEditorResult | null {
  const stepIndex = map.steps.findIndex((s) => s.id === stepId);
  const step = map.steps[stepIndex];
  if (!step) return null;

  const body = document.createElement('div');
  body.className = 'inspector-body';

  const idBadge = document.createElement('code');
  idBadge.className = 'entity-id-badge';
  idBadge.textContent = step.id;
  body.append(idBadge);

  const form = document.createElement('form');
  form.className = 'drawer-form';

  const { field: titleField, input: titleInput } = createTextField('Step Title', step.title, {
    required: true,
  });
  const { field: descField, textarea: descInput } = createTextareaField(
    'Description',
    step.description ?? '',
    { placeholder: 'Optional description of this journey step', rows: 3 },
  );

  let savedTitle = step.title;
  let savedDesc = step.description ?? '';

  const getPendingTextPatch = (): { title?: string; description?: string | null } => {
    const nextTitle = titleInput.value.trim();
    const nextDesc = descInput.value.trim();
    const patch: { title?: string; description?: string | null } = {};
    if (nextTitle.length > 0 && nextTitle !== savedTitle) {
      patch.title = nextTitle;
    }
    if (nextDesc !== savedDesc) {
      patch.description = nextDesc || null;
    }
    return patch;
  };

  const markTextSynced = (patch: { title?: string; description?: string | null }) => {
    if (patch.title !== undefined) savedTitle = patch.title;
    if (patch.description !== undefined) savedDesc = patch.description ?? '';
  };

  const flushPendingEdits = () => {
    const patch = getPendingTextPatch();
    if (Object.keys(patch).length === 0) return;
    markTextSynced(patch);
    actions.onUpdateStep(step.id, patch);
  };

  const actField = document.createElement('label');
  actField.className = 'form-field';
  const actLabel = document.createElement('span');
  actLabel.textContent = 'Activity Group';
  const actSelect = document.createElement('select');
  actSelect.className = 'select-input select-full';

  const ungroupedOpt = document.createElement('option');
  ungroupedOpt.value = '';
  ungroupedOpt.textContent = 'Ungrouped';
  actSelect.append(ungroupedOpt);

  if (step.activityId && !map.activities.some((a) => a.id === step.activityId)) {
    const missingOpt = document.createElement('option');
    missingOpt.value = step.activityId;
    missingOpt.textContent = `⚠ Missing (${step.activityId})`;
    actSelect.append(missingOpt);
  }
  for (const activity of map.activities) {
    const opt = document.createElement('option');
    opt.value = activity.id;
    opt.textContent = `${activity.title} (${activity.id})`;
    actSelect.append(opt);
  }
  actSelect.value = step.activityId ?? '';
  actSelect.addEventListener('change', () => {
    const textPatch = getPendingTextPatch();
    markTextSynced(textPatch);
    actions.onUpdateStep(step.id, { ...textPatch, activityId: actSelect.value || null });
  });
  actField.append(actLabel, actSelect);

  const handleStepBlur = createDrawerBlurHandler(body, actions, flushPendingEdits);
  titleInput.addEventListener('blur', handleStepBlur);
  descInput.addEventListener('blur', handleStepBlur);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-secondary btn-sm';
  saveBtn.textContent = 'Save changes';

  form.append(titleField, descField, actField, saveBtn);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!titleInput.value.trim()) {
      titleInput.focus();
      return;
    }
    flushPendingEdits();
  });
  body.append(form);

  // Reorder controls
  const orderSection = document.createElement('section');
  orderSection.className = 'drawer-section';
  const orderHeading = document.createElement('h3');
  orderHeading.textContent = 'Reorder Step';

  const orderRow = document.createElement('div');
  orderRow.className = 'form-actions';

  const leftBtn = document.createElement('button');
  leftBtn.type = 'button';
  leftBtn.className = 'btn btn-secondary btn-sm';
  leftBtn.textContent = '← Move Left';
  leftBtn.disabled = stepIndex <= 0;
  leftBtn.addEventListener('click', () => {
    flushPendingEdits();
    actions.onMoveStep(step.id, stepIndex - 1);
  });

  const rightBtn = document.createElement('button');
  rightBtn.type = 'button';
  rightBtn.className = 'btn btn-secondary btn-sm';
  rightBtn.textContent = '→ Move Right';
  rightBtn.disabled = stepIndex >= map.steps.length - 1;
  rightBtn.addEventListener('click', () => {
    flushPendingEdits();
    actions.onMoveStep(step.id, stepIndex + 1);
  });

  orderRow.append(leftBtn, rightBtn);
  orderSection.append(orderHeading, orderRow);
  body.append(orderSection);

  // Safe Delete with reassignment option
  const stepStories = map.stories.filter((s) => s.stepId === step.id);
  const otherSteps = map.steps.filter((s) => s.id !== step.id);

  body.append(
    createDangerSection('Delete Step', (cancel) => {
      const box = document.createElement('div');
      box.className = 'danger-confirm-box';

      const msg = document.createElement('p');
      msg.textContent =
        stepStories.length > 0
          ? `Step "${step.title}" contains ${stepStories.length} ${stepStories.length === 1 ? 'story' : 'stories'}. Choose what to do with them:`
          : `Delete backbone step "${step.title}"?`;
      box.append(msg);

      let mode: 'reassign' | 'delete' = otherSteps.length > 0 ? 'reassign' : 'delete';
      let targetStepId = otherSteps[0]?.id;

      if (stepStories.length > 0 && otherSteps.length > 0) {
        const modeSelect = document.createElement('select');
        modeSelect.className = 'select-input select-full';

        for (const other of otherSteps) {
          const opt = document.createElement('option');
          opt.value = `reassign:${other.id}`;
          opt.textContent = `Reassign ${stepStories.length} stories to "${other.title}" (${other.id})`;
          modeSelect.append(opt);
        }

        const deleteOpt = document.createElement('option');
        deleteOpt.value = 'delete';
        deleteOpt.textContent = `Delete ${stepStories.length} ${stepStories.length === 1 ? 'story' : 'stories'} permanently`;
        modeSelect.append(deleteOpt);

        modeSelect.addEventListener('change', () => {
          if (modeSelect.value === 'delete') {
            mode = 'delete';
            targetStepId = undefined;
          } else {
            mode = 'reassign';
            targetStepId = modeSelect.value.replace(/^reassign:/, '');
          }
        });
        box.append(modeSelect);
      }

      const row = document.createElement('div');
      row.className = 'form-actions';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-danger btn-sm';
      confirmBtn.textContent = 'Confirm Delete';
      confirmBtn.addEventListener('click', () => {
        actions.onDeleteStep(step.id, mode === 'reassign' ? targetStepId : undefined);
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', cancel);

      row.append(confirmBtn, cancelBtn);
      box.append(row);
      return box;
    }),
  );

  return { body, flushPendingEdits };
}

function renderReleaseEditor(
  map: StoryMap,
  releaseId: string,
  actions: EditorDrawerActions,
): SubEditorResult | null {
  const releaseIndex = map.releases.findIndex((r) => r.id === releaseId);
  const release = map.releases[releaseIndex];
  if (!release) return null;

  const body = document.createElement('div');
  body.className = 'inspector-body';

  const idBadge = document.createElement('code');
  idBadge.className = 'entity-id-badge';
  idBadge.textContent = release.id;
  body.append(idBadge);

  const form = document.createElement('form');
  form.className = 'drawer-form';

  const { field: titleField, input: titleInput } = createTextField('Release Title', release.title, {
    required: true,
  });
  const { field: descField, textarea: descInput } = createTextareaField(
    'Description',
    release.description ?? '',
    { placeholder: 'Release goals or milestone notes (optional)', rows: 3 },
  );

  let savedTitle = release.title;
  let savedDesc = release.description ?? '';
  const initialColor = getEffectiveReleaseColor(release, releaseIndex);
  let savedColor = initialColor.toLowerCase();

  const colorField = document.createElement('div');
  colorField.className = 'form-field';
  const colorLabel = document.createElement('span');
  colorLabel.textContent = 'Accent Color';

  const flushPendingEdits = () => {
    const nextTitle = titleInput.value.trim();
    const nextDesc = descInput.value.trim();
    const titleChanged = nextTitle.length > 0 && nextTitle !== savedTitle;
    const descChanged = nextDesc !== savedDesc;
    if (!titleChanged && !descChanged) return;
    if (titleChanged) savedTitle = nextTitle;
    if (descChanged) savedDesc = nextDesc;
    actions.onUpdateRelease(release.id, {
      ...(titleChanged ? { title: nextTitle } : {}),
      ...(descChanged ? { description: nextDesc || null } : {}),
    });
  };

  const colorPicker = createColorPicker(
    initialColor,
    (color) => {
      const normalizedColor = color.toLowerCase();
      const colorChanged = normalizedColor !== savedColor;
      const nextTitle = titleInput.value.trim();
      const nextDesc = descInput.value.trim();
      const titleChanged = nextTitle.length > 0 && nextTitle !== savedTitle;
      const descChanged = nextDesc !== savedDesc;
      if (!titleChanged && !descChanged && !colorChanged) return;
      if (titleChanged) savedTitle = nextTitle;
      if (descChanged) savedDesc = nextDesc;
      if (colorChanged) savedColor = normalizedColor;
      actions.onUpdateRelease(release.id, {
        ...(titleChanged ? { title: nextTitle } : {}),
        ...(descChanged ? { description: nextDesc || null } : {}),
        ...(colorChanged ? { color } : {}),
      });
    },
    { palette: RELEASE_COLOR_PALETTE, ariaLabel: 'Custom release color' },
  );
  colorField.append(colorLabel, colorPicker.element);

  const handleReleaseBlur = createDrawerBlurHandler(body, actions, flushPendingEdits);
  titleInput.addEventListener('blur', handleReleaseBlur);
  descInput.addEventListener('blur', handleReleaseBlur);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-secondary btn-sm';
  saveBtn.textContent = 'Save changes';

  form.append(titleField, descField, colorField, saveBtn);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!titleInput.value.trim()) {
      titleInput.focus();
      return;
    }
    flushPendingEdits();
  });
  body.append(form);

  // Reorder controls
  const orderSection = document.createElement('section');
  orderSection.className = 'drawer-section';
  const orderHeading = document.createElement('h3');
  orderHeading.textContent = 'Reorder Release';

  const orderRow = document.createElement('div');
  orderRow.className = 'form-actions';

  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'btn btn-secondary btn-sm';
  upBtn.textContent = '↑ Move Up';
  upBtn.disabled = releaseIndex <= 0;
  upBtn.addEventListener('click', () => {
    flushPendingEdits();
    actions.onMoveRelease(release.id, releaseIndex - 1);
  });

  const downBtn = document.createElement('button');
  downBtn.type = 'button';
  downBtn.className = 'btn btn-secondary btn-sm';
  downBtn.textContent = '↓ Move Down';
  downBtn.disabled = releaseIndex >= map.releases.length - 1;
  downBtn.addEventListener('click', () => {
    flushPendingEdits();
    actions.onMoveRelease(release.id, releaseIndex + 1);
  });

  orderRow.append(upBtn, downBtn);
  orderSection.append(orderHeading, orderRow);
  body.append(orderSection);

  // Safe Delete with reassignment option
  const releaseStories = map.stories.filter((s) => s.releaseId === release.id);
  const otherReleases = map.releases.filter((r) => r.id !== release.id);

  body.append(
    createDangerSection('Delete Release', (cancel) => {
      const box = document.createElement('div');
      box.className = 'danger-confirm-box';

      const msg = document.createElement('p');
      msg.textContent =
        releaseStories.length > 0
          ? `Release "${release.title}" contains ${releaseStories.length} ${releaseStories.length === 1 ? 'story' : 'stories'}. Choose what to do with them:`
          : `Delete release slice "${release.title}"?`;
      box.append(msg);

      let mode: 'reassign' | 'delete' = otherReleases.length > 0 ? 'reassign' : 'delete';
      let targetReleaseId = otherReleases[0]?.id;

      if (releaseStories.length > 0 && otherReleases.length > 0) {
        const modeSelect = document.createElement('select');
        modeSelect.className = 'select-input select-full';

        for (const other of otherReleases) {
          const opt = document.createElement('option');
          opt.value = `reassign:${other.id}`;
          opt.textContent = `Reassign ${releaseStories.length} stories to "${other.title}" (${other.id})`;
          modeSelect.append(opt);
        }

        const deleteOpt = document.createElement('option');
        deleteOpt.value = 'delete';
        deleteOpt.textContent = `Delete ${releaseStories.length} ${releaseStories.length === 1 ? 'story' : 'stories'} permanently`;
        modeSelect.append(deleteOpt);

        modeSelect.addEventListener('change', () => {
          if (modeSelect.value === 'delete') {
            mode = 'delete';
            targetReleaseId = undefined;
          } else {
            mode = 'reassign';
            targetReleaseId = modeSelect.value.replace(/^reassign:/, '');
          }
        });
        box.append(modeSelect);
      }

      const row = document.createElement('div');
      row.className = 'form-actions';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-danger btn-sm';
      confirmBtn.textContent = 'Confirm Delete';
      confirmBtn.addEventListener('click', () => {
        actions.onDeleteRelease(release.id, mode === 'reassign' ? targetReleaseId : undefined);
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', cancel);

      row.append(confirmBtn, cancelBtn);
      box.append(row);
      return box;
    }),
  );

  return { body, flushPendingEdits };
}

function renderActivityEditor(
  map: StoryMap,
  activityId: string,
  actions: EditorDrawerActions,
): SubEditorResult | null {
  const activityIndex = map.activities.findIndex((a) => a.id === activityId);
  const activity = map.activities[activityIndex];
  if (!activity) return null;

  const body = document.createElement('div');
  body.className = 'inspector-body';

  const idBadge = document.createElement('code');
  idBadge.className = 'entity-id-badge';
  idBadge.textContent = activity.id;
  body.append(idBadge);

  const form = document.createElement('form');
  form.className = 'drawer-form';

  const { field: titleField, input: titleInput } = createTextField(
    'Activity Title',
    activity.title,
    { required: true },
  );
  const { field: descField, textarea: descInput } = createTextareaField(
    'Description',
    activity.description ?? '',
    { placeholder: 'Optional description of this high-level user goal', rows: 3 },
  );

  let savedTitle = activity.title;
  let savedDesc = activity.description ?? '';

  const flushPendingEdits = () => {
    const nextTitle = titleInput.value.trim();
    const nextDesc = descInput.value.trim();
    const titleChanged = nextTitle.length > 0 && nextTitle !== savedTitle;
    const descChanged = nextDesc !== savedDesc;
    if (!titleChanged && !descChanged) return;
    if (titleChanged) savedTitle = nextTitle;
    if (descChanged) savedDesc = nextDesc;
    actions.onUpdateActivity(activity.id, {
      ...(titleChanged ? { title: nextTitle } : {}),
      ...(descChanged ? { description: nextDesc || null } : {}),
    });
  };

  const handleActivityBlur = createDrawerBlurHandler(body, actions, flushPendingEdits);
  titleInput.addEventListener('blur', handleActivityBlur);
  descInput.addEventListener('blur', handleActivityBlur);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-secondary btn-sm';
  saveBtn.textContent = 'Save changes';

  form.append(titleField, descField, saveBtn);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!titleInput.value.trim()) {
      titleInput.focus();
      return;
    }
    flushPendingEdits();
  });
  body.append(form);

  const groupedCount = map.steps.filter((s) => s.activityId === activity.id).length;
  const info = document.createElement('p');
  info.className = 'inspector-muted';
  info.textContent = `Groups ${groupedCount} backbone ${groupedCount === 1 ? 'step' : 'steps'}. Assign steps to this activity by clicking a step header.`;
  body.append(info);

  if (map.activities.length > 1) {
    const orderSection = document.createElement('section');
    orderSection.className = 'drawer-section';
    const orderHeading = document.createElement('h3');
    orderHeading.textContent = 'Reorder Activity';

    const orderRow = document.createElement('div');
    orderRow.className = 'form-actions';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'btn btn-secondary btn-sm';
    upBtn.textContent = '↑ Move Up';
    upBtn.disabled = activityIndex <= 0;
    upBtn.addEventListener('click', () => {
      flushPendingEdits();
      actions.onReorderActivities(activityIndex, activityIndex - 1);
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'btn btn-secondary btn-sm';
    downBtn.textContent = '↓ Move Down';
    downBtn.disabled = activityIndex >= map.activities.length - 1;
    downBtn.addEventListener('click', () => {
      flushPendingEdits();
      actions.onReorderActivities(activityIndex, activityIndex + 1);
    });

    orderRow.append(upBtn, downBtn);
    orderSection.append(orderHeading, orderRow);
    body.append(orderSection);
  }

  body.append(
    createDangerSection('Delete Activity', (cancel) => {
      const box = document.createElement('div');
      box.className = 'danger-confirm-box';

      const msg = document.createElement('p');
      msg.textContent =
        groupedCount > 0
          ? `Delete activity "${activity.title}"? Its ${groupedCount} ${groupedCount === 1 ? 'step' : 'steps'} will become ungrouped (no stories are deleted).`
          : `Delete activity "${activity.title}"?`;

      const row = document.createElement('div');
      row.className = 'form-actions';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-danger btn-sm';
      confirmBtn.textContent = 'Delete activity';
      confirmBtn.addEventListener('click', () => actions.onDeleteActivity(activity.id));

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', cancel);

      row.append(confirmBtn, cancelBtn);
      box.append(msg, row);
      return box;
    }),
  );

  return { body, flushPendingEdits };
}

export function renderEditorDrawer(
  map: StoryMap,
  selected: SelectedEntity,
  actions: EditorDrawerActions,
  options: EditorDrawerOptions = {},
): EditorDrawerHandle | null {
  let headingText = '';
  let result: SubEditorResult | null = null;

  if (selected.kind === 'meta') {
    headingText = 'Map Settings';
    result = renderMetaEditor(map, actions);
  } else if (selected.kind === 'story') {
    const story = map.stories.find((s) => s.id === selected.id);
    if (!story) return null;
    headingText = 'Edit Story';
    result = renderStoryEditor(map, story, actions, options);
  } else if (selected.kind === 'step') {
    headingText = 'Edit Backbone Step';
    result = renderStepEditor(map, selected.id, actions);
  } else if (selected.kind === 'release') {
    headingText = 'Edit Release Slice';
    result = renderReleaseEditor(map, selected.id, actions);
  } else if (selected.kind === 'activity') {
    headingText = 'Edit Activity';
    result = renderActivityEditor(map, selected.id, actions);
  } else {
    return null;
  }

  if (!result) return null;

  const { body, flushPendingEdits } = result;

  const aside = document.createElement('aside');
  aside.className = 'inspector-drawer editor-drawer';
  aside.setAttribute('aria-label', headingText);

  const header = document.createElement('div');
  header.className = 'inspector-header';

  const kindLabel = document.createElement('span');
  kindLabel.className = 'inspector-kind';
  kindLabel.textContent = headingText;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.textContent = '× Close';
  closeBtn.addEventListener('click', () => {
    flushPendingEdits();
    actions.onClose();
  });

  header.append(kindLabel, closeBtn);
  aside.append(header, body);

  return {
    element: aside,
    flushPendingEdits,
  };
}
