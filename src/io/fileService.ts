import type { StoryMap } from '../model/types';
import { serializeStoryMap } from '../model/serialize';

export interface OpenedJsonFile {
  name: string;
  content: string;
}

export function slugifyFilename(title: string): string {
  const slug = title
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
        resolve({ name: file.name, content });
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

export interface DownloadResult {
  fileName: string;
  updatedAt?: string;
}

/**
 * Downloads the canonical JSON representation of a StoryMap.
 * When `updateTimestamp` is false (e.g., map has not been modified since load),
 * existing `meta.updatedAt` is preserved so re-export produces identical output.
 */
export function downloadStoryMapJson(
  map: StoryMap,
  options: { preferredFileName?: string | null; updateTimestamp?: boolean } = {},
): DownloadResult {
  const updatedAt = options.updateTimestamp ? new Date().toISOString() : undefined;
  const jsonText = serializeStoryMap(map, updatedAt ? { updatedAt } : {});
  const fileName = options.preferredFileName?.trim() || slugifyFilename(map.meta.title);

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

  return { fileName, updatedAt };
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

    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
      callbacks.onError(`Unsupported file "${file.name}". Please drop a .json story map file.`);
      return;
    }

    try {
      const content = await file.text();
      callbacks.onFileRead({ name: file.name, content });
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
