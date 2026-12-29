import type { StoryMap } from '../model/types';
import { getStoriesInCell } from '../model/operations';

const DRAG_MIME_TYPE = 'application/x-storymapping-drag';

export type DragPayload =
  | { kind: 'story'; storyId: string }
  | { kind: 'step'; stepId: string }
  | { kind: 'release'; releaseId: string };

export interface DragDropCallbacks {
  onMoveStory: (storyId: string, stepId: string, releaseId: string, indexInCell?: number) => void;
  onMoveStep: (stepId: string, toIndex: number) => void;
  onAssignStepToActivity: (stepId: string, activityId: string | null) => void;
  onMoveRelease: (releaseId: string, toIndex: number) => void;
}

/**
 * Computes the target `indexInCell` argument for `moveStory()` when dropping
 * `draggedStoryId` before or after `targetStoryId` in a cell.
 * Accounts for `moveStory()` removing `draggedStoryId` prior to insertion.
 */
export function computeStoryDropIndex(
  cellStoryIds: readonly string[],
  draggedStoryId: string,
  targetStoryId: string,
  position: 'before' | 'after',
): number {
  const remaining = cellStoryIds.filter((id) => id !== draggedStoryId);
  const targetIdx = remaining.indexOf(targetStoryId);
  if (targetIdx === -1) {
    const existingIdx = cellStoryIds.indexOf(draggedStoryId);
    return existingIdx >= 0 ? existingIdx : remaining.length;
  }
  return position === 'before' ? targetIdx : targetIdx + 1;
}

/**
 * Computes the target `toIndex` argument for `moveStep()` / `moveRelease()`
 * when dropping `draggedId` before or after `targetId`.
 * Returns `null` when the drop would be a no-op.
 */
