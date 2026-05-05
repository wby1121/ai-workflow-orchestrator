// CineFlow Shared Interfaces
// Re-export Prisma generated types for use across the application
export type {
  Organization,
  OrganizationMember,
  User,
  Project,
  ProjectMember,
  Workflow,
  WorkflowVersion,
  WorkflowNode,
  WorkflowEdge,
  Character,
  Scene,
  Shot,
  ShotCharacter,
  ShotDialogue,
  Asset,
  AssetRelation,
  ReferenceImage,
  WorkflowExecution,
  NodeExecution,
  NodeExecutionParams,
  AiTask,
  AiTaskRetry,
  NodeCache,
  PromptTemplate,
  PromptVersion,
  ConsistencyProfile,
  ModelProvider,
  ModelConfig,
  ScoreThreshold,
  GenerationRecipe,
  ExecutionSnapshot,
} from '@prisma/client';

// ========== Domain-specific interfaces ==========

// Common pagination parameters
export interface PaginationParams {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

// Paginated response wrapper
export interface PaginatedResult<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

// API standard response
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// Execution status enum
export enum ExecutionStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

// Node types
export enum NodeType {
  SCRIPT_INPUT = 'script_input',
  IMAGE_GEN = 'image_gen',
  VIDEO_GEN = 'video_gen',
  CONSISTENCY_CONFIG = 'consistency_config',
  CHARACTER_GEN = 'character_gen',
  SCENE_GEN = 'scene_gen',
}

// Asset types
export enum AssetType {
  IMAGE = 'image',
  VIDEO = 'video',
  DEPTH_MAP = 'depth_map',
  STYLE_PROFILE = 'style_profile',
  SCRIPT = 'script',
}

// AI task types
export enum AiTaskType {
  IMAGE_GEN = 'image_gen',
  VIDEO_GEN = 'video_gen',
  LLM_PARSE = 'llm_parse',
}

// Storage tiers
export enum StorageTier {
  HOT = 'hot',
  WARM = 'warm',
  COLD = 'cold',
}
