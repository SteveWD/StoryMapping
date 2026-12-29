import type { Activity, EntityKind, Step, Story, StoryMap } from '../model/types';
import { getEffectiveReleaseColor } from '../model/defaults';
import { getOrphanStories, getStoriesInCell } from '../model/operations';
import {
  hasActiveFilters,
  storyMatchesFilters,
  UNASSIGNED_PERSONA_FILTER,
  type AppState,
  type QuickAddTarget,
} from '../state/store';
import { renderStoryCard } from './card';
import type { DragDropManager } from './dragDrop';

const SAFE_HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const DEFAULT_PERSONA_DOT_COLOR = '#64748b';

export interface BoardActions {
  onSelectEntity: (kind: EntityKind, id: string) => void;
  onCopyStoryId: (storyId: string) => void;
  onToggleReleaseCollapsed: (releaseId: string) => void;
  onPersonaFilterChange: (personaId: string | null) => void;
  onSetQuickAdd: (target: QuickAddTarget | null) => void;
  onQuickAddStory: (stepId: string, releaseId: string, title: string) => void;
  onQuickAddStep: (title: string, activityId?: string) => void;
  onQuickAddRelease: (title: string) => void;
  onQuickAddActivity: (title: string) => void;
  onReassignOrphanStory: (storyId: string, stepId: string, releaseId: string) => void;
  onReassignAllOrphans: () => void;
  onOpenFile: () => void;
  onLoadSample: () => void;
}

interface ActivityRun {
  activity: Activity | null;
  danglingActivityId: string | null;
  span: number;
}

function buildActivityRuns(steps: readonly Step[], activities: readonly Activity[]): ActivityRun[] {
  const activitiesById = new Map(activities.map((a) => [a.id, a]));
  const runs: ActivityRun[] = [];

  for (const step of steps) {
    const rawId = step.activityId?.trim() || null;
    const activity = rawId ? (activitiesById.get(rawId) ?? null) : null;
    const danglingActivityId = rawId && !activity ? rawId : null;

    const prev = runs[runs.length - 1];
    if (
      prev &&
      prev.activity?.id === activity?.id &&
      prev.danglingActivityId === danglingActivityId
    ) {
      prev.span += 1;
    } else {
      runs.push({ activity, danglingActivityId, span: 1 });
    }
  }

  return runs;
}

function formatOrphanReason(story: Story, map: StoryMap): string {
  const stepExists = map.steps.some((s) => s.id === story.stepId);
  const releaseExists = map.releases.some((r) => r.id === story.releaseId);

  const missing: string[] = [];
  if (!stepExists) missing.push(`step "${story.stepId || 'none'}"`);
  if (!releaseExists) missing.push(`release "${story.releaseId || 'none'}"`);
  return `Unresolved ${missing.join(' & ')}`;
}

function createInlineQuickAddForm(options: {
  placeholder: string;
  submitLabel?: string;
  hintText?: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}): HTMLFormElement {
  const form = document.createElement('form');
  form.className = 'quick-add-form';
  form.addEventListener('click', (event) => event.stopPropagation());

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'quick-add-input';
  input.placeholder = options.placeholder;
  input.setAttribute('aria-label', options.placeholder);

  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      options.onCancel();
    }
  });

  const controls = document.createElement('div');
  controls.className = 'quick-add-controls';

  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.className = 'btn btn-primary btn-sm';
  addBtn.textContent = options.submitLabel ?? 'Add';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-ghost btn-sm';
  cancelBtn.textContent = '×';
  cancelBtn.title = 'Cancel (Esc)';
  cancelBtn.setAttribute('aria-label', 'Cancel quick add');
  cancelBtn.addEventListener('click', options.onCancel);

  controls.append(addBtn, cancelBtn);

  if (options.hintText) {
    const hint = document.createElement('span');
    hint.className = 'quick-add-hint';
    hint.textContent = options.hintText;
    controls.append(hint);
  }

  form.append(input, controls);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) {
      input.focus();
      return;
    }
    options.onSubmit(value);
  });

  queueMicrotask(() => {
    input.focus();
  });

  return form;
}

