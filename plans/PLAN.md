# StoryMapping — Architecture & Implementation Plan

## 1. Overview & Goals

**StoryMapping** is a lightweight, single-user story mapping web application for defining and prioritizing what to build across software projects.

### Core Principles
- **Browser-only, zero backend:** Runs entirely as static files in the browser with no server storage and no authentication or user management.
- **Minimal dependencies:** Built with **TypeScript + Vite** (dev/build tooling only) and **zero runtime dependencies**, producing a small, portable static bundle.
- **JSON file persistence:** Story maps are loaded from and saved to local `.json` files through the browser so each project can version-control its own story map alongside its code.
- **Stable, human-readable story IDs:** Every story has a unique, user-identifiable ID (e.g., `ST-001`) so you and an AI agent can unambiguously reference specific stories in conversation, commits, and plans.
- **First-class AI agent interoperability:** The JSON format and accompanying JSON Schema are designed to be directly read, reasoned about, and edited by AI agents working in other project repositories, while round-tripping cleanly with the browser UI.

---

## 2. Domain Model & Story Map Hierarchy

The application models a full 2D Jeff Patton–style story map:

```
StoryMap
├── Personas (optional user/actor definitions referenced by stories)
├── Activities (optional top-level groupings of backbone steps)
├── Backbone Steps (left-to-right user journey / workflow columns)
├── Releases / Slices (top-to-bottom horizontal swimlanes, e.g., MVP, Release 2)
└── Stories (cards placed at a Step × Release intersection, ordered top-to-bottom)
```

### Entity Responsibilities
1. **Map Metadata (`meta`):**
   - `title`: Project or map name.
   - `description` (optional): High-level context or goals for the project.
   - `storyIdPrefix`: Prefix for generated story IDs (default: `"ST"`, producing `ST-001`, `ST-002`, etc.).
   - `nextStoryNumber`: Monotonically increasing integer counter so deleted story IDs are never silently reused.
   - `updatedAt`: ISO-8601 timestamp updated on save.
2. **Personas (`personas` — optional):**
   - Reusable user/actor definitions for the project (e.g., `"Freelancer"`, `"Client"`, `"Admin"`).
   - Each persona has a stable human-readable ID (e.g., `PER-01`), `name`, optional `description` (role, goals, context), and optional `color` (subtle badge accent color for visual scanning on the board).
3. **Activities (`activities` — optional):**
   - High-level user goals or phases spanning one or more contiguous Backbone Steps.
   - A map can omit activities altogether, or assign only some steps to activities (ungrouped steps render cleanly without forcing artificial groupings).
4. **Backbone Steps (`steps`):**
   - Ordered left-to-right sequence representing the user's journey.
   - Each step has a stable human-readable ID (e.g., `STEP-01`), `title`, optional `description`, and optional `activityId`.
5. **Release Slices (`releases`):**
   - Ordered top-to-bottom horizontal swimlanes representing delivery milestones (e.g., `REL-01` "MVP", `REL-02` "V1.1", `REL-03` "Future").
   - Each release has a stable human-readable ID, `title`, and optional `description`.
6. **Stories (`stories`):**
   - Individual user stories placed at the intersection of a `stepId` and `releaseId`.
   - Each story has:
     - `id`: Stable, user-identifiable ID (e.g., `ST-001`). Immutable by default once created (with an explicit override only if needed).
     - `title`: Concise summary of the capability or user outcome.
     - `description` (optional): Additional detail, notes, or acceptance criteria in plain text / markdown.
     - `stepId`: Reference to a Backbone Step ID.
     - `releaseId`: Reference to a Release Slice ID.
     - `personaIds` (optional): Array of Persona IDs (e.g., `["PER-01"]`) identifying which persona(s) the story serves. Omitted when unassigned.

---

## 3. Agent-Friendly JSON Format & Schema

Because AI agents will read and edit `storymap.json` files directly inside other project repositories, the format optimizes for **clarity, minimal boilerplate, clean git diffs, and low error rate when hand-edited**.

### Design Decisions for Agent & Git Ergonomics
- **Readable IDs everywhere:** `PER-01`, `ACT-01`, `STEP-01`, `REL-01`, `ST-001` instead of opaque UUIDs. An agent reading the file immediately understands references like `"stepId": "STEP-02"` or `"personaIds": ["PER-01"]`.
- **Flat collections + array order:**
  - Because stories live on a 2D grid (`stepId` × `releaseId`) and reference shared personas, storing `personas`, `activities`, `steps`, `releases`, and `stories` as top-level arrays avoids asymmetric nesting and persona duplication.
  - Ordering within `personas`, `activities`, `steps`, `releases`, and within each `(stepId, releaseId)` cell is determined by **array position**, avoiding brittle manual `order: 0, 1, 2` integer fields that cause merge conflicts or renumbering mistakes when an agent inserts a story.
