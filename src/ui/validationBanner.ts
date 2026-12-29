import type { EntityKind, StoryMap, ValidationIssue, ValidationResult } from '../model/types';
import { isEntityIdInUse, isValidEntityId } from '../model/ids';
import type { AppState } from '../state/store';

export interface ValidationBannerActions {
  onDismissLoadError: () => void;
  onCloseWarnings: () => void;
  onResolveDuplicateIds: () => void;
  onCreateMissingPersona: (personaId: string) => void;
  onRemoveDanglingPersonaRefs: (personaId?: string) => void;
  onDeduplicatePersonaRefs: () => void;
  onCreateMissingActivity: (activityId: string) => void;
  onClearDanglingActivityRefs: (activityId?: string) => void;
  onReassignAllOrphans: () => void;
  onInspectEntity: (kind: EntityKind, id: string) => void;
}

function makeActionBtn(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-secondary btn-xs';
  btn.textContent = label;
  btn.title = title;
  btn.addEventListener('click', onClick);
  return btn;
}

function canCreateMissingEntity(map: StoryMap, id: string): boolean {
  return isValidEntityId(id) && !isEntityIdInUse(map, id);
}

function createIssueRow(
  issue: ValidationIssue,
  map: StoryMap | null,
  actions: ValidationBannerActions | null,
): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `validation-issue-item validation-issue-${issue.severity}`;

  const codeBadge = document.createElement('code');
  codeBadge.className = 'validation-code';
  codeBadge.textContent = issue.code;

  const msg = document.createElement('span');
  msg.className = 'validation-message';
  msg.textContent = issue.message;

  li.append(codeBadge, msg);

  if (issue.path) {
    const pathEl = document.createElement('code');
    pathEl.className = 'validation-path';
    pathEl.textContent = issue.path;
    li.append(pathEl);
  }

  if (actions && map && issue.severity === 'warning') {
    const rowActions = document.createElement('span');
    rowActions.className = 'validation-row-actions';

    if (issue.code === 'DANGLING_PERSONA_REF' && issue.referencedId) {
      const pid = issue.referencedId;
      if (canCreateMissingEntity(map, pid)) {
        rowActions.append(
          makeActionBtn(`Create ${pid}`, `Create missing persona "${pid}"`, () =>
            actions.onCreateMissingPersona(pid),
          ),
        );
      }
      rowActions.append(
        makeActionBtn('Remove ref', `Remove unresolved "${pid}" references from stories`, () =>
          actions.onRemoveDanglingPersonaRefs(pid),
        ),
      );
    } else if (issue.code === 'DUPLICATE_PERSONA_REF') {
      rowActions.append(
        makeActionBtn('Deduplicate', 'Remove duplicate persona IDs on stories', () =>
          actions.onDeduplicatePersonaRefs(),
        ),
      );
    } else if (issue.code === 'DANGLING_ACTIVITY_REF' && issue.referencedId) {
      const aid = issue.referencedId;
      if (canCreateMissingEntity(map, aid)) {
        rowActions.append(
          makeActionBtn(`Create ${aid}`, `Create missing activity "${aid}"`, () =>
            actions.onCreateMissingActivity(aid),
          ),
        );
      }
      rowActions.append(
        makeActionBtn('Ungroup', `Clear missing "${aid}" reference from steps`, () =>
          actions.onClearDanglingActivityRefs(aid),
        ),
      );
    } else if (issue.code === 'DUPLICATE_ID') {
      rowActions.append(
        makeActionBtn('Fix duplicates', 'Assign unique IDs to colliding duplicates', () =>
          actions.onResolveDuplicateIds(),
        ),
      );
    }

    if (
      issue.entityKind &&
      issue.entityId &&
      issue.entityKind !== 'persona' &&
      (issue.code === 'DANGLING_STEP_REF' ||
        issue.code === 'DANGLING_RELEASE_REF' ||
        issue.code === 'DANGLING_PERSONA_REF' ||
        issue.code === 'DANGLING_ACTIVITY_REF' ||
        issue.code === 'DUPLICATE_ID')
    ) {
      const kind = issue.entityKind;
      const id = issue.entityId;
      rowActions.append(
        makeActionBtn('Inspect', `Open ${id} in editor drawer`, () =>
          actions.onInspectEntity(kind, id),
        ),
      );
    }

    if (rowActions.childElementCount > 0) {
      li.append(rowActions);
    }
  }

  return li;
}

