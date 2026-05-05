import { Expose, Type } from 'class-transformer';

/**
 * Response DTO for a single AI task.
 */
export class AiTaskRetryResponseDto {
  @Expose()
  id: string;

  @Expose()
  aiTaskId: string;

  @Expose()
  attempt: number;

  @Expose()
  score?: Record<string, unknown>;

  @Expose()
  costUsd: number;

  @Expose()
  durationMs?: number;

  @Expose()
  errorMessage?: string;

  @Expose()
  isBest: boolean;

  @Expose()
  createdAt: Date;
}

/**
 * Response DTO for an AiTask entity.
 */
export class AiTaskResponseDto {
  @Expose()
  id: string;

  @Expose()
  nodeExecutionId: string;

  @Expose()
  projectId: string;

  @Expose()
  taskType: string;

  @Expose()
  modelId: string;

  @Expose()
  modelVersion: string;

  @Expose()
  provider: string;

  @Expose()
  status: string;

  @Expose()
  requestEndpoint: string;

  @Expose()
  requestSummary?: Record<string, unknown>;

  @Expose()
  responseSummary?: Record<string, unknown>;

  @Expose()
  resultAssetIds: string[];

  @Expose()
  costUsd: number;

  @Expose()
  durationMs?: number;

  @Expose()
  attempt: number;

  @Expose()
  isFallback: boolean;

  @Expose()
  primaryModelId?: string;

  @Expose()
  fallbackReason?: string;

  @Expose()
  storageTier: string;

  @Expose()
  createdAt?: Date;

  @Expose()
  startedAt?: Date;

  @Expose()
  completedAt?: Date;

  @Expose()
  @Type(() => AiTaskRetryResponseDto)
  retries?: AiTaskRetryResponseDto[];
}

/**
 * Paginated response wrapper for AI task lists.
 */
export class PaginatedAiTaskResponseDto {
  @Expose()
  data: AiTaskResponseDto[];

  @Expose()
  total: number;

  @Expose()
  page: number;

  @Expose()
  pageSize: number;

  @Expose()
  totalPages: number;
}
