import type { Activity, EntityKind, Persona, Step, Story, StoryMap } from '../model/types';
import { getOrphanStories, getStoriesInCell } from '../model/operations';
import { hasActiveFilters, storyMatchesFilters, type AppState } from '../state/store';
import { createPersonaChip, renderStoryCard } from './card';

export interface BoardActions {
  onSelectEntity: (kind: EntityKind, id: string) => void;
  onCloseInspector: () => void;
  onCopyStoryId: (storyId: string) => void;
  onToggleReleaseCollapsed: (releaseId: string) => void;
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

function renderDetailInspector(
  state: AppState,
  personasById: ReadonlyMap<string, Persona>,
  actions: BoardActions,
): HTMLElement | null {
  const selected = state.selectedEntity;
  if (!selected) return null;

  const { map } = state;

  const aside = document.createElement('aside');
  aside.className = 'inspector-drawer';
  aside.setAttribute('aria-label', 'Entity details');

  const header = document.createElement('div');
  header.className = 'inspector-header';

  const kindLabel = document.createElement('span');
  kindLabel.className = 'inspector-kind';
  kindLabel.textContent = selected.kind;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.textContent = '× Close';
  closeBtn.addEventListener('click', actions.onCloseInspector);

  header.append(kindLabel, closeBtn);

  const body = document.createElement('div');
  body.className = 'inspector-body';

  if (selected.kind === 'story') {
    const story = map.stories.find((s) => s.id === selected.id);
    if (!story) return null;

    const idRow = document.createElement('div');
    idRow.className = 'inspector-id-row';

    const idBadge = document.createElement('button');
    idBadge.type = 'button';
    idBadge.className = 'story-id-badge story-id-badge-lg';
    idBadge.textContent = story.id;
    idBadge.title = `Click to copy ${story.id}`;
    idBadge.addEventListener('click', () => actions.onCopyStoryId(story.id));

    const copyHint = document.createElement('span');
    copyHint.className = 'inspector-muted';
    copyHint.textContent = 'Click ID to copy';

    idRow.append(idBadge, copyHint);

    const title = document.createElement('h2');
    title.className = 'inspector-title';
    title.textContent = story.title || '(Untitled story)';

    const metaList = document.createElement('dl');
    metaList.className = 'inspector-meta';

    const step = map.steps.find((s) => s.id === story.stepId);
    const release = map.releases.find((r) => r.id === story.releaseId);

    const addField = (label: string, value: string, missing = false) => {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      if (missing) dd.classList.add('inspector-missing');
      metaList.append(dt, dd);
    };

    addField(
      'Backbone Step',
      step ? `${step.title} (${step.id})` : `Missing step (${story.stepId || 'none'})`,
      !step,
    );
    addField(
      'Release Slice',
      release ? `${release.title} (${release.id})` : `Missing release (${story.releaseId || 'none'})`,
      !release,
    );

    body.append(idRow, title, metaList);

    const personaSection = document.createElement('div');
    personaSection.className = 'inspector-section';
    const personaHeading = document.createElement('h3');
    personaHeading.textContent = 'Personas';
    personaSection.append(personaHeading);

    if (story.personaIds && story.personaIds.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'story-card-personas';
      for (const pid of story.personaIds) {
        chips.append(createPersonaChip(pid, personasById));
      }
      personaSection.append(chips);
    } else {
      const none = document.createElement('p');
      none.className = 'inspector-muted';
      none.textContent = 'No personas assigned';
      personaSection.append(none);
    }
    body.append(personaSection);

    const descSection = document.createElement('div');
    descSection.className = 'inspector-section';
    const descHeading = document.createElement('h3');
    descHeading.textContent = 'Description';
    const descText = document.createElement('p');
    descText.className = story.description ? 'inspector-description' : 'inspector-muted';
    descText.textContent = story.description || 'No description provided.';
    descSection.append(descHeading, descText);
    body.append(descSection);
  } else if (selected.kind === 'step') {
    const step = map.steps.find((s) => s.id === selected.id);
    if (!step) return null;
    const activity = step.activityId
      ? map.activities.find((a) => a.id === step.activityId)
      : undefined;

    const idEl = document.createElement('code');
    idEl.className = 'entity-id-badge';
    idEl.textContent = step.id;

    const title = document.createElement('h2');
    title.className = 'inspector-title';
    title.textContent = step.title;

    const desc = document.createElement('p');
    desc.className = step.description ? 'inspector-description' : 'inspector-muted';
    desc.textContent = step.description || 'No description provided.';

    const meta = document.createElement('p');
    meta.className = 'inspector-muted';
    meta.textContent = activity
      ? `Activity: ${activity.title} (${activity.id})`
      : step.activityId
        ? `Unresolved activity: ${step.activityId}`
        : 'Ungrouped backbone step';

    body.append(idEl, title, meta, desc);
  } else if (selected.kind === 'release') {
    const release = map.releases.find((r) => r.id === selected.id);
    if (!release) return null;

    const idEl = document.createElement('code');
    idEl.className = 'entity-id-badge';
    idEl.textContent = release.id;

    const title = document.createElement('h2');
    title.className = 'inspector-title';
    title.textContent = release.title;

    const desc = document.createElement('p');
    desc.className = release.description ? 'inspector-description' : 'inspector-muted';
    desc.textContent = release.description || 'No description provided.';

    body.append(idEl, title, desc);
  } else if (selected.kind === 'activity') {
    const activity = map.activities.find((a) => a.id === selected.id);
    if (!activity) return null;

    const idEl = document.createElement('code');
    idEl.className = 'entity-id-badge';
    idEl.textContent = activity.id;

    const title = document.createElement('h2');
    title.className = 'inspector-title';
    title.textContent = activity.title;

    const desc = document.createElement('p');
    desc.className = activity.description ? 'inspector-description' : 'inspector-muted';
    desc.textContent = activity.description || 'No description provided.';

    body.append(idEl, title, desc);
  } else {
    return null;
  }

  aside.append(header, body);
  return aside;
}

export function renderBoardWorkspace(state: AppState, actions: BoardActions): HTMLElement {
  const { map } = state;
  const personasById = new Map(map.personas.map((p) => [p.id, p]));
  const filtersActive = hasActiveFilters(state);
  const collapsedSet = new Set(state.collapsedReleaseIds);

  const workspace = document.createElement('div');
  workspace.className = 'board-workspace';

  const scroller = document.createElement('div');
  scroller.className = 'board-scroller';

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
      'Open an existing storymap.json file (or drag & drop one onto this window), or load the sample map to explore the 2D board.';

    const btns = document.createElement('div');
    btns.className = 'board-empty-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-primary';
    openBtn.textContent = 'Open JSON File';
    openBtn.addEventListener('click', actions.onOpenFile);

    const sampleBtn = document.createElement('button');
    sampleBtn.type = 'button';
    sampleBtn.className = 'btn btn-secondary';
    sampleBtn.textContent = 'Load Sample Map';
    sampleBtn.addEventListener('click', actions.onLoadSample);

    btns.append(openBtn, sampleBtn);
    empty.append(heading, copy, btns);
    scroller.append(empty);
  } else {
    const showActivitiesRow =
      map.activities.length > 0 || map.steps.some((step) => Boolean(step.activityId));

    const grid = document.createElement('div');
    grid.className = 'story-grid';
    if (showActivitiesRow) {
      grid.classList.add('has-activities-row');
    }
    grid.style.setProperty('--step-count', String(map.steps.length));

    // Row 1: Activities (optional sticky row)
    if (showActivitiesRow) {
      const cornerActivities = document.createElement('div');
      cornerActivities.className = 'grid-corner grid-corner-activities';
      cornerActivities.textContent = 'Activities';
      grid.append(cornerActivities);

      const runs = buildActivityRuns(map.steps, map.activities);
      for (const run of runs) {
        const cell = document.createElement('div');
        cell.className = 'activity-header-cell';
        cell.style.gridColumn = `span ${run.span}`;

        if (run.activity) {
          const activity = run.activity;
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
            ? `${activity.title} — ${activity.description}`
            : activity.title;
          cell.addEventListener('click', () => actions.onSelectEntity('activity', activity.id));
          cell.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              actions.onSelectEntity('activity', activity.id);
            }
          });

          const badge = document.createElement('code');
          badge.className = 'entity-id-badge';
          badge.textContent = activity.id;

          const title = document.createElement('span');
          title.className = 'activity-title';
          title.textContent = activity.title;

          cell.append(badge, title);
        } else if (run.danglingActivityId) {
          cell.classList.add('activity-header-dangling');
          cell.textContent = `⚠ Missing activity: ${run.danglingActivityId}`;
        } else {
          cell.classList.add('activity-header-ungrouped');
          cell.textContent = 'Ungrouped';
        }

