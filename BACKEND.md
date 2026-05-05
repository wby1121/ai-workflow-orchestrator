# CineFlow NestJS 后端设计

| 字段 | 内容 |
|------|------|
| 文档版本 | v1.1 (Production Hardened) |
| 关联文档 | PRD v1.2 / ARCHITECTURE v1.1 / DATABASE v1.1 |
| 框架 | NestJS 11 + Prisma 6 + BullMQ 5 |
| 日期 | 2026-05-03 |
| 修订 | 无状态 Orchestrator / 分模型队列 / 乐观锁 / gRPC取消 / 输入快照 / WS序号 / Tick Loop |

---

## 1. 目录结构

```
backend/
├── package.json
├── tsconfig.json
├── nest-cli.json
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── proto/
│   └── execution.proto              # gRPC 协议（与 Python executor 共享）
│
├── src/
│   ├── main.ts                      # 启动入口
│   ├── app.module.ts                # 根模块
│   │
│   ├── common/                      # 共享基础设施
│   │   ├── decorators/
│   │   │   ├── current-user.decorator.ts
│   │   │   └── public.decorator.ts
│   │   ├── guards/
│   │   │   ├── auth.guard.ts
│   │   │   └── ws-auth.guard.ts     # WebSocket 鉴权
│   │   ├── interceptors/
│   │   │   ├── logging.interceptor.ts
│   │   │   └── timeout.interceptor.ts
│   │   ├── filters/
│   │   │   └── http-exception.filter.ts
│   │   ├── dto/
│   │   │   └── pagination.dto.ts
│   │   ├── interfaces/
│   │   │   └── workflow-node.interface.ts  # ⭐ 核心类型
│   │   └── utils/
│   │       ├── hash.util.ts
│   │       └── dag.util.ts           # ⭐ DAG 拓扑排序工具
│   │
│   ├── config/
│   │   ├── app.config.ts
│   │   ├── redis.config.ts
│   │   ├── grpc.config.ts            # Python executor gRPC 连接
│   │   └── storage.config.ts
│   │
│   ├── modules/
│   │   ├── auth/
│   │   │   ├── auth.module.ts
│   │   │   ├── auth.controller.ts
│   │   │   ├── auth.service.ts
│   │   │   ├── dto/
│   │   │   │   ├── login.dto.ts
│   │   │   │   └── register.dto.ts
│   │   │   └── strategies/
│   │   │       └── jwt.strategy.ts
│   │   │
│   │   ├── project/
│   │   │   ├── project.module.ts
│   │   │   ├── project.controller.ts
│   │   │   ├── project.service.ts
│   │   │   └── dto/
│   │   │       ├── create-project.dto.ts
│   │   │       └── update-project.dto.ts
│   │   │
│   │   ├── workflow/
│   │   │   ├── workflow.module.ts
│   │   │   ├── workflow.controller.ts
│   │   │   ├── workflow.service.ts          # CRUD
│   │   │   │
│   │   │   ├── engine/                       # ⭐ 工作流引擎核心
│   │   │   │   ├── workflow-orchestrator.ts   # DAG 编排主控
│   │   │   │   ├── node-executor.service.ts   # 单节点执行逻辑
│   │   │   │   ├── dag-resolver.ts            # 拓扑排序 + 依赖解析
│   │   │   │   └── node-registry.ts           # 节点类型注册表
│   │   │   │
│   │   │   ├── dto/
│   │   │   │   ├── create-workflow.dto.ts
│   │   │   │   ├── update-workflow.dto.ts
│   │   │   │   ├── execute-workflow.dto.ts
│   │   │   │   └── workflow-response.dto.ts
│   │   │   │
│   │   │   └── interfaces/
│   │   │       ├── workflow-execution.interface.ts
│   │   │       └── node-execution.interface.ts
│   │   │
│   │   ├── ai-task/
│   │   │   ├── ai-task.module.ts
│   │   │   ├── ai-task.controller.ts
│   │   │   ├── ai-task.service.ts            # 任务 CRUD + 查询
│   │   │   │
│   │   │   ├── queue/                         # ⭐ 任务队列
│   │   │   │   ├── ai-task.processor.ts       # BullMQ Worker 处理器
│   │   │   │   └── ai-task-queue.service.ts   # 入队/出队/重试管理
│   │   │   │
│   │   │   ├── bridge/                        # ⭐ Python AI 桥接
│   │   │   │   ├── grpc-client.service.ts     # gRPC 客户端
│   │   │   │   └── grpc-client.provider.ts    # gRPC 连接池
│   │   │   │
│   │   │   └── dto/
│   │   │       ├── create-ai-task.dto.ts
│   │   │       └── ai-task-response.dto.ts
│   │   │
│   │   ├── asset/
│   │   │   ├── asset.module.ts
│   │   │   ├── asset.controller.ts
│   │   │   ├── asset.service.ts
│   │   │   ├── asset-lineage.service.ts       # 血缘查询
│   │   │   └── dto/
│   │   │       ├── create-asset.dto.ts
│   │   │       └── asset-response.dto.ts
│   │   │
│   │   ├── model-provider/
│   │   │   ├── model-provider.module.ts
│   │   │   ├── model-provider.controller.ts
│   │   │   ├── model-provider.service.ts
│   │   │   └── dto/
│   │   │       └── model-provider-response.dto.ts
│   │   │
│   │   ├── prompt/
│   │   │   ├── prompt.module.ts
│   │   │   ├── prompt.controller.ts
│   │   │   ├── prompt-template.service.ts
│   │   │   ├── prompt-version.service.ts
│   │   │   └── dto/
│   │   │
│   │   ├── character/
│   │   │   ├── character.module.ts
│   │   │   ├── character.controller.ts
│   │   │   └── character.service.ts
│   │   │
│   │   ├── scene/
│   │   │   ├── scene.module.ts
│   │   │   ├── scene.controller.ts
│   │   │   └── scene.service.ts
│   │   │
│   │   └── websocket/
│   │       ├── websocket.module.ts
│   │       ├── execution.gateway.ts           # ⭐ 执行状态实时推送
│   │       └── dto/
│   │           └── ws-event.dto.ts
│   │
│   └── prisma/
│       ├── prisma.module.ts
│       └── prisma.service.ts
│
├── test/
│   ├── unit/
│   │   ├── dag-resolver.spec.ts
│   │   └── workflow-orchestrator.spec.ts
│   └── e2e/
│       └── workflow-execution.e2e-spec.ts
│
├── .env
├── .env.example
└── docker-compose.dev.yml
```

---

## 2. 根模块与应用入口

```typescript
// src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { ProjectModule } from './modules/project/project.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { AiTaskModule } from './modules/ai-task/ai-task.module';
import { AssetModule } from './modules/asset/asset.module';
import { ModelProviderModule } from './modules/model-provider/model-provider.module';
import { PromptModule } from './modules/prompt/prompt.module';
import { CharacterModule } from './modules/character/character.module';
import { SceneModule } from './modules/scene/scene.module';
import { WebsocketModule } from './modules/websocket/websocket.module';
import { appConfig, redisConfig } from './config';

@Module({
  imports: [
    ConfigModule.forRoot({ load: [appConfig, redisConfig], isGlobal: true }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get('redis.host'),
          port: config.get('redis.port'),
        },
      }),
      inject: [ConfigService],
    }),
    PrismaModule,
    AuthModule,
    ProjectModule,
    WorkflowModule,
    AiTaskModule,
    AssetModule,
    ModelProviderModule,
    PromptModule,
    CharacterModule,
    SceneModule,
    WebsocketModule,
  ],
})
export class AppModule {}
```

---

## 3. Workflow Node 类型系统 ⭐

