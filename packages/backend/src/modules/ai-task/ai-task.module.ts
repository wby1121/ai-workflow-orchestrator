import { Module, forwardRef } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AiTaskController } from './ai-task.controller';
import { AiTaskQueueService, AI_TASK_QUEUE } from './queue/ai-task-queue.service';
import { AiTaskProcessor } from './queue/ai-task.processor';
import { AiTaskService } from './ai-task.service';
import { WorkflowModule } from '../workflow/workflow.module';
import { WebsocketModule } from '../websocket/websocket.module';

/**
 * AiTaskModule — BullMQ async task queue for AI generation jobs.
 *
 * This module replaces the existing synchronous MockProvider call in
 * NodeExecutor with BullMQ async jobs. The Orchestrator dispatches jobs
 * to BullMQ via {@link AiTaskQueueService}, and the {@link AiTaskProcessor}
 * Worker picks them up, runs the generation asynchronously, and calls
 * back on completion.
 *
 * Requires:
 * - A BullModule.forRoot() or BullModule.forRootAsync() registration at
 *   the AppModule level (or globally) with Redis connection config.
 * - WorkflowModule (circular dependency for
 *   WorkflowOrchestratorService and NodeExecutorService).
 *
 * Exports:
 * - AiTaskQueueService — enqueue/cancel/status methods for workflow orchestrator
 * - AiTaskService — CRUD operations for AiTask records
 */
@Module({
  imports: [
    BullModule.registerQueue({
      name: AI_TASK_QUEUE,
    }),
    forwardRef(() => WorkflowModule),
    forwardRef(() => WebsocketModule),
  ],
  controllers: [AiTaskController],
  providers: [
    AiTaskQueueService,
    AiTaskProcessor,
    AiTaskService,
  ],
  exports: [
    AiTaskQueueService,
    AiTaskService,
  ],
})
export class AiTaskModule {}
