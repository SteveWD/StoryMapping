import './styles/main.css';
import sampleStoryMapRaw from '../examples/sample-storymap.json?raw';
import { importStoryMap } from './model/serialize';
import { buildValidationResult } from './model/validate';
import { Store, type AppState } from './state/store';
import {
  attachWindowFileDrop,
  downloadStoryMapJson,
  openJsonFileViaPicker,
} from './io/fileService';
import { createToolbar } from './ui/toolbar';
import { renderValidationBanners } from './ui/validationBanner';
import { copyTextToClipboard } from './ui/card';
import { renderBoardWorkspace } from './ui/board';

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

  function loadJsonContent(name: string, content: string): void {
    const result = importStoryMap(content);
    if (!result.ok) {
      store.setLoadError(result.validation);
      return;
    }

    store.loadMap(result.map, result.validation, {
      fileName: name,
      dirty: false,
    });

    const warningCount = result.validation.warnings.length;
    if (warningCount > 0) {
      store.showToast(
        `Loaded ${name} with ${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`,
      );
    } else {
      store.showToast(`Loaded ${name}`);
    }
  }

  async function handleOpenFile(): Promise<void> {
    try {
      const file = await openJsonFileViaPicker();
      if (!file) return;
      loadJsonContent(file.name, file.content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      store.setLoadError(
        buildValidationResult([
          {
            severity: 'error',
            code: 'INVALID_JSON',
            message: `Failed to open file: ${message}`,
          },
        ]),
      );
    }
  }

  function handleLoadSample(): void {
    loadJsonContent('sample-storymap.json', sampleStoryMapRaw);
  }

  function handleDownloadFile(): void {
    const state = store.getState();
    const { fileName, updatedAt } = downloadStoryMapJson(state.map, {
      preferredFileName: state.fileName,
      updateTimestamp: state.dirty,
    });
    store.markSaved(fileName, updatedAt);
    store.showToast(`Downloaded ${fileName}`);
  }

  async function handleCopyStoryId(storyId: string): Promise<void> {
    const ok = await copyTextToClipboard(storyId);
    store.showToast(ok ? `Copied ${storyId}` : `Could not copy ${storyId}`);
  }

  const toolbar = createToolbar({
    onNewMap: () => {
      store.newMap();
      store.showToast('Created new story map');
    },
    onOpenFile: () => {
      void handleOpenFile();
    },
    onLoadSample: handleLoadSample,
    onDownloadFile: handleDownloadFile,
    onSearchChange: (query) => store.setSearchQuery(query),
    onPersonaFilterChange: (personaId) => store.setPersonaFilter(personaId),
    onToggleValidationBanner: () => store.toggleValidationBanner(),
    onToggleTheme: () => store.toggleTheme(),
  });

  shell.append(toolbar.element, bannerSlot, mainSlot, dropOverlay, toastEl);
  root.replaceChildren(shell);

  let lastToastId: number | null = null;

  function render(state: AppState): void {
    // Sync theme and document title
    document.documentElement.dataset.theme = state.resolvedTheme;
    document.title = `${state.map.meta.title} — StoryMapping`;

    // Update toolbar incrementally (preserves search input focus)
    toolbar.update(state);

    // Update validation banners
    const bannerNode = renderValidationBanners(state, {
      onDismissLoadError: () => store.setLoadError(null),
      onCloseWarnings: () => store.toggleValidationBanner(false),
    });
    if (bannerNode) {
      bannerSlot.replaceChildren(bannerNode);
    } else {
      bannerSlot.replaceChildren();
    }

    // Preserve scroll position across board re-renders
    const prevScroller = mainSlot.querySelector<HTMLElement>('.board-scroller');
    const prevScrollLeft = prevScroller?.scrollLeft ?? 0;
    const prevScrollTop = prevScroller?.scrollTop ?? 0;

    const workspace = renderBoardWorkspace(state, {
      onSelectEntity: (kind, id) => {
        const current = store.getState().selectedEntity;
        if (current && current.kind === kind && current.id === id) {
          store.selectEntity(null);
        } else {
          store.selectEntity({ kind, id });
        }
      },
      onCloseInspector: () => store.selectEntity(null),
      onCopyStoryId: (storyId) => {
        void handleCopyStoryId(storyId);
      },
      onToggleReleaseCollapsed: (releaseId) => store.toggleReleaseCollapsed(releaseId),
      onOpenFile: () => {
        void handleOpenFile();
      },
      onLoadSample: handleLoadSample,
    });

    mainSlot.replaceChildren(workspace);

    const nextScroller = mainSlot.querySelector<HTMLElement>('.board-scroller');
    if (nextScroller) {
      nextScroller.scrollLeft = prevScrollLeft;
      nextScroller.scrollTop = prevScrollTop;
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

  // Window drag-and-drop JSON import
  attachWindowFileDrop({
    onDragActive: (active) => {
      dropOverlay.hidden = !active;
    },
    onFileRead: (file) => {
      loadJsonContent(file.name, file.content);
    },
    onError: (message) => {
      store.setLoadError(
        buildValidationResult([
          {
            severity: 'error',
            code: 'INVALID_JSON',
            message,
          },
        ]),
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
      handleDownloadFile();
      return;
    }

    if ((isMod && event.key.toLowerCase() === 'k') || (!inEditable && event.key === '/')) {
      event.preventDefault();
      toolbar.focusSearch();
      return;
    }

    if (event.key === 'Escape') {
      if (store.getState().selectedEntity) {
        store.selectEntity(null);
      }
    }
  });
}

bootstrap();