```typescript
// src/common/interfaces/workflow-node.interface.ts

// ============================================================
// 端口类型
// ============================================================
export enum PortDataType {
  SCRIPT = 'script',           // 分镜列表
  CHARACTER = 'character',     // 角色定义
  SCENE = 'scene',             // 场景定义
  STORYBOARD = 'storyboard',   // 分镜数据
  IMAGE = 'image',             // 图片 URL
  VIDEO = 'video',             // 视频 URL
  STYLE = 'style',             // 风格配置
  CONSISTENCY = 'consistency', // 一致性配置
  TEXT = 'text',               // 纯文本
}

export interface Port {
  id: string;
  label: string;
  type: PortDataType;
  direction: 'input' | 'output';
  required: boolean;
}

// ============================================================
// 节点参数 — 按类型区分
// ============================================================

interface BaseNodeParams {
  label?: string;
}

// --- Script ---
export interface ScriptInputParams extends BaseNodeParams {
  shots: ShotInput[];
}

export interface ShotInput {
  index: number;
  shotType: 'wide' | 'medium' | 'close-up' | 'over-shoulder' | 'tracking' | 'static';
  characters: string[];
  action: string;
  duration: number;
  dialogue?: { characterId: string; text: string }[];
}

// --- Character ---
export interface CharacterGenParams extends BaseNodeParams {
  model: string;
  promptTemplateId?: string;
  views: ('front' | 'side' | 'back')[];
  width: number;
  height: number;
  seed?: number;
  cfgScale?: number;
  steps?: number;
  negativePrompt?: string;
}

// --- Scene ---
export interface SceneGenParams extends BaseNodeParams {
  model: string;
  promptTemplateId?: string;
  generateDepthMap: boolean;
  width: number;
  height: number;
  seed?: number;
  cfgScale?: number;
  steps?: number;
}

// --- Storyboard / Image Gen ---
export interface ImageGenParams extends BaseNodeParams {
  model: string;
  prompt: string;
  promptTemplateId?: string;
  width: number;
  height: number;
  seed?: number;
  cfgScale?: number;
  steps?: number;
  negativePrompt?: string;
  referenceCharacter?: boolean;    // 是否引用上游角色参考图
  referenceScene?: boolean;         // 是否引用上游场景参考图
}

// --- Video Gen ---
export interface VideoGenParams extends BaseNodeParams {
  model: string;
  prompt?: string;
  duration: number;             // 3-5
  width: number;
  height: number;
  seed?: number;
  motionStrength?: number;
}

// ============================================================
// 统一节点类型
// ============================================================
export type WorkflowNodeParams = 
  | ScriptInputParams
  | CharacterGenParams
  | SceneGenParams
  | ImageGenParams
  | VideoGenParams;

export enum WorkflowNodeType {
  SCRIPT = 'script',
  CHARACTER = 'character',     // 角色三视图生成
  SCENE = 'scene',             // 场景概念图生成
  STORYBOARD = 'storyboard',   // 分镜图生成（P1）
  IMAGE_GEN = 'image_gen',     // 通用图片生成
  VIDEO_GEN = 'video_gen',     // 图生视频
  CONSISTENCY = 'consistency', // 一致性配置
}

export interface WorkflowNode {
  id: string;                    // UUID，对应用户画布上的节点
  type: WorkflowNodeType;
  label: string;
  position: { x: number; y: number };
  inputs: Port[];
  outputs: Port[];
  params: Record<string, any>;  // 运行时解析为具体类型
}

// ============================================================
// 节点类型注册表 — 声明每个节点类型的端口和默认参数
// ============================================================
export const NODE_TYPE_REGISTRY: Record<WorkflowNodeType, {
  label: string;
  inputs: Omit<Port, 'id'>[];
  outputs: Omit<Port, 'id'>[];
  defaultParams: Record<string, any>;
}> = {
  [WorkflowNodeType.SCRIPT]: {
    label: 'Script Input',
    inputs: [],
    outputs: [
      { label: 'Shots', type: PortDataType.SCRIPT, direction: 'output', required: false },
    ],
    defaultParams: { shots: [] },
  },
  [WorkflowNodeType.CHARACTER]: {
    label: 'Character Gen',
    inputs: [
      { label: 'Script', type: PortDataType.SCRIPT, direction: 'input', required: false },
      { label: 'Consistency', type: PortDataType.CONSISTENCY, direction: 'input', required: false },
    ],
    outputs: [
      { label: 'Character Assets', type: PortDataType.CHARACTER, direction: 'output', required: false },
    ],
    defaultParams: {
      model: 'flux-1.1-pro',
      views: ['front', 'side', 'back'],
      width: 1024, height: 1024, steps: 28, cfgScale: 7.5,
    },
  },
  [WorkflowNodeType.SCENE]: {
    label: 'Scene Gen',
    inputs: [
      { label: 'Script', type: PortDataType.SCRIPT, direction: 'input', required: false },
      { label: 'Consistency', type: PortDataType.CONSISTENCY, direction: 'input', required: false },
    ],
    outputs: [
      { label: 'Scene Assets', type: PortDataType.SCENE, direction: 'output', required: false },
    ],
    defaultParams: {
      model: 'flux-1.1-pro',
      generateDepthMap: true,
      width: 1024, height: 576, steps: 28, cfgScale: 7.5,
    },
  },
  [WorkflowNodeType.STORYBOARD]: {
    label: 'Storyboard Gen',
    inputs: [
      { label: 'Script', type: PortDataType.SCRIPT, direction: 'input', required: true },
      { label: 'Character Ref', type: PortDataType.CHARACTER, direction: 'input', required: false },
      { label: 'Scene Ref', type: PortDataType.SCENE, direction: 'input', required: false },
      { label: 'Consistency', type: PortDataType.CONSISTENCY, direction: 'input', required: false },
    ],
    outputs: [
      { label: 'Storyboard Frames', type: PortDataType.STORYBOARD, direction: 'output', required: false },
    ],
    defaultParams: {
      model: 'flux-1.1-pro',
      width: 1920, height: 1080, steps: 30, cfgScale: 7.5,
    },
  },
  [WorkflowNodeType.IMAGE_GEN]: {
    label: 'Image Gen',
    inputs: [
      { label: 'Prompt', type: PortDataType.TEXT, direction: 'input', required: false },
      { label: 'Character Ref', type: PortDataType.CHARACTER, direction: 'input', required: false },
      { label: 'Scene Ref', type: PortDataType.SCENE, direction: 'input', required: false },
      { label: 'Style Ref', type: PortDataType.STYLE, direction: 'input', required: false },
      { label: 'Consistency', type: PortDataType.CONSISTENCY, direction: 'input', required: false },
    ],
    outputs: [
      { label: 'Image', type: PortDataType.IMAGE, direction: 'output', required: false },
    ],
    defaultParams: {
      model: 'flux-1.1-pro',
      width: 1024, height: 1024, steps: 28, cfgScale: 7.5,
    },
  },
  [WorkflowNodeType.VIDEO_GEN]: {
    label: 'Video Gen',
    inputs: [
      { label: 'Reference Image', type: PortDataType.IMAGE, direction: 'input', required: true },
      { label: 'Consistency', type: PortDataType.CONSISTENCY, direction: 'input', required: false },
    ],
    outputs: [
      { label: 'Video', type: PortDataType.VIDEO, direction: 'output', required: false },
    ],
    defaultParams: {
      model: 'runway-gen3',
      duration: 4, width: 1280, height: 720,
    },
  },
  [WorkflowNodeType.CONSISTENCY]: {
    label: 'Consistency Config',
    inputs: [],
    outputs: [
      { label: 'Config', type: PortDataType.CONSISTENCY, direction: 'output', required: false },
    ],
    defaultParams: {
      characterLock: { enabled: false, ipAdapterWeight: 0.8 },
      sceneLock: { enabled: false, controlNetWeight: 0.7 },
      styleLock: { enabled: false },
      seedStrategy: 'random',
    },
  },
};
```

