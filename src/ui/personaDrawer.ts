import type { Persona, StoryMap } from '../model/types';
import { PERSONA_COLOR_PALETTE, pickNextPersonaColor } from '../model/defaults';
import { getStoryCountForPersona } from '../model/operations';

export interface PersonaDrawerActions {
  onClose: () => void;
  onAddPersona: (input: { name: string; description?: string; color?: string }) => void;
  onUpdatePersona: (
    personaId: string,
    patch: { name?: string; description?: string | null; color?: string | null },
  ) => void;
  onReorderPersonas: (fromIndex: number, toIndex: number) => void;
  onDeletePersona: (personaId: string) => void;
}

export function createColorPicker(
  initialColor: string,
  onChange: (color: string) => void,
  options: { palette?: readonly string[]; ariaLabel?: string } = {},
): { element: HTMLElement; getColor: () => string } {
  const palette = options.palette ?? PERSONA_COLOR_PALETTE;
  let currentColor = initialColor;

  const wrap = document.createElement('div');
  wrap.className = 'color-picker-row';

  const swatchButtons: HTMLButtonElement[] = [];

  const nativePicker = document.createElement('input');
  nativePicker.type = 'color';
  nativePicker.className = 'color-native-input';
  nativePicker.value = /^#[0-9a-fA-F]{6}$/.test(initialColor)
    ? initialColor
    : (palette[0] ?? '#3b82f6');
  nativePicker.title = 'Custom color';
  nativePicker.setAttribute('aria-label', options.ariaLabel ?? 'Custom color');

  const syncSelection = (color: string) => {
    currentColor = color;
    if (/^#[0-9a-fA-F]{6}$/.test(color)) {
      nativePicker.value = color;
    }
    for (const btn of swatchButtons) {
      btn.classList.toggle('active', btn.dataset.color?.toLowerCase() === color.toLowerCase());
    }
    onChange(color);
  };

  for (const hex of palette) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'color-swatch-btn';
    swatch.dataset.color = hex;
    swatch.style.background = hex;
    swatch.title = hex;
    swatch.setAttribute('aria-label', `Select color ${hex}`);
    if (hex.toLowerCase() === initialColor.toLowerCase()) {
      swatch.classList.add('active');
    }
    swatch.addEventListener('click', () => syncSelection(hex));
    swatchButtons.push(swatch);
    wrap.append(swatch);
  }

  nativePicker.addEventListener('change', () => syncSelection(nativePicker.value));
  wrap.append(nativePicker);

  return {
    element: wrap,
    getColor: () => currentColor,
  };
}