export function renderBoardScroller(
  state: AppState,
  actions: BoardActions,
  dragDrop: DragDropManager,
): HTMLElement {
  const { map } = state;
  const personasById = new Map(map.personas.map((p) => [p.id, p]));
  const releaseColorsById = new Map<string, string>();
  map.releases.forEach((release, index) => {
    releaseColorsById.set(release.id, getEffectiveReleaseColor(release, index));
  });

  const filtersActive = hasActiveFilters(state);
  const collapsedSet = new Set(state.collapsedReleaseIds);
  const activePersonaForQuickAdd =
    state.personaFilterId && state.personaFilterId !== UNASSIGNED_PERSONA_FILTER
      ? personasById.get(state.personaFilterId)
      : undefined;

  const scroller = document.createElement('div');
  scroller.className = 'board-scroller';

  // Compact Persona Legend Strip so story card dots are immediately recognizable across the board
  if (map.personas.length > 0) {
    const legendBar = document.createElement('div');
    legendBar.className = 'persona-legend-bar';
    legendBar.setAttribute('aria-label', 'Persona color legend');

    const legendLabel = document.createElement('span');
    legendLabel.className = 'persona-legend-label';
    legendLabel.textContent = 'Personas:';
    legendBar.append(legendLabel);

    const legendList = document.createElement('div');
    legendList.className = 'persona-legend-list';

    for (const persona of map.personas) {
      const isSelected = state.personaFilterId === persona.id;
      const color =
        persona.color && SAFE_HEX_COLOR.test(persona.color)
          ? persona.color
          : DEFAULT_PERSONA_DOT_COLOR;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'persona-legend-item';
      if (isSelected) btn.classList.add('active');
      btn.style.setProperty('--persona-color', color);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.title = persona.description
        ? `${persona.name} (${persona.id}) — ${persona.description} (Click to filter)`
        : `${persona.name} (${persona.id}) — Click to filter`;
      btn.addEventListener('click', () => {
        actions.onPersonaFilterChange(isSelected ? null : persona.id);
      });

      const dot = document.createElement('span');
      dot.className = 'persona-card-dot';
      dot.style.setProperty('--persona-color', color);
      dot.setAttribute('aria-hidden', 'true');

      const nameEl = document.createElement('span');
      nameEl.textContent = persona.name;

      btn.append(dot, nameEl);
      legendList.append(btn);
    }

    legendBar.append(legendList);

    if (state.personaFilterId !== null) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn-ghost btn-xs';
      clearBtn.textContent = 'Clear filter';
      clearBtn.addEventListener('click', () => actions.onPersonaFilterChange(null));
      legendBar.append(clearBtn);
    }

    scroller.append(legendBar);
  }

  // Surface unassigned activities (0 steps currently assigned) so they stay discoverable, editable & droppable
  const assignedActivityIds = new Set(
    map.steps.map((s) => s.activityId).filter((id): id is string => Boolean(id)),
  );
  const unassignedActivities = map.activities.filter((a) => !assignedActivityIds.has(a.id));
  if (unassignedActivities.length > 0) {
    const bar = document.createElement('div');
    bar.className = 'unassigned-activities-bar';

    const label = document.createElement('span');
    label.className = 'unassigned-activities-label';
    label.textContent = 'Unassigned activities:';
    bar.append(label);

    const pills = document.createElement('div');
    pills.className = 'unassigned-activities-list';

    for (const activity of unassignedActivities) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'unassigned-activity-pill';
      if (state.selectedEntity?.kind === 'activity' && state.selectedEntity.id === activity.id) {
        btn.classList.add('entity-selected');
      }
      btn.title = activity.description
        ? `${activity.title} — ${activity.description} (Drop a step here or click to edit)`
        : `${activity.title} — 0 steps assigned (Drop a step here or click to edit)`;
      btn.addEventListener('click', () => actions.onSelectEntity('activity', activity.id));

      dragDrop.attachStepActivityDropTarget(btn, activity.id);

      const idEl = document.createElement('code');
      idEl.className = 'entity-id-badge';
      idEl.textContent = activity.id;

      const nameEl = document.createElement('span');
      nameEl.textContent = activity.title;

      const zeroPill = document.createElement('span');
      zeroPill.className = 'count-pill';
      zeroPill.textContent = '0 steps';

      btn.append(idEl, nameEl, zeroPill);
      pills.append(btn);
    }

    const hint = document.createElement('span');
    hint.className = 'unassigned-activities-hint';
    hint.textContent = 'Drag a step header onto an activity pill to group it, or click to edit.';

    bar.append(pills, hint);
    scroller.append(bar);
  }

  if (map.steps.length === 0 || map.releases.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'board-empty-state';

    const heading = document.createElement('h2');
    heading.textContent =
      map.steps.length === 0 && map.releases.length === 0
        ? 'This story map is empty'
        : map.steps.length === 0
          ? 'No backbone steps defined'
          : 'No release slices defined';

    const copy = document.createElement('p');
    copy.textContent =
      'Add your first backbone step and release slice below, open an existing storymap.json file (or drag & drop one onto this window), or load the sample map.';

    const btns = document.createElement('div');
    btns.className = 'board-empty-actions';

    if (map.steps.length === 0) {
      const addStepBtn = document.createElement('button');
      addStepBtn.type = 'button';
      addStepBtn.className = 'btn btn-primary';
      addStepBtn.textContent = '+ Add First Step';
      addStepBtn.addEventListener('click', () => actions.onQuickAddStep('New Step'));
      btns.append(addStepBtn);
    }

    if (map.releases.length === 0) {
      const addRelBtn = document.createElement('button');
      addRelBtn.type = 'button';
      addRelBtn.className = 'btn btn-primary';
      addRelBtn.textContent = '+ Add First Release';
      addRelBtn.addEventListener('click', () => actions.onQuickAddRelease('MVP'));
      btns.append(addRelBtn);
    }

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-secondary';
    openBtn.textContent = 'Open JSON File';
    openBtn.addEventListener('click', actions.onOpenFile);

    const sampleBtn = document.createElement('button');
    sampleBtn.type = 'button';
    sampleBtn.className = 'btn btn-ghost';
    sampleBtn.textContent = 'Load Sample Map';
    sampleBtn.addEventListener('click', actions.onLoadSample);

    btns.append(openBtn, sampleBtn);
    empty.append(heading, copy, btns);
    scroller.append(empty);
  } else {
    const showActivitiesRow =
      map.activities.length > 0 ||
      map.steps.some((step) => Boolean(step.activityId)) ||
      state.quickAdd?.kind === 'activity';

    const grid = document.createElement('div');
    grid.className = 'story-grid';
    if (showActivitiesRow) {
      grid.classList.add('has-activities-row');
    }
    grid.style.setProperty('--step-count', String(map.steps.length));

    const getStepIds = () => map.steps.map((s) => s.id);
    const getReleaseIds = () => map.releases.map((r) => r.id);

    // Row 1: Activities (optional sticky row)
    if (showActivitiesRow) {
      const cornerActivities = document.createElement('div');
      cornerActivities.className = 'grid-corner grid-corner-activities';
      cornerActivities.textContent = 'Activities';
      grid.append(cornerActivities);

      const runs = buildActivityRuns(map.steps, map.activities);
      const lastRunIndexByActivityId = new Map<string, number>();
      runs.forEach((run, index) => {
        if (run.activity) {
          lastRunIndexByActivityId.set(run.activity.id, index);
        }
      });

      runs.forEach((run, runIndex) => {
        const cell = document.createElement('div');
        cell.className = 'activity-header-cell';
        cell.style.gridColumn = `span ${run.span}`;

        if (run.activity) {
          const activity = run.activity;
          const isLastRunOfActivity = lastRunIndexByActivityId.get(activity.id) === runIndex;
          const isAddingStepInActivity =
            isLastRunOfActivity &&
            state.quickAdd?.kind === 'step' &&
            state.quickAdd.activityId === activity.id;

          cell.classList.add('activity-header-assigned');
          if (
            state.selectedEntity?.kind === 'activity' &&
            state.selectedEntity.id === activity.id
          ) {
            cell.classList.add('entity-selected');
          }
          cell.setAttribute('role', 'button');
          cell.tabIndex = 0;
          cell.title = activity.description
            ? `${activity.title} — ${activity.description} (Drop a step here to group)`
            : `${activity.title} (Drop a step here to group)`;
          cell.addEventListener('click', () => actions.onSelectEntity('activity', activity.id));
          cell.addEventListener('keydown', (event) => {
            if (event.target !== cell) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              actions.onSelectEntity('activity', activity.id);
            }
          });

          dragDrop.attachStepActivityDropTarget(cell, activity.id);

          if (isAddingStepInActivity) {
            cell.classList.add('activity-header-adding');
            cell.append(
              createInlineQuickAddForm({
                placeholder: `New step in ${activity.title}…`,
                onSubmit: (title) => actions.onQuickAddStep(title, activity.id),
                onCancel: () => actions.onSetQuickAdd(null),
              }),
            );
          } else {
            const badge = document.createElement('code');
            badge.className = 'entity-id-badge';
            badge.textContent = activity.id;

            const title = document.createElement('span');
            title.className = 'activity-title';
            title.textContent = activity.title;

            const addStepToActivityBtn = document.createElement('button');
            addStepToActivityBtn.type = 'button';
            addStepToActivityBtn.className = 'activity-add-step-btn';
            addStepToActivityBtn.textContent = '+';
            addStepToActivityBtn.title = `Add backbone step to "${activity.title}"`;
            addStepToActivityBtn.setAttribute('aria-label', `Add step to ${activity.title}`);
            addStepToActivityBtn.addEventListener('click', (event) => {
              event.stopPropagation();
              actions.onSetQuickAdd({ kind: 'step', activityId: activity.id });
            });
            addStepToActivityBtn.addEventListener('keydown', (event) => event.stopPropagation());

            cell.append(badge, title, addStepToActivityBtn);
          }
        } else if (run.danglingActivityId) {
          cell.classList.add('activity-header-dangling');
          cell.textContent = `⚠ Missing activity: ${run.danglingActivityId}`;
        } else {
          cell.classList.add('activity-header-ungrouped');
          cell.title = 'Drop a backbone step here to ungroup it';
          cell.textContent = 'Ungrouped';
          dragDrop.attachStepActivityDropTarget(cell, null);
        }

        grid.append(cell);
      });

      // Trailing add-activity cell
      const addActivityCell = document.createElement('div');
      addActivityCell.className = 'activity-header-cell activity-add-cell';
      if (state.quickAdd?.kind === 'activity') {
        addActivityCell.append(
          createInlineQuickAddForm({
            placeholder: 'Activity…',
            onSubmit: (title) => actions.onQuickAddActivity(title),
            onCancel: () => actions.onSetQuickAdd(null),
          }),
        );
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quick-add-inline-btn';
        btn.textContent = '+ Activity';
        btn.title = 'Add a new top-level activity group';
        btn.addEventListener('click', () => actions.onSetQuickAdd({ kind: 'activity' }));
        addActivityCell.append(btn);
      }
      grid.append(addActivityCell);
    }

    // Row 2: Backbone Steps (sticky row)
    const cornerSteps = document.createElement('div');
    cornerSteps.className = 'grid-corner grid-corner-steps';

    const cornerTop = document.createElement('div');
    cornerTop.className = 'corner-top-row';

    const cornerLabel = document.createElement('span');
    cornerLabel.textContent = 'Releases / Steps';
    cornerTop.append(cornerLabel);

    if (!showActivitiesRow) {
      const firstActBtn = document.createElement('button');
      firstActBtn.type = 'button';
      firstActBtn.className = 'corner-add-activity-btn';
      firstActBtn.textContent = '+ Activity';
      firstActBtn.title = 'Add top-level activity grouping';
      firstActBtn.addEventListener('click', () => actions.onSetQuickAdd({ kind: 'activity' }));
      cornerTop.append(firstActBtn);
    }

    const cornerStats = document.createElement('span');
    cornerStats.className = 'corner-stats';
    cornerStats.textContent = `${map.steps.length} steps · ${map.stories.length} stories`;

    cornerSteps.append(cornerTop, cornerStats);
    grid.append(cornerSteps);

    for (const step of map.steps) {
      const stepCell = document.createElement('div');
      stepCell.className = 'step-header-cell';
      stepCell.dataset.stepId = step.id;
      if (state.selectedEntity?.kind === 'step' && state.selectedEntity.id === step.id) {
        stepCell.classList.add('entity-selected');
      }
      stepCell.setAttribute('role', 'button');
      stepCell.tabIndex = 0;
      stepCell.title = step.description
        ? `${step.title} — ${step.description} (Drag to reorder or drop onto an activity)`
        : `${step.title} (Drag to reorder or drop onto an activity)`;
      stepCell.addEventListener('click', () => actions.onSelectEntity('step', step.id));
      stepCell.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          actions.onSelectEntity('step', step.id);
        }
      });

      dragDrop.attachStepDragAndDrop(stepCell, step.id, getStepIds);

      const topRow = document.createElement('div');
      topRow.className = 'step-header-top';

      const idBadge = document.createElement('code');
      idBadge.className = 'entity-id-badge';
      idBadge.textContent = step.id;

      const stepStoryCount = map.stories.filter((s) => s.stepId === step.id).length;
      const countEl = document.createElement('span');
      countEl.className = 'count-pill';
      countEl.textContent = String(stepStoryCount);
      countEl.title = `${stepStoryCount} ${stepStoryCount === 1 ? 'story' : 'stories'} in this step`;

      topRow.append(idBadge, countEl);

      const titleEl = document.createElement('h2');
      titleEl.className = 'step-title';
      titleEl.textContent = step.title;

      stepCell.append(topRow, titleEl);

      if (step.description) {
        const descEl = document.createElement('p');
        descEl.className = 'step-description';
        descEl.textContent = step.description;
        stepCell.append(descEl);
      }

      grid.append(stepCell);
    }

    // Trailing + Add Step header cell
    const addStepCell = document.createElement('div');
    addStepCell.className = 'step-header-cell step-add-cell';
    if (state.quickAdd?.kind === 'step' && !state.quickAdd.activityId) {
      addStepCell.append(
        createInlineQuickAddForm({
          placeholder: 'New step title…',
          onSubmit: (title) => actions.onQuickAddStep(title),
          onCancel: () => actions.onSetQuickAdd(null),
        }),
      );
    } else {
      const addStepBtn = document.createElement('button');
      addStepBtn.type = 'button';
      addStepBtn.className = 'quick-add-inline-btn';
      addStepBtn.textContent = '+ Add Step';
      addStepBtn.title = 'Add a new backbone step column';
      addStepBtn.addEventListener('click', () => actions.onSetQuickAdd({ kind: 'step' }));
      addStepCell.append(addStepBtn);
    }
    grid.append(addStepCell);

    // Rows 3..N: Release Swimlanes
    for (const release of map.releases) {
      const isCollapsed = collapsedSet.has(release.id);
      const releaseStories = map.stories.filter((s) => s.releaseId === release.id);
      const releaseColor = releaseColorsById.get(release.id)!;

      const releaseHeader = document.createElement('div');
      releaseHeader.className = 'release-header-cell release-header-accent';
      releaseHeader.dataset.releaseId = release.id;
      releaseHeader.style.setProperty('--release-color', releaseColor);
      if (isCollapsed) releaseHeader.classList.add('release-collapsed');
      if (state.selectedEntity?.kind === 'release' && state.selectedEntity.id === release.id) {
        releaseHeader.classList.add('entity-selected');
      }
      releaseHeader.title = `${release.title} (Drag to reorder releases)`;

      dragDrop.attachReleaseDragAndDrop(releaseHeader, release.id, getReleaseIds);

      const releaseTop = document.createElement('div');
      releaseTop.className = 'release-header-top';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'collapse-btn';
      toggleBtn.textContent = isCollapsed ? '▸' : '▾';
      toggleBtn.title = isCollapsed ? `Expand ${release.title}` : `Collapse ${release.title}`;
      toggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
      toggleBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        actions.onToggleReleaseCollapsed(release.id);
      });

      const colorDot = document.createElement('span');
      colorDot.className = 'release-color-dot';
      colorDot.style.setProperty('--release-color', releaseColor);
      colorDot.setAttribute('aria-hidden', 'true');

      const idBadge = document.createElement('code');
      idBadge.className = 'entity-id-badge';
      idBadge.textContent = release.id;

      const countEl = document.createElement('span');
      countEl.className = 'count-pill';
      countEl.textContent = String(releaseStories.length);
      countEl.title = `${releaseStories.length} ${releaseStories.length === 1 ? 'story' : 'stories'} in ${release.title}`;

      releaseTop.append(toggleBtn, colorDot, idBadge, countEl);

      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'release-title-btn';
      titleBtn.textContent = release.title;
      titleBtn.addEventListener('click', () => actions.onSelectEntity('release', release.id));

      releaseHeader.append(releaseTop, titleBtn);

      if (release.description && !isCollapsed) {
        const descEl = document.createElement('p');
        descEl.className = 'release-description';
        descEl.textContent = release.description;
        releaseHeader.append(descEl);
      }

      grid.append(releaseHeader);

      if (isCollapsed) {
        const collapsedBand = document.createElement('div');
        collapsedBand.className = 'release-collapsed-band';
        collapsedBand.setAttribute('role', 'button');
        collapsedBand.tabIndex = 0;
        collapsedBand.style.gridColumn = `span ${map.steps.length + 1}`;
        collapsedBand.textContent = `${releaseStories.length} ${releaseStories.length === 1 ? 'story' : 'stories'} hidden — click ▸ to expand`;
        collapsedBand.addEventListener('click', () => actions.onToggleReleaseCollapsed(release.id));
        collapsedBand.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            actions.onToggleReleaseCollapsed(release.id);
          }
        });
        grid.append(collapsedBand);
      } else {
        for (const step of map.steps) {
          const cell = document.createElement('div');
          cell.className = 'board-cell';
          cell.dataset.stepId = step.id;
          cell.dataset.releaseId = release.id;

          dragDrop.attachCellDropTarget(cell, step.id, release.id);

          const stories = getStoriesInCell(map, step.id, release.id);
          const cellStoryIds = stories.map((s) => s.id);
          const getCellStoryIds = () => cellStoryIds;

          if (stories.length === 0) {
            cell.classList.add('board-cell-empty');
          } else {
            for (const story of stories) {
              const matches = storyMatchesFilters(
                story,
                personasById,
                state.personaFilterId,
                state.searchQuery,
              );
              const card = renderStoryCard(story, {
                personasById,
                releaseColor,
                selected:
                  state.selectedEntity?.kind === 'story' && state.selectedEntity.id === story.id,
                dimmed: filtersActive && !matches,
                highlighted: filtersActive && matches,
                onSelect: (id) => actions.onSelectEntity('story', id),
                onCopyId: actions.onCopyStoryId,
              });
              dragDrop.attachStoryDrag(card, story.id);
              dragDrop.attachStoryCardDropTarget(
                card,
                step.id,
                release.id,
                story.id,
                getCellStoryIds,
              );
              cell.append(card);
            }
          }

          // Inline quick-add story at bottom of cell
          const isQuickAddCell =
            state.quickAdd?.kind === 'story' &&
            state.quickAdd.stepId === step.id &&
            state.quickAdd.releaseId === release.id;

          if (isQuickAddCell) {
            cell.append(
              createInlineQuickAddForm({
                placeholder: 'Story title… (Enter to add)',
                hintText: activePersonaForQuickAdd
                  ? `Tag: ${activePersonaForQuickAdd.name}`
                  : undefined,
                onSubmit: (title) => actions.onQuickAddStory(step.id, release.id, title),
                onCancel: () => actions.onSetQuickAdd(null),
              }),
            );
          } else {
            const addStoryBtn = document.createElement('button');
            addStoryBtn.type = 'button';
            addStoryBtn.className = 'cell-quick-add-btn';
            addStoryBtn.textContent = '+ Add story';
            addStoryBtn.addEventListener('click', () =>
              actions.onSetQuickAdd({ kind: 'story', stepId: step.id, releaseId: release.id }),
            );
            cell.append(addStoryBtn);
          }

          grid.append(cell);
        }

        // Trailing spacer cell matching the + Add Step column
        const trailingCell = document.createElement('div');
        trailingCell.className = 'board-trailing-cell';
        grid.append(trailingCell);
      }
    }

    // Bottom row: + Add Release Slice
    const addReleaseHeader = document.createElement('div');
    addReleaseHeader.className = 'release-header-cell release-add-cell';
    if (state.quickAdd?.kind === 'release') {
      addReleaseHeader.append(
        createInlineQuickAddForm({
          placeholder: 'New release title…',
          onSubmit: (title) => actions.onQuickAddRelease(title),
          onCancel: () => actions.onSetQuickAdd(null),
        }),
      );
    } else {
      const addReleaseBtn = document.createElement('button');
      addReleaseBtn.type = 'button';
      addReleaseBtn.className = 'quick-add-inline-btn';
      addReleaseBtn.textContent = '+ Add Release Slice';
      addReleaseBtn.title = 'Add a new horizontal release swimlane';
      addReleaseBtn.addEventListener('click', () => actions.onSetQuickAdd({ kind: 'release' }));
      addReleaseHeader.append(addReleaseBtn);
    }
    grid.append(addReleaseHeader);

    const addReleaseFiller = document.createElement('div');
    addReleaseFiller.className = 'release-add-filler';
    addReleaseFiller.style.gridColumn = `span ${map.steps.length + 1}`;
    grid.append(addReleaseFiller);

    scroller.append(grid);
  }

  // Conditional Orphan / Unassigned Stories section
  const orphanStories = getOrphanStories(map);
  if (orphanStories.length > 0) {
    const canReassign = map.steps.length > 0 && map.releases.length > 0;
    const orphanSection = document.createElement('section');
    orphanSection.className = 'orphan-section';

    const orphanHeader = document.createElement('div');
    orphanHeader.className = 'orphan-section-header';

    const orphanTitleRow = document.createElement('div');
    orphanTitleRow.className = 'orphan-header-top';

    const orphanTitle = document.createElement('h2');
    orphanTitle.textContent = `Unassigned / Needs Attention (${orphanStories.length})`;
    orphanTitleRow.append(orphanTitle);

    if (canReassign && orphanStories.length > 1) {
      const reassignAllBtn = document.createElement('button');
      reassignAllBtn.type = 'button';
      reassignAllBtn.className = 'btn btn-secondary btn-sm';
      reassignAllBtn.textContent = 'Reassign All to First Valid Cell';
      reassignAllBtn.addEventListener('click', actions.onReassignAllOrphans);
      orphanTitleRow.append(reassignAllBtn);
    }

    const orphanHint = document.createElement('p');
    orphanHint.textContent =
      'These stories reference a missing stepId or releaseId. Reassign inline below, drag a card onto a board cell, or click it to edit.';

    orphanHeader.append(orphanTitleRow, orphanHint);

    const orphanList = document.createElement('div');
    orphanList.className = 'orphan-card-list';

    for (const story of orphanStories) {
      const matches = storyMatchesFilters(
        story,
        personasById,
        state.personaFilterId,
        state.searchQuery,
      );
      const validReleaseColor = releaseColorsById.get(story.releaseId);
      const card = renderStoryCard(story, {
        personasById,
        releaseColor: validReleaseColor,
        selected: state.selectedEntity?.kind === 'story' && state.selectedEntity.id === story.id,
        dimmed: filtersActive && !matches,
        highlighted: filtersActive && matches,
        orphanReason: formatOrphanReason(story, map),
        onSelect: (id) => actions.onSelectEntity('story', id),
        onCopyId: actions.onCopyStoryId,
      });
      dragDrop.attachStoryDrag(card, story.id);

      if (canReassign) {
        const quickFixForm = document.createElement('form');
        quickFixForm.className = 'orphan-reassign-bar';
        quickFixForm.addEventListener('click', (event) => event.stopPropagation());
        quickFixForm.addEventListener('keydown', (event) => event.stopPropagation());

        const stepSelect = document.createElement('select');
        stepSelect.className = 'select-input select-xs';
        stepSelect.setAttribute('aria-label', `Target step for ${story.id}`);
        for (const step of map.steps) {
          const opt = document.createElement('option');
          opt.value = step.id;
          opt.textContent = step.title;
          stepSelect.append(opt);
        }
        if (map.steps.some((s) => s.id === story.stepId)) {
          stepSelect.value = story.stepId;
        }

        const releaseSelect = document.createElement('select');
        releaseSelect.className = 'select-input select-xs';
        releaseSelect.setAttribute('aria-label', `Target release for ${story.id}`);
        for (const release of map.releases) {
          const opt = document.createElement('option');
          opt.value = release.id;
          opt.textContent = release.title;
          releaseSelect.append(opt);
        }
        if (map.releases.some((r) => r.id === story.releaseId)) {
          releaseSelect.value = story.releaseId;
        }

        const assignBtn = document.createElement('button');
        assignBtn.type = 'submit';
        assignBtn.className = 'btn btn-primary btn-xs';
        assignBtn.textContent = 'Reassign';

        quickFixForm.append(stepSelect, releaseSelect, assignBtn);
        quickFixForm.addEventListener('submit', (event) => {
          event.preventDefault();
          actions.onReassignOrphanStory(story.id, stepSelect.value, releaseSelect.value);
        });

        card.append(quickFixForm);
      }

      orphanList.append(card);
    }

    orphanSection.append(orphanHeader, orphanList);
    scroller.append(orphanSection);
  }

  return scroller;
}
