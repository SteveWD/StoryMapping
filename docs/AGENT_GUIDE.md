# StoryMapping — AI Agent Guide

This guide defines the conventions for AI agents reading, referencing, and editing `storymap.json` files created with **StoryMapping**. Copy or reference this document in any project repository that stores a story map (e.g., `storymap.json` or `docs/storymap.json`).

---

## 1. File Structure Overview

A story map is a flat, human-readable JSON file validated against [`schemas/storymap.schema.json`](../schemas/storymap.schema.json) (`schemaVersion: 1`).

```json
{
  "$schema": "./storymap.schema.json",
  "schemaVersion": 1,
  "meta": {
    "title": "Project Name",
    "description": "Optional project goals and context",
    "storyIdPrefix": "APP",
    "nextStoryNumber": 2,
    "updatedAt": "2026-12-29T18:00:00Z"
  },
  "personas": [
    {
      "id": "PER-01",
      "name": "Builder",
      "description": "Primary user of the application",
      "color": "#3b82f6"
    }
  ],
  "activities": [
    {
      "id": "ACT-01",
      "title": "Onboarding"
    }
  ],
  "steps": [
    {
      "id": "STEP-01",
      "activityId": "ACT-01",
      "title": "Create Account"
    }
  ],
  "releases": [
    {
      "id": "REL-01",
      "title": "MVP",
      "description": "Minimum usable release",
      "color": "#2563eb"
    }
  ],
  "stories": [
    {
      "id": "APP-001",
      "stepId": "STEP-01",
      "releaseId": "REL-01",
      "personaIds": [
        "PER-01"
      ],
      "title": "Sign up with email and password",
      "description": "Allow new users to create an account for their personal workspace.",
      "acceptanceCriteria": [
        "Rejects invalid email formats with an inline validation error",
        "Hashes passwords before persistence and starts an authenticated session"
      ]
    }
  ]
}
```

### Top-Level Collections
| Field | Required | Description |
| --- | --- | --- |
| `schemaVersion` | Yes | Must be `1`. |
| `meta` | Yes | Map title, optional description, `storyIdPrefix`, `nextStoryNumber`, and optional ISO-8601 `updatedAt`. |
| `personas` | Recommended (`[]` if none) | Ordered array of reusable user/actor definitions (`PER-01`, `PER-02`, …). |
| `activities` | Recommended (`[]` if none) | Ordered array of high-level user goals grouping contiguous backbone steps (`ACT-01`, …). |
| `steps` | Yes | Left-to-right backbone steps representing the user journey (`STEP-01`, …). |
| `releases` | Yes | Top-to-bottom horizontal delivery slices (`REL-01`, …). |
| `stories` | Yes | User stories placed at `(stepId, releaseId)` intersections (`<PREFIX>-001`, …). |

---

## 2. ID Rules & Monotonicity

- **Format (`EntityId`):** Every `id` must match `^[A-Za-z0-9][A-Za-z0-9_-]*$` (starts with a letter or digit; only letters, digits, `-`, and `_`).
- **Global uniqueness (case-insensitive):** Never reuse an ID across any collection (`personas`, `activities`, `steps`, `releases`, `stories`). Treat `ST-001` and `st-001` as duplicates.
- **Readable prefixes:**
  - Personas: `PER-01`, `PER-02`, …
  - Activities: `ACT-01`, `ACT-02`, …
  - Steps: `STEP-01`, `STEP-02`, …
  - Releases: `REL-01`, `REL-02`, …
  - Stories: `<meta.storyIdPrefix>-001`, `<meta.storyIdPrefix>-002`, … (3-digit zero-padded, expanding naturally at `1000+`).
- **Never reuse deleted story IDs:** Story IDs are stable references used in conversations, PRs, commits, and plans (e.g., `Implement INV-003`).
- **Always advance `meta.nextStoryNumber`:** Whenever you add a story with ID `<prefix>-NNN`, set `meta.nextStoryNumber` to at least `NNN + 1` (and never decrement it when deleting stories).

---

## 3. Ordering & Canonical Formatting

- **Array order IS display/priority order:** There are no numeric `order` fields.
  - `steps` order = left-to-right user journey.
  - `releases` order = top-to-bottom delivery priority.
  - Relative order of stories sharing the same `(stepId, releaseId)` = top-to-bottom priority inside that cell.
- **Canonical story grouping:** Keep `stories` grouped by `steps` array order, then `releases` array order, preserving relative order within each cell. Doing so minimizes git diffs when round-tripping with the browser UI.
- **Optional fields:**
  - Omit `description`, `activityId`, and `color` when empty/unused.
  - Omit `personaIds` on a story when no personas are assigned (avoid `"personaIds": []`).
  - Omit `acceptanceCriteria` on a story when empty (avoid `"acceptanceCriteria": []`). Keep `description` focused on context/user intent and place verifiable outcomes in `acceptanceCriteria` (ordered array of non-empty strings, serialized after `description`).
  - Optional `color` on `personas` and `releases` must be a 3- or 6-digit hex color (`#2563eb`). Release colors style both the release swimlane header and the top bar of story cards in that release.
  - Keep `personas` and `activities` present as `[]` when empty.
  - Keep steps belonging to the same `activityId` contiguous in the `steps` array so each activity renders as a single spanning header.
- **JSON formatting:** 2-space indentation, standard key order (matching the example above), and a trailing newline (`\n`).

---

## 4. Common Editing Recipes

### Adding a Story
1. Read `meta.storyIdPrefix` and `meta.nextStoryNumber` (verify no existing story has an equal or higher number).
2. Choose an existing `stepId` from `steps` and `releaseId` from `releases`.
3. Optionally reference valid persona ID(s) from `personas` in `personaIds` (unique values only).
4. Insert the story into `stories` at the desired priority position within its `(stepId, releaseId)` group.
5. Increment `meta.nextStoryNumber` and update `meta.updatedAt` (ISO-8601 UTC).

### Moving or Reprioritizing a Story
- **Change release or step:** Update `releaseId` and/or `stepId`, and move the story object into the matching `(stepId, releaseId)` group in `stories`.
- **Reprioritize within a cell:** Move the story earlier (higher priority) or later (lower priority) relative to other stories with the same `(stepId, releaseId)`.
- **Keep `id` unchanged** so external references remain valid.

### Adding or Removing a Persona
- **Add:** Append `{ "id": "PER-XX", "name": "...", "description": "...", "color": "#hex" }` to `personas`. Valid colors are 3- or 6-digit hex codes (`#3b82f6`).
- **Delete:** Remove the persona from `personas` and remove its ID from every story's `personaIds` array (deleting the `personaIds` key if it becomes empty).

### Deleting a Step or Release
- Either reassign all stories referencing the deleted `stepId`/`releaseId` to another valid step/release, or delete those stories as well. Never leave dangling references.

---

## 5. Graceful Recovery in the Browser UI

If an external edit accidentally introduces a recoverable issue (such as a low `nextStoryNumber`, a duplicate ID, a missing `stepId`/`releaseId`, a missing `activityId`, or an unknown `personaId`), **StoryMapping** will still load the file without dropping data:
- `meta.nextStoryNumber` is auto-healed in memory.
- Orphan stories appear in the **Unassigned / Needs Attention** section with inline reassignment controls.
- Validation warnings appear in the **Validation Issues** banner with one-click recovery actions (create missing persona/activity, clean unresolved references, or resolve duplicate IDs).
- In Chromium browsers, after an agent edits a linked `storymap.json` on disk, click **Reload** in the toolbar to pull the updated file directly into the board.