- **Deterministic canonical serialization:** When the browser saves JSON, it formats with 2-space indentation, consistent key ordering, trailing newline, and groups `stories` consistently by step order then release order (preserving relative order within each cell) so diffs remain minimal and predictable.
- **Self-describing schema:** Includes `"schemaVersion": 1` and an optional `"$schema"` pointer to `storymap.schema.json` (Draft 2020-12) so editors and agents can validate files automatically.
- **Monotonic ID allocation:** `meta.nextStoryNumber` tracks the next numeric ID; on load, the app also scans existing IDs and bumps `nextStoryNumber` if an agent manually added a higher ID (e.g., `ST-015`).

### Example `storymap.json`

```json
{
  "$schema": "./storymap.schema.json",
  "schemaVersion": 1,
  "meta": {
    "title": "Invoice Tracker",
    "description": "Personal tool for creating and tracking client invoices",
    "storyIdPrefix": "INV",
    "nextStoryNumber": 4,
    "updatedAt": "2026-12-29T17:30:00Z"
  },
  "personas": [
    {
      "id": "PER-01",
      "name": "Freelancer",
      "description": "Solo business owner creating invoices and tracking payments",
      "color": "#3b82f6"
    },
    {
      "id": "PER-02",
      "name": "Client",
      "description": "Customer receiving and paying an invoice",
      "color": "#10b981"
    }
  ],
  "activities": [
    {
      "id": "ACT-01",
      "title": "Client & Invoice Setup"
    },
    {
      "id": "ACT-02",
      "title": "Payment Tracking"
    }
  ],
  "steps": [
    {
      "id": "STEP-01",
      "activityId": "ACT-01",
      "title": "Manage Clients"
    },
    {
      "id": "STEP-02",
      "activityId": "ACT-01",
      "title": "Create Invoice"
    },
    {
      "id": "STEP-03",
      "activityId": "ACT-02",
      "title": "Record Payment"
    }
  ],
  "releases": [
    {
      "id": "REL-01",
      "title": "MVP",
      "description": "Minimum usable workflow for a single freelancer"
    },
    {
      "id": "REL-02",
      "title": "Polish & Automation"
    }
  ],
  "stories": [
    {
      "id": "INV-001",
      "stepId": "STEP-01",
      "releaseId": "REL-01",
      "personaIds": ["PER-01"],
      "title": "Add and edit client contact details",
      "description": "Store client name, email, and billing address."
    },
    {
      "id": "INV-002",
      "stepId": "STEP-02",
      "releaseId": "REL-01",
      "personaIds": ["PER-01", "PER-02"],
      "title": "Create line-item invoice and export PDF"
    },
    {
      "id": "INV-003",
      "stepId": "STEP-03",
      "releaseId": "REL-02",
      "personaIds": ["PER-01"],
      "title": "Mark invoice paid and flag overdue balances"
    }
  ]
}
```

### Schema & Validation Rules
A canonical JSON Schema file (`schemas/storymap.schema.json`) plus a zero-dependency TypeScript validator (`src/model/validate.ts`) will enforce:
- **Hard errors** (block load only if JSON is unparseable or missing top-level arrays):
  - Malformed JSON syntax.
  - Unsupported `schemaVersion`.
- **Recoverable warnings** (load the map and show a non-blocking "Validation Issues" banner so agent edits are never silently dropped):
  - Duplicate IDs across personas, activities, steps, releases, or stories.
  - A story referencing a missing `stepId` or `releaseId` (rendered in an "Unassigned / Needs Attention" area so the user can reassign it in one click).
  - A story referencing a missing `personaId` in `personaIds` (highlighted as an unresolved persona tag on the card/drawer so it can be fixed or cleared without losing the story).
  - A step referencing a missing `activityId` (treated as ungrouped until fixed).
  - Missing `meta.nextStoryNumber` or a counter lower than existing story IDs (auto-healed in memory).
- **Unknown extra fields:** Preserved or tolerated gracefully where reasonable, or clearly flagged, so minor agent annotations don't break loading.

### Using Story Maps with an Agent in Other Projects
- Each target project stores its map file in its repository (e.g., `docs/storymap.json` or `storymap.json`).
- A concise `docs/AGENT_GUIDE.md` in this repo documents the conventions for agents (ID format, how to add/move/reference stories like `INV-002`, and how to preserve schema validity), which can be referenced or copied into other projects' instructions.

---

## 4. Technical Architecture

### Tech Stack
- **Language:** TypeScript (strict mode).
- **Build & Dev Server:** Vite (outputs static `dist/` directory — hostable anywhere or runnable locally via `vite preview` / static HTTP server).
- **Runtime Dependencies:** **None (0)** — modular Vanilla TypeScript DOM rendering + native browser APIs + modern CSS (CSS Grid, Flexbox, CSS Custom Properties).
- **Testing:** Vitest (dev dependency only) for unit testing domain logic, validation, serialization, and state transitions.

### Proposed Project Structure