---

## 4. Workflow Engine — DAG 执行核心 ⭐

### 4.1 拓扑排序与依赖解析

```typescript
// src/common/utils/dag.util.ts

export interface DagLayer {
  layerIndex: number;
  nodeIds: string[];   // 同一层内无依赖，可并行
}

/**
 * 拓扑排序：将 DAG 拆分为可并行执行的层级。
 * 
 * 输入: nodes + edges
 * 输出: [[A], [B,C,D], [E]]  — 层内并行，层间串行
 */
export function topologicalSort(
  nodes: { id: string }[],
  edges: { sourceNodeId: string; targetNodeId: string }[]
): DagLayer[] {
  const inDegree = new Map<string, number>();
  const downstream = new Map<string, string[]>();
  
  for (const node of nodes) {
    inDegree.set(node.id, 0);
    downstream.set(node.id, []);
  }
  
  for (const edge of edges) {
    inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) || 0) + 1);
    downstream.get(edge.sourceNodeId)?.push(edge.targetNodeId);
  }
  
  const layers: DagLayer[] = [];
  const queue: string[] = [];
  
  // 入度为 0 → 第一层
  for (const [nodeId, deg] of inDegree) {
    if (deg === 0) queue.push(nodeId);
  }
  
  while (queue.length > 0) {
    const currentLayer: string[] = [];
    const layerSize = queue.length;
    
    for (let i = 0; i < layerSize; i++) {
      const nodeId = queue.shift()!;
      currentLayer.push(nodeId);
      
      for (const downstreamId of downstream.get(nodeId) || []) {
        const newDegree = (inDegree.get(downstreamId) || 1) - 1;
        inDegree.set(downstreamId, newDegree);
        if (newDegree === 0) {
          queue.push(downstreamId);
        }
      }
    }
    
    layers.push({ layerIndex: layers.length, nodeIds: currentLayer });
  }
  
  return layers;
}

/**
 * 解析节点的上游依赖：找出这个节点依赖哪些上游节点，以及通过哪个端口。
 */
export function resolveUpstream(
  nodeId: string,
  edges: { sourceNodeId: string; sourcePortId: string; targetNodeId: string; targetPortId: string }[]
): Map<string, { nodeId: string; portId: string }> {
  const upstream = new Map<string, { nodeId: string; portId: string }>();
  
  for (const edge of edges) {
    if (edge.targetNodeId === nodeId) {
      upstream.set(edge.targetPortId, {
        nodeId: edge.sourceNodeId,
        portId: edge.sourcePortId,
      });
    }
  }
  
  return upstream; // key = 本节点的 input port ID, value = 上游节点 ID + port ID
}
```

### 4.2 WorkflowOrchestrator — 执行主控

