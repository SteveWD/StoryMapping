import {
  type EntityKind,
  type Persona,
  type Story,
  type StoryMap,
  type ValidationResult,
} from '../model/types';
import { createDefaultStoryMap } from '../model/defaults';
import { importStoryMap, serializeStoryMap } from '../model/serialize';
import { validateStoryMap } from '../model/validate';

export const DRAFT_STORAGE_KEY = 'storymapping:draft:v1';
export const THEME_STORAGE_KEY = 'storymapping:theme';
export const UNASSIGNED_PERSONA_FILTER = '__unassigned__';
const MAX_HISTORY = 50;
const DRAFT_SAVE_DEBOUNCE_MS = 300;

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export type SelectedEntity =
  | {
      kind: EntityKind;
      id: string;
    }
  | {
      kind: 'meta';
    };

export type QuickAddTarget =
  | { kind: 'story'; stepId: string; releaseId: string }
  | { kind: 'step'; activityId?: string }
  | { kind: 'release' }
  | { kind: 'activity' };

export interface ToastMessage {
  id: number;
  message: string;
}

export interface AppState {
  map: StoryMap;
  past: StoryMap[];
  future: StoryMap[];
  dirty: boolean;
  fileName: string | null;
  hasFileHandle: boolean;
  selectedEntity: SelectedEntity | null;
  personaDrawerOpen: boolean;
  quickAdd: QuickAddTarget | null;
  personaFilterId: string | null;
  searchQuery: string;
  collapsedReleaseIds: string[];
  validation: ValidationResult;
  validationBannerOpen: boolean;
  loadError: ValidationResult | null;
  loadErrorTitle: string | null;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  toast: ToastMessage | null;
}

export type StoreListener = (state: AppState) => void;

interface PersistedDraft {
  mapJson: string;
  fileName: string | null;
  dirty: boolean;
  savedAt: string;
}

export function storyMatchesFilters(
  story: Story,
  personasById: ReadonlyMap<string, Persona>,
  personaFilterId: string | null,
  searchQuery: string,
): boolean {
  if (personaFilterId !== null) {
    if (personaFilterId === UNASSIGNED_PERSONA_FILTER) {
      if (story.personaIds && story.personaIds.length > 0) {
        return false;
      }
    } else if (!story.personaIds?.includes(personaFilterId)) {
      return false;
    }
  }

  const trimmedQuery = searchQuery.trim().toLowerCase();
  if (!trimmedQuery) {
    return true;
  }

  if (story.id.toLowerCase().includes(trimmedQuery)) return true;
  if (story.title.toLowerCase().includes(trimmedQuery)) return true;
  if (story.description?.toLowerCase().includes(trimmedQuery)) return true;
  if (
    story.acceptanceCriteria?.some((criterion) =>
      criterion.toLowerCase().includes(trimmedQuery),
    )
  ) {
    return true;
  }

  if (story.personaIds) {
    for (const pid of story.personaIds) {
      if (pid.toLowerCase().includes(trimmedQuery)) return true;
      const persona = personasById.get(pid);
      if (persona && persona.name.toLowerCase().includes(trimmedQuery)) {
        return true;
      }
    }
  }

  return false;
}

export function hasActiveFilters(state: Pick<AppState, 'personaFilterId' | 'searchQuery'>): boolean {
  return state.personaFilterId !== null || state.searchQuery.trim().length > 0;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return null;
}

function detectSystemTheme(): ResolvedTheme {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // Ignore in non-DOM environments
  }
  return 'light';
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === 'system' ? detectSystemTheme() : preference;
}

function loadThemePreference(): ThemePreference {
  const storage = getSafeStorage();
  const saved = storage?.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark' || saved === 'system') {
    return saved;
  }
  return 'system';
}

function loadPersistedDraft(): {
  map: StoryMap;
  validation: ValidationResult;
  fileName: string | null;
  dirty: boolean;
} | null {
  const storage = getSafeStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDraft>;
    if (typeof parsed.mapJson !== 'string') return null;

    const imported = importStoryMap(parsed.mapJson);
    if (!imported.ok) return null;

    return {
      map: imported.map,
      validation: imported.validation,
      fileName: typeof parsed.fileName === 'string' ? parsed.fileName : null,
      dirty: Boolean(parsed.dirty),
    };
  } catch {
    return null;
  }
}