```text
StoryMapping/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── plans/
│   └── PLAN.md                     # Architecture & implementation plan
├── schemas/
│   └── storymap.schema.json        # Canonical JSON Schema (Draft 2020-12)
├── examples/
│   └── sample-storymap.json        # Ready-to-load example map
├── docs/
│   └── AGENT_GUIDE.md              # Concise spec for AI agents editing storymap.json
├── src/
│   ├── main.ts                     # App bootstrap, event wiring, keyboard shortcuts
│   ├── model/
│   │   ├── types.ts                # Core TypeScript interfaces
│   │   ├── ids.ts                  # Monotonic ID generation (ST-001, PER-01, STEP-01, etc.)
│   │   ├── defaults.ts             # Empty/starter map factory
│   │   ├── validate.ts             # Structural + referential validator
│   │   ├── serialize.ts            # Deterministic git-friendly JSON export & import
│   │   └── operations.ts           # Pure immutable CRUD & move/reorder functions
│   ├── state/
│   │   └── store.ts                # App state, undo/redo stack, dirty flag, draft storage
│   ├── io/
│   │   └── fileService.ts          # Upload/download + File System Access API helper
│   ├── ui/
│   │   ├── toolbar.ts              # Header bar: title, file actions, personas, filter, search, undo/redo
│   │   ├── board.ts                # 2D CSS Grid story map renderer
│   │   ├── card.ts                 # Story card rendering (ID badge, persona chips, title, actions)
│   │   ├── editorDrawer.ts         # Slide-over panel for editing story/step/release/activity
│   │   ├── personaDrawer.ts        # Slide-over / modal manager for defining & editing personas
│   │   ├── validationBanner.ts     # Non-blocking warnings & recovery UI
│   │   └── dragDrop.ts             # HTML5 Drag & Drop for stories, steps, and releases
│   └── styles/
│       └── main.css                # Clean, responsive styling with light/dark variables
└── tests/
    ├── ids.test.ts
    ├── validate.test.ts
    ├── operations.test.ts
    └── serialize.test.ts
```

### State Management & Undo/Redo
- All mutations go through pure functions in `src/model/operations.ts` taking `(map, payload) => nextMap`.
- `Store` maintains:
  - `map: StoryMap`
  - `past: StoryMap[]` and `future: StoryMap[]` (bounded undo/redo stack, e.g., 50 snapshots, wired to `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z`)
  - `dirty: boolean` (unsaved changes relative to last loaded/saved file)
  - `selectedId` (currently inspected entity in the detail drawer)
  - `personaFilterId` (optional active persona filter to highlight stories for one persona)
  - `searchQuery` (filters/highlights matching story IDs, persona names, titles, and descriptions)
  - `validationIssues: ValidationIssue[]`
- **Draft safety:** Every change is debounced and saved to `localStorage` as a recovery draft so an accidental tab refresh never loses work, with a clear "Unsaved changes" indicator until exported/saved to JSON.

### File I/O Strategy
1. **Universal baseline (works in every browser):**
   - **Open JSON:** `<input type="file" accept=".json,application/json">` + drag-and-drop a `.json` file onto the window.
   - **Download JSON:** Generates a Blob with canonical formatting and always names the downloaded file after the story map's `meta.title` (`<slugified-title>.storymap.json`, falling back to `storymap.storymap.json` if empty), regardless of the filename it was originally loaded from.
2. **Progressive enhancement (Chromium browsers via File System Access API):**
   - When supported (`window.showOpenFilePicker` / `window.showSaveFilePicker`), allows opening a project's `storymap.json` directly from disk, saving back to the same linked handle with `Ctrl/Cmd+S`, using **Save As** (defaulting the suggested filename to `<slugified-title>.storymap.json`), and clicking **Reload from Disk** after an AI agent edits the file externally.
   - Gracefully falls back to standard upload/download in Firefox/Safari.

---

## 5. User Interface & Interaction Design

### Layout Overview
- **Top Toolbar (sticky):**
  - Editable Map Title + Story ID prefix indicator (e.g., `ST-###`).
  - File controls: `New`, `Open JSON`, `Save / Download JSON` (plus `Reload` when a local file handle is active).
  - `Personas` button (opens the Persona Manager to define, edit, color-code, or remove personas) + quick persona filter dropdown to highlight stories belonging to a specific persona.
  - Unsaved changes dot + Undo / Redo buttons.
  - Search box (matches story ID like `ST-004`, persona name/ID, title, or description — dims non-matching cards while keeping map structure visible).
  - Validation status pill (hidden when clean; clickable warning badge if issues exist).