function createQuickFixBar(
  state: AppState,
  actions: ValidationBannerActions,
): HTMLElement | null {
  const codes = new Set(state.validation.warnings.map((w) => w.code));
  const bar = document.createElement('div');
  bar.className = 'validation-quickfix-bar';

  if (codes.has('DUPLICATE_ID')) {
    bar.append(
      makeActionBtn(
        'Fix Duplicate IDs',
        'Assign fresh unique IDs to all duplicate entities (keeps first occurrence)',
        actions.onResolveDuplicateIds,
      ),
    );
  }

  if (codes.has('DANGLING_PERSONA_REF')) {
    bar.append(
      makeActionBtn(
        'Remove Unresolved Personas',
        'Remove all missing persona references from stories',
        () => actions.onRemoveDanglingPersonaRefs(),
      ),
    );
  }

  if (codes.has('DUPLICATE_PERSONA_REF')) {
    bar.append(
      makeActionBtn(
        'Deduplicate Personas',
        'Remove duplicate persona IDs on stories without touching unresolved refs',
        actions.onDeduplicatePersonaRefs,
      ),
    );
  }

  if (
    (codes.has('DANGLING_STEP_REF') || codes.has('DANGLING_RELEASE_REF')) &&
    state.map.steps.length > 0 &&
    state.map.releases.length > 0
  ) {
    bar.append(
      makeActionBtn(
        'Reassign All Orphans',
        'Move all orphan stories into the first valid step/release while keeping valid refs',
        actions.onReassignAllOrphans,
      ),
    );
  }

  if (codes.has('DANGLING_ACTIVITY_REF')) {
    bar.append(
      makeActionBtn(
        'Ungroup Missing Activities',
        'Clear dangling activityId references on steps',
        () => actions.onClearDanglingActivityRefs(),
      ),
    );
  }

  return bar.childElementCount > 0 ? bar : null;
}

function createBannerCard(
  variant: 'error' | 'warning',
  heading: string,
  validation: ValidationResult,
  onClose: () => void,
  map: StoryMap | null,
  recoveryActions: ValidationBannerActions | null,
  quickFixBar: HTMLElement | null,
): HTMLElement {
  const section = document.createElement('section');
  section.className = `validation-banner validation-banner-${variant}`;
  section.setAttribute('role', variant === 'error' ? 'alert' : 'status');

  const header = document.createElement('div');
  header.className = 'validation-banner-header';

  const title = document.createElement('strong');
  title.className = 'validation-banner-title';
  title.textContent = heading;

  const headerRight = document.createElement('div');
  headerRight.className = 'validation-banner-controls';

  if (quickFixBar) {
    headerRight.append(quickFixBar);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.textContent = variant === 'error' ? 'Dismiss' : 'Hide';
  closeBtn.addEventListener('click', onClose);

  headerRight.append(closeBtn);
  header.append(title, headerRight);

  const list = document.createElement('ul');
  list.className = 'validation-issue-list';
  for (const issue of validation.issues) {
    list.append(createIssueRow(issue, map, recoveryActions));
  }

  section.append(header, list);
  return section;
}

export function renderValidationBanners(
  state: AppState,
  actions: ValidationBannerActions,
): HTMLElement | null {
  const hasLoadError = Boolean(state.loadError && state.loadError.issues.length > 0);
  const hasWarnings = state.validationBannerOpen && state.validation.issues.length > 0;

  if (!hasLoadError && !hasWarnings) {
    return null;
  }

  const container = document.createElement('div');
  container.className = 'validation-banners-stack';

  if (hasLoadError && state.loadError) {
    container.append(
      createBannerCard(
        'error',
        state.loadErrorTitle ?? 'Could not load JSON file (keeping current map)',
        state.loadError,
        actions.onDismissLoadError,
        null,
        null,
        null,
      ),
    );
  }

  if (hasWarnings) {
    const count = state.validation.issues.length;
    const quickFixBar = createQuickFixBar(state, actions);
    container.append(
      createBannerCard(
        'warning',
        `Loaded with ${count} validation ${count === 1 ? 'issue' : 'issues'}`,
        state.validation,
        actions.onCloseWarnings,
        state.map,
        actions,
        quickFixBar,
      ),
    );
  }

  return container;
}