```typescript
// src/modules/workflow/engine/workflow-orchestrator.ts

import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { AiTaskQueueService } from '../../ai-task/queue/ai-task-queue.service';
import { ExecutionGateway } from '../../websocket/execution.gateway';
import { topologicalSort, resolveUpstream, DagLayer } from '../../../common/utils/dag.util';
import { WorkflowNodeType, NODE_TYPE_REGISTRY } from '../../../common/interfaces/workflow-node.interface';
import { DagResolver } from './dag-resolver';

@Injectable()
export class WorkflowOrchestrator {
  private readonly logger = new Logger(WorkflowOrchestrator.name);
  
  // ⭐ v1.1: 无状态设计 — 不依赖内存，所有状态从 DB 读取
  // 服务器重启后通过 resume() 自动恢复

  constructor(
    private readonly prisma: PrismaService,
    private readonly taskQueue: AiTaskQueueService,
    private readonly wsGateway: ExecutionGateway,
    private readonly dagResolver: DagResolver,
  ) {}

  /**
   * ⭐ 执行工作流的主入口
   */
  async execute(workflowId: string, userId: string): Promise<{ executionId: string }> {
    // 1. 加载工作流定义
    const workflow = await this.prisma.workflow.findUnique({
      where: { id: workflowId },
      include: { nodes: true, edges: true },
    });
    if (!workflow) throw new Error('Workflow not found');
    
    // 2. 拓扑排序 → 存储到 DB（不同步依赖内存）
    const layers = topologicalSort(workflow.nodes, workflow.edges);
    this.logger.log(`Workflow ${workflowId} → ${layers.length} layers`);
    
    // 3. 创建 WorkflowExecution
    const execution = await this.prisma.workflowExecution.create({
      data: {
        workflowId,
        status: 'running',
        triggeredBy: userId,
        startedAt: new Date(),
        totalLayers: layers.length,
        layersSnapshot: layers,  // ← 拓扑结构持久化到 DB
      },
    });
    
    // 4. ⭐ 为每个节点创建 NodeExecution（状态持久化到 DB）
    //    同时冻结输入快照 — 之后不再动态查上游
    for (const node of workflow.nodes) {
      const layerIndex = layers.findIndex(l => l.nodeIds.includes(node.nodeKey));
      const upstreamRefs = resolveUpstream(node.id, workflow.edges);
      
      await this.prisma.nodeExecution.create({
        data: {
          executionId: execution.id,
          nodeId: node.id,
          nodeKey: node.nodeKey,
          nodeType: node.type,
          layerIndex,
          status: 'pending',
          inputParams: node.params,
          upstreamPortRefs: JSON.parse(JSON.stringify(Object.fromEntries(upstreamRefs))),
          // ⭐ 输入快照在 enqueue 时完善（见 executeSingleNode）
          idempotencyKey: this.generateIdempotencyKey(execution.id, node.id, 1),
        },
      });
    }
    
    // 5. WebSocket 推送初始状态
    this.wsGateway.pushWorkflowStarted(execution.id, layers);
    
    // 6. 启动第一层（DB 驱动 — 不存内存状态）
    await this.enqueueRunnableNodes(execution.id);
    
    return { executionId: execution.id };
  }

  /**
   * ⭐ v1.1 核心改造：从 DB 查找所有「可执行」的节点 → 入队。
   *   条件：status=pending AND 所有上游依赖已完成
   *   不依赖任何内存状态 — 服务器重启后 resume() 调同一个方法。
   */
  async enqueueRunnableNodes(executionId: string): Promise<number> {
    // 1. 查询执行信息
    const execution = await this.prisma.workflowExecution.findUnique({
      where: { id: executionId },
    });
    if (!execution || execution.status !== 'running') return 0;

    // 2. 查找所有 pending 的节点
    const pendingNodes = await this.prisma.nodeExecution.findMany({
      where: { executionId, status: 'pending' },
    });

    let enqueued = 0;

    for (const ne of pendingNodes) {
      // 3. ⭐ 检查上游依赖是否全部完成（从 DB 查，不靠内存）
      const allUpstreamDone = await this.areAllUpstreamCompleted(executionId, ne);
      if (!allUpstreamDone) continue;

      // 4. ⭐ 乐观锁：原子地将 status 从 pending 改为 queued
      const updated = await this.prisma.nodeExecution.updateMany({
        where: { id: ne.id, status: 'pending' },
        data: { status: 'queued', queuedAt: new Date() },
      });
      
      if (updated.count === 0) continue; // 已被其他线程抢走

      // 5. ⭐ 冻结输入快照（一次性解析，不再动态查上游）
      const node = await this.prisma.workflowNode.findUnique({ where: { id: ne.nodeId } });
      const workflow = await this.prisma.workflow.findUnique({
        where: { id: execution.workflowId },
        include: { nodes: true, edges: true },
      });
      
      const resolvedInputs = await this.dagResolver.resolveAndFreeze(ne, workflow);
      await this.prisma.nodeExecution.update({
        where: { id: ne.id },
        data: { resolvedInputsSnapshot: resolvedInputs },
      });

      // 6. 入队（按模型分队列）
      const modelId = (node?.params as any)?.model ?? 'default';
      const nodeType = ne.nodeType;
      
      if (nodeType === 'video_gen') {
        await this.taskQueue.addVideoJob(ne, resolvedInputs, modelId);
      } else {
        await this.taskQueue.addImageJob(ne, resolvedInputs, modelId);
      }
      
      this.wsGateway.pushNodeState(executionId, ne.nodeKey, 'queued', ne.id);
      enqueued++;
    }

    // 7. 如果没有可入队的节点 → 检查是否全部完成
    if (enqueued === 0) {
      await this.checkWorkflowCompletion(executionId);
    }

    return enqueued;
  }

  /**
   * ⭐ 从 DB 检查上游依赖是否全部完成
   */
  private async areAllUpstreamCompleted(
    executionId: string,
    ne: any,
  ): Promise<boolean> {
    const upstreamRefs = ne.upstreamPortRefs as Record<string, any> ?? {};
    
    for (const [, ref] of Object.entries(upstreamRefs)) {
      const upstreamNe = await this.prisma.nodeExecution.findFirst({
        where: { executionId, nodeId: ref.nodeId },
      });
      if (!upstreamNe || upstreamNe.status !== 'completed') {
        return false;
      }
    }
    
    return true;
  }

  /**
   * ⭐ 检查整个 workflow 是否全部完成（从 DB 查，不靠事件）
   */
  private async checkWorkflowCompletion(executionId: string): Promise<void> {
    const summary = await this.prisma.nodeExecution.groupBy({
      by: ['status'],
      where: { executionId },
      _count: true,
    });

    const counts = Object.fromEntries(summary.map(s => [s.status, s._count]));
    
    if ((counts.pending ?? 0) === 0 && (counts.queued ?? 0) === 0 && (counts.running ?? 0) === 0) {
      if (counts.failed > 0) {
        await this.onWorkflowFailed(executionId, `${counts.failed} nodes failed`);
      } else {
        await this.onWorkflowCompleted(executionId);
      }
    }
  }

  // ⭐ resume() — 服务器重启后自动恢复执行
  async resume(executionId: string): Promise<void> {
    const execution = await this.prisma.workflowExecution.findUnique({
      where: { id: executionId },
    });
    if (!execution || execution.status !== 'running') return;

    this.logger.log(`Resuming execution ${executionId}`);
    
    // 把 stuck 在 running 状态的节点重置为 pending（超时判定）
    await this.prisma.nodeExecution.updateMany({
      where: {
        executionId,
        status: 'running',
        startedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) }, // 5 分钟无心跳
      },
      data: { status: 'pending' },
    });

    // 从 DB 驱动继续执行
    await this.enqueueRunnableNodes(executionId);
  }

  // ⭐ onNodeCompleted — 改为 DB 驱动
  async onNodeCompleted(
    executionId: string, nodeKey: string, nodeExecutionId: string,
    output: any, score: any, cost: number, cacheHit: boolean,
  ): Promise<void> {
    await this.prisma.nodeExecution.update({
      where: { id: nodeExecutionId },
      data: {
        status: 'completed', completedAt: new Date(),
        outputAssets: output.assetIds,
        outputMetadata: { score, cost, cacheHit },
      },
    });
    
    await this.dagResolver.saveNodeOutput(executionId, nodeExecutionId, output, score);
    this.wsGateway.pushNodeCompleted(executionId, nodeKey, output, score, cacheHit);
    
    // ⭐ 关键：完成后立即从 DB 驱动下一批可执行节点
    await this.enqueueRunnableNodes(executionId);
  }

  async onNodeFailed(
    executionId: string, nodeKey: string, nodeExecutionId: string,
    error: string, retryable: boolean,
  ): Promise<void> {
    await this.prisma.nodeExecution.update({
      where: { id: nodeExecutionId },
      data: { status: 'failed', errorMessage: error, errorRetryable: retryable },
    });
    
    this.wsGateway.pushNodeError(executionId, nodeKey, error, retryable);
    
    if (!retryable) {
      await this.prisma.workflowExecution.update({
        where: { id: executionId },
        data: { status: 'failed', errorMessage: `Node ${nodeKey}: ${error}` },
      });
      this.wsGateway.pushWorkflowFailed(executionId, error);
    }
  }

  private async onWorkflowCompleted(executionId: string): Promise<void> {
    const nodes = await this.prisma.nodeExecution.findMany({
      where: { executionId },
      select: { costUsd: true, durationMs: true },
    });
    const totalCost = nodes.reduce((sum, n) => sum + (n.costUsd ?? 0), 0);
    const totalTime = nodes.reduce((sum, n) => sum + (n.durationMs ?? 0), 0);
    
    await this.prisma.workflowExecution.update({
      where: { id: executionId },
      data: { status: 'completed', completedAt: new Date(), totalCost, totalDurationMs: totalTime },
    });
    
    this.wsGateway.pushWorkflowCompleted(executionId, { totalCost, totalTimeMs: totalTime });
  }

  private async onWorkflowFailed(executionId: string, error: string): Promise<void> {
    await this.prisma.workflowExecution.update({
      where: { id: executionId },
      data: { status: 'failed', errorMessage: error, completedAt: new Date() },
    });
    this.wsGateway.pushWorkflowFailed(executionId, error);
  }

  private generateIdempotencyKey(executionId: string, nodeId: string, attempt: number): string {
    return `${executionId}-${nodeId}-${attempt}`;
  }
}
```

### 4.3 DagResolver — 依赖解析 + 输入快照冻结 ⭐

