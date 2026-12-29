import { getStoryCountForPersona } from '../model/operations';
import { isFileSystemAccessSupported } from '../io/fileService';
import {
  hasActiveFilters,
  storyMatchesFilters,
  UNASSIGNED_PERSONA_FILTER,
  type AppState,
} from '../state/store';

export interface ToolbarActions {
  onEditMeta: () => void;
  onNewMap: () => void;
  onOpenFile: () => void;
  onReloadFile: () => void;
  onLoadSample: () => void;
  onSaveFile: () => void;
  onSaveAsFile: () => void;
  onTogglePersonaDrawer: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSearchChange: (query: string) => void;
  onPersonaFilterChange: (personaId: string | null) => void;
  onToggleValidationBanner: () => void;
  onToggleTheme: () => void;
}

export interface ToolbarController {
  element: HTMLElement;
  update: (state: AppState) => void;
  focusSearch: () => void;
}

function createIconSvg(pathD: string, viewBox = '0 0 24 24'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', pathD);
  svg.appendChild(path);
  return svg;
}

const SUN_ICON_PATH =
  'M12 3v2m0 14v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M3 12h2m14 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z';
const MOON_ICON_PATH = 'M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z';
const SEARCH_ICON_PATH = 'M21 21l-4.35-4.35M11 19a8 8 0 1 0 0-16a8 8 0 0 0 0 16z';
const UNDO_ICON_PATH = 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11';
const REDO_ICON_PATH = 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13';

