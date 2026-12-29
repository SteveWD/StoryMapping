import './styles/main.css';
import sampleStoryMapRaw from '../examples/sample-storymap.json?raw';
import { importStoryMap } from './model/serialize';
import { isEntityIdInUse, isValidEntityId } from './model/ids';
import { buildValidationResult } from './model/validate';
import {
  addActivity,
  addPersona,
  addRelease,
  addStep,
  addStepToActivity,
  addStory,
  assignPersonaToStory,
  assignStepToActivity,
  clearDanglingActivityRefs,
  deduplicateStoryPersonaRefs,
  deleteActivity,
  deletePersona,
  deleteRelease,
  deleteStep,
  deleteStory,
  moveRelease,
  moveStep,
  moveStory,
  reassignAllOrphanStories,
  removeDanglingPersonaRefs,
  reorderActivities,
  reorderPersonas,
  resolveDuplicateIds,
  updateActivity,
  updateMeta,
  updatePersona,
  updateRelease,
  updateStep,
  updateStory,
} from './model/operations';
import { Store, UNASSIGNED_PERSONA_FILTER, type AppState } from './state/store';
import {
  attachWindowFileDrop,
  openJsonFile,
  reloadFromFileHandle,
  saveStoryMapWithPickerOrDownload,
  saveToFileHandle,
  type LocalFileHandle,
} from './io/fileService';
import { createToolbar } from './ui/toolbar';
import { renderValidationBanners } from './ui/validationBanner';
import { copyTextToClipboard } from './ui/card';
import { createDragDropManager, isStoryMoveNoOp } from './ui/dragDrop';
import { renderBoardScroller } from './ui/board';
import { renderEditorDrawer, type EditorDrawerHandle } from './ui/editorDrawer';
import { renderPersonaDrawer } from './ui/personaDrawer';

