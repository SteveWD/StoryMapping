export const SCHEMA_VERSION = 1 as const;
export const DEFAULT_STORY_ID_PREFIX = 'ST';

/**
 * Symbol used to preserve unrecognized extra properties from hand-edited or
 * agent-annotated JSON files across round-trips without weakening TypeScript types.
 */
export const EXTRA_FIELDS = Symbol('extraFields');

export interface WithExtraFields {
  [EXTRA_FIELDS]?: Record<string, unknown>;
}

export interface StoryMapMeta extends WithExtraFields {
  title: string;
  description?: string;
  storyIdPrefix: string;
  nextStoryNumber: number;
  updatedAt?: string;
}

export interface Persona extends WithExtraFields {
  id: string;
  name: string;
  description?: string;
  color?: string;
}

export interface Activity extends WithExtraFields {
  id: string;
  title: string;
  description?: string;
}

export interface Step extends WithExtraFields {
  id: string;
  activityId?: string;
  title: string;
  description?: string;
}

export interface Release extends WithExtraFields {
  id: string;
  title: string;
  description?: string;
  color?: string;
}

export interface Story extends WithExtraFields {
  id: string;
  stepId: string;
  releaseId: string;
  personaIds?: string[];
  title: string;
  description?: string;
  acceptanceCriteria?: string[];
}

export interface StoryMap extends WithExtraFields {
  $schema?: string;
  schemaVersion: typeof SCHEMA_VERSION;
  meta: StoryMapMeta;
  personas: Persona[];
  activities: Activity[];
  steps: Step[];
  releases: Release[];
  stories: Story[];
}

export type EntityKind = 'persona' | 'activity' | 'step' | 'release' | 'story';

export type ValidationSeverity = 'error' | 'warning';

export type ValidationIssueCode =
  | 'INVALID_JSON'
  | 'FILE_IO_ERROR'
  | 'INVALID_ROOT'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'MISSING_REQUIRED_COLLECTION'
  | 'INVALID_COLLECTION_TYPE'
  | 'MISSING_META'
  | 'INVALID_META_FIELD'
  | 'NEXT_STORY_NUMBER_HEALED'
  | 'INVALID_ENTITY_ENTRY'
  | 'DUPLICATE_ID'
  | 'DANGLING_ACTIVITY_REF'
  | 'DANGLING_STEP_REF'
  | 'DANGLING_RELEASE_REF'
  | 'DANGLING_PERSONA_REF'
  | 'DUPLICATE_PERSONA_REF'
  | 'INVALID_COLOR'
  | 'UNKNOWN_FIELD';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: ValidationIssueCode;
  message: string;
  path?: string;
  entityKind?: EntityKind;
  entityId?: string;
  referencedId?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  issues: ValidationIssue[];
}

export type ImportResult =
  | {
      ok: true;
      map: StoryMap;
      validation: ValidationResult;
    }
  | {
      ok: false;
      validation: ValidationResult;
    };