export function createToolbar(actions: ToolbarActions): ToolbarController {
  const header = document.createElement('header');
  header.className = 'toolbar';

  // Left: Editable Title & identity
  const leftGroup = document.createElement('div');
  leftGroup.className = 'toolbar-group toolbar-brand';

  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className = 'toolbar-title-btn';
  titleBtn.title = 'Edit map title, description, and story ID prefix';
  titleBtn.addEventListener('click', actions.onEditMeta);

  const titleEl = document.createElement('h1');
  titleEl.className = 'toolbar-title';

  const prefixBadge = document.createElement('span');
  prefixBadge.className = 'prefix-pill';

  titleBtn.append(titleEl, prefixBadge);

  const dirtyDot = document.createElement('span');
  dirtyDot.className = 'dirty-dot';
  dirtyDot.title = 'Unsaved changes';
  dirtyDot.setAttribute('aria-label', 'Unsaved changes');

  const fileNameEl = document.createElement('span');
  fileNameEl.className = 'toolbar-filename';

  leftGroup.append(titleBtn, dirtyDot, fileNameEl);

  // Center: File & History buttons
  const fileGroup = document.createElement('div');
  fileGroup.className = 'toolbar-group toolbar-actions';

  const newBtn = document.createElement('button');
  newBtn.type = 'button';
  newBtn.className = 'btn btn-ghost';
  newBtn.textContent = 'New';
  newBtn.title = 'Start a fresh starter story map';
  newBtn.addEventListener('click', actions.onNewMap);

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'btn btn-secondary';
  openBtn.textContent = 'Open JSON';
  openBtn.title = isFileSystemAccessSupported()
    ? 'Open a local .json story map file from disk (supports in-place Save & Reload)'
    : 'Open a local .json story map file (or drag & drop anywhere)';
  openBtn.addEventListener('click', actions.onOpenFile);

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'btn btn-secondary';
  reloadBtn.textContent = 'Reload';
  reloadBtn.title = 'Reload from disk to pull in external / AI agent edits';
  reloadBtn.hidden = true;
  reloadBtn.addEventListener('click', actions.onReloadFile);

  const sampleBtn = document.createElement('button');
  sampleBtn.type = 'button';
  sampleBtn.className = 'btn btn-ghost';
  sampleBtn.textContent = 'Sample';
  sampleBtn.title = 'Load the bundled Invoice Tracker sample map';
  sampleBtn.addEventListener('click', actions.onLoadSample);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = isFileSystemAccessSupported() ? 'Save JSON' : 'Download JSON';
  saveBtn.title = 'Save canonical JSON file (Ctrl/Cmd+S)';
  saveBtn.addEventListener('click', actions.onSaveFile);

  const saveAsBtn = document.createElement('button');
  saveAsBtn.type = 'button';
  saveAsBtn.className = 'btn btn-ghost';
  saveAsBtn.textContent = 'Save As';
  saveAsBtn.title = 'Save a copy to another file (Ctrl/Cmd+Shift+S)';
  saveAsBtn.hidden = true;
  saveAsBtn.addEventListener('click', actions.onSaveAsFile);

  const historyDivider = document.createElement('span');
  historyDivider.className = 'toolbar-divider';
  historyDivider.setAttribute('aria-hidden', 'true');

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'btn btn-icon';
  undoBtn.title = 'Undo (Ctrl/Cmd+Z)';
  undoBtn.setAttribute('aria-label', 'Undo');
  undoBtn.append(createIconSvg(UNDO_ICON_PATH));
  undoBtn.addEventListener('click', actions.onUndo);

  const redoBtn = document.createElement('button');
  redoBtn.type = 'button';
  redoBtn.className = 'btn btn-icon';
  redoBtn.title = 'Redo (Ctrl/Cmd+Shift+Z)';
  redoBtn.setAttribute('aria-label', 'Redo');
  redoBtn.append(createIconSvg(REDO_ICON_PATH));
  redoBtn.addEventListener('click', actions.onRedo);

  fileGroup.append(
    newBtn,
    openBtn,
    reloadBtn,
    sampleBtn,
    saveBtn,
    saveAsBtn,
    historyDivider,
    undoBtn,
    redoBtn,
  );

  // Right: Personas manager, Persona filter, Search, Validation pill, Theme toggle
  const rightGroup = document.createElement('div');
  rightGroup.className = 'toolbar-group toolbar-controls';

  const personasBtn = document.createElement('button');
  personasBtn.type = 'button';
  personasBtn.className = 'btn btn-secondary';
  personasBtn.title = 'Manage persona definitions';
  personasBtn.addEventListener('click', actions.onTogglePersonaDrawer);

  const personaSelectWrap = document.createElement('label');
  personaSelectWrap.className = 'persona-filter-wrap';
  personaSelectWrap.setAttribute('aria-label', 'Filter by persona');

  const personaSelect = document.createElement('select');
  personaSelect.className = 'select-input';
  personaSelect.title = 'Highlight stories by persona';
  personaSelect.addEventListener('change', () => {
    const val = personaSelect.value;
    actions.onPersonaFilterChange(val === '' ? null : val);
  });
  personaSelectWrap.append(personaSelect);

  const searchWrap = document.createElement('div');
  searchWrap.className = 'search-wrap';

  const searchIcon = createIconSvg(SEARCH_ICON_PATH);
  searchIcon.classList.add('search-icon');

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'search-input';
  searchInput.placeholder = 'Search ID, persona, title…';
  searchInput.setAttribute('aria-label', 'Search stories by ID, persona, title, or description');
  searchInput.addEventListener('input', () => {
    actions.onSearchChange(searchInput.value);
  });

  const clearSearchBtn = document.createElement('button');
  clearSearchBtn.type = 'button';
  clearSearchBtn.className = 'search-clear-btn';
  clearSearchBtn.textContent = '×';
  clearSearchBtn.title = 'Clear search';
  clearSearchBtn.setAttribute('aria-label', 'Clear search');
  clearSearchBtn.addEventListener('click', () => {
    actions.onSearchChange('');
    searchInput.focus();
  });

  searchWrap.append(searchIcon, searchInput, clearSearchBtn);

  const matchCountPill = document.createElement('span');
  matchCountPill.className = 'match-count-pill';

  const validationBtn = document.createElement('button');
  validationBtn.type = 'button';
  validationBtn.className = 'validation-pill';
  validationBtn.addEventListener('click', actions.onToggleValidationBanner);

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'btn btn-icon theme-toggle-btn';
  themeBtn.addEventListener('click', actions.onToggleTheme);

  rightGroup.append(
    personasBtn,
    personaSelectWrap,
    searchWrap,
    matchCountPill,
    validationBtn,
    themeBtn,
  );

  header.append(leftGroup, fileGroup, rightGroup);

  let lastPersonaSignature = '';

  function update(state: AppState): void {
    const { map } = state;
    titleEl.textContent = map.meta.title;
    titleBtn.classList.toggle('active', state.selectedEntity?.kind === 'meta');
    titleBtn.title = map.meta.description
      ? `${map.meta.description} (Click to edit map settings)`
      : 'Click to edit map title, description, and story ID prefix';
    prefixBadge.textContent = `${map.meta.storyIdPrefix}-###`;
    dirtyDot.hidden = !state.dirty;

    if (state.fileName) {
      fileNameEl.textContent = state.fileName;
      fileNameEl.hidden = false;
      fileNameEl.classList.toggle('toolbar-filename-linked', state.hasFileHandle);
      fileNameEl.title = state.hasFileHandle
        ? `Linked to local file "${state.fileName}" — Save writes in-place and Reload reads external edits`
        : state.fileName;
    } else {
      fileNameEl.textContent = '';
      fileNameEl.hidden = true;
      fileNameEl.classList.remove('toolbar-filename-linked');
      fileNameEl.title = '';
    }

    // File System Access controls
    reloadBtn.hidden = !state.hasFileHandle;
    if (state.hasFileHandle) {
      reloadBtn.title = `Reload "${state.fileName ?? 'file'}" from disk to pull in external / AI agent edits`;
      saveBtn.textContent = 'Save';
      saveBtn.title = `Save in-place to "${state.fileName ?? 'file'}" (Ctrl/Cmd+S)`;
      saveAsBtn.hidden = false;
    } else {
      const fsaSupported = isFileSystemAccessSupported();
      saveBtn.textContent = fsaSupported ? 'Save JSON' : 'Download JSON';
      saveBtn.title = fsaSupported
        ? 'Save canonical JSON file to disk (Ctrl/Cmd+S)'
        : 'Download canonical JSON file (Ctrl/Cmd+S)';
      saveAsBtn.hidden = true;
    }

    // Undo / Redo states
    undoBtn.disabled = state.past.length === 0;
    redoBtn.disabled = state.future.length === 0;

    // Personas manager button
    personasBtn.textContent =
      map.personas.length > 0 ? `Personas (${map.personas.length})` : 'Personas';
    personasBtn.classList.toggle('btn-active', state.personaDrawerOpen);
    personasBtn.setAttribute('aria-pressed', String(state.personaDrawerOpen));

    // Update persona filter options only when personas or counts change
    const personaSignature = [
      map.personas.map((p) => `${p.id}:${p.name}:${getStoryCountForPersona(map, p.id)}`).join('|'),
      map.stories.filter((s) => !s.personaIds || s.personaIds.length === 0).length,
    ].join('::');

    if (personaSignature !== lastPersonaSignature) {
      lastPersonaSignature = personaSignature;
      personaSelect.replaceChildren();

      const allOption = document.createElement('option');
      allOption.value = '';
      allOption.textContent = `All Personas (${map.stories.length})`;
      personaSelect.append(allOption);

      for (const persona of map.personas) {
        const option = document.createElement('option');
        option.value = persona.id;
        const count = getStoryCountForPersona(map, persona.id);
        option.textContent = `${persona.name} (${count})`;
        personaSelect.append(option);
      }

      const unassignedCount = map.stories.filter(
        (s) => !s.personaIds || s.personaIds.length === 0,
      ).length;
      if (map.personas.length > 0 || unassignedCount > 0) {
        const unassignedOption = document.createElement('option');
        unassignedOption.value = UNASSIGNED_PERSONA_FILTER;
        unassignedOption.textContent = `Unassigned (${unassignedCount})`;
        personaSelect.append(unassignedOption);
      }
    }

    const desiredPersonaValue = state.personaFilterId ?? '';
    if (personaSelect.value !== desiredPersonaValue) {
      personaSelect.value = desiredPersonaValue;
    }
    personaSelect.classList.toggle('filter-active', state.personaFilterId !== null);

    // Sync search input without clobbering active cursor
    if (searchInput.value !== state.searchQuery) {
      searchInput.value = state.searchQuery;
    }
    clearSearchBtn.hidden = state.searchQuery.length === 0;

    // Filter match count pill
    const filtersActive = hasActiveFilters(state);
    if (filtersActive) {
      const personasById = new Map(map.personas.map((p) => [p.id, p]));
      const matchCount = map.stories.filter((story) =>
        storyMatchesFilters(story, personasById, state.personaFilterId, state.searchQuery),
      ).length;
      matchCountPill.textContent = `${matchCount} / ${map.stories.length} shown`;
      matchCountPill.hidden = false;
    } else {
      matchCountPill.hidden = true;
    }

    // Validation status pill
    const issueCount = state.validation.issues.length;
    if (issueCount > 0) {
      const hasErrors = state.validation.errors.length > 0;
      validationBtn.hidden = false;
      validationBtn.classList.toggle('validation-pill-error', hasErrors);
      validationBtn.setAttribute('aria-expanded', String(state.validationBannerOpen));
      validationBtn.textContent = `⚠ ${issueCount} ${issueCount === 1 ? 'issue' : 'issues'}`;
      validationBtn.title = 'Toggle validation issues panel';
    } else {
      validationBtn.hidden = true;
    }

    // Theme toggle button
    const isDark = state.resolvedTheme === 'dark';
    const nextModeLabel = isDark ? 'Switch to light theme' : 'Switch to dark theme';
    const sourceLabel = state.themePreference === 'system' ? ' (System)' : '';
    themeBtn.title = `${nextModeLabel} — Current: ${isDark ? 'Dark' : 'Light'}${sourceLabel}`;
    themeBtn.setAttribute('aria-label', nextModeLabel);
    themeBtn.replaceChildren(createIconSvg(isDark ? SUN_ICON_PATH : MOON_ICON_PATH));
  }

  return {
    element: header,
    update,
    focusSearch: () => {
      searchInput.focus();
      searchInput.select();
    },
  };
}