```typescript
// src/modules/workflow/engine/dag-resolver.ts

@Injectable()
export class DagResolver {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assetService: AssetService,
    private readonly promptVersionService: PromptVersionService,
  ) {}

  /**
   * ⭐ v1.1: 冻结输入快照 — 在节点入队前一次性解析所有上游依赖，
   *   存入 resolvedInputsSnapshot。执行时不再动态查询，保证确定性。
   */
  async resolveAndFreeze(
    nodeExecution: any,
    workflow: any,
  ): Promise<ResolvedInputs> {
    const node = workflow.nodes.find((n: any) => n.id === nodeExecution.nodeId);
    if (!node) throw new Error(`Node ${nodeExecution.nodeId} not found`);
    
    // 1. 从 DB 查询上游完成节点的输出
    const upstreamRefs = nodeExecution.upstreamPortRefs as Record<string, any> ?? {};
    const upstreamAssets: Record<string, any> = {};
    
    for (const [portId, ref] of Object.entries(upstreamRefs)) {
      const upstreamNe = await this.prisma.nodeExecution.findFirst({
        where: { executionId: nodeExecution.executionId, nodeId: ref.nodeId, status: 'completed' },
      });
      if (upstreamNe) {
        // 取上游的 frozen snapshot 或 output
        upstreamAssets[portId] = upstreamNe.resolvedInputsSnapshot ?? upstreamNe.outputMetadata;
      }
    }

    // 2. 查找一致性配置
    const consistencyConfig = this.findConsistencyConfig(node.id, workflow.edges, workflow.nodes);

    // 3. 构建完整参数
    const params = { ...node.params };
    
    // 注入上游参考图
    for (const [portId, output] of Object.entries(upstreamAssets)) {
      if (output?.assetUrls?.length > 0) {
        const url = output.assetUrls[0];
        const hash = output.contentHashes?.[0] ?? '';
        
        if (portId.includes('character') || portId.includes('Character')) {
          params.referenceImageUrl = url;
          params.referenceImageHash = hash;
          params.ipAdapterWeight = consistencyConfig?.characterLock?.ipAdapterWeight ?? 0.8;
        }
        if (portId.includes('scene') || portId.includes('Scene')) {
          params.controlnetDepthUrl = url;
          params.referenceImageHash = hash;
          params.controlnetWeight = consistencyConfig?.sceneLock?.controlNetWeight ?? 0.7;
        }
        if (portId.includes('Reference') || portId.includes('Image')) {
          params.referenceImageUrl = url;
          params.referenceImageHash = hash;
        }
      }
    }
    
    if (consistencyConfig?.styleLock?.enabled?.styleTemplateId) {
      params.styleTemplateId = consistencyConfig.styleLock.styleTemplateId;
    }

    // 4. ⭐ 返回冻结快照 — 之后只用这个，不再动态查询
    return {
      params,
      consistencyConfig,
      upstreamAssetRefs: Object.fromEntries(
        Object.entries(upstreamAssets).map(([k, v]) => [k, v?.assetIds?.[0] ?? v?.id])
      ),
      frozenAt: new Date().toISOString(),
      frozenBy: 'dag-resolver',
    };
  }

  /**
   * 收集上游节点输出（用于动态查 — 已弃用，保留兼容）
   */
  async collectUpstreamAssets(
    upstreamRefs: Map<string, { nodeId: string; portId: string }>,
    nodeResults: Map<string, any>,
  ): Promise<Map<string, any>> {
    const assets = new Map<string, any>();
    for (const [inputPortId, ref] of upstreamRefs) {
      const upstreamOutput = nodeResults.get(ref.nodeId);
      if (upstreamOutput) assets.set(inputPortId, upstreamOutput);
    }
    return assets;
  }

  /**
   * 向上游遍历，找到最近的 Consistency Config 节点
   */
  findConsistencyConfig(
    nodeId: string,
    edges: any[],
    nodes: any[],
  ): any {
    // BFS 向上游遍历
    const visited = new Set<string>();
    const queue = [nodeId];
    
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);
      
      // 查找 upstream edges
      for (const edge of edges) {
        if (edge.targetNodeId === current) {
          const sourceNode = nodes.find(n => n.id === edge.sourceNodeId);
          if (sourceNode?.type === 'consistency') {
            return sourceNode.params; // 返回一致性配置
          }
          queue.push(edge.sourceNodeId);
        }
      }
    }
    
    return null; // 没有配置 → 使用默认
  }

  /**
   * 根据节点类型 + 上游资产 + 一致性配置，构建完整的执行参数
   */
  buildExecutionParams(
    node: any,
    upstreamAssets: Map<string, any>,
    consistencyConfig: any,
  ): {
    params: Record<string, any>;
    upstreamAssetRefs: Record<string, string>;
    consistencyConfig: Record<string, any> | null;
  } {
    const params = { ...node.params };
    
    // 注入上游资产引用
    const upstreamAssetRefs: Record<string, string> = {};
    
    for (const [portId, output] of upstreamAssets) {
      if (output?.assetIds?.length > 0) {
        upstreamAssetRefs[portId] = output.assetIds[0];
        
        // 根据端口类型注入对应的参数
        if (node.type === 'image_gen' || node.type === 'storyboard') {
          if (portId.includes('character') || portId.includes('Character')) {
            params.referenceImageUrl = output.assetUrls?.[0];
            params.ipAdapterWeight = consistencyConfig?.characterLock?.ipAdapterWeight ?? 0.8;
          }
          if (portId.includes('scene') || portId.includes('Scene')) {
            params.controlnetDepthUrl = output.depthMapUrl;
            params.controlnetWeight = consistencyConfig?.sceneLock?.controlNetWeight ?? 0.7;
          }
        }
        
        if (node.type === 'video_gen') {
          if (portId.includes('Reference') || portId.includes('Image')) {
            params.referenceImageUrl = output.assetUrls?.[0];
          }
        }
      }
    }
    
    // 注入一致性配置
    if (consistencyConfig) {
      if (consistencyConfig.styleLock?.enabled && consistencyConfig.styleLock?.styleTemplateId) {
        params.styleTemplateId = consistencyConfig.styleLock.styleTemplateId;
      }
      if (consistencyConfig.seedStrategy === 'fixed' && consistencyConfig.baseSeed) {
        params.seed = consistencyConfig.baseSeed;
      }
    }
    
    return { params, upstreamAssetRefs, consistencyConfig };
  }

  /**
   * 保存节点输出 → Asset + AssetRelation + PromptVersion
   */
  async saveNodeOutput(...) { /* 实现略 */ }
}
```

---

## 5. 异步任务队列 — BullMQ ⭐

### 5.1 Queue 定义 — 按模型分队列 ⭐

**问题**：单队列混合所有模型 → Flux（慢，30s）阻塞 SD（快，5s）→ Runway 限流拖死全局。

**方案**：按模型分独立队列，每个队列独立 concurrency 和 limiter。

```typescript
// src/modules/ai-task/queue/ai-task-queue.service.ts

import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

// ⭐ 队列名按模型区分
export const QUEUE_IMAGE_FLUX  = 'image-flux';
export const QUEUE_IMAGE_SD    = 'image-sd';
export const QUEUE_VIDEO_RUNWAY = 'video-runway';
export const QUEUE_VIDEO_KLING  = 'video-kling';
export const QUEUE_DEFAULT      = 'image-default';

// 模型 → 队列名映射
const MODEL_QUEUE_MAP: Record<string, string> = {
  'flux-1.1-pro': QUEUE_IMAGE_FLUX,
  'flux-1.1-dev': QUEUE_IMAGE_FLUX,
  'sdxl':         QUEUE_IMAGE_SD,
  'sd3':          QUEUE_IMAGE_SD,
  'runway-gen3':  QUEUE_VIDEO_RUNWAY,
  'kling':        QUEUE_VIDEO_KLING,
};

function getQueueName(modelId: string, nodeType: string): string {
  if (MODEL_QUEUE_MAP[modelId]) return MODEL_QUEUE_MAP[modelId];
  return nodeType === 'video_gen' ? QUEUE_VIDEO_RUNWAY : QUEUE_DEFAULT;
}

export interface ImageGenJobData {
  nodeExecutionId: string;
  executionId: string;
  nodeKey: string;
  nodeType: string;
  resolvedInputs: any;        // ⭐ frozen snapshot
  modelId: string;
  userId: string;
}

@Injectable()
export class AiTaskQueueService {
  private readonly logger = new Logger(AiTaskQueueService.name);
  
  // ⭐ 注入所有队列
  private queues: Map<string, Queue> = new Map();

  constructor(
    @InjectQueue(QUEUE_IMAGE_FLUX)   private fluxQueue: Queue,
    @InjectQueue(QUEUE_IMAGE_SD)     private sdQueue: Queue,
    @InjectQueue(QUEUE_VIDEO_RUNWAY) private runwayQueue: Queue,
    @InjectQueue(QUEUE_VIDEO_KLING)  private klingQueue: Queue,
    @InjectQueue(QUEUE_DEFAULT)      private defaultQueue: Queue,
  ) {
    this.queues.set(QUEUE_IMAGE_FLUX, fluxQueue);
    this.queues.set(QUEUE_IMAGE_SD, sdQueue);
    this.queues.set(QUEUE_VIDEO_RUNWAY, runwayQueue);
    this.queues.set(QUEUE_VIDEO_KLING, klingQueue);
    this.queues.set(QUEUE_DEFAULT, defaultQueue);
  }

  async addImageJob(ne: any, resolvedInputs: any, modelId: string): Promise<string> {
    const queueName = getQueueName(modelId, 'image_gen');
    const queue = this.queues.get(queueName) ?? this.defaultQueue;
    
    const job = await queue.add('image-gen', {
      nodeExecutionId: ne.id,
      executionId: ne.executionId,
      nodeKey: ne.nodeKey,
      nodeType: ne.nodeType,
      resolvedInputs,
      modelId,
    }, {
      jobId: `img-${ne.id}`,              // ⭐ 幂等键
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { age: 86400 },
      removeOnFail: { age: 604800 },
    });
    
    this.logger.log(`Image job ${job.id} → ${queueName}`);
    return job.id!;
  }

  async addVideoJob(ne: any, resolvedInputs: any, modelId: string): Promise<string> {
    const queueName = getQueueName(modelId, 'video_gen');
    const queue = this.queues.get(queueName) ?? this.defaultQueue;
    
    const job = await queue.add('video-gen', {
      nodeExecutionId: ne.id,
      executionId: ne.executionId,
      nodeKey: ne.nodeKey,
      nodeType: ne.nodeType,
      resolvedInputs,
      modelId,
    }, {
      jobId: `vid-${ne.id}`,
      attempts: 2,
      backoff: { type: 'fixed', delay: 5000 },
      removeOnComplete: { age: 86400 },
      removeOnFail: { age: 604800 },
    });
    
    return job.id!;
  }

  /** ⭐ 取消任务（gRPC + BullMQ 双重取消） */
  async cancelJob(nodeExecutionId: string, modelId: string): Promise<void> {
    const queueName = getQueueName(modelId, 'image_gen');
    const queue = this.queues.get(queueName) ?? this.defaultQueue;
    
    // 1. 从 BullMQ 中移除（如果还没被 worker 消费）
    const job = await queue.getJob(`img-${nodeExecutionId}`) ?? 
                await queue.getJob(`vid-${nodeExecutionId}`);
    if (job) {
      await job.remove();
    }
    
    // 2. TODO: 调用 gRPC CancelExecution 通知 Python 终止
  }

  async getJobStatus(jobId: string, modelId: string = 'default') {
    const queueName = getQueueName(modelId, 'image_gen');
    const queue = this.queues.get(queueName) ?? this.defaultQueue;
    const job = await queue.getJob(jobId);
    if (!job) return null;
    return {
      id: job.id,
      status: await job.getState(),
      progress: job.progress,
      attemptsMade: job.attemptsMade,
      data: job.data,
    };
  }
}
```

