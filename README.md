# StoryMapping

A lightweight, browser-only 2D story mapping tool for defining, organizing, and prioritizing software work across projects—built with **TypeScript + Vite** and **zero runtime dependencies**.

Story maps are stored as clean, git-friendly `.json` files with stable human-readable IDs (e.g., `ST-001`, `PER-01`, `STEP-01`, `REL-01`) so both humans and AI coding agents can read, reference, and edit them directly inside any project repository.

---

## Features

- **Full 2D Jeff Patton–style Story Map:** Sticky Activities row, Backbone Steps columns, collapsible Release Swimlanes, and prioritized story cards at every `Step × Release` intersection.
- **Personas & Filtering:** Define color-coded personas (`PER-01`, …), tag stories with one or more personas, and filter/search across story IDs, persona names/IDs, titles, and descriptions.
- **Fast Authoring & Editing:**
  - Inline `+ Add story` quick-add in every cell (auto-tags active persona filter and keeps focus for rapid brainstorming), plus inline quick-add for steps, releases, and activities.
  - Slide-over **Editor Drawer** for editing stories, steps, releases, activities, and map metadata (`title`, `description`, `storyIdPrefix`), with safe deletion and story reassignment.
  - Slide-over **Persona Manager** with palette swatches, custom colors, reordering, and safe reference cleanup on delete.
  - HTML5 drag-and-drop for stories (within and across cells), backbone steps, and release slices, plus keyboard-accessible move controls.
  - Click-to-copy story ID badges (`ST-001`), Undo/Redo history (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`), Light/Dark theme (defaults to system preference), and automatic `localStorage` draft recovery.
- **Local File Persistence & Agent Interoperability:**
  - **Chromium browsers (File System Access API):** Open a project's `storymap.json` directly from disk, save in-place with `Ctrl/Cmd+S`, and click **Reload** after an AI agent edits the file externally.
  - **All browsers:** Upload/download `.json` files and drag-and-drop `.json` files anywhere onto the window.
  - **Graceful validation & recovery:** Non-blocking validation banner and one-click recovery UI for duplicate IDs, orphan stories, unresolved persona references, and missing activities introduced by manual or agent edits.

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm

### Development

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`). On first launch, the bundled [Invoice Tracker sample map](examples/sample-storymap.json) loads automatically so you can explore the board right away.

### Testing & Type Checking

```bash
npm test          # Run Vitest unit & JSON Schema conformance tests
npm run typecheck # Run TypeScript strict type checking
```

### Static Production Build

```bash
npm run build     # Runs tsc --noEmit && vite build -> dist/
npm run preview   # Preview the built static bundle locally
```

The `dist/` directory contains only static HTML, CSS, and JavaScript (zero runtime dependencies, relative asset paths via `base: './'`) and can be hosted on any static file server, GitHub Pages, Cloudflare Pages, or opened via `vite preview`.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd + S` | Save in-place (when linked to a local file) or save/download JSON |
| `Ctrl/Cmd + Shift + S` | Save As / export a copy |
| `Ctrl/Cmd + Z` | Undo (outside text inputs) |
| `Ctrl/Cmd + Shift + Z` or `Ctrl + Y` | Redo (outside text inputs) |
| `/` or `Ctrl/Cmd + K` | Focus search box |
| `Esc` | Close active quick-add form, drawer, or inspector |

---

## Collaborating with AI Agents

Each software project can keep its own `storymap.json` alongside its codebase (for example, `docs/storymap.json`):

1. Create or open `storymap.json` in **StoryMapping** and save it in your project repository.
2. Point your AI agent at [`docs/AGENT_GUIDE.md`](docs/AGENT_GUIDE.md) and [`schemas/storymap.schema.json`](schemas/storymap.schema.json) so it follows the exact ID, ordering, and schema conventions.
3. Reference specific stories by ID in prompts, commits, and plans (e.g., *"Implement `INV-003` and move `INV-005` into `REL-01`"*).
4. After the agent updates `storymap.json`, click **Reload** in the browser toolbar (or re-drop the file) to review changes visually.

---

## Project Structure

```text
├── docs/AGENT_GUIDE.md           # Concise specification for AI agents editing storymap.json
├── examples/sample-storymap.json # Ready-to-load Invoice Tracker sample map
├── schemas/storymap.schema.json  # Canonical Draft 2020-12 JSON Schema
├── src/
│   ├── model/                    # Types, monotonic IDs, validation, operations, canonical JSON I/O
│   ├── state/                    # App store, undo/redo history, localStorage draft persistence
│   ├── io/                       # Upload/download, drag-and-drop, File System Access API
│   ├── ui/                       # Toolbar, 2D sticky board, cards, drawers, drag-and-drop, recovery UI
│   └── styles/                   # Light/dark CSS variables and sticky 2D grid styling
└── tests/                        # Unit, drag-and-drop, schema conformance, and workflow tests
```