- **2D Story Map Board (horizontally & vertically scrollable):**
  - **Row 1 — Activities (sticky top):** Grouped headers spanning their contiguous Backbone Steps (with a subtle empty/ungrouped header above steps without an activity). Button to add an activity.
  - **Row 2 — Backbone Steps (sticky top):** Distinct backbone cards ordered left-to-right (`STEP-01`, title, quick edit/add button). Button at the far right to add a new Step.
  - **Rows 3..N — Release Swimlanes:** Each release starts with a sticky left-hand lane header (`REL-01`, title, collapse toggle, edit button) followed by one dropzone cell per Backbone Step.
    - Each cell lists its story cards vertically plus a subtle `+ Add story` action.
    - Button at the bottom to add a new Release Slice.
  - **Orphan / Unassigned Drawer (conditional):** Only shown if a loaded file contains stories whose `stepId` or `releaseId` does not exist, allowing quick reassignment without losing data.

### Story Card & Editing UX
- **Story Card:**
  - Prominent monospace ID badge (e.g., `ST-001`) with a quick click-to-copy button (copies `ST-001` to clipboard for pasting into agent chats).
  - Compact persona chip(s) (e.g., `Freelancer`) styled with each persona's accent color when assigned.
  - Clear title (2–3 lines max before clamping on the board).
  - Small icon indicator if a longer description is present.
- **Persona Manager:** Accessible from the toolbar to view all defined personas (`PER-01`, name, description, color swatch, and story count), add new personas, edit details, or delete a persona (with confirmation that cleans up its references on existing stories).
- **Quick Add:** Pressing `+ Add story` in any `(Step, Release)` cell opens an inline input; pressing `Enter` immediately creates the story with the next sequential ID (automatically tagging the active persona filter if one is selected) and keeps focus ready for rapid brainstorming.
- **Detail Side Drawer:** Clicking any story, step, release, or activity opens a clean slide-over panel to edit its title, description, placement (`activityId`, `stepId`, `releaseId`), assigned **personas** (multi-select chip picker from defined personas, plus a shortcut to define a new persona on the spot), or delete it (with confirmation if deleting a step/release that contains stories, offering to reassign or delete).
- **Drag-and-Drop + Keyboard Accessibility:**
  - Drag story cards within a cell to reprioritize, or across cells to change `stepId` and/or `releaseId`.
  - Drag Backbone Steps horizontally to reorder the journey (keeping activity grouping coherent).
  - Drag Release Slices vertically to reorder delivery priority.
  - Keyboard fallback (move up/down/left/right buttons or shortcuts inside the detail drawer) for accessibility and precision.

---

## 6. Phased Implementation Plan

### Phase 1: Project Scaffold, Schema & Domain Core (Complete)
**Goal:** Establish the Vite + TypeScript setup, canonical JSON Schema, and fully tested data layer.
- [x] Initialize `package.json`, `tsconfig.json`, `vite.config.ts`, and Vitest configuration.
- [x] Author `schemas/storymap.schema.json` and `examples/sample-storymap.json` (including sample persona definitions and story assignments).
- [x] Implement `src/model/types.ts`, `ids.ts`, `defaults.ts`, `validate.ts`, `serialize.ts`, and `operations.ts` (including persona CRUD, assigning/unassigning personas on stories, and cleaning up persona references on delete).
- [x] Write unit tests covering:
  - [x] Monotonic ID generation and prefix handling (including recovery after external agent edits).
  - [x] Validation of valid maps, malformed JSON, duplicate IDs, and dangling `stepId`/`releaseId`/`activityId`/`personaIds` references.
  - [x] Pure CRUD, reordering, persona assignment, and deletion behaviors.
  - [x] Deterministic round-trip serialization (import -> export produces clean, stable JSON).

**Exit criteria:** [x] `npm test` and `npm run build` pass with 0 runtime dependencies.

### Phase 2: Read-Only Board & JSON Import/Export (Complete)
**Goal:** Load any valid (or partially valid) `storymap.json` and render the complete 2D story map cleanly.
- [x] Build `src/state/store.ts` (initial state + `localStorage` draft persistence) and `src/io/fileService.ts` (upload/download + window drag-and-drop import).
- [x] Build `src/ui/toolbar.ts`, `board.ts`, `card.ts`, and `validationBanner.ts`.
- [x] Render persona chips on story cards and support filtering/highlighting by persona or search query.
- [x] Style the sticky 2D grid (`src/styles/main.css`) so Activities span their Steps accurately, Backbone Steps stay visible while scrolling releases, and Release headers stay visible while scrolling horizontally.
- [x] Add click-to-copy on story ID badges (`ST-001`).