function isSelectedEntityPresent(map: StoryMap, selected: SelectedEntity | null): boolean {
  if (!selected) return false;
  if (selected.kind === 'meta') return true;
  switch (selected.kind) {
    case 'persona':
      return map.personas.some((p) => p.id === selected.id);
    case 'activity':
      return map.activities.some((a) => a.id === selected.id);
    case 'step':
      return map.steps.some((s) => s.id === selected.id);
    case 'release':
      return map.releases.some((r) => r.id === selected.id);
    case 'story':
      return map.stories.some((s) => s.id === selected.id);
  }
}

function isQuickAddStillValid(map: StoryMap, quickAdd: QuickAddTarget | null): boolean {
  if (!quickAdd) return false;
  if (quickAdd.kind === 'step' && quickAdd.activityId) {
    return map.activities.some((a) => a.id === quickAdd.activityId);
  }
  if (quickAdd.kind !== 'story') return true;
  return (
    map.steps.some((s) => s.id === quickAdd.stepId) &&
    map.releases.some((r) => r.id === quickAdd.releaseId)
  );
}

export interface CreateStoreOptions {
  initialMap?: StoryMap;
  initialFileName?: string | null;
  restoreDraft?: boolean;
  persistDraft?: boolean;
}

export class Store {
  private state: AppState;
  private listeners = new Set<StoreListener>();
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private nextToastId = 1;
  private readonly persistDraftEnabled: boolean;
  private mediaQueryList: MediaQueryList | null = null;
  private readonly handleSystemThemeChange = (): void => {
    if (this.state.themePreference === 'system') {
      const resolvedTheme = resolveTheme('system');
      if (resolvedTheme !== this.state.resolvedTheme) {
        this.setState({ resolvedTheme });
      }
    }
  };

  constructor(options: CreateStoreOptions = {}) {
    this.persistDraftEnabled = options.persistDraft ?? true;
    const restored = options.restoreDraft !== false ? loadPersistedDraft() : null;

    const initialMap = restored?.map ?? options.initialMap ?? createDefaultStoryMap();
    const initialValidation = restored?.validation ?? validateStoryMap(initialMap);
    const initialFileName = restored ? restored.fileName : (options.initialFileName ?? null);
    const initialDirty = restored ? restored.dirty : false;
    const themePreference = loadThemePreference();
    const resolvedTheme = resolveTheme(themePreference);

    this.state = {
      map: initialMap,
      past: [],
      future: [],
      dirty: initialDirty,
      fileName: initialFileName,
      hasFileHandle: false,
      selectedEntity: null,
      personaDrawerOpen: false,
      quickAdd: null,
      personaFilterId: null,
      searchQuery: '',
      collapsedReleaseIds: [],
      validation: initialValidation,
      validationBannerOpen: initialValidation.issues.length > 0,
      loadError: null,
      loadErrorTitle: null,
      themePreference,
      resolvedTheme,
      toast: null,
    };

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQueryList = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaQueryList.addEventListener?.('change', this.handleSystemThemeChange);
    }
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  destroy(): void {
    if (this.draftTimer) clearTimeout(this.draftTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.mediaQueryList?.removeEventListener?.('change', this.handleSystemThemeChange);
    this.listeners.clear();
  }

  private setState(partial: Partial<AppState>, persistDraft = false): void {
    this.state = { ...this.state, ...partial };
    if (persistDraft && this.persistDraftEnabled) {
      this.scheduleDraftSave();
    }
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private scheduleDraftSave(): void {
    if (this.draftTimer) {
      clearTimeout(this.draftTimer);
    }
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null;
      this.saveDraftNow();
    }, DRAFT_SAVE_DEBOUNCE_MS);
  }

  flushPendingDraft(): void {
    if (this.draftTimer !== null) {
      clearTimeout(this.draftTimer);
      this.draftTimer = null;
      this.saveDraftNow();
    }
  }