### 5.2 Worker 处理器 — per-model concurrency ⭐

```typescript
// src/modules/ai-task/queue/ai-task.processor.ts

// ⭐ 每个队列独立的 Processor，独立并发控制

// --- Flux 图片队列（慢模型，低并发）---
@Processor(QUEUE_IMAGE_FLUX, {
  concurrency: 2,           // Flux 慢，仅 2 并发
  limiter: { max: 5, duration: 60000 },  // 5/min
})
export class FluxImageProcessor extends BaseAiProcessor {
  constructor(grpc: GrpcClientService, orch: WorkflowOrchestrator, prisma: PrismaService) {
    super(grpc, orch, prisma, 'Flux');
  }
}

// --- SD 图片队列（快模型，高并发）---
@Processor(QUEUE_IMAGE_SD, {
  concurrency: 5,           // SD 快，5 并发
  limiter: { max: 20, duration: 60000 }, // 20/min
})
export class SDImageProcessor extends BaseAiProcessor {
  constructor(grpc: GrpcClientService, orch: WorkflowOrchestrator, prisma: PrismaService) {
    super(grpc, orch, prisma, 'SD');
  }
}

// --- Runway 视频队列（限流严格）---
@Processor(QUEUE_VIDEO_RUNWAY, {
  concurrency: 1,           // Runway 限流，1 并发
  limiter: { max: 2, duration: 60000 },  // 2/min
})
export class RunwayVideoProcessor extends BaseAiProcessor {
  constructor(grpc: GrpcClientService, orch: WorkflowOrchestrator, prisma: PrismaService) {
    super(grpc, orch, prisma, 'Runway');
  }
}

// ⭐ 基类封装通用处理逻辑
class BaseAiProcessor extends WorkerHost {
  private readonly logger = new Logger(this.modelName + 'Processor');

  constructor(
    protected readonly grpcClient: GrpcClientService,
    protected readonly orchestrator: WorkflowOrchestrator,
    protected readonly prisma: PrismaService,
    private readonly modelName: string,
  ) { super(); }

  async process(job: Job<ImageGenJobData>): Promise<any> {
    const { nodeExecutionId, executionId, nodeKey, nodeType, resolvedInputs, modelId } = job.data;
    const { params, consistencyConfig, upstreamAssetRefs } = resolvedInputs;

    this.logger.log(`[${this.modelName}] Processing ${nodeType} for node ${nodeKey}`);

    // 1. ⭐ 乐观锁：原子抢锁，防止并发重复执行
    const locked = await this.prisma.nodeExecution.updateMany({
      where: { id: nodeExecutionId, status: 'queued' },
      data: { status: 'running', startedAt: new Date() },
    });
    if (locked.count === 0) {
      this.logger.warn(`NodeExecution ${nodeExecutionId} already taken by another worker — skipping`);
      return { skipped: true, reason: 'already_running' };
    }

    // 2. 创建 AI Task 快照
    const aiTask = await this.prisma.aiTask.create({
      data: {
        nodeExecutionId,
        projectId: await this.getProjectId(executionId),
        taskType: nodeType === 'video_gen' ? 'video_gen' : 'image_gen',
        modelId, modelVersion: params.modelVersion ?? 'latest',
        provider: this.getProvider(modelId),
        status: 'running',
        attempt: job.attemptsMade + 1,
        requestSummary: { prompt: params.prompt?.substring(0, 200), model: modelId, resolution: `${params.width}x${params.height}` },
        startedAt: new Date(),
      },
    });

    try {
      // 3. gRPC 调用 Python（带流式进度推送）
      const result = nodeType === 'video_gen'
        ? await this.grpcClient.executeVideoGen({ nodeExecutionId, params, consistencyConfig, upstreamAssetRefs })
        : await this.grpcClient.executeImageGen({ nodeExecutionId, params, consistencyConfig, upstreamAssetRefs });

      // 4. 更新 AI Task
      await this.prisma.aiTask.update({
        where: { id: aiTask.id },
        data: {
          status: 'completed', resultAssetIds: result.assets.map(a => a.id),
          costUsd: result.cost, durationMs: result.generationTimeMs, completedAt: new Date(),
        },
      });

      // 5. 回调 Orchestrator
      await this.orchestrator.onNodeCompleted(executionId, nodeKey, nodeExecutionId,
        { assetIds: result.assets.map(a => a.id), assetUrls: result.assets.map(a => a.url) },
        result.score, result.cost, result.cached,
      );

      await job.updateProgress(100);
      return { success: true, aiTaskId: aiTask.id };

    } catch (error) {
      await this.prisma.aiTask.update({
        where: { id: aiTask.id },
        data: { status: 'failed', completedAt: new Date() },
      });

      await this.orchestrator.onNodeFailed(
        executionId, nodeKey, nodeExecutionId, error.message,
        job.attemptsMade < (job.opts.attempts || 1) - 1,
      );

      throw error; // BullMQ 触发重试
    }
  }

  @OnWorkerEvent('completed') onCompleted(job: Job) { this.logger.log(`Job ${job.id} done`); }
  @OnWorkerEvent('failed') onFailed(job: Job, err: Error) { this.logger.error(`Job ${job.id} failed: ${err.message}`); }

  private getProvider(m: string) { return m.startsWith('flux') ? 'black-forest-labs' : m.startsWith('runway') ? 'runway' : 'unknown'; }
  private async getProjectId(eid: string) { const e = await this.prisma.workflowExecution.findUnique({ where: { id: eid }, include: { workflow: { select: { projectId: true } } } }); return e?.workflow?.projectId ?? ''; }
}
```

