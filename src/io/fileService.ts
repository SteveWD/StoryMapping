import type { StoryMap } from '../model/types';
import { serializeStoryMap } from '../model/serialize';

export interface FileSystemWritableLike {
  write: (data: string | Blob) => Promise<void>;
  close: () => Promise<void>;
}

export interface LocalFileHandle {
  readonly kind?: 'file';
  readonly name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritableLike>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface FilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

interface FileSystemAccessWindow {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerAcceptType[];
  }) => Promise<LocalFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerAcceptType[];
  }) => Promise<LocalFileHandle>;
}

interface DataTransferItemWithHandle extends DataTransferItem {
  getAsFileSystemHandle?: () => Promise<LocalFileHandle | { kind: string } | null>;
}

export interface OpenedJsonFile {
  name: string;
  content: string;
  handle: LocalFileHandle | null;
}

export interface SaveJsonResult {
  fileName: string;
  updatedAt?: string;
  handle: LocalFileHandle | null;
  mode: 'in-place' | 'download';
}

const JSON_PICKER_TYPES: FilePickerAcceptType[] = [
  {
    description: 'Story Map JSON',
    accept: { 'application/json': ['.json'] },
  },
];

function getFsWindow(): FileSystemAccessWindow | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as FileSystemAccessWindow;
}

export function isFileSystemAccessSupported(): boolean {
  const fsWin = getFsWindow();
  return Boolean(
    fsWin &&
      typeof fsWin.showOpenFilePicker === 'function' &&
      typeof fsWin.showSaveFilePicker === 'function',
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        (error as { name?: unknown }).name === 'AbortError';
}

function isSecurityOrUnsupportedError(error: unknown): boolean {
  const name =
    error instanceof DOMException
      ? error.name
      : typeof error === 'object' && error !== null && 'name' in error
        ? String((error as { name?: unknown }).name)
        : '';
  return name === 'SecurityError' || name === 'NotAllowedError' || name === 'TypeError';
}

async function ensurePermission(
  handle: LocalFileHandle,
  mode: 'read' | 'readwrite',
): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission({ mode });
    if (state === 'granted') return true;
  }
  if (typeof handle.requestPermission === 'function') {
    const state = await handle.requestPermission({ mode });
    return state === 'granted';
  }
  return true;
}