#### Review Follow-ups (complete before Phase 3)
- [x] **Avoid rebuilding the board DOM on unrelated state changes** (`src/main.ts`, `src/ui/card.ts`): Only re-render `mainSlot` when board-relevant state (`map`, `selectedEntity`, `personaFilterId`, `searchQuery`, `collapsedReleaseIds`) changes so toasts, banners, and theme toggles do not wipe out `.copied` button feedback, keyboard focus, or future Phase 3 editor/quick-add inputs.
- [x] **Fix file picker `focus` timeout race** (`src/io/fileService.ts`): Replace the 300ms `window.focus` cancel timeout in `openJsonFileViaPicker()` with the native `<input type="file">` `cancel` event (plus safe cleanup) so slower desktop file portals cannot silently drop selected files.
- [x] **Enforce `EntityId` format and case-insensitive duplicate checks** (`src/model/validate.ts`, `src/model/ids.ts`): Call `isValidEntityId()` in `registerId()` to match `schemas/storymap.schema.json` (`^[A-Za-z0-9][A-Za-z0-9_-]*$`) and normalize `seenGlobalIds` keys with `.toUpperCase()` so `DUPLICATE_ID` matches `ids.ts` collision semantics.
- [x] **Reposition stories cleanly when placement changes in `updateStory`** (`src/model/operations.ts`): When `updateStory()` changes `stepId` or `releaseId`, place the story into the target cell via `insertStoryIntoCell()` (consistent with `moveStory()`) instead of leaving it at its old array index.
- [x] **Flush pending debounced draft saves on page unload** (`src/state/store.ts`, `src/main.ts`): Listen to `pagehide`/`beforeunload` and call `saveDraftNow()` if a debounced draft save timer is pending.
- [x] **Add keyboard activation to Activity and Step headers** (`src/ui/board.ts`): Add `Enter`/`Space` keydown handlers and `role="button"` to focusable `.activity-header-cell` and `.step-header-cell` elements (matching `card.ts`).
- [x] **Fix toolbar tooltip mismatches** (`src/ui/toolbar.ts`): Align the `New` button tooltip with `createDefaultStoryMap()` and align the search clear (`×`) button tooltip (`"Clear search"`) with its behavior (or clear both search and persona filter).
- [x] **Clear stale `selectedEntity` when entities are removed** (`src/state/store.ts`): Validate `selectedEntity` inside `commitMap()` (mirroring `personaFilterId` cleanup) in preparation for Phase 3 deletions.
- [x] **Close minor unit test gaps** (`tests/store.test.ts`, `tests/ids.test.ts`, `tests/validate.test.ts`): Add tests for `localStorage` draft save/restore and corrupted-draft fallback, `isValidEntityId()`, and non-array `personas`/`activities`/`personaIds` recovery.

**Exit criteria:** [x] Can load `examples/sample-storymap.json`, inspect the full map and persona tags, filter/search stories by ID, persona, or text, and download an identical canonical JSON file.

### Phase 3: Full Authoring, Editing & Drag-and-Drop (Complete)
**Goal:** Make the app a fast, complete single-user story mapping tool.
- [x] Implement inline quick-add for stories, steps, releases, and activities.
- [x] Build `src/ui/personaDrawer.ts` to create, edit, color-tag, and safely delete persona definitions.
- [x] Build `src/ui/editorDrawer.ts` for editing all entity properties, assigning personas to stories, map metadata (title, description, `storyIdPrefix`), and safe deletions (with story reassignment option when removing a step or release).
- [x] Implement `src/ui/dragDrop.ts` for moving stories across `(Step, Release)` cells and reordering stories, steps, and releases, plus keyboard-accessible move controls.
- [x] Wire undo/redo (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) and `beforeunload` warning when there are unsaved changes.

#### Review Follow-ups (complete before Phase 4)
- [x] **Prevent unsaved drawer text loss and swallowed board clicks** (`src/ui/editorDrawer.ts`, `src/main.ts`): Flush pending text edits before `onClose`, move buttons, quick-create persona, step `Activity Group` select, and `Ctrl/Cmd+S`; avoid rebuilding `boardSlot` during `mousedown`/`blur` in a way that swallows clicks when switching directly to another card on the board.
- [x] **Fix clipped `+ Activity` inline quick-add form** (`src/ui/board.ts`, `src/styles/main.css`): Style `.activity-add-cell .quick-add-form` as a compact horizontal row so the input and submit/cancel controls fit cleanly inside `.activity-header-cell`'s 44px height instead of clipping.
- [x] **Confirm before discarding unsaved work on file open/drop** (`src/main.ts`): Call `confirmDiscardIfDirty()` in `handleOpenFile()` and `attachWindowFileDrop`'s `onFileRead` (matching `New` and `Sample`).
- [x] **Check Story ID overrides against all entity collections** (`src/ui/editorDrawer.ts`): Validate duplicate IDs case-insensitively across `personas`, `activities`, `steps`, `releases`, and `stories` (matching `validateStoryMap()`).
- [x] **Ignore no-op story drops and fix card `dragleave` flicker** (`src/ui/dragDrop.ts`, `src/main.ts`): Guard `attachStoryCardDropTarget`'s `dragleave` with `cardEl.contains(related)` and skip `store.commitMap()` when a story drop does not change placement or order.
- [x] **Make newly created and unassigned Activities discoverable/editable** (`src/ui/board.ts`, `src/main.ts`): Auto-select newly created activities in the editor drawer and surface unassigned activities in the UI so they can be viewed, edited, or deleted even when 0 steps are assigned.
- [x] **Polish minor drawer UI and accessibility details** (`src/ui/editorDrawer.ts`, `src/ui/personaDrawer.ts`): Align Activity reorder button arrows/labels (`↑ Move Up` / `↓ Move Down`) and add `aria-label` attributes to persona `↑` / `↓` reorder buttons.