### 5.3 Queue Module 注册 — 多队列 ⭐

```typescript
// src/modules/ai-task/ai-task.module.ts

import { Module, forwardRef } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { QUEUE_IMAGE_FLUX, QUEUE_IMAGE_SD, QUEUE_VIDEO_RUNWAY, QUEUE_VIDEO_KLING, QUEUE_DEFAULT } from './queue/ai-task-queue.service';
import { AiTaskQueueService } from './queue/ai-task-queue.service';
import { FluxImageProcessor, SDImageProcessor, RunwayVideoProcessor } from './queue/ai-task.processor';
import { AiTaskService } from './ai-task.service';
import { AiTaskController } from './ai-task.controller';
import { GrpcClientService } from './bridge/grpc-client.service';
import { WorkflowModule } from '../workflow/workflow.module';

@Module({
  imports: [
    // ⭐ 注册每个模型队列（独立并发控制）
    BullModule.registerQueue(
      { name: QUEUE_IMAGE_FLUX,   defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: { age: 86400 }, removeOnFail: { age: 604800 } } },
      { name: QUEUE_IMAGE_SD,     defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: { age: 86400 }, removeOnFail: { age: 604800 } } },
      { name: QUEUE_VIDEO_RUNWAY, defaultJobOptions: { attempts: 2, backoff: { type: 'fixed', delay: 5000 }, removeOnComplete: { age: 86400 }, removeOnFail: { age: 604800 } } },
      { name: QUEUE_VIDEO_KLING,  defaultJobOptions: { attempts: 2, backoff: { type: 'fixed', delay: 5000 }, removeOnComplete: { age: 86400 }, removeOnFail: { age: 604800 } } },
      { name: QUEUE_DEFAULT },
    ),
    forwardRef(() => WorkflowModule),
  ],
  controllers: [AiTaskController],
  providers: [
    AiTaskService,
    AiTaskQueueService,
    GrpcClientService,
    FluxImageProcessor,      // ⭐ 多个 Processor（BullMQ 按队列名自动路由）
    SDImageProcessor,
    RunwayVideoProcessor,
  ],
  exports: [AiTaskQueueService, AiTaskService],
})
export class AiTaskModule {}
```

### 5.4 Execution Tick Loop — 双保险调度 ⭐

```typescript
// src/modules/workflow/engine/execution-tick.service.ts

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../prisma/prisma.service';
import { WorkflowOrchestrator } from './workflow-orchestrator';

/**
 * ⭐ 定时 Tick Loop：每秒扫描所有 running 的 workflow，
 *   对每个 workflow 调用 enqueueRunnableNodes()。
 * 
 * 这是事件驱动（onNodeCompleted → enqueue）的补充安全网。
 * 
 * 防止场景：
 *   - Worker 完成 → 回调丢失
 *   - 服务器重启 → 部分节点卡在 queued
 *   - 网络分区 → 事件未送达
 */
@Injectable()
export class ExecutionTickService {
  private readonly logger = new Logger(ExecutionTickService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orchestrator: WorkflowOrchestrator,
  ) {}

  @Cron('*/2 * * * * *')  // 每 2 秒执行
  async tick() {
    // 查找所有 running 的 workflow
    const runningExecutions = await this.prisma.workflowExecution.findMany({
      where: { status: 'running' },
      select: { id: true },
      take: 100,
    });

    for (const execution of runningExecutions) {
      try {
        // 1. 先恢复 stuck 的节点（running 超 5 分钟 → 重置为 pending）
        await this.prisma.nodeExecution.updateMany({
          where: {
            executionId: execution.id,
            status: 'running',
            startedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) },
          },
          data: { status: 'pending' },
        });

        // 2. 尝试推进：查找 pending 节点 → 检查依赖 → 入队
        const enqueued = await this.orchestrator.enqueueRunnableNodes(execution.id);
        
        if (enqueued > 0) {
          this.logger.debug(`Tick: execution ${execution.id} → enqueued ${enqueued} nodes`);
        }
      } catch (err) {
        this.logger.error(`Tick error for execution ${execution.id}: ${err.message}`);
      }
    }
  }

  // 每分钟检查是否有卡死的 workflow（所有节点完成但 workflow 未标记完成）
  @Cron('0 * * * * *')
  async checkStaleCompletions() {
    const stale = await this.prisma.workflowExecution.findMany({
      where: { status: 'running' },
      include: { nodeExecutions: { select: { status: true } } },
      take: 100,
    });

    for (const exec of stale) {
      const allDone = exec.nodeExecutions.every(ne => 
        ['completed', 'failed', 'skipped'].includes(ne.status)
      );
      if (allDone) {
        this.logger.warn(`Stale completion detected: execution ${exec.id} — force completing`);
        await this.orchestrator.enqueueRunnableNodes(exec.id); // 内部会调 checkWorkflowCompletion
      }
    }
  }
}
```
```

---

## 6. gRPC Bridge — 连接 Python AI Executor

```typescript
// src/modules/ai-task/bridge/grpc-client.service.ts

import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { Observable } from 'rxjs';

@Injectable()
export class GrpcClientService implements OnModuleInit {
  private readonly logger = new Logger(GrpcClientService.name);
  private client: any;

  constructor(private config: ConfigService) {}

  async onModuleInit() {
    const PROTO_PATH = join(__dirname, '../../../proto/execution.proto');
    const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
    });
    const proto = grpc.loadPackageDefinition(packageDefinition).cineflow.execution;
    
    const host = this.config.get<string>('grpc.host', 'localhost');
    const port = this.config.get<string>('grpc.port', '50051');
    
    this.client = new proto.AIExecutor(`${host}:${port}`, grpc.credentials.createInsecure());
    
    this.logger.log(`gRPC client connected to ${host}:${port}`);
  }

  /**
   * 执行图片生成（流式 — 接收进度推送）
   */
  async executeImageGen(request: ImageGenRequest): Promise<GenerationResult> {
    return new Promise((resolve, reject) => {
      const stream: Observable<any> = this.client.ExecuteImageNode(request);
      
      let finalResult: GenerationResult | null = null;
      
      stream.subscribe({
        next: (event: any) => {
          if (event.progress) {
            this.logger.debug(`Progress: ${event.progress.percentage}%`);
          } else if (event.preview) {
            this.logger.debug(`Preview: ${event.preview.url}`);
          } else if (event.result) {
            finalResult = event.result;
          } else if (event.error) {
            reject(new Error(event.error.message));
          }
        },
        error: (err: any) => reject(err),
        complete: () => {
          if (finalResult) resolve(finalResult);
          else reject(new Error('Stream completed without result'));
        },
      });
    });
  }

  async executeVideoGen(request: VideoGenRequest): Promise<GenerationResult> {
    // 同图片，调用 ExecuteVideoNode
    return this.executeImageGen(request); // simplified
  }

  /**
   * ⭐ 取消执行 — 通知 Python 终止推理 + 释放 GPU
   */
  async cancelExecution(executionId: string, nodeExecutionId?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.client.CancelExecution(
        { executionId, nodeId: nodeExecutionId ?? '' },
        (err: any) => {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  }

  /**  健康检查 */
  async healthCheck(): Promise<boolean> {
    try {
      const result = await new Promise<any>((resolve, reject) => {
        this.client.HealthCheck({}, (err: any, resp: any) => {
          if (err) reject(err);
          else resolve(resp);
        });
      });
      return result?.status === 'ok';
    } catch {
      return false;
    }
  }
}
```

---

## 7. WebSocket Gateway — 实时状态推送

```typescript
// src/modules/websocket/execution.gateway.ts

import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, UseGuards } from '@nestjs/common';
import { WsAuthGuard } from '../../common/guards/ws-auth.guard';

