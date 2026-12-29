import type { Persona, Story } from '../model/types';

const SAFE_HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const DEFAULT_PERSONA_DOT_COLOR = '#64748b';

export interface StoryCardContext {
  personasById: ReadonlyMap<string, Persona>;
  releaseColor?: string;
  selected: boolean;
  dimmed: boolean;
  highlighted: boolean;
  orphanReason?: string;
  onSelect: (storyId: string) => void;
  onCopyId: (storyId: string) => void;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Renders a compact, high-contrast colored dot for a persona assigned to a story card.
 * Shows rich hover tooltip + aria-label with persona name, ID, and optional description.
 */
export function createPersonaDot(
  personaId: string,
  personasById: ReadonlyMap<string, Persona>,
): HTMLSpanElement {
  const persona = personasById.get(personaId);
  const dot = document.createElement('span');

  if (!persona) {
    dot.className = 'persona-card-dot persona-card-dot-unresolved';
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', `Unresolved persona reference ${personaId}`);
    dot.title = `Unresolved persona reference: ${personaId}`;
    dot.textContent = '!';
    return dot;
  }

  const color =
    persona.color && SAFE_HEX_COLOR.test(persona.color)
      ? persona.color
      : DEFAULT_PERSONA_DOT_COLOR;

  dot.className = 'persona-card-dot';
  dot.style.setProperty('--persona-color', color);
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', `${persona.name} (${persona.id})`);
  dot.title = persona.description
    ? `${persona.name} (${persona.id}) — ${persona.description}`
    : `${persona.name} (${persona.id})`;

  return dot;
}

export function renderStoryCard(story: Story, context: StoryCardContext): HTMLElement {
  const card = document.createElement('article');
  card.className = 'story-card';
  card.dataset.storyId = story.id;
  card.tabIndex = 0;

  if (context.releaseColor && SAFE_HEX_COLOR.test(context.releaseColor)) {
    card.style.setProperty('--release-color', context.releaseColor);
    card.classList.add('story-card-release-accent');
  }

  if (context.selected) card.classList.add('story-card-selected');
  if (context.dimmed) card.classList.add('story-card-dimmed');
  if (context.highlighted) card.classList.add('story-card-highlighted');
  if (context.orphanReason) card.classList.add('story-card-orphan');

  card.addEventListener('click', () => context.onSelect(story.id));
  card.addEventListener('keydown', (event) => {
    if (event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      context.onSelect(story.id);
    }
  });

  // Header row: Copyable ID badge + description/criteria indicators
  const header = document.createElement('div');
  header.className = 'story-card-header';

  const idBtn = document.createElement('button');
  idBtn.type = 'button';
  idBtn.className = 'story-id-badge';
  idBtn.textContent = story.id;
  idBtn.title = `Click to copy ${story.id}`;
  idBtn.setAttribute('aria-label', `Copy story ID ${story.id}`);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  idBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    context.onCopyId(story.id);
    idBtn.classList.add('copied');
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedTimer = null;
      idBtn.classList.remove('copied');
    }, 900);
  });

  header.append(idBtn);

  const criteriaCount = story.acceptanceCriteria?.length ?? 0;
  if (story.description || criteriaCount > 0) {
    const indicators = document.createElement('div');
    indicators.className = 'story-card-indicators';

    if (story.description) {
      const descIndicator = document.createElement('span');
      descIndicator.className = 'story-desc-indicator';
      descIndicator.title = story.description;
      descIndicator.setAttribute('aria-label', 'Has description');
      descIndicator.textContent = '≡';
      indicators.append(descIndicator);
    }

    if (criteriaCount > 0) {
      const acIndicator = document.createElement('span');
      acIndicator.className = 'story-ac-indicator';
      const label = `${criteriaCount} acceptance ${criteriaCount === 1 ? 'criterion' : 'criteria'}`;
      acIndicator.setAttribute('aria-label', label);
      acIndicator.title = `${label}:\n• ${story.acceptanceCriteria!.join('\n• ')}`;
      acIndicator.textContent = `✓ ${criteriaCount}`;
      indicators.append(acIndicator);
    }

    header.append(indicators);
  }

  // Title
  const titleEl = document.createElement('p');
  titleEl.className = 'story-card-title';
  titleEl.textContent = story.title || '(Untitled story)';
  titleEl.title = story.title;

  card.append(header, titleEl);

  // Compact persona color dots
  if (story.personaIds && story.personaIds.length > 0) {
    const dotsRow = document.createElement('div');
    dotsRow.className = 'story-card-personas';
    for (const pid of story.personaIds) {
      dotsRow.append(createPersonaDot(pid, context.personasById));
    }
    card.append(dotsRow);
  }

  // Orphan badge if applicable
  if (context.orphanReason) {
    const orphanMeta = document.createElement('div');
    orphanMeta.className = 'story-orphan-reason';
    orphanMeta.textContent = context.orphanReason;
    card.append(orphanMeta);
  }

  return card;
}