**Exit criteria:** [x] Full map creation from scratch (including defining personas and attaching them to stories), reorganization via drag-and-drop, undo/redo, and round-trip JSON save/load work smoothly.

### Phase 4: Agent Workflow Polish & Static Packaging (Complete)
**Goal:** Make collaborating with an AI agent on other projects' `storymap.json` files seamless.
- [x] Add progressive **File System Access API** support (`Open Local File`, `Save` in-place via `Ctrl/Cmd+S`, `Reload from Disk` to pull in changes made by an AI agent).
- [x] Add recovery UI for orphan stories, unresolved persona references, or duplicate IDs introduced by manual/agent edits.
- [x] Write `docs/AGENT_GUIDE.md` explaining the JSON structure, persona definitions, ID rules, and editing conventions for AI agents, and update `README.md` with setup, build, and usage instructions.
- [x] Verify static production build (`npm run build` -> `dist/`).

#### Review Follow-ups
- [x] **Prevent story card `keydown` from swallowing child control activation** (`src/ui/card.ts`, `src/ui/board.ts`): Guard `card`'s `Enter`/`Space` handler with `if (event.target !== card) return;` (and stop `keydown` propagation on `quickFixForm`) so keyboard users can operate orphan `<select>` dropdowns, `Reassign` buttons, and story ID copy badges.
- [x] **Guard `Create <id>` recovery actions against global ID collisions and invalid IDs** (`src/main.ts`, `src/ui/validationBanner.ts`): Only offer/execute `Create <id>` for dangling persona or activity references when `isValidEntityId(id) && !isEntityIdInUse(map, id)`; otherwise offer only `Remove ref` / `Ungroup`.
- [x] **Report accurate headings and codes for Save/Reload I/O errors** (`src/main.ts`, `src/ui/validationBanner.ts`, `src/model/types.ts`): Distinguish file I/O / permission errors from JSON parse errors so failed saves or reloads do not display `"Could not load JSON file"` with code `INVALID_JSON`.
- [x] **Keep `Deduplicate` scoped to duplicate persona refs only** (`src/model/operations.ts`, `src/ui/validationBanner.ts`, `src/main.ts`): Add a dedicated `deduplicateStoryPersonaRefs(map)` operation so clicking `Deduplicate` on `DUPLICATE_PERSONA_REF` does not silently delete unrelated `DANGLING_PERSONA_REF` entries.
- [x] **Polish `Save As` download fallback & `AGENT_GUIDE.md` example** (`src/main.ts`, `docs/AGENT_GUIDE.md`): Unlink `activeFileHandle` (or avoid falsely marking the linked disk file clean) if `Save As` falls back to a browser download, and update `docs/AGENT_GUIDE.md`'s example `"nextStoryNumber"` from `4` to `2` to match its single `APP-001` story.

**Exit criteria:** [x] End-to-end workflow verified: create map in browser -> save `storymap.json` -> edit externally (simulating an agent adding/moving stories) -> reload in browser -> verify clean rendering, intact IDs, and minimal git diff on re-save.

### Phase 5: Story Detail & Card Visual Enhancements (Complete)
**Goal:** Enrich story definitions and improve at-a-glance readability on the board for both human authoring and AI agent implementation.

#### Separate Story Descriptions & Acceptance Criteria
- [x] **Schema & Domain Model** (`schemas/storymap.schema.json`, `src/model/types.ts`, `src/model/validate.ts`, `src/model/serialize.ts`, `src/model/operations.ts`):
  - Add an optional `acceptanceCriteria?: string[]` field on `Story` (ordered list of verifiable criteria strings, omitted when empty) as a backwards-compatible additive change to `schemaVersion: 1`, keeping `description` focused on context and user intent.
  - Validate `acceptanceCriteria` gracefully on import (ignore/warn on non-array or invalid entries without blocking load) and serialize deterministically after `description`.
  - Support reading/updating `acceptanceCriteria` in `addStory()` and `updateStory()` (trimming entries and omitting when empty), and include criteria text in `storyMatchesFilters()` (`src/state/store.ts`).
- [x] **Editor Drawer & Story Card UI** (`src/ui/editorDrawer.ts`, `src/ui/card.ts`, `src/styles/main.css`):
  - Separate the Story Editor's current `"Description / Acceptance Criteria"` field into a dedicated **Description** textarea and a dedicated **Acceptance Criteria** list editor (add, edit, reorder, and remove individual criteria, integrated with `flushPendingEdits()`).
  - Display a subtle acceptance-criteria indicator/count on story cards alongside the description indicator when criteria are present.
