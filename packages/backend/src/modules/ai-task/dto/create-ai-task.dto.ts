import {
  IsString,
  IsOptional,
  IsNumber,
  IsArray,
  IsObject,
  IsEnum,
  Min,
  Max,
  IsUUID,
} from 'class-validator';

export enum AiTaskType {
  IMAGE_GEN = 'image_gen',
  VIDEO_GEN = 'video_gen',
  LLM_PARSE = 'llm_parse',
  TEXT_GEN = 'text_gen',
}

export enum AiTaskStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export class CreateAiTaskDto {
  @IsUUID()
  nodeExecutionId: string;

  @IsUUID()
  projectId: string;

  @IsEnum(AiTaskType)
  taskType: AiTaskType;

  @IsString()
  modelId: string;

  @IsString()
  @IsOptional()
  modelVersion?: string;

  @IsString()
  @IsOptional()
  provider?: string;

  @IsObject()
  @IsOptional()
  requestSummary?: Record<string, unknown>;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  upstreamImageUrls?: string[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  upstreamImageHashes?: string[];

  @IsNumber()
  @IsOptional()
  @Min(0)
  costUsd?: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  durationMs?: number;

  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(10)
  attempt?: number;
}