export function computeReorderTargetIndex(
  itemIds: readonly string[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
): number | null {
  const fromIdx = itemIds.indexOf(draggedId);
  if (fromIdx === -1 || draggedId === targetId) return null;

  const remaining = itemIds.filter((id) => id !== draggedId);
  const targetIdx = remaining.indexOf(targetId);
  if (targetIdx === -1) return null;

  const rawIndex = position === 'before' ? targetIdx : targetIdx + 1;
  const clamped = Math.max(0, Math.min(rawIndex, itemIds.length - 1));
  return clamped === fromIdx ? null : clamped;
}

/**
 * Returns true if moving `storyId` to `(stepId, releaseId, indexInCell)` would
 * leave the story in the exact same cell and cell-local position.
 */
export function isStoryMoveNoOp(
  map: StoryMap,
  storyId: string,
  stepId: string,
  releaseId: string,
  indexInCell?: number,
): boolean {
  const existing = map.stories.find((s) => s.id === storyId);
  if (!existing) return true;
  if (existing.stepId !== stepId || existing.releaseId !== releaseId) {
    return false;
  }

  const cellIds = getStoriesInCell(map, stepId, releaseId).map((s) => s.id);
  const currentIdx = cellIds.indexOf(storyId);
  if (currentIdx === -1) return false;

  const targetIdx =
    indexInCell === undefined
      ? cellIds.length - 1
      : Math.max(0, Math.min(indexInCell, cellIds.length - 1));

  return currentIdx === targetIdx;
}

function parsePayload(event: DragEvent): DragPayload | null {
  const raw = event.dataTransfer?.getData(DRAG_MIME_TYPE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DragPayload>;
    if (parsed.kind === 'story' && typeof parsed.storyId === 'string') {
      return { kind: 'story', storyId: parsed.storyId };
    }
    if (parsed.kind === 'step' && typeof parsed.stepId === 'string') {
      return { kind: 'step', stepId: parsed.stepId };
    }
    if (parsed.kind === 'release' && typeof parsed.releaseId === 'string') {
      return { kind: 'release', releaseId: parsed.releaseId };
    }
  } catch {
    // Ignore malformed payload
  }
  return null;
}

const ALL_DROP_CLASSES = [
  'drop-before',
  'drop-after',
  'drop-left',
  'drop-right',
  'drop-top',
  'drop-bottom',
  'drop-cell-active',
  'drop-activity-active',
] as const;

export interface DragDropManager {
  attachStoryDrag: (cardEl: HTMLElement, storyId: string) => void;
  attachStoryCardDropTarget: (
    cardEl: HTMLElement,
    stepId: string,
    releaseId: string,
    targetStoryId: string,
    getCellStoryIds: () => string[],
  ) => void;
  attachCellDropTarget: (cellEl: HTMLElement, stepId: string, releaseId: string) => void;
  attachStepDragAndDrop: (
    stepEl: HTMLElement,
    stepId: string,
    getStepIds: () => string[],
  ) => void;
  attachStepActivityDropTarget: (targetEl: HTMLElement, activityId: string | null) => void;
  attachReleaseDragAndDrop: (
    releaseEl: HTMLElement,
    releaseId: string,
    getReleaseIds: () => string[],
  ) => void;
}

export function createDragDropManager(callbacks: DragDropCallbacks): DragDropManager {
  let activeDrag: DragPayload | null = null;
  let draggingEl: HTMLElement | null = null;

  function clearDropIndicators(): void {
    const selector = ALL_DROP_CLASSES.map((cls) => `.${cls}`).join(', ');
    document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      el.classList.remove(...ALL_DROP_CLASSES);
    });
  }

  function finishDrag(): void {
    activeDrag = null;
    if (draggingEl) {
      draggingEl.classList.remove('dragging');
      draggingEl = null;
    }
    clearDropIndicators();
  }

  function startDrag(event: DragEvent, el: HTMLElement, payload: DragPayload): void {
    activeDrag = payload;
    draggingEl = el;
    el.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(DRAG_MIME_TYPE, JSON.stringify(payload));
      event.dataTransfer.setData('text/plain', payload.kind === 'story' ? payload.storyId : payload.kind === 'step' ? payload.stepId : payload.releaseId);
    }
  }

  function getPayload(event: DragEvent): DragPayload | null {
    return activeDrag ?? parsePayload(event);
  }

  function attachStoryDrag(cardEl: HTMLElement, storyId: string): void {
    cardEl.draggable = true;
    cardEl.addEventListener('dragstart', (event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('button, input, textarea, select')) {
        event.preventDefault();
        return;
      }
      event.stopPropagation();
      startDrag(event, cardEl, { kind: 'story', storyId });
    });
    cardEl.addEventListener('dragend', () => {
      finishDrag();
    });
  }

  function attachStoryCardDropTarget(
    cardEl: HTMLElement,
    stepId: string,
    releaseId: string,
    targetStoryId: string,
    getCellStoryIds: () => string[],
  ): void {
    cardEl.addEventListener('dragover', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'story' || payload.storyId === targetStoryId) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

      const rect = cardEl.getBoundingClientRect();
      const isBefore = event.clientY < rect.top + rect.height / 2;
      cardEl.classList.toggle('drop-before', isBefore);
      cardEl.classList.toggle('drop-after', !isBefore);

      const cell = cardEl.closest<HTMLElement>('.board-cell');
      cell?.classList.add('drop-cell-active');
    });

    cardEl.addEventListener('dragleave', (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && cardEl.contains(related)) return;
      cardEl.classList.remove('drop-before', 'drop-after');
    });

    cardEl.addEventListener('drop', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'story') return;

      event.preventDefault();
      event.stopPropagation();

      if (payload.storyId !== targetStoryId) {
        const rect = cardEl.getBoundingClientRect();
        const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        const indexInCell = computeStoryDropIndex(
          getCellStoryIds(),
          payload.storyId,
          targetStoryId,
          position,
        );
        callbacks.onMoveStory(payload.storyId, stepId, releaseId, indexInCell);
      }

      finishDrag();
    });
  }

  function attachCellDropTarget(cellEl: HTMLElement, stepId: string, releaseId: string): void {
    cellEl.addEventListener('dragover', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'story') return;

      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      cellEl.classList.add('drop-cell-active');
    });

    cellEl.addEventListener('dragleave', (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && cellEl.contains(related)) return;
      cellEl.classList.remove('drop-cell-active');
    });

    cellEl.addEventListener('drop', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'story') return;

      event.preventDefault();
      event.stopPropagation();
      callbacks.onMoveStory(payload.storyId, stepId, releaseId);
      finishDrag();
    });
  }

  function attachStepDragAndDrop(
    stepEl: HTMLElement,
    stepId: string,
    getStepIds: () => string[],
  ): void {
    stepEl.draggable = true;
    stepEl.addEventListener('dragstart', (event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('button, input, textarea, select')) {
        event.preventDefault();
        return;
      }
      event.stopPropagation();
      startDrag(event, stepEl, { kind: 'step', stepId });
    });
    stepEl.addEventListener('dragend', () => {
      finishDrag();
    });

    stepEl.addEventListener('dragover', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'step' || payload.stepId === stepId) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

      const rect = stepEl.getBoundingClientRect();
      const isLeft = event.clientX < rect.left + rect.width / 2;
      stepEl.classList.toggle('drop-left', isLeft);
      stepEl.classList.toggle('drop-right', !isLeft);
    });

    stepEl.addEventListener('dragleave', (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && stepEl.contains(related)) return;
      stepEl.classList.remove('drop-left', 'drop-right');
    });

    stepEl.addEventListener('drop', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'step') return;

      event.preventDefault();
      event.stopPropagation();

      const rect = stepEl.getBoundingClientRect();
      const position = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
      const toIndex = computeReorderTargetIndex(getStepIds(), payload.stepId, stepId, position);
      if (toIndex !== null) {
        callbacks.onMoveStep(payload.stepId, toIndex);
      }

      finishDrag();
    });
  }

  function attachStepActivityDropTarget(targetEl: HTMLElement, activityId: string | null): void {
    targetEl.addEventListener('dragover', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'step') return;

      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      targetEl.classList.add('drop-activity-active');
    });

    targetEl.addEventListener('dragleave', (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && targetEl.contains(related)) return;
      targetEl.classList.remove('drop-activity-active');
    });

    targetEl.addEventListener('drop', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'step') return;

      event.preventDefault();
      event.stopPropagation();
      callbacks.onAssignStepToActivity(payload.stepId, activityId);
      finishDrag();
    });
  }

  function attachReleaseDragAndDrop(
    releaseEl: HTMLElement,
    releaseId: string,
    getReleaseIds: () => string[],
  ): void {
    releaseEl.draggable = true;
    releaseEl.addEventListener('dragstart', (event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('.collapse-btn, input, textarea, select')) {
        event.preventDefault();
        return;
      }
      event.stopPropagation();
      startDrag(event, releaseEl, { kind: 'release', releaseId });
    });
    releaseEl.addEventListener('dragend', () => {
      finishDrag();
    });

    releaseEl.addEventListener('dragover', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'release' || payload.releaseId === releaseId) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

      const rect = releaseEl.getBoundingClientRect();
      const isTop = event.clientY < rect.top + rect.height / 2;
      releaseEl.classList.toggle('drop-top', isTop);
      releaseEl.classList.toggle('drop-bottom', !isTop);
    });

    releaseEl.addEventListener('dragleave', (event) => {
      const related = event.relatedTarget as Node | null;
      if (related && releaseEl.contains(related)) return;
      releaseEl.classList.remove('drop-top', 'drop-bottom');
    });

    releaseEl.addEventListener('drop', (event) => {
      const payload = getPayload(event);
      if (!payload || payload.kind !== 'release') return;

      event.preventDefault();
      event.stopPropagation();

      const rect = releaseEl.getBoundingClientRect();
      const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      const toIndex = computeReorderTargetIndex(
        getReleaseIds(),
        payload.releaseId,
        releaseId,
        position,
      );
      if (toIndex !== null) {
        callbacks.onMoveRelease(payload.releaseId, toIndex);
      }

      finishDrag();
    });
  }

  return {
    attachStoryDrag,
    attachStoryCardDropTarget,
    attachCellDropTarget,
    attachStepDragAndDrop,
    attachStepActivityDropTarget,
    attachReleaseDragAndDrop,
  };
}
