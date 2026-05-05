import {
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { CreateAiTaskDto } from './dto/create-ai-task.dto';
import type { Prisma } from '@prisma/client';

/**
 * CRUD service for AiTask and AiTaskRetry entities.
 *
 * Provides methods for creating, querying, and updating AI task records
 * that track the lifecycle of each node execution's generation request.
 */
@Injectable()
export class AiTaskService {
  private readonly logger = new Logger(AiTaskService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create a new AiTask record.
   */
  async create(dto: CreateAiTaskDto) {
    return this.prisma.aiTask.create({
      data: {
        nodeExecutionId: dto.nodeExecutionId,
        projectId: dto.projectId,
        taskType: dto.taskType,
        modelId: dto.modelId,
        modelVersion: dto.modelVersion ?? '1.0',
        provider: dto.provider ?? 'mock',
        status: 'pending',
        requestEndpoint: `/${dto.taskType}`,
        requestSummary: (dto.requestSummary ?? {}) as Prisma.InputJsonValue,
        upstreamImageUrls: dto.upstreamImageUrls ?? [],
        upstreamImageHashes: dto.upstreamImageHashes ?? [],
        costUsd: dto.costUsd ?? 0,
        durationMs: dto.durationMs ?? null,
        attempt: dto.attempt ?? 1,
        storageTier: 'hot',
        hotUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
      },
    });
  }

  /**
   * Find a single AiTask by ID, with optional retries.
   */
  async findById(id: string, includeRetries = false) {
    const task = await this.prisma.aiTask.findUnique({
      where: { id },
      include: {
        retries: includeRetries
          ? { orderBy: { attempt: 'asc' } }
          : false,
      },
    });

    if (!task) {
      throw new NotFoundException(`AiTask "${id}" not found`);
    }

    return task;
  }

  /**
   * Find AiTasks with optional filters.
   */
  async findMany(params: {
    executionId?: string;
    nodeExecutionId?: string;
    projectId?: string;
    status?: string;
    taskType?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) {
    const {
      executionId,
      nodeExecutionId,
      projectId,
      status,
      taskType,
      page = 1,
      pageSize = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = params;

    // Build where clause
    const where: Prisma.AiTaskWhereInput = {};

    if (projectId) {
      where.projectId = projectId;
    }

    if (nodeExecutionId) {
      where.nodeExecutionId = nodeExecutionId;
    }

    if (status) {
      where.status = status;
    }

    if (taskType) {
      where.taskType = taskType;
    }

    // If executionId is provided, filter through nodeExecution relation
    if (executionId) {
      where.nodeExecution = {
        executionId,
      };
    }

    // Validate sort field to prevent injection
    const allowedSortFields = [
      'createdAt',
      'startedAt',
      'completedAt',
      'costUsd',
      'durationMs',
      'attempt',
      'status',
      'taskType',
    ];
    const safeSortField = allowedSortFields.includes(sortBy)
      ? sortBy
      : 'createdAt';

    const skip = (page - 1) * pageSize;

    const [data, total] = await Promise.all([
      this.prisma.aiTask.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { [safeSortField]: sortOrder },
        include: {
          retries: {
            orderBy: { attempt: 'asc' },
            take: 10,
          },
        },
      }),
      this.prisma.aiTask.count({ where }),
    ]);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  /**
   * Update the status of an AiTask and optionally set startedAt/completedAt.
   */
  async updateStatus(
    id: string,
    status: string,
    extra?: {
      responseSummary?: Prisma.InputJsonValue;
      resultAssetIds?: string[];
      costUsd?: number;
      durationMs?: number;
      errorMessage?: string;
    },
  ) {
    const data: Prisma.AiTaskUpdateInput = {
      status,
    };

    if (status === 'running') {
      data.startedAt = new Date();
    }

    if (status === 'completed' || status === 'failed') {
      data.completedAt = new Date();
    }

    if (extra?.responseSummary) {
      data.responseSummary = extra.responseSummary;
    }

    if (extra?.resultAssetIds) {
      data.resultAssetIds = extra.resultAssetIds;
    }

    if (extra?.costUsd !== undefined) {
      data.costUsd = extra.costUsd;
    }

    if (extra?.durationMs !== undefined) {
      data.durationMs = extra.durationMs;
    }

    return this.prisma.aiTask.update({
      where: { id },
      data,
    });
  }

  /**
   * Create a retry log entry for a failed attempt.
   */
  async createRetry(params: {
    aiTaskId: string;
    attempt: number;
    requestSummary?: Prisma.InputJsonValue;
    responseSummary?: Prisma.InputJsonValue;
    score?: Prisma.InputJsonValue;
    costUsd?: number;
    durationMs?: number;
    errorMessage?: string;
    isBest?: boolean;
  }) {
    return this.prisma.aiTaskRetry.create({
      data: {
        aiTaskId: params.aiTaskId,
        attempt: params.attempt,
        requestSummary: (params.requestSummary ?? null) as Prisma.InputJsonValue | null,
        responseSummary: (params.responseSummary ?? null) as Prisma.InputJsonValue | null,
        score: (params.score ?? null) as Prisma.InputJsonValue | null,
        costUsd: params.costUsd ?? 0,
        durationMs: params.durationMs ?? null,
        errorMessage: params.errorMessage ?? null,
        isBest: params.isBest ?? false,
      },
    });
  }

  /**
   * Find the best AiTask for a node execution (highest score).
   */
  async findBestForNodeExecution(nodeExecutionId: string) {
    return this.prisma.aiTask.findFirst({
      where: { nodeExecutionId, status: 'completed' },
      orderBy: { costUsd: 'asc' },
    });
  }

  /**
   * Count AiTasks by status for a given project.
   */
  async countByStatus(projectId: string): Promise<Record<string, number>> {
    const tasks = await this.prisma.aiTask.groupBy({
      by: ['status'],
      where: { projectId },
      _count: true,
    });

    const result: Record<string, number> = {};
    for (const task of tasks) {
      result[task.status] = task._count;
    }
    return result;
  }

  /**
   * Delete an AiTask and its retries (cascade).
   */
  async delete(id: string): Promise<void> {
    const task = await this.prisma.aiTask.findUnique({ where: { id } });
    if (!task) {
      throw new NotFoundException(`AiTask "${id}" not found`);
    }

    await this.prisma.aiTask.delete({ where: { id } });
    this.logger.log(`Deleted AiTask ${id}`);
  }
}