  saveDraftNow(): void {
    if (this.draftTimer !== null) {
      clearTimeout(this.draftTimer);
      this.draftTimer = null;
    }
    if (!this.persistDraftEnabled) return;
    const storage = getSafeStorage();
    if (!storage) return;
    try {
      const payload: PersistedDraft = {
        mapJson: serializeStoryMap(this.state.map),
        fileName: this.state.fileName,
        dirty: this.state.dirty,
        savedAt: new Date().toISOString(),
      };
      storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / privacy errors
    }
  }

  commitMap(nextMap: StoryMap, options: { pushUndo?: boolean; markDirty?: boolean } = {}): void {
    const pushUndo = options.pushUndo ?? true;
    const markDirty = options.markDirty ?? true;

    const nextPast = pushUndo
      ? [...this.state.past.slice(-(MAX_HISTORY - 1)), this.state.map]
      : this.state.past;

    const validation = validateStoryMap(nextMap);
    const personaFilterStillValid =
      this.state.personaFilterId === null ||
      this.state.personaFilterId === UNASSIGNED_PERSONA_FILTER ||
      nextMap.personas.some((p) => p.id === this.state.personaFilterId);

    const selectedEntity = isSelectedEntityPresent(nextMap, this.state.selectedEntity)
      ? this.state.selectedEntity
      : null;
    const quickAdd = isQuickAddStillValid(nextMap, this.state.quickAdd)
      ? this.state.quickAdd
      : null;

    this.setState(
      {
        map: nextMap,
        past: nextPast,
        future: pushUndo ? [] : this.state.future,
        dirty: markDirty ? true : this.state.dirty,
        selectedEntity,
        quickAdd,
        personaFilterId: personaFilterStillValid ? this.state.personaFilterId : null,
        validation,
        loadError: null,
        loadErrorTitle: null,
      },
      true,
    );
  }

  loadMap(
    map: StoryMap,
    validation: ValidationResult,
    options: { fileName?: string | null; dirty?: boolean; hasFileHandle?: boolean } = {},
  ): void {
    this.setState(
      {
        map,
        past: [],
        future: [],
        dirty: options.dirty ?? false,
        fileName: options.fileName ?? null,
        hasFileHandle: options.hasFileHandle ?? false,
        selectedEntity: null,
        personaDrawerOpen: false,
        quickAdd: null,
        personaFilterId: null,
        searchQuery: '',
        collapsedReleaseIds: [],
        validation,
        validationBannerOpen: validation.issues.length > 0,
        loadError: null,
        loadErrorTitle: null,
      },
      true,
    );
  }

  newMap(): void {
    const fresh = createDefaultStoryMap();
    this.loadMap(fresh, validateStoryMap(fresh), {
      fileName: null,
      dirty: false,
      hasFileHandle: false,
    });
  }

  setLoadError(validation: ValidationResult | null, title?: string): void {
    this.setState({
      loadError: validation,
      loadErrorTitle: validation ? (title ?? null) : null,
    });
  }

  undo(): boolean {
    if (this.state.past.length === 0) return false;
    const previous = this.state.past[this.state.past.length - 1]!;
    const nextPast = this.state.past.slice(0, -1);
    const nextFuture = [this.state.map, ...this.state.future.slice(0, MAX_HISTORY - 1)];
    const selectedEntity = isSelectedEntityPresent(previous, this.state.selectedEntity)
      ? this.state.selectedEntity
      : null;
    const quickAdd = isQuickAddStillValid(previous, this.state.quickAdd)
      ? this.state.quickAdd
      : null;
    const personaFilterStillValid =
      this.state.personaFilterId === null ||
      this.state.personaFilterId === UNASSIGNED_PERSONA_FILTER ||
      previous.personas.some((p) => p.id === this.state.personaFilterId);

    this.setState(
      {
        map: previous,
        past: nextPast,
        future: nextFuture,
        dirty: true,
        selectedEntity,
        quickAdd,
        personaFilterId: personaFilterStillValid ? this.state.personaFilterId : null,
        validation: validateStoryMap(previous),
      },
      true,
    );
    return true;
  }