function loadInitialSample() {
  const imported = importStoryMap(sampleStoryMapRaw);
  if (imported.ok) {
    return {
      map: imported.map,
      fileName: 'sample-storymap.json',
    };
  }
  return {};
}

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const initialSample = loadInitialSample();
  const store = new Store({
    initialMap: initialSample.map,
    initialFileName: initialSample.fileName ?? null,
    restoreDraft: true,
    persistDraft: true,
  });

  // App shell structure
  const shell = document.createElement('div');
  shell.className = 'app-shell';

  const bannerSlot = document.createElement('div');
  bannerSlot.className = 'banner-slot';

  const mainSlot = document.createElement('main');
  mainSlot.className = 'main-slot';

  const workspace = document.createElement('div');
  workspace.className = 'board-workspace';

  const boardSlot = document.createElement('div');
  boardSlot.className = 'board-slot';

  const drawerSlot = document.createElement('div');
  drawerSlot.className = 'drawer-slot';

  workspace.append(boardSlot, drawerSlot);
  mainSlot.append(workspace);

  const dropOverlay = document.createElement('div');
  dropOverlay.className = 'drop-overlay';
  dropOverlay.hidden = true;
  const dropBox = document.createElement('div');
  dropBox.className = 'drop-overlay-box';
  dropBox.textContent = 'Drop a .json story map file to open';
  dropOverlay.append(dropBox);

  const toastEl = document.createElement('div');
  toastEl.className = 'toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  toastEl.hidden = true;

  let activeEditorHandle: EditorDrawerHandle | null = null;
  let activeFileHandle: LocalFileHandle | null = null;
  let pendingFocusNewCriterion = false;
  let pointerDown = false;

  window.addEventListener(
    'pointerdown',
    () => {
      pointerDown = true;
    },
    true,
  );
  window.addEventListener(
    'pointerup',
    () => {
      pointerDown = false;
    },
    true,
  );
  window.addEventListener(
    'pointercancel',
    () => {
      pointerDown = false;
    },
    true,
  );

  function flushActiveEditor(): void {
    activeEditorHandle?.flushPendingEdits();
  }

  function confirmDiscardIfDirty(actionDescription: string): boolean {
    flushActiveEditor();
    if (!store.getState().dirty) return true;
    return window.confirm(`You have unsaved changes. ${actionDescription} anyway?`);
  }

  function loadJsonContent(
    name: string,
    content: string,
    handle: LocalFileHandle | null = null,
    verb: 'Loaded' | 'Reloaded' = 'Loaded',
  ): void {
    const result = importStoryMap(content);
    if (!result.ok) {
      store.setLoadError(result.validation, 'Could not load JSON file (keeping current map)');
      return;
    }

    activeFileHandle = handle;
    store.loadMap(result.map, result.validation, {
      fileName: name,
      dirty: false,
      hasFileHandle: handle !== null,
    });

    const warningCount = result.validation.warnings.length;
    if (warningCount > 0) {
      store.showToast(
        `${verb} ${name} with ${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`,
      );
    } else {
      store.showToast(`${verb} ${name}`);
    }
  }

  async function handleOpenFile(): Promise<void> {
    if (!confirmDiscardIfDirty('Open another file')) return;
    try {
      const file = await openJsonFile();
      if (!file) return;
      loadJsonContent(file.name, file.content, file.handle);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      store.setLoadError(
        buildValidationResult([
          {
            severity: 'error',
            code: 'FILE_IO_ERROR',
            message: `Failed to open file: ${message}`,
          },
        ]),
        'Could not open file (keeping current map)',
      );
    }
  }

  async function handleReloadFile(): Promise<void> {
    if (!activeFileHandle) return;
    if (!confirmDiscardIfDirty(`Reload "${activeFileHandle.name}" from disk`)) return;
    try {
      const file = await reloadFromFileHandle(activeFileHandle);
      loadJsonContent(file.name, file.content, file.handle, 'Reloaded');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      store.setLoadError(
        buildValidationResult([
          {
            severity: 'error',
            code: 'FILE_IO_ERROR',
            message: `Failed to reload from disk: ${message}`,
          },
        ]),
        'Could not reload file from disk (keeping current map)',
      );
    }
  }

  function handleLoadSample(): void {
    if (!confirmDiscardIfDirty('Load the sample map')) return;
    loadJsonContent('sample-storymap.json', sampleStoryMapRaw, null);
  }

  async function handleSaveFile(forceSaveAs = false): Promise<void> {
    flushActiveEditor();
    const state = store.getState();
    try {
      const result =
        !forceSaveAs && activeFileHandle
          ? await saveToFileHandle(activeFileHandle, state.map, {
              updateTimestamp: state.dirty,
            })
          : await saveStoryMapWithPickerOrDownload(state.map, {
              preferredFileName: state.fileName,
              updateTimestamp: state.dirty,
            });

      if (!result) return;

      if (result.handle) {
        activeFileHandle = result.handle;
      } else if (forceSaveAs && result.mode === 'download') {
        activeFileHandle = null;
      }
      store.markSaved(result.fileName, result.updatedAt, activeFileHandle !== null);
      store.showToast(
        result.mode === 'in-place'
          ? `Saved ${result.fileName}`
          : `Downloaded ${result.fileName}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      store.setLoadError(
        buildValidationResult([
          {
            severity: 'error',
            code: 'FILE_IO_ERROR',
            message: `Failed to save file: ${message}`,
          },
        ]),
        'Could not save file to disk',
      );
    }
  }

  async function handleCopyStoryId(storyId: string): Promise<void> {
    const ok = await copyTextToClipboard(storyId);
    store.showToast(ok ? `Copied ${storyId}` : `Could not copy ${storyId}`);
  }

  function handleUndo(): void {
    if (store.undo()) {
      store.showToast('Undid last change');
    }
  }

  function handleRedo(): void {
    if (store.redo()) {
      store.showToast('Redid change');
    }
  }

  const dragDrop = createDragDropManager({
    onMoveStory: (storyId, stepId, releaseId, indexInCell) => {
      const currentMap = store.getState().map;
      if (isStoryMoveNoOp(currentMap, storyId, stepId, releaseId, indexInCell)) {
        return;
      }
      const nextMap = moveStory(currentMap, storyId, {
        stepId,
        releaseId,
        indexInCell,
      });
      store.commitMap(nextMap);
    },
    onMoveStep: (stepId, toIndex) => {
      const nextMap = moveStep(store.getState().map, stepId, toIndex);
      store.commitMap(nextMap);
    },
    onAssignStepToActivity: (stepId, activityId) => {
      flushActiveEditor();
      const currentMap = store.getState().map;
      const nextMap = assignStepToActivity(currentMap, stepId, activityId);
      if (nextMap === currentMap) return;
      store.commitMap(nextMap);
      if (activityId) {
        const activity = nextMap.activities.find((a) => a.id === activityId);
        store.showToast(
          activity ? `Grouped ${stepId} under ${activity.title}` : `Assigned ${stepId} to ${activityId}`,
        );
      } else {
        store.showToast(`Ungrouped ${stepId}`);
      }
    },
    onMoveRelease: (releaseId, toIndex) => {
      const nextMap = moveRelease(store.getState().map, releaseId, toIndex);
      store.commitMap(nextMap);
    },
  });

  const toolbar = createToolbar({
    onEditMeta: () => {
      flushActiveEditor();
      const current = store.getState().selectedEntity;
      if (current?.kind === 'meta') {
        store.selectEntity(null);
      } else {
        store.selectEntity({ kind: 'meta' });
      }
    },
    onNewMap: () => {
      if (!confirmDiscardIfDirty('Start a new story map')) return;
      activeFileHandle = null;
      store.newMap();
      store.showToast('Created new story map');
    },
    onOpenFile: () => {
      void handleOpenFile();
    },
    onReloadFile: () => {
      void handleReloadFile();
    },
    onLoadSample: handleLoadSample,
    onSaveFile: () => {
      void handleSaveFile(false);
    },
    onSaveAsFile: () => {
      void handleSaveFile(true);
    },
    onTogglePersonaDrawer: () => {
      flushActiveEditor();
      store.setPersonaDrawerOpen(!store.getState().personaDrawerOpen);
    },
    onUndo: handleUndo,
    onRedo: handleRedo,
    onSearchChange: (query) => store.setSearchQuery(query),
    onPersonaFilterChange: (personaId) => store.setPersonaFilter(personaId),
    onToggleValidationBanner: () => store.toggleValidationBanner(),
    onToggleTheme: () => store.toggleTheme(),
  });

  shell.append(toolbar.element, bannerSlot, mainSlot, dropOverlay, toastEl);
  root.replaceChildren(shell);

  let lastToastId: number | null = null;
  let prevState: AppState | null = null;

  function boardNeedsRender(prev: AppState | null, next: AppState): boolean {
    if (!prev) return true;
    return (
      prev.map !== next.map ||
      prev.selectedEntity !== next.selectedEntity ||
      prev.personaFilterId !== next.personaFilterId ||
      prev.searchQuery !== next.searchQuery ||
      prev.collapsedReleaseIds !== next.collapsedReleaseIds ||
      prev.quickAdd !== next.quickAdd
    );
  }

  function drawerNeedsRender(prev: AppState | null, next: AppState): boolean {
    if (!prev) return true;
    if (prev.personaDrawerOpen !== next.personaDrawerOpen) return true;
    if (prev.selectedEntity !== next.selectedEntity) return true;
    if ((next.personaDrawerOpen || next.selectedEntity !== null) && prev.map !== next.map) {
      return true;
    }
    return false;
  }

  function bannerNeedsRender(prev: AppState | null, next: AppState): boolean {
    if (!prev) return true;
    return (
      prev.loadError !== next.loadError ||
      prev.loadErrorTitle !== next.loadErrorTitle ||
      prev.validation !== next.validation ||
      prev.validationBannerOpen !== next.validationBannerOpen ||
      (next.validationBannerOpen && prev.map !== next.map)
    );
  }

  function render(state: AppState): void {
    const previous = prevState;
    prevState = state;

    // Sync theme and document title
    document.documentElement.dataset.theme = state.resolvedTheme;
    document.title = `${state.map.meta.title} — StoryMapping`;

    // Update toolbar incrementally (preserves search input focus)
    toolbar.update(state);

    // Update validation banners only when validation/error/open state changes
    if (bannerNeedsRender(previous, state)) {
      const bannerNode = renderValidationBanners(state, {
        onDismissLoadError: () => store.setLoadError(null),
        onCloseWarnings: () => store.toggleValidationBanner(false),
        onResolveDuplicateIds: () => {
          flushActiveEditor();
          const { map: healed, renamed } = resolveDuplicateIds(store.getState().map);
          if (renamed.length === 0) return;
          store.commitMap(healed);
          store.showToast(
            `Fixed ${renamed.length} duplicate ${renamed.length === 1 ? 'ID' : 'IDs'}`,
          );
        },
        onCreateMissingPersona: (personaId) => {
          flushActiveEditor();
          const currentMap = store.getState().map;
          if (!isValidEntityId(personaId) || isEntityIdInUse(currentMap, personaId)) {
            return;
          }
          const { map: nextMap, persona } = addPersona(currentMap, {
            id: personaId,
            name: personaId,
          });
          store.commitMap(nextMap);
          store.showToast(`Created persona ${persona.id}`);
        },
        onRemoveDanglingPersonaRefs: (personaId) => {
          flushActiveEditor();
          const nextMap = removeDanglingPersonaRefs(store.getState().map, personaId);
          store.commitMap(nextMap);
          store.showToast(
            personaId
              ? `Removed unresolved persona "${personaId}" references`
              : 'Removed unresolved persona references',
          );
        },
        onDeduplicatePersonaRefs: () => {
          flushActiveEditor();
          const nextMap = deduplicateStoryPersonaRefs(store.getState().map);
          store.commitMap(nextMap);
          store.showToast('Removed duplicate persona references');
        },
        onCreateMissingActivity: (activityId) => {
          flushActiveEditor();
          const currentMap = store.getState().map;
          if (!isValidEntityId(activityId) || isEntityIdInUse(currentMap, activityId)) {
            return;
          }
          const { map: nextMap, activity } = addActivity(currentMap, {
            id: activityId,
            title: activityId,
          });
          store.commitMap(nextMap);
          store.selectEntity({ kind: 'activity', id: activity.id });
          store.showToast(`Created activity ${activity.id}`);
        },
        onClearDanglingActivityRefs: (activityId) => {
          flushActiveEditor();
          const nextMap = clearDanglingActivityRefs(store.getState().map, activityId);
          store.commitMap(nextMap);
          store.showToast('Cleared missing activity references');
        },
        onReassignAllOrphans: () => {
          flushActiveEditor();
          const currentMap = store.getState().map;
          const firstStep = currentMap.steps[0];
          const firstRelease = currentMap.releases[0];
          if (!firstStep || !firstRelease) return;
          store.commitMap(reassignAllOrphanStories(currentMap, firstStep.id, firstRelease.id));
          store.showToast(`Reassigned orphan stories to ${firstStep.title} / ${firstRelease.title}`);
        },
        onInspectEntity: (kind, id) => {
          flushActiveEditor();
          store.selectEntity({ kind, id });
        },
      });
      if (bannerNode) {
        bannerSlot.replaceChildren(bannerNode);
      } else {
        bannerSlot.replaceChildren();
      }
    }

    // Only rebuild the board DOM when board-relevant state changes so toasts,
    // banners, drawers, and theme toggles never wipe out .copied feedback or focus.
    if (boardNeedsRender(previous, state)) {
      const prevScroller = boardSlot.querySelector<HTMLElement>('.board-scroller');
      const prevScrollLeft = prevScroller?.scrollLeft ?? 0;
      const prevScrollTop = prevScroller?.scrollTop ?? 0;

      const scroller = renderBoardScroller(
        state,
        {
          onSelectEntity: (kind, id) => {
            flushActiveEditor();
            const current = store.getState().selectedEntity;
            if (current && current.kind !== 'meta' && current.kind === kind && current.id === id) {
              store.selectEntity(null);
            } else {
              store.selectEntity({ kind, id });
            }
          },
          onCopyStoryId: (storyId) => {
            void handleCopyStoryId(storyId);
          },
          onToggleReleaseCollapsed: (releaseId) => store.toggleReleaseCollapsed(releaseId),
          onPersonaFilterChange: (personaId) => store.setPersonaFilter(personaId),
          onSetQuickAdd: (target) => store.setQuickAdd(target),
          onQuickAddStory: (stepId, releaseId, title) => {
            const current = store.getState();
            const activePersonaId =
              current.personaFilterId && current.personaFilterId !== UNASSIGNED_PERSONA_FILTER
                ? current.personaFilterId
                : undefined;
            const { map: nextMap, story } = addStory(current.map, {
              stepId,
              releaseId,
              title,
              personaIds: activePersonaId ? [activePersonaId] : undefined,
            });
            store.commitMap(nextMap);
            store.showToast(`Added ${story.id}`);
          },
          onQuickAddStep: (title, activityId) => {
            const currentMap = store.getState().map;
            const { map: nextMap, step } = activityId
              ? addStepToActivity(currentMap, { title, activityId })
              : addStep(currentMap, { title });
            store.commitMap(nextMap);
            store.setQuickAdd(null);
            store.showToast(`Added step ${step.id}`);
          },
          onQuickAddRelease: (title) => {
            const { map: nextMap, release } = addRelease(store.getState().map, { title });
            store.commitMap(nextMap);
            store.setQuickAdd(null);
            store.showToast(`Added release ${release.id}`);
          },
          onQuickAddActivity: (title) => {
            const { map: nextMap, activity } = addActivity(store.getState().map, { title });
            store.commitMap(nextMap);
            store.setQuickAdd(null);
            store.selectEntity({ kind: 'activity', id: activity.id });
            store.showToast(`Added activity ${activity.id}`);
          },
          onReassignOrphanStory: (storyId, stepId, releaseId) => {
            flushActiveEditor();
            store.commitMap(moveStory(store.getState().map, storyId, { stepId, releaseId }));
            store.showToast(`Reassigned ${storyId}`);
          },
          onReassignAllOrphans: () => {
            flushActiveEditor();
            const currentMap = store.getState().map;
            const firstStep = currentMap.steps[0];
            const firstRelease = currentMap.releases[0];
            if (!firstStep || !firstRelease) return;
            store.commitMap(reassignAllOrphanStories(currentMap, firstStep.id, firstRelease.id));
            store.showToast(
              `Reassigned orphan stories to ${firstStep.title} / ${firstRelease.title}`,
            );
          },
          onOpenFile: () => {
            void handleOpenFile();
          },
          onLoadSample: handleLoadSample,
        },
        dragDrop,
      );

      boardSlot.replaceChildren(scroller);
      scroller.scrollLeft = prevScrollLeft;
      scroller.scrollTop = prevScrollTop;
    }

    // Side drawer (Persona Manager or Entity/Meta Editor)
    if (drawerNeedsRender(previous, state)) {
      if (state.personaDrawerOpen) {
        activeEditorHandle = null;
        const personaDrawer = renderPersonaDrawer(state.map, {
          onClose: () => store.setPersonaDrawerOpen(false),
          onAddPersona: (input) => {
            const { map: nextMap, persona } = addPersona(store.getState().map, input);
            store.commitMap(nextMap);
            store.showToast(`Added persona ${persona.name} (${persona.id})`);
          },
          onUpdatePersona: (personaId, patch) => {
            store.commitMap(updatePersona(store.getState().map, personaId, patch));
            store.showToast(`Updated persona ${personaId}`);
          },
          onReorderPersonas: (fromIndex, toIndex) => {
            store.commitMap(reorderPersonas(store.getState().map, fromIndex, toIndex));
          },
          onDeletePersona: (personaId) => {
            store.commitMap(deletePersona(store.getState().map, personaId));
            store.showToast(`Deleted persona ${personaId}`);
          },
        });
        drawerSlot.replaceChildren(personaDrawer);
      } else if (state.selectedEntity) {
        const focusNewCriterion = pendingFocusNewCriterion;
        pendingFocusNewCriterion = false;
        const editorHandle = renderEditorDrawer(
          state.map,
          state.selectedEntity,
          {
            isPointerDown: () => pointerDown,
            onClose: () => store.selectEntity(null),
            onCopyStoryId: (storyId) => {
              void handleCopyStoryId(storyId);
            },
            onOpenPersonaManager: () => store.setPersonaDrawerOpen(true),
            onUpdateMeta: (patch) => {
              store.commitMap(updateMeta(store.getState().map, patch));
              store.showToast('Updated map settings');
            },
            onUpdateStory: (storyId, patch, options) => {
              if (options?.refocusNewCriterion) {
                pendingFocusNewCriterion = true;
              }
              const nextMap = updateStory(store.getState().map, storyId, patch);
              store.commitMap(nextMap);
              if (patch.id && patch.id.trim() && patch.id.trim() !== storyId) {
                store.selectEntity({ kind: 'story', id: patch.id.trim() });
                store.showToast(`Renamed story to ${patch.id.trim()}`);
              }
            },
          onMoveStory: (storyId, stepId, releaseId, indexInCell) => {
            const currentMap = store.getState().map;
            if (isStoryMoveNoOp(currentMap, storyId, stepId, releaseId, indexInCell)) {
              return;
            }
            store.commitMap(
              moveStory(currentMap, storyId, { stepId, releaseId, indexInCell }),
            );
          },
          onDeleteStory: (storyId) => {
            store.commitMap(deleteStory(store.getState().map, storyId));
            store.showToast(`Deleted ${storyId}`);
          },
          onQuickCreatePersonaForStory: (storyId, name) => {
            const added = addPersona(store.getState().map, { name });
            const assigned = assignPersonaToStory(added.map, storyId, added.persona.id);
            store.commitMap(assigned);
            store.showToast(`Created & assigned ${added.persona.name}`);
          },
          onUpdateStep: (stepId, patch) => {
            const currentMap = store.getState().map;
            const { activityId, ...textPatch } = patch;
            let nextMap = currentMap;
            if (textPatch.title !== undefined || textPatch.description !== undefined) {
              nextMap = updateStep(nextMap, stepId, textPatch);
            }
            if (activityId !== undefined) {
              nextMap = assignStepToActivity(nextMap, stepId, activityId);
            }
            if (nextMap !== currentMap) {
              store.commitMap(nextMap);
            }
          },
          onMoveStep: (stepId, toIndex) => {
            store.commitMap(moveStep(store.getState().map, stepId, toIndex));
          },
          onDeleteStep: (stepId, reassignToStepId) => {
            store.commitMap(deleteStep(store.getState().map, stepId, { reassignToStepId }));
            store.showToast(`Deleted step ${stepId}`);
          },
          onUpdateRelease: (releaseId, patch) => {
            store.commitMap(updateRelease(store.getState().map, releaseId, patch));
          },
          onMoveRelease: (releaseId, toIndex) => {
            store.commitMap(moveRelease(store.getState().map, releaseId, toIndex));
          },
          onDeleteRelease: (releaseId, reassignToReleaseId) => {
            store.commitMap(
              deleteRelease(store.getState().map, releaseId, { reassignToReleaseId }),
            );
            store.showToast(`Deleted release ${releaseId}`);
          },
          onUpdateActivity: (activityId, patch) => {
            store.commitMap(updateActivity(store.getState().map, activityId, patch));
          },
          onReorderActivities: (fromIndex, toIndex) => {
            store.commitMap(reorderActivities(store.getState().map, fromIndex, toIndex));
          },
          onDeleteActivity: (activityId) => {
            store.commitMap(deleteActivity(store.getState().map, activityId));
            store.showToast(`Deleted activity ${activityId}`);
          },
        },
          { focusNewCriterion },
        );
        activeEditorHandle = editorHandle;
        if (editorHandle) {
          drawerSlot.replaceChildren(editorHandle.element);
        } else {
          drawerSlot.replaceChildren();
        }
      } else {
        activeEditorHandle = null;
        drawerSlot.replaceChildren();
      }
    }

    // Toast feedback
    if (state.toast) {
      if (state.toast.id !== lastToastId) {
        lastToastId = state.toast.id;
        toastEl.textContent = state.toast.message;
      }
      toastEl.hidden = false;
    } else {
      lastToastId = null;
      toastEl.hidden = true;
    }
  }

  store.subscribe(render);
  render(store.getState());

  // Flush any pending editor edits & debounced draft saves; warn before unloading unsaved work
  window.addEventListener('pagehide', () => {
    flushActiveEditor();
    store.flushPendingDraft();
  });
  window.addEventListener('beforeunload', (event) => {
    flushActiveEditor();
    store.flushPendingDraft();
    if (store.getState().dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  // Window drag-and-drop JSON import
  attachWindowFileDrop({
    onDragActive: (active) => {
      dropOverlay.hidden = !active;
    },
    onFileRead: (file) => {
      if (!confirmDiscardIfDirty(`Open "${file.name}"`)) return;
      loadJsonContent(file.name, file.content, file.handle);
    },
    onError: (message) => {
      store.setLoadError(
        buildValidationResult([
          {
            severity: 'error',
            code: 'FILE_IO_ERROR',
            message,
          },
        ]),
        'Could not open dropped file (keeping current map)',
      );
    },
  });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (event) => {
    const isMod = event.metaKey || event.ctrlKey;
    const target = event.target as HTMLElement | null;
    const inEditable =
      target?.tagName === 'INPUT' ||
      target?.tagName === 'TEXTAREA' ||
      target?.tagName === 'SELECT' ||
      Boolean(target?.isContentEditable);

    if (isMod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void handleSaveFile(event.shiftKey);
      return;
    }

    if (!inEditable && isMod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        handleRedo();
      } else {
        handleUndo();
      }
      return;
    }

    if (!inEditable && isMod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      handleRedo();
      return;
    }

    if ((isMod && event.key.toLowerCase() === 'k') || (!inEditable && event.key === '/')) {
      event.preventDefault();
      toolbar.focusSearch();
      return;
    }

    if (event.key === 'Escape') {
      const current = store.getState();
      if (current.quickAdd) {
        store.setQuickAdd(null);
      } else if (current.personaDrawerOpen) {
        store.setPersonaDrawerOpen(false);
      } else if (current.selectedEntity) {
        flushActiveEditor();
        store.selectEntity(null);
      }
    }
  });
}

bootstrap();
