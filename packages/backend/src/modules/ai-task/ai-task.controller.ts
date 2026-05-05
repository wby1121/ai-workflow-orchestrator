import {
  Controller,
  Get,
  Param,
  Query,
  ParseUUIDPipe,
  DefaultValuePipe,
  ParseIntPipe,
  HttpStatus,
  HttpCode,
} from '@nestjs/common';
import { AiTaskService } from './ai-task.service';
import { Logger } from '@nestjs/common';

/**
 * Controller for querying AI task records.
 *
 * Provides endpoints for listing and retrieving AI generation task
 * metadata, including retry history and execution status.
 */
@Controller('ai-tasks')
export class AiTaskController {
  private readonly logger = new Logger(AiTaskController.name);

  constructor(private readonly aiTaskService: AiTaskService) {}

  /**
   * GET /ai-tasks
   *
   * List AI tasks with optional filters.
   *
   * Query parameters:
   * - executionId: Filter by workflow execution
   * - nodeExecutionId: Filter by specific node execution
   * - projectId: Filter by project
   * - status: Filter by task status (pending, running, completed, failed, cancelled)
   * - taskType: Filter by task type (image_gen, video_gen, llm_parse)
   * - page: Page number (default: 1)
   * - pageSize: Items per page (default: 20, max: 100)
   * - sortBy: Sort field (createdAt, startedAt, completedAt, costUsd, durationMs, status, taskType)
   * - sortOrder: Sort order (asc, desc)
   */
  @Get()
  @HttpCode(HttpStatus.OK)
  async list(
    @Query('executionId') executionId?: string,
    @Query('nodeExecutionId') nodeExecutionId?: string,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
    @Query('taskType') taskType?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page?: number,
    @Query('pageSize', new DefaultValuePipe(20), ParseIntPipe) pageSize?: number,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: 'asc' | 'desc',
  ) {
    // Clamp pageSize
    const safePageSize = Math.min(Math.max(pageSize ?? 20, 1), 100);

    this.logger.debug(
      `Listing AiTasks: executionId=${executionId}, status=${status}, page=${page}, pageSize=${safePageSize}`,
    );

    return this.aiTaskService.findMany({
      executionId,
      nodeExecutionId,
      projectId,
      status,
      taskType,
      page: Math.max(page ?? 1, 1),
      pageSize: safePageSize,
      sortBy,
      sortOrder,
    });
  }

  /**
   * GET /ai-tasks/:id
   *
   * Get a single AI task by ID with retry history.
   */
  @Get(':id')
  @HttpCode(HttpStatus.OK)
  async getById(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.logger.debug(`Getting AiTask ${id}`);
    return this.aiTaskService.findById(id, true);
  }

  /**
   * GET /ai-tasks/stats/:projectId
   *
   * Get AI task statistics grouped by status for a project.
   */
  @Get('stats/:projectId')
  @HttpCode(HttpStatus.OK)
  async getStats(
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    this.logger.debug(`Getting AiTask stats for project ${projectId}`);
    return this.aiTaskService.countByStatus(projectId);
  }
}