export function slugifyFilename(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'storymap'}.storymap.json`;
}

/**
 * Opens a local JSON file using a standard file input dialog (works in all browsers).
 * Uses the native `cancel` event on `<input type="file">` to avoid focus-timeout
 * races on slower desktop file portals.
 */
export function openJsonFileViaPicker(): Promise<OpenedJsonFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      input.removeEventListener('change', handleChange);
      input.removeEventListener('cancel', handleCancel);
      input.remove();
    };

    const handleCancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    };

    const handleChange = async () => {
      if (settled) return;
      settled = true;
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const content = await file.text();
        resolve({ name: file.name, content, handle: null });
      } catch (error) {
        reject(error);
      }
    };

    input.addEventListener('change', handleChange, { once: true });
    input.addEventListener('cancel', handleCancel, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Opens a local JSON file, progressively using the File System Access API when
 * available so the user can save in-place and reload external agent edits from disk.
 */
export async function openJsonFile(): Promise<OpenedJsonFile | null> {
  const fsWin = getFsWindow();
  if (fsWin && typeof fsWin.showOpenFilePicker === 'function') {
    try {
      const [handle] = await fsWin.showOpenFilePicker({
        multiple: false,
        types: JSON_PICKER_TYPES,
      });
      if (!handle) return null;
      const file = await handle.getFile();
      const content = await file.text();
      return { name: file.name, content, handle };
    } catch (error) {
      if (isAbortError(error)) return null;
      if (!isSecurityOrUnsupportedError(error)) {
        throw error;
      }
      // Fall back to universal file input if picker is blocked (e.g., sandboxed iframe)
    }
  }

  return openJsonFileViaPicker();
}

/**
 * Reloads the latest JSON content directly from an active FileSystemFileHandle.
 */
export async function reloadFromFileHandle(handle: LocalFileHandle): Promise<OpenedJsonFile> {
  const allowed = await ensurePermission(handle, 'read');
  if (!allowed) {
    throw new Error(`Read permission denied for "${handle.name}".`);
  }
  const file = await handle.getFile();
  const content = await file.text();
  return { name: file.name, content, handle };
}

/**
 * Writes the canonical JSON representation directly back to an active local file handle.
 */
export async function saveToFileHandle(
  handle: LocalFileHandle,
  map: StoryMap,
  options: { updateTimestamp?: boolean } = {},
): Promise<SaveJsonResult> {
  const allowed = await ensurePermission(handle, 'readwrite');
  if (!allowed) {
    throw new Error(`Write permission denied for "${handle.name}".`);
  }

  const updatedAt = options.updateTimestamp ? new Date().toISOString() : undefined;
  const jsonText = serializeStoryMap(map, updatedAt ? { updatedAt } : {});

  const writable = await handle.createWritable();
  await writable.write(jsonText);
  await writable.close();

  return {
    fileName: handle.name,
    updatedAt,
    handle,
    mode: 'in-place',
  };
}

/**
 * Downloads the canonical JSON representation of a StoryMap via Blob URL.
 * The downloaded filename is always derived from `map.meta.title`.
 * When `updateTimestamp` is false (e.g., map has not been modified since load),
 * existing `meta.updatedAt` is preserved so re-export produces identical output.
 */
export function downloadStoryMapJson(
  map: StoryMap,
  options: { updateTimestamp?: boolean } = {},
): SaveJsonResult {
  const updatedAt = options.updateTimestamp ? new Date().toISOString() : undefined;
  const jsonText = serializeStoryMap(map, updatedAt ? { updatedAt } : {});
  const fileName = slugifyFilename(map.meta.title);

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { fileName, updatedAt, handle: null, mode: 'download' };
}

/**
 * Saves a StoryMap using the File System Access Save Picker when available
 * (proposing a filename derived from `map.meta.title` and returning a live
 * LocalFileHandle for subsequent in-place saves and reloads), falling back to
 * standard browser download when unavailable.
 */
export async function saveStoryMapWithPickerOrDownload(
  map: StoryMap,
  options: { updateTimestamp?: boolean } = {},
): Promise<SaveJsonResult | null> {
  const fsWin = getFsWindow();
  if (fsWin && typeof fsWin.showSaveFilePicker === 'function') {
    const suggestedName = slugifyFilename(map.meta.title);
    try {
      const handle = await fsWin.showSaveFilePicker({
        suggestedName,
        types: JSON_PICKER_TYPES,
      });
      return await saveToFileHandle(handle, map, {
        updateTimestamp: options.updateTimestamp,
      });
    } catch (error) {
      if (isAbortError(error)) return null;
      if (!isSecurityOrUnsupportedError(error)) {
        throw error;
      }
      // Fall back to standard download if picker is blocked
    }
  }

  return downloadStoryMapJson(map, options);
}

export interface WindowFileDropCallbacks {
  onDragActive: (active: boolean) => void;
  onFileRead: (file: OpenedJsonFile) => void;
  onError: (message: string) => void;
}

function isFileDragEvent(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

/**
 * Enables dragging and dropping a `.json` file anywhere onto the browser window.
 * Captures a FileSystemFileHandle when supported by the browser so dropped files
 * also support in-place Save and Reload from Disk.
 */
export function attachWindowFileDrop(callbacks: WindowFileDropCallbacks): () => void {
  let dragDepth = 0;

  const handleDragEnter = (event: DragEvent) => {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    dragDepth += 1;
    if (dragDepth === 1) {
      callbacks.onDragActive(true);
    }
  };

  const handleDragOver = (event: DragEvent) => {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (event: DragEvent) => {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      callbacks.onDragActive(false);
    }
  };

  const handleDrop = async (event: DragEvent) => {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    dragDepth = 0;
    callbacks.onDragActive(false);

    const firstItem = event.dataTransfer?.items?.[0] as DataTransferItemWithHandle | undefined;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
      callbacks.onError(`Unsupported file "${file.name}". Please drop a .json story map file.`);
      return;
    }

    let handle: LocalFileHandle | null = null;
    if (firstItem && typeof firstItem.getAsFileSystemHandle === 'function') {
      try {
        const candidate = await firstItem.getAsFileSystemHandle();
        if (candidate && candidate.kind === 'file' && 'getFile' in candidate) {
          handle = candidate as LocalFileHandle;
        }
      } catch {
        handle = null;
      }
    }

    try {
      const content = await file.text();
      callbacks.onFileRead({ name: file.name, content, handle });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      callbacks.onError(`Failed to read "${file.name}": ${detail}`);
    }
  };

  window.addEventListener('dragenter', handleDragEnter);
  window.addEventListener('dragover', handleDragOver);
  window.addEventListener('dragleave', handleDragLeave);
  window.addEventListener('drop', handleDrop);

  return () => {
    window.removeEventListener('dragenter', handleDragEnter);
    window.removeEventListener('dragover', handleDragOver);
    window.removeEventListener('dragleave', handleDragLeave);
    window.removeEventListener('drop', handleDrop);
  };
}