@WebSocketGateway({
  namespace: '/ws/execution',
  cors: { origin: '*' },
})
export class ExecutionGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ExecutionGateway.name);
  
  // 订阅映射：executionId → Set<socketId>
  private subscriptions = new Map<string, Set<string>>();

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    // 清理该 client 的订阅
    for (const [executionId, sockets] of this.subscriptions) {
      sockets.delete(client.id);
      if (sockets.size === 0) this.subscriptions.delete(executionId);
    }
  }

  /**
   * 客户端订阅某个 workflow 的执行状态
   */
  @SubscribeMessage('subscribe:execution')
  handleSubscribe(
    @MessageBody() data: { executionId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!this.subscriptions.has(data.executionId)) {
      this.subscriptions.set(data.executionId, new Set());
    }
    this.subscriptions.get(data.executionId)!.add(client.id);
    
    client.join(`execution:${data.executionId}`);
    this.logger.log(`Client ${client.id} subscribed to execution ${data.executionId}`);
    
    return { event: 'subscribed', executionId: data.executionId };
  }

  // ============================================================
  // 推送方法 — 由 WorkflowOrchestrator 调用
  // ============================================================

  // ⭐ v1.1: 全局事件序号 — 保证前端不乱序
  private globalSequence = 0;

  pushWorkflowStarted(executionId: string, layers: any[]) {
    this.server.to(`execution:${executionId}`).emit('workflow:started', {
      executionId,
      totalLayers: layers.length,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }

  pushNodeState(executionId: string, nodeKey: string, status: string, nodeExecutionId?: string) {
    this.server.to(`execution:${executionId}`).emit('node:state', {
      nodeKey,
      nodeExecutionId,
      status,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }

  pushNodeCompleted(
    executionId: string, nodeKey: string, output: any, score: any, cacheHit: boolean,
  ) {
    this.server.to(`execution:${executionId}`).emit('node:completed', {
      nodeKey,
      output: { assetUrls: output.assetUrls, assetIds: output.assetIds },
      score: { aesthetic: score?.aestheticScore, face: score?.faceSimilarity, overall: score?.overallScore },
      cacheHit,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }

  pushNodeError(executionId: string, nodeKey: string, error: string, retryable: boolean) {
    this.server.to(`execution:${executionId}`).emit('node:error', {
      nodeKey,
      error,
      retryable,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }

  pushNodeProgress(executionId: string, nodeKey: string, percentage: number, stage: string) {
    this.server.to(`execution:${executionId}`).emit('node:progress', {
      nodeKey,
      percentage,
      stage,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }

  pushNodePreview(executionId: string, nodeKey: string, url: string, step: number, totalSteps: number) {
    this.server.to(`execution:${executionId}`).emit('node:preview', {
      nodeKey,
      url,
      step,
      totalSteps,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }

  pushWorkflowCompleted(executionId: string, summary: any) {
    this.server.to(`execution:${executionId}`).emit('workflow:completed', {
      executionId,
      totalCost: summary.totalCost,
      totalTimeMs: summary.totalTimeMs,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
    setTimeout(() => this.subscriptions.delete(executionId), 30000);
  }

  pushWorkflowFailed(executionId: string, error: string) {
    this.server.to(`execution:${executionId}`).emit('workflow:failed', {
      executionId,
      error,
      eventId: crypto.randomUUID(),
      sequence: ++this.globalSequence,
      timestamp: new Date().toISOString(),
    });
  }
}
```

---

## 8. DTO 设计（关键部分）

```typescript
// src/modules/workflow/dto/execute-workflow.dto.ts

import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ExecuteWorkflowDto {
  @ApiProperty({ description: 'Workflow ID to execute' })
  @IsUUID()
  workflowId: string;
}

// --- 响应 ---
export class WorkflowExecutionResponseDto {
  executionId: string;
  status: string;
  layers: { layerIndex: number; nodeIds: string[] }[];
  startedAt: string;
}

export class NodeExecutionResponseDto {
  id: string;
  nodeKey: string;
  nodeType: string;
  status: string;
  attempt: number;
  outputAssets: string[];
  score: {
    aestheticScore: number;
    faceSimilarity: number;
    overallScore: number;
  } | null;
  costUsd: number;
  durationMs: number;
  cacheHit: boolean;
  errorMessage: string | null;
}
```

---

## 9. 执行流程图

```
POST /workflows/:id/execute
          │
          ▼
  WorkflowOrchestrator.execute()
          │
          ├─ 1. 加载 Workflow + Nodes + Edges (PG)
          ├─ 2. topologicalSort() → layers = [[A], [B,C], [D]]
          ├─ 3. 创建 WorkflowExecution (status=running)
          ├─ 4. 为每个节点创建 NodeExecution (status=pending)
          ├─ 5. 存储执行上下文到内存
          └─ 6. executeLayer(0)
                  │
                  ▼
        ┌─────────────────────────┐
        │  Layer 0: [Script A]    │
        │  executeSingleNode()    │
        │    ├─ resolveUpstream() │
        │    ├─ buildParams()     │
        │    └─ taskQueue.addJob()│
        └────────┬────────────────┘
                 │ BullMQ enqueue
                 ▼
        ┌─────────────────────────┐
        │  AiTaskProcessor        │
        │  (Redis Worker)         │
        │    ├─ create AiTask     │
        │    ├─ grpcClient.call() │──→ Python Executor ──→ Flux API
        │    ├─ update AiTask     │
        │    └─ orchestrator      │
        │       .onNodeCompleted()│
        └────────┬────────────────┘
                 │ callback
                 ▼
        ┌─────────────────────────┐
        │  checkLayerCompletion() │
        │  → Layer 0 全部完成?    │
        │  → executeLayer(1)      │
        └────────┬────────────────┘
                 │
                 ▼
        ┌─────────────────────────┐
        │  Layer 1: [B, C] 并行   │
        │  (两个节点同时入队)      │
        └────────┬────────────────┘
                 │
           ┌─────┴─────┐
           ▼           ▼
        [B完成]     [C完成]
           │           │
           └─────┬─────┘
                 │ checkLayerCompletion → Layer 1 done
                 ▼
        ┌─────────────────────────┐
        │  Layer 2: [D]           │
        └────────┬────────────────┘
                 │
                 ▼
        ┌─────────────────────────┐
        │  onWorkflowCompleted()  │
        │  → WebSocket: completed │
        └─────────────────────────┘
```

---

## 10. Workflow Module 注册

```typescript
// src/modules/workflow/workflow.module.ts

import { Module, forwardRef } from '@nestjs/common';
import { WorkflowController } from './workflow.controller';
import { WorkflowService } from './workflow.service';
import { WorkflowOrchestrator } from './engine/workflow-orchestrator';
import { DagResolver } from './engine/dag-resolver';
import { NodeRegistry } from './engine/node-registry';
import { AiTaskModule } from '../ai-task/ai-task.module';  // forwardRef
import { WebsocketModule } from '../websocket/websocket.module';
import { AssetModule } from '../asset/asset.module';
import { PromptModule } from '../prompt/prompt.module';

@Module({
  imports: [
    forwardRef(() => AiTaskModule),  // ⚠️ 循环依赖：Workflow → AI Task → Orchestrator
    WebsocketModule,
    AssetModule,
    PromptModule,
  ],
  controllers: [WorkflowController],
  providers: [
    WorkflowService,
    WorkflowOrchestrator,
    DagResolver,
    NodeRegistry,
  ],
  exports: [WorkflowService, WorkflowOrchestrator],
})
export class WorkflowModule {}
```

---

> **Sprint 0 产出物**：以上目录结构 + Prisma migration + Docker Compose 配置。