  redo(): boolean {
    if (this.state.future.length === 0) return false;
    const next = this.state.future[0]!;
    const nextFuture = this.state.future.slice(1);
    const nextPast = [...this.state.past.slice(-(MAX_HISTORY - 1)), this.state.map];
    const selectedEntity = isSelectedEntityPresent(next, this.state.selectedEntity)
      ? this.state.selectedEntity
      : null;
    const quickAdd = isQuickAddStillValid(next, this.state.quickAdd) ? this.state.quickAdd : null;
    const personaFilterStillValid =
      this.state.personaFilterId === null ||
      this.state.personaFilterId === UNASSIGNED_PERSONA_FILTER ||
      next.personas.some((p) => p.id === this.state.personaFilterId);

    this.setState(
      {
        map: next,
        past: nextPast,
        future: nextFuture,
        dirty: true,
        selectedEntity,
        quickAdd,
        personaFilterId: personaFilterStillValid ? this.state.personaFilterId : null,
        validation: validateStoryMap(next),
      },
      true,
    );
    return true;
  }

  setSearchQuery(searchQuery: string): void {
    if (searchQuery === this.state.searchQuery) return;
    this.setState({ searchQuery });
  }

  setPersonaFilter(personaFilterId: string | null): void {
    if (personaFilterId === this.state.personaFilterId) return;
    this.setState({ personaFilterId });
  }

  toggleReleaseCollapsed(releaseId: string): void {
    const exists = this.state.collapsedReleaseIds.includes(releaseId);
    const collapsedReleaseIds = exists
      ? this.state.collapsedReleaseIds.filter((id) => id !== releaseId)
      : [...this.state.collapsedReleaseIds, releaseId];
    this.setState({ collapsedReleaseIds });
  }

  toggleValidationBanner(open?: boolean): void {
    const nextOpen = open ?? !this.state.validationBannerOpen;
    if (nextOpen === this.state.validationBannerOpen) return;
    this.setState({ validationBannerOpen: nextOpen });
  }

  selectEntity(selectedEntity: SelectedEntity | null): void {
    this.setState({
      selectedEntity,
      personaDrawerOpen: selectedEntity !== null ? false : this.state.personaDrawerOpen,
    });
  }

  setPersonaDrawerOpen(open: boolean): void {
    if (open === this.state.personaDrawerOpen) return;
    this.setState({
      personaDrawerOpen: open,
      selectedEntity: open ? null : this.state.selectedEntity,
    });
  }

  setQuickAdd(quickAdd: QuickAddTarget | null): void {
    this.setState({ quickAdd });
  }

  setThemePreference(themePreference: ThemePreference): void {
    const storage = getSafeStorage();
    try {
      storage?.setItem(THEME_STORAGE_KEY, themePreference);
    } catch {
      // Ignore storage restrictions
    }
    this.setState({
      themePreference,
      resolvedTheme: resolveTheme(themePreference),
    });
  }

  toggleTheme(): void {
    const nextTheme: ThemePreference = this.state.resolvedTheme === 'dark' ? 'light' : 'dark';
    this.setThemePreference(nextTheme);
  }

  markSaved(fileName?: string | null, updatedAt?: string, hasFileHandle?: boolean): void {
    const nextMap =
      updatedAt !== undefined
        ? {
            ...this.state.map,
            meta: {
              ...this.state.map.meta,
              updatedAt,
            },
          }
        : this.state.map;

    this.setState(
      {
        map: nextMap,
        dirty: false,
        fileName: fileName !== undefined ? fileName : this.state.fileName,
        hasFileHandle: hasFileHandle !== undefined ? hasFileHandle : this.state.hasFileHandle,
      },
      true,
    );
  }

  showToast(message: string, durationMs = 2400): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const toast: ToastMessage = { id: this.nextToastId++, message };
    this.setState({ toast });

    this.toastTimer = setTimeout(() => {
      if (this.state.toast?.id === toast.id) {
        this.setState({ toast: null });
      }
    }, durationMs);
  }
}