export function renderPersonaDrawer(map: StoryMap, actions: PersonaDrawerActions): HTMLElement {
  const aside = document.createElement('aside');
  aside.className = 'inspector-drawer persona-drawer';
  aside.setAttribute('aria-label', 'Persona manager');

  let editingPersonaId: string | null = null;
  let confirmDeleteId: string | null = null;

  const header = document.createElement('div');
  header.className = 'inspector-header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'drawer-header-title';

  const kindLabel = document.createElement('span');
  kindLabel.className = 'inspector-kind';
  kindLabel.textContent = 'Personas';

  const countBadge = document.createElement('span');
  countBadge.className = 'count-pill';
  countBadge.textContent = String(map.personas.length);

  titleWrap.append(kindLabel, countBadge);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.textContent = '× Close';
  closeBtn.addEventListener('click', actions.onClose);

  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'inspector-body';

  const listContainer = document.createElement('div');
  listContainer.className = 'persona-list';

  function renderPersonaCard(persona: Persona, index: number): HTMLElement {
    const item = document.createElement('div');
    item.className = 'persona-manager-item';

    const storyCount = getStoryCountForPersona(map, persona.id);

    if (editingPersonaId === persona.id) {
      const form = document.createElement('form');
      form.className = 'drawer-form';

      const nameField = document.createElement('label');
      nameField.className = 'form-field';
      const nameLabel = document.createElement('span');
      nameLabel.textContent = 'Name';
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'text-input';
      nameInput.value = persona.name;
      nameInput.required = true;
      nameField.append(nameLabel, nameInput);

      const descField = document.createElement('label');
      descField.className = 'form-field';
      const descLabel = document.createElement('span');
      descLabel.textContent = 'Description';
      const descInput = document.createElement('textarea');
      descInput.className = 'textarea-input';
      descInput.rows = 2;
      descInput.value = persona.description ?? '';
      descInput.placeholder = 'Role, goals, and context (optional)';
      descField.append(descLabel, descInput);

      const colorField = document.createElement('div');
      colorField.className = 'form-field';
      const colorLabel = document.createElement('span');
      colorLabel.textContent = 'Accent color';
      let selectedColor = persona.color ?? pickNextPersonaColor(map.personas);
      const picker = createColorPicker(selectedColor, (c) => {
        selectedColor = c;
      });
      colorField.append(colorLabel, picker.element);

      const formActions = document.createElement('div');
      formActions.className = 'form-actions';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'btn btn-primary btn-sm';
      saveBtn.textContent = 'Save';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        editingPersonaId = null;
        renderList();
      });

      formActions.append(saveBtn, cancelBtn);
      form.append(nameField, descField, colorField, formActions);

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const trimmedName = nameInput.value.trim();
        if (!trimmedName) {
          nameInput.focus();
          return;
        }
        editingPersonaId = null;
        actions.onUpdatePersona(persona.id, {
          name: trimmedName,
          description: descInput.value.trim() || null,
          color: selectedColor,
        });
      });

      item.append(form);
      queueMicrotask(() => nameInput.focus());
      return item;
    }

    const topRow = document.createElement('div');
    topRow.className = 'persona-item-header';

    const identity = document.createElement('div');
    identity.className = 'persona-item-identity';

    const dot = document.createElement('span');
    dot.className = 'persona-dot persona-dot-lg';
    dot.style.background = persona.color ?? '#64748b';

    const idBadge = document.createElement('code');
    idBadge.className = 'entity-id-badge';
    idBadge.textContent = persona.id;

    const nameEl = document.createElement('strong');
    nameEl.className = 'persona-item-name';
    nameEl.textContent = persona.name;

    identity.append(dot, idBadge, nameEl);

    const countEl = document.createElement('span');
    countEl.className = 'count-pill';
    countEl.textContent = `${storyCount} ${storyCount === 1 ? 'story' : 'stories'}`;

    topRow.append(identity, countEl);
    item.append(topRow);

    if (persona.description) {
      const desc = document.createElement('p');
      desc.className = 'persona-item-desc';
      desc.textContent = persona.description;
      item.append(desc);
    }

    if (confirmDeleteId === persona.id) {
      const confirmBox = document.createElement('div');
      confirmBox.className = 'danger-confirm-box';

      const msg = document.createElement('p');
      msg.textContent =
        storyCount > 0
          ? `Delete "${persona.name}"? This removes it from ${storyCount} ${storyCount === 1 ? 'story' : 'stories'}.`
          : `Delete "${persona.name}"?`;

      const btnRow = document.createElement('div');
      btnRow.className = 'form-actions';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-danger btn-sm';
      confirmBtn.textContent = 'Delete persona';
      confirmBtn.addEventListener('click', () => {
        confirmDeleteId = null;
        actions.onDeletePersona(persona.id);
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        confirmDeleteId = null;
        renderList();
      });

      btnRow.append(confirmBtn, cancelBtn);
      confirmBox.append(msg, btnRow);
      item.append(confirmBox);
    } else {
      const controls = document.createElement('div');
      controls.className = 'persona-item-controls';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-ghost btn-sm';
      upBtn.textContent = '↑';
      upBtn.title = 'Move persona up';
      upBtn.setAttribute('aria-label', `Move ${persona.name} up`);
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => actions.onReorderPersonas(index, index - 1));

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-ghost btn-sm';
      downBtn.textContent = '↓';
      downBtn.title = 'Move persona down';
      downBtn.setAttribute('aria-label', `Move ${persona.name} down`);
      downBtn.disabled = index === map.personas.length - 1;
      downBtn.addEventListener('click', () => actions.onReorderPersonas(index, index + 1));

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-sm';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => {
        confirmDeleteId = null;
        editingPersonaId = persona.id;
        renderList();
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-ghost btn-sm btn-danger-text';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => {
        editingPersonaId = null;
        confirmDeleteId = persona.id;
        renderList();
      });

      controls.append(upBtn, downBtn, editBtn, deleteBtn);
      item.append(controls);
    }

    return item;
  }

  function renderList(): void {
    listContainer.replaceChildren();
    if (map.personas.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'inspector-muted';
      empty.textContent =
        'No personas defined yet. Add user roles below to tag and filter stories across the board.';
      listContainer.append(empty);
      return;
    }

    map.personas.forEach((persona, index) => {
      listContainer.append(renderPersonaCard(persona, index));
    });
  }

  renderList();

  // Add new persona form
  const addSection = document.createElement('section');
  addSection.className = 'drawer-section drawer-add-section';

  const addHeading = document.createElement('h3');
  addHeading.textContent = 'Add Persona';

  const addForm = document.createElement('form');
  addForm.className = 'drawer-form';

  const newNameField = document.createElement('label');
  newNameField.className = 'form-field';
  const newNameLabel = document.createElement('span');
  newNameLabel.textContent = 'Name';
  const newNameInput = document.createElement('input');
  newNameInput.type = 'text';
  newNameInput.className = 'text-input';
  newNameInput.placeholder = 'e.g., Freelancer, Client, Admin';
  newNameInput.required = true;
  newNameField.append(newNameLabel, newNameInput);

  const newDescField = document.createElement('label');
  newDescField.className = 'form-field';
  const newDescLabel = document.createElement('span');
  newDescLabel.textContent = 'Description (optional)';
  const newDescInput = document.createElement('textarea');
  newDescInput.className = 'textarea-input';
  newDescInput.rows = 2;
  newDescInput.placeholder = 'Role, goals, or context';
  newDescField.append(newDescLabel, newDescInput);

  const newColorField = document.createElement('div');
  newColorField.className = 'form-field';
  const newColorLabel = document.createElement('span');
  newColorLabel.textContent = 'Accent color';
  let newColor = pickNextPersonaColor(map.personas);
  const newColorPicker = createColorPicker(newColor, (c) => {
    newColor = c;
  });
  newColorField.append(newColorLabel, newColorPicker.element);

  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.className = 'btn btn-primary';
  addBtn.textContent = '+ Add Persona';

  addForm.append(newNameField, newDescField, newColorField, addBtn);
  addForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = newNameInput.value.trim();
    if (!name) {
      newNameInput.focus();
      return;
    }
    actions.onAddPersona({
      name,
      description: newDescInput.value.trim() || undefined,
      color: newColor,
    });
  });

  addSection.append(addHeading, addForm);
  body.append(listContainer, addSection);
  aside.append(header, body);

  return aside;
}
