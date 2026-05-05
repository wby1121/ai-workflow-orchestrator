import { Module } from '@nestjs/common';
import { WorkflowController } from './workflow.controller';
import { WorkflowService } from './workflow.service';
import { ExecutionController, ExecutionQueryController } from './execution.controller';
import { ModelController } from './model.controller';
import { WorkflowOrchestratorService } from './engine/workflow-orchestrator.service';
import { NodeExecutorService } from './engine/node-executor.service';
import { DagResolverService } from './engine/dag-resolver.service';
import { MockProviderService } from './engine/mock-provider.service';
import { StateMachineService } from './engine/state-machine.service';

@Module({
  imports: [],
  controllers: [
    WorkflowController,
    ExecutionController,
    ExecutionQueryController,
    ModelController,
  ],
  providers: [
    WorkflowService,
    WorkflowOrchestratorService,
    NodeExecutorService,
    DagResolverService,
    MockProviderService,
    StateMachineService,
  ],
  exports: [
    WorkflowService,
    WorkflowOrchestratorService,
    NodeExecutorService,
    DagResolverService,
    MockProviderService,
    StateMachineService,
  ],
})
export class WorkflowModule {}