- [x] **Sample, Agent Docs & Tests** (`examples/sample-storymap.json`, `docs/AGENT_GUIDE.md`, `tests/`):
  - Populate sample `acceptanceCriteria` entries in `examples/sample-storymap.json` and document the field and conventions in `docs/AGENT_GUIDE.md`.
  - Add unit tests covering schema conformance, validation recovery, CRUD/serialization round-tripping, and search filtering for `acceptanceCriteria`.

#### Persona Color Dots on Story Cards
- [x] **Compact Persona Dot Indicators on Cards** (`src/ui/card.ts`, `src/styles/main.css`):
  - Display each assigned persona on a story card as a crisp, clearly visible colored dot matching that persona's configured `color` (with a sensible default accent when `color` is unset) in the card layout so you can scan persona ownership across the board without visual clutter.
  - Include rich hover tooltips and `aria-label`s on each dot showing the persona's name, ID, and optional description (e.g., `Freelancer (PER-01)`), and render a distinct warning indicator for any unresolved `personaId` references.
  - Ensure dots remain high-contrast and legible in both light and dark themes (subtle ring/border around each dot and clean wrapping/spacing when a story belongs to multiple personas).
- [x] **Board Legend / Color Consistency** (`src/ui/toolbar.ts`, `src/ui/personaDrawer.ts`, `src/styles/main.css`):
  - Keep persona colors consistent across story card dots, the persona filter/legend, and the Persona Manager so dot colors are immediately recognizable across the whole UI.

#### Release-Colored Top Bar on Story Cards
- [x] **Release Color Schema & Domain Support** (`schemas/storymap.schema.json`, `src/model/types.ts`, `src/model/defaults.ts`, `src/model/validate.ts`, `src/model/serialize.ts`, `src/model/operations.ts`):
  - Add an optional `color?: string` field (3- or 6-digit hex, matching `Persona.color`) to `Release` as a backwards-compatible additive change to `schemaVersion: 1`.
  - Provide a curated default release color palette (`RELEASE_COLOR_PALETTE` + `pickNextReleaseColor()`) so new releases receive distinct colors automatically and existing maps without explicit release colors still render distinct fallback colors cleanly.
  - Validate invalid hex values on `Release.color` with recoverable `INVALID_COLOR` warnings, serialize deterministically, and support `color` in `addRelease()` and `updateRelease()`.
- [x] **Release Color Picker & Swimlane Accent** (`src/ui/editorDrawer.ts`, `src/ui/board.ts`, `src/styles/main.css`):
  - Add swatch + custom hex color selection to the Release Slice editor in `editorDrawer.ts` (reusing the persona color picker pattern).
  - Display a matching color accent on each Release Swimlane header so release colors are visually linked between swimlanes and cards.
