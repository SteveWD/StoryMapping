import type { Persona, Story } from '../model/types';

const SAFE_HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export interface StoryCardContext {
  personasById: ReadonlyMap<string, Persona>;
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

export function createPersonaChip(
  personaId: string,
  personasById: ReadonlyMap<string, Persona>,
): HTMLSpanElement {
  const persona = personasById.get(personaId);
  const chip = document.createElement('span');

  if (!persona) {
    chip.className = 'persona-chip persona-chip-unresolved';
    chip.title = `Unresolved persona reference: ${personaId}`;
    chip.textContent = `? ${personaId}`;
    return chip;
  }

  chip.className = 'persona-chip';
  chip.title = persona.description ? `${persona.name} (${persona.id}) — ${persona.description}` : `${persona.name} (${persona.id})`;

  if (persona.color && SAFE_HEX_COLOR.test(persona.color)) {
    chip.style.setProperty('--persona-color', persona.color);
    chip.classList.add('persona-chip-colored');
  }

  const dot = document.createElement('span');
  dot.className = 'persona-dot';
  dot.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.textContent = persona.name;

  chip.append(dot, label);
  return chip;
}

export function renderStoryCard(story: Story, context: StoryCardContext): HTMLElement {
  const card = document.createElement('article');
  card.className = 'story-card';
  card.dataset.storyId = story.id;
  card.tabIndex = 0;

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

  // Header row: Copyable ID badge + description indicator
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

  if (story.description) {
    const descIndicator = document.createElement('span');
    descIndicator.className = 'story-desc-indicator';
    descIndicator.title = story.description;
    descIndicator.setAttribute('aria-label', 'Has description');
    descIndicator.textContent = '≡';
    header.append(descIndicator);
  }

  // Title
  const titleEl = document.createElement('p');
  titleEl.className = 'story-card-title';
  titleEl.textContent = story.title || '(Untitled story)';
  titleEl.title = story.title;

  card.append(header, titleEl);

  // Persona chips
  if (story.personaIds && story.personaIds.length > 0) {
    const chipsRow = document.createElement('div');
    chipsRow.className = 'story-card-personas';
    for (const pid of story.personaIds) {
      chipsRow.append(createPersonaChip(pid, context.personasById));
    }
    card.append(chipsRow);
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
