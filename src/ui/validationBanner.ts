import type { ValidationIssue, ValidationResult } from '../model/types';
import type { AppState } from '../state/store';

export interface ValidationBannerActions {
  onDismissLoadError: () => void;
  onCloseWarnings: () => void;
}

function createIssueRow(issue: ValidationIssue): HTMLLIElement {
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

  return li;
}

function createBannerCard(
  variant: 'error' | 'warning',
  heading: string,
  validation: ValidationResult,
  onClose: () => void,
): HTMLElement {
  const section = document.createElement('section');
  section.className = `validation-banner validation-banner-${variant}`;
  section.setAttribute('role', variant === 'error' ? 'alert' : 'status');

  const header = document.createElement('div');
  header.className = 'validation-banner-header';

  const title = document.createElement('strong');
  title.className = 'validation-banner-title';
  title.textContent = heading;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.textContent = variant === 'error' ? 'Dismiss' : 'Hide';
  closeBtn.addEventListener('click', onClose);

  header.append(title, closeBtn);

  const list = document.createElement('ul');
  list.className = 'validation-issue-list';
  for (const issue of validation.issues) {
    list.append(createIssueRow(issue));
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
        'Could not load JSON file (keeping current map)',
        state.loadError,
        actions.onDismissLoadError,
      ),
    );
  }

  if (hasWarnings) {
    const count = state.validation.issues.length;
    container.append(
      createBannerCard(
        'warning',
        `Loaded with ${count} validation ${count === 1 ? 'issue' : 'issues'}`,
        state.validation,
        actions.onCloseWarnings,
      ),
    );
  }

  return container;
}