- [x] **Colored Top Bar on Story Cards** (`src/ui/card.ts`, `src/ui/board.ts`, `src/styles/main.css`):
  - Render a clean colored top bar along the top edge of each story card (via a `--release-color` CSS custom property, clipped cleanly to the card's rounded top corners) matching the color of the release slice the story belongs to.
  - Preserve release-color display for orphan stories that still have a valid `releaseId` (falling back to warning styling when `releaseId` is missing), and ensure clear legibility in both light and dark themes.
- [x] **Sample, Agent Docs & Tests** (`examples/sample-storymap.json`, `docs/AGENT_GUIDE.md`, `tests/`):
  - Add release colors to `examples/sample-storymap.json`, document optional `color` on `releases` in `docs/AGENT_GUIDE.md`, and add unit/schema tests for release color validation, defaults, CRUD, and serialization.

#### Drag-and-Drop Grouping of Steps into Activities (Auto-Contiguous)
- [x] **Atomic Contiguous Assignment Operation** (`src/model/operations.ts`, `tests/operations.test.ts`):
  - Add a pure `assignStepToActivity(map, stepId, activityId | null)` operation that assigns (or clears) `step.activityId` and, when assigning to an activity that already has steps elsewhere, automatically slides the step immediately after that activity's last step so the activity stays a single contiguous header (committed as one atomic undoable action).
  - Use `assignStepToActivity()` consistently from both board drag-and-drop and the Step Editor's `Activity Group` dropdown, and ignore no-op drops onto the step's current activity.
- [x] **Board Drop Targets & Contextual Step Quick-Add** (`src/ui/dragDrop.ts`, `src/ui/board.ts`, `src/state/store.ts`, `src/main.ts`, `src/styles/main.css`):
  - Make **Activity header cells**, **Unassigned Activity pills**, and **`Ungrouped` header cells** drop targets for dragged backbone steps (with clear drop highlight styling): dropping onto an activity assigns and groups the step contiguously; dropping onto `Ungrouped` clears `step.activityId`.
  - Add a subtle `+` action on each Activity header to quick-add a new backbone step already assigned to that activity and inserted directly at the end of its columns.
- [x] **Unit Tests** (`tests/operations.test.ts`, `tests/dragDrop.test.ts`):
  - Cover contiguous repositioning when assigning a non-adjacent step to an existing activity, keeping position when assigning to an empty activity, ungrouping, no-op detection, and single-step undo of assignment + move.

#### Review Follow-ups
- [x] **Preserve focus & uncommitted text in `newCriterionInput`** (`src/ui/editorDrawer.ts`, `src/main.ts`): Retain focus on `"Add acceptance criterion…"` after adding a criterion so multiple criteria can be entered rapidly with `Enter`, and include any non-empty draft text in `newCriterionInput` when `flushPendingEdits()` runs (on `Close`, `Ctrl/Cmd+S`, or switching cards) so typed text isn't silently lost.
- [x] **Skip no-op commits in Release color picker** (`src/ui/editorDrawer.ts`): Guard `createColorPicker`'s `onChange` callback in `renderReleaseEditor()` so clicking the already-selected color swatch (with no title/description changes) does not push a no-op undo entry or mark the map `dirty`.
- [x] **Keep Persona Legend & Unassigned Activities bars sticky horizontally** (`src/styles/main.css`): Add `position: sticky; left: 0;` to `.persona-legend-bar` and `.unassigned-activities-bar` so they remain visible when panning horizontally across wide story maps.
- [x] **Handle split-activity spans cleanly** (`src/model/operations.ts`, `src/ui/board.ts`): When an activity is split into non-contiguous spans, allow `assignStepToActivity()` to reunite a split step with its activity span (instead of returning early as a no-op), and render the inline `+` quick-add form on only a single run of that activity (e.g., the last run).

**Exit criteria:** [x] Stories support independent descriptions and structured acceptance criteria in the JSON schema, browser editor, search, and card indicators (backwards-compatible with existing `storymap.json` files); story cards clearly show each assigned persona via its corresponding colored dot with accessible tooltips; each story card renders a release-colored top bar aligned with its Release Slice's color in both light and dark themes; and backbone steps can be grouped/ungrouped via drag-and-drop onto Activity headers/pills (or quick-added directly into an Activity) while keeping activities automatically contiguous in a single undoable action.

### Phase 6: Export & Workflow Refinements (Complete)
**Goal:** Ensure exported JSON filenames always accurately reflect the story map being saved.

#### Title-Derived Download & Save-As Filenames
- [x] **Always derive download / Save-As filenames from `map.meta.title`** (`src/io/fileService.ts`, `src/main.ts`):
  - Update `downloadStoryMapJson()` and `saveStoryMapWithPickerOrDownload()` so downloaded files and the Save Picker's `suggestedName` always derive from `slugifyFilename(map.meta.title)` (e.g., `"Invoice Tracker"` → `invoice-tracker.storymap.json`, falling back to `storymap.storymap.json` if blank/punctuation-only), instead of reusing a previously loaded filename like `sample-storymap.json`.
  - Keep in-place `saveToFileHandle()` unchanged when saving directly back to an already-linked local file handle via `Ctrl/Cmd+S` (with `Save As` / `Ctrl/Cmd+Shift+S` proposing the current title-derived filename).
  - Ensure `store.markSaved()` updates the displayed `fileName` in the toolbar to the saved/downloaded filename.
- [x] **Unit Tests** (`tests/workflow.test.ts` or `tests/store.test.ts`):
  - Verify that downloading or saving via picker uses the slugified `map.meta.title` even after loading a differently named file or renaming the map's title, and handles punctuation/unicode/blank titles safely.

**Exit criteria:** [x] Downloading JSON (or invoking Save As) always produces a filename matching the current story map's `meta.title`, regardless of the filename originally loaded.

---

## 7. Verification Strategy

1. **Automated Unit Tests (`Vitest`):**
   - Domain mutations, ID monotonicity, validation edge cases, and canonical JSON round-tripping.
   - Schema conformance test verifying `examples/sample-storymap.json` and serialized outputs conform to `schemas/storymap.schema.json`.
2. **Build Verification:**
   - `tsc --noEmit` (strict type checking) and `vite build` confirming a clean, dependency-free static bundle in `dist/`.
3. **Interactive Browser Verification:**
   - Create a map from scratch, define personas, add activities/steps/releases/stories, assign personas to stories, filter by persona, drag-and-drop cards across cells, undo/redo, search by ID or persona, export JSON, reload page, and re-import.
   - Simulate external agent edits (adding a story without `description`, adding a higher ID, introducing a bad `stepId` or unknown `personaId`) to verify graceful handling and recovery.

---

## 8. Out of Scope (v1) & Future Possibilities

### Out of Scope for v1
- Backend server, database, cloud sync, or user authentication.
- Multi-user real-time collaboration or permissions.
- External issue-tracker integrations (Jira, Linear, GitHub Issues).

### Easy Future Extensions (without breaking the JSON schema)
- Optional story fields (`status`, `tags`, `estimate`) via additive, backwards-compatible schema updates.
- One-click "Copy Release / Story as Markdown" for pasting slices into discussions.
- Lightweight companion CLI or Agent Skill for automated schema validation and querying across project repositories.