        grid.append(cell);
      }
    }

    // Row 2: Backbone Steps (sticky row)
    const cornerSteps = document.createElement('div');
    cornerSteps.className = 'grid-corner grid-corner-steps';

    const cornerLabel = document.createElement('span');
    cornerLabel.textContent = 'Releases / Steps';

    const cornerStats = document.createElement('span');
    cornerStats.className = 'corner-stats';
    cornerStats.textContent = `${map.steps.length} steps · ${map.stories.length} stories`;

    cornerSteps.append(cornerLabel, cornerStats);
    grid.append(cornerSteps);

    for (const step of map.steps) {
      const stepCell = document.createElement('div');
      stepCell.className = 'step-header-cell';
      if (state.selectedEntity?.kind === 'step' && state.selectedEntity.id === step.id) {
        stepCell.classList.add('entity-selected');
      }
      stepCell.setAttribute('role', 'button');
      stepCell.tabIndex = 0;
      stepCell.title = step.description ? `${step.title} — ${step.description}` : step.title;
      stepCell.addEventListener('click', () => actions.onSelectEntity('step', step.id));
      stepCell.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          actions.onSelectEntity('step', step.id);
        }
      });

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

    // Rows 3..N: Release Swimlanes
    for (const release of map.releases) {
      const isCollapsed = collapsedSet.has(release.id);
      const releaseStories = map.stories.filter((s) => s.releaseId === release.id);

      const releaseHeader = document.createElement('div');
      releaseHeader.className = 'release-header-cell';
      if (isCollapsed) releaseHeader.classList.add('release-collapsed');
      if (state.selectedEntity?.kind === 'release' && state.selectedEntity.id === release.id) {
        releaseHeader.classList.add('entity-selected');
      }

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

      const idBadge = document.createElement('code');
      idBadge.className = 'entity-id-badge';
      idBadge.textContent = release.id;

      const countEl = document.createElement('span');
      countEl.className = 'count-pill';
      countEl.textContent = String(releaseStories.length);
      countEl.title = `${releaseStories.length} ${releaseStories.length === 1 ? 'story' : 'stories'} in ${release.title}`;

      releaseTop.append(toggleBtn, idBadge, countEl);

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
        collapsedBand.style.gridColumn = `span ${map.steps.length}`;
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

          const stories = getStoriesInCell(map, step.id, release.id);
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
                selected:
                  state.selectedEntity?.kind === 'story' && state.selectedEntity.id === story.id,
                dimmed: filtersActive && !matches,
                highlighted: filtersActive && matches,
                onSelect: (id) => actions.onSelectEntity('story', id),
                onCopyId: actions.onCopyStoryId,
              });
              cell.append(card);
            }
          }

          grid.append(cell);
        }
      }
    }

    scroller.append(grid);
  }

  // Conditional Orphan / Unassigned Stories section
  const orphanStories = getOrphanStories(map);
  if (orphanStories.length > 0) {
    const orphanSection = document.createElement('section');
    orphanSection.className = 'orphan-section';

    const orphanHeader = document.createElement('div');
    orphanHeader.className = 'orphan-section-header';

    const orphanTitle = document.createElement('h2');
    orphanTitle.textContent = `Unassigned / Needs Attention (${orphanStories.length})`;

    const orphanHint = document.createElement('p');
    orphanHint.textContent =
      'These stories reference a missing stepId or releaseId and are preserved safely until reassigned.';

    orphanHeader.append(orphanTitle, orphanHint);

    const orphanList = document.createElement('div');
    orphanList.className = 'orphan-card-list';

    for (const story of orphanStories) {
      const matches = storyMatchesFilters(
        story,
        personasById,
        state.personaFilterId,
        state.searchQuery,
      );
      const card = renderStoryCard(story, {
        personasById,
        selected: state.selectedEntity?.kind === 'story' && state.selectedEntity.id === story.id,
        dimmed: filtersActive && !matches,
        highlighted: filtersActive && matches,
        orphanReason: formatOrphanReason(story, map),
        onSelect: (id) => actions.onSelectEntity('story', id),
        onCopyId: actions.onCopyStoryId,
      });
      orphanList.append(card);
    }

    orphanSection.append(orphanHeader, orphanList);
    scroller.append(orphanSection);
  }

  workspace.append(scroller);

  const inspector = renderDetailInspector(state, personasById, actions);
  if (inspector) {
    workspace.append(inspector);
  }

  return workspace;
}
