# CineFlow 系统架构设计

| 字段 | 内容 |
|------|------|
| 文档版本 | v1.1 (Production Ready) |
| 关联 PRD | PRD v1.2 |
| 日期 | 2026-05-03 |
| 状态 | Reviewed → Ready for Sprint 0 |
| 修订 | 补全 gRPC streaming / 中断恢复 / GPU 隔离 / Capability / Score / Asset 存储 / Workflow 版本 |

---

## 1. 架构总览

### 1.1 分层架构图

```
┌─────────────────────────────────────────────────────────────────────┐
│                        前端层 (Frontend)                             │
│  Next.js 14 · React Flow · Zustand · Tailwind · QuickPanel         │
│  ┌──────────┬──────────┬──────────┬──────────┬──────────┐          │
│  │ 节点编辑器 │ 参数面板  │ QuickPanel│ 资产预览  │ 项目管理  │          │
│  └──────────┴──────────┴──────────┴──────────┴──────────┘          │
└───────────────────────┬─────────────────────────────────────────────┘
                        │ REST + WebSocket
                        ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      后端业务层 (NestJS)                             │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                      API Gateway                              │   │
│  │    REST Controllers (Workflow, Asset, Prompt, Project)        │   │
│  │    WebSocket Gateway (Execution Status Push)                  │   │
│  └──────────────────────────────────────────────────────────────┘   │
│  ┌──────────┬──────────┬──────────┬──────────┬──────────┐          │
│  │ Workflow │  Asset   │  Prompt  │  Project │   Auth   │          │
│  │  Module  │  Module  │  Module  │  Module  │  Module  │          │
│  └──────────┴──────────┴──────────┴──────────┴──────────┘          │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │              Task Queue (BullMQ + Redis)                      │   │
│  │    Job Producer → Queue → Worker → Result Handler             │   │
│  └──────────────────────────────────────────────────────────────┘   │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │         Workflow Orchestrator (DAG Parser + Topo Sort)        │   │
│  │    Parses workflow JSON → determines execution order          │   │
│  │    Dispatches node jobs to AI Execution Service               │   │
│  └──────────────────────────────────────────────────────────────┘   │
└───────────────────────┬─────────────────────────────────────────────┘
                        │ gRPC (protobuf)
                        ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   AI 执行层 (Python · FastAPI + gRPC)                │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                   Workflow Executor                           │   │
│  │   DAG Runner · NodeCache · RetryStrategy · AITaskSnapshot    │   │
│  └──────────────────────────────────────────────────────────────┘   │
│  ┌──────────────┬──────────────┬──────────────┬──────────────┐     │
│  │  Consistency │   Scoring    │  Adapter     │   Cache      │     │
│  │   Engine     │   Engine     │  Registry    │   Manager    │     │
│  │ IP-Adapter   │ Aesthetic    │ Image/Vid    │ Redis        │     │
│  │ ControlNet   │ Face Sim     │ LLM Adapters │ TTL + Hash   │     │
│  │ PromptTmpl   │ Style Match  │              │              │     │
│  └──────────────┴──────────────┴──────────────┴──────────────┘     │
└───────────────────────┬─────────────────────────────────────────────┘
                        │ HTTP / SDK
                        ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     外部 AI 服务                                      │
│   Flux API · Stable Diffusion · Runway · Kling · OpenAI · Claude   │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                       数据层 (Data Layer)                            │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐   │
│  │   PostgreSQL      │  │     Redis         │  │   S3 / MinIO     │   │
│  │  · 业务数据        │  │  · 任务队列(BullMQ)│  │  · 生成素材存储    │   │
│  │  · Workflow定义   │  │  · NodeCache 热存 │  │  · 缩略图        │   │
│  │  · Asset & 血缘   │  │  · Session/限流   │  │  · 导出文件       │   │
│  │  · Prompt/Version │  │  · 评分结果缓存    │  │                  │   │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 1.2 关键设计决策：为什么是 NestJS + Python 微服务？

| 考虑因素 | NestJS 单体 | FastAPI 单体 | NestJS + Python 微服务 |
|---------|------------|-------------|----------------------|
| AI SDK 兼容性 | ❌ diffusers/flux 等无 Node SDK | ✅ 原生 Python | ✅ Python 层处理 |
| 业务逻辑开发效率 | ✅ TypeScript + DI + 模块化 | ⚠️ 需额外组织 | ✅ NestJS 做业务 |
| 实时通信 (WebSocket) | ✅ 内置 @nestjs/websockets | ⚠️ 需 FastAPI WebSocket | ✅ NestJS Gateway |
| 类型安全 | ✅ Prisma + TS 全栈类型 | ⚠️ Pydantic 仅后端 | ✅ Proto + TS + Python |
| 部署复杂度 | ✅ 单进程 | ✅ 单进程 | ⚠️ 两进程，但职责清晰 |
| 执行 AI 任务 | ❌ 需 subprocess 调 Python | ✅ 原生 | ✅ Python 进程直接调用 |

**结论**：NestJS 做业务编排 + Python 微服务做 AI 执行。两者间通过 gRPC 通信（protobuf 定义接口，类型安全，低延迟）。这是「正确的痛苦」——多了一个进程，但解决了「AI 模型必须 Python」和「业务系统偏好 TypeScript」的根本矛盾。

### 1.3 技术栈明细

| 层级 | 技术 | 版本 | 用途 |
|------|------|------|------|
| Frontend | Next.js | 14+ (App Router) | SSR + SPA 混合 |
| Frontend | React Flow | 12+ | 节点编辑器核心 |
| Frontend | Zustand | 5+ | 客户端状态管理 |
| Frontend | Tailwind CSS | 4+ | 样式系统 |
| Frontend | @tanstack/react-query | 5+ | 服务端状态缓存 |
| Backend | NestJS | 11+ | 业务 API + WebSocket |
| Backend | Prisma | 6+ | PostgreSQL ORM |
| Backend | BullMQ | 5+ | Redis 任务队列 |
| Backend | @grpc/grpc-js | - | gRPC 客户端 |
| AI Executor | FastAPI | 0.115+ | gRPC + HTTP 双协议 |
| AI Executor | diffusers | latest | SD/Flux 图片生成 |
| AI Executor | grpcio / grpcio-tools | latest | gRPC 服务端 |
| AI Executor | insightface | latest | 面部相似度评估 |
| AI Executor | open_clip | latest | CLIP score 评估 |
| Data | PostgreSQL | 16+ | 主数据库 |
| Data | Redis | 7+ | 队列 + 缓存 |
| Data | MinIO / S3 | - | 对象存储 |
| Infra | Docker Compose | - | 本地开发 |
| Infra | Kubernetes | - | 生产部署 (P2) |

---

## 2. 前端层设计

### 2.1 组件树

```
Layout (App Shell)
├── ProjectSidebar          — 项目列表 + 新建
├── WorkflowEditor          — 核心编辑器
│   ├── Canvas (React Flow)
│   │   ├── NodeRenderer    — 根据 node.type 渲染对应组件
│   │   │   ├── ScriptInputNode
│   │   │   ├── ImageGenNode
│   │   │   ├── VideoGenNode
│   │   │   └── ConsistencyConfigNode
│   │   └── EdgeRenderer    — 连线 + 类型校验提示
│   ├── NodePalette         — 左侧可拖拽节点库
│   └── Toolbar             — 缩放 / 运行 / 保存 / 导出
├── PropertiesPanel         — 右侧节点参数配置
│   ├── PromptEditor        — 带模板选择器的 Prompt 输入
│   ├── ModelSelector       — 模型下拉 + 高级参数折叠
│   └── ConsistencyPanel    — IP-Adapter / ControlNet 配置
├── QuickPanel (Floating)   — 双击节点弹出的快速调参面板
│   ├── QuickPrompt         — 单行 prompt + seed + 一键重生成
│   ├── ScoreBadge          — 当前评分展示
│   └── VersionTimeline     — 历史版本速览 + 回滚
├── AssetBrowser            — 底部/侧边资产浏览面板
│   ├── AssetGrid           — 缩略图网格
│   ├── AssetDetail         — 大图预览 + 元数据 + 评分
│   └── LineageView         — 资产血缘图
└── ExecutionOverlay        — 运行中状态蒙层（节点变色 + 进度）
```

### 2.2 Zustand Store 设计

```typescript
interface RootStore {
  // 工作流编辑
  workflow: {
    definition: WorkflowDefinition | null;
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
    selectedNodeId: string | null;
    isDirty: boolean;
    // actions
    addNode: (type: string, position: XYPosition) => void;
    removeNode: (id: string) => void;
    updateNodeParams: (id: string, params: Record<string, any>) => void;
    connect: (edge: WorkflowEdge) => void;
    disconnect: (edgeId: string) => void;
    loadWorkflow: (id: string) => Promise<void>;
    saveWorkflow: () => Promise<void>;
  };
  
  // 执行状态
  execution: {
    isRunning: boolean;
    nodeStates: Map<string, NodeRuntimeState>;
    overallProgress: number;
    // WebSocket 驱动，不持久化
    startExecution: () => Promise<void>;
    cancelExecution: () => Promise<void>;
  };
  
  // QuickPanel
  quickPanel: {
    isOpen: boolean;
    focusedNodeId: string | null;
    recentVersions: PromptVersion[];
    currentScore: GenerationScore | null;
  };
  
  // 资产浏览
  assetBrowser: {
    assets: Asset[];
    selectedAssetId: string | null;
    lineage: AssetLineage | null;
  };
  
  // 项目
  project: {
    current: Project | null;
    list: Project[];
  };
  
  // WebSocket
  ws: {
    connected: boolean;
    subscribe: (workflowId: string) => void;
  };
}
```

### 2.3 与后端的通信协议

```
REST API:
  GET    /api/workflows          — 列出工作流
  POST   /api/workflows          — 创建
  GET    /api/workflows/:id      — 获取定义
  PUT    /api/workflows/:id      — 更新定义
  POST   /api/workflows/:id/execute  — 执行工作流
  DELETE /api/workflows/:id      — 删除
  
  GET    /api/assets             — 列出资产
  GET    /api/assets/:id         — 资产详情
  GET    /api/assets/:id/lineage — 资产血缘
  
  GET    /api/prompt-templates   — 列出模板
  POST   /api/prompt-templates   — 创建模板
  
  GET    /api/prompt-versions?nodeId=X — 节点的版本列表
  POST   /api/prompt-versions/:id/rollback — 回滚

WebSocket:
  ws://host/ws/execution/:workflowId
  事件:
    → node:queued       { nodeId, timestamp }
    → node:running       { nodeId, timestamp }
    → node:completed     { nodeId, output, score, cacheHit }
    → node:failed        { nodeId, error, retryAttempt }
    → workflow:completed { workflowId, totalCost, totalTime }
    → workflow:failed    { workflowId, error }
```

---

## 3. 后端业务层设计 (NestJS)

### 3.1 模块划分

```
src/
├── main.ts                          # 启动入口
├── app.module.ts                    # 根模块
├── common/                          # 共享
│   ├── guards/
│   ├── interceptors/
│   ├── filters/
│   └── dto/
├── modules/
│   ├── workflow/
│   │   ├── workflow.module.ts
│   │   ├── workflow.controller.ts   # REST CRUD
│   │   ├── workflow.service.ts      # 业务逻辑
│   │   ├── workflow-orchestrator.service.ts  # DAG 编排核心
│   │   ├── workflow-execution.service.ts     # 执行生命周期管理
│   │   ├── dto/
│   │   └── entities/                # Prisma 生成的类型
│   ├── asset/
│   │   ├── asset.module.ts
│   │   ├── asset.controller.ts
│   │   ├── asset.service.ts
│   │   ├── asset-lineage.service.ts  # 血缘图查询/构建
│   │   └── dto/
│   ├── prompt/
│   │   ├── prompt.module.ts
│   │   ├── prompt.controller.ts
│   │   ├── prompt-template.service.ts
│   │   ├── prompt-version.service.ts
│   │   └── dto/
│   ├── project/
│   │   ├── project.module.ts
│   │   ├── project.controller.ts
│   │   └── project.service.ts
│   ├── task-queue/
│   │   ├── task-queue.module.ts
│   │   ├── task-queue.service.ts     # BullMQ Producer + Consumer
│   │   └── task-queue.processor.ts   # Job 处理器
│   ├── websocket/
│   │   ├── websocket.module.ts
│   │   └── execution.gateway.ts     # WebSocket Gateway
│   └── ai-bridge/
│       ├── ai-bridge.module.ts
│       ├── ai-bridge.service.ts      # gRPC 客户端（调用 Python 服务）
│       └── proto/                    # .proto 文件 + 生成的 TS 类型
├── prisma/
│   ├── schema.prisma
│   └── migrations/
└── proto/                            # 共享的 protobuf 定义
    └── execution.proto
```

### 3.2 核心模块职责

#### 3.2.1 Workflow Module

**职责**：工作流的 CRUD + 编排 + 执行生命周期管理

```
WorkflowController (REST)
  ├── POST   /workflows              → 创建
  ├── GET    /workflows              → 列表
  ├── GET    /workflows/:id          → 详情
  ├── PUT    /workflows/:id          → 更新
  ├── DELETE /workflows/:id          → 删除
  └── POST   /workflows/:id/execute  → 执行

WorkflowService
  └── CRUD + Prisma 交互

WorkflowOrchestratorService (核心)
  ├── parseDAG(definition)           → 拓扑排序，返回执行层列表
  ├── resolveDependencies(node)      → 确认上游节点已完成
  ├── injectConsistencyConfig(node)  → 查找最近 ConsistencyConfig 节点
  └── dispatchNodeJob(node, context) → 通过 BullMQ 分派任务

WorkflowExecutionService
  ├── startExecution(workflowId)     → 创建执行会话
  ├── onNodeCompleted(nodeId,result) → 更新状态，触发下游
  ├── onNodeFailed(nodeId, error)    → 处理失败（重试/跳过/停止）
  ├── onWorkflowCompleted()          → 汇总结果
  └── cancelExecution(workflowId)    → 中断执行
```

#### 3.2.2 Task Queue Module

**职责**：BullMQ 集成，异步任务生命周期

```
TaskQueueService
  ├── addJob(nodeId, payload)        → 入队
  ├── getJobStatus(jobId)            → 查询状态
  └── cancelJob(jobId)               → 取消

TaskQueueProcessor (@Processor)
  ├── @Process('image-generation')   → 调用 AI Bridge → Python 服务
  ├── @Process('video-generation')   → 同上
  ├── @Process('script-parsing')     → 同上
  └── onCompleted / onFailed hooks   → 回调 WorkflowExecutionService
```

#### 3.2.3 AI Bridge Module

**职责**：gRPC 客户端，封装与 Python AI 服务的通信

```
AIBridgeService
  ├── executeImageNode(params)       → gRPC call: ExecuteImageGen
  ├── executeVideoNode(params)       → gRPC call: ExecuteVideoGen
  ├── checkHealth()                  → gRPC call: HealthCheck
  └── getModelCapabilities(modelId)  → gRPC call: GetCapabilities
```

#### 3.2.4 WebSocket Gateway

**职责**：实时推送执行状态到前端

```
ExecutionGateway
  ├── @SubscribeMessage('subscribe:execution')
  │   └── 客户端订阅某个 workflow 的执行状态
  ├── pushNodeState(nodeId, state)   → server → client
  ├── pushWorkflowCompleted(summary) → server → client
  └── pushWorkflowFailed(error)      → server → client

连接管理：
  - 每个 WebSocket 连接关联 userId
  - 客户端订阅时传入 workflowId
  - 状态变更时只推送给订阅了该 workflow 的连接
  - 工作流执行完成后自动取消订阅
```

### 3.3 Prisma Schema (核心表)

```prisma
model Workflow {
  id        String   @id @default(uuid())
  name      String
  version   String   @default("1")
  nodes     Json     // WorkflowNode[]
  edges     Json     // WorkflowEdge[]
  projectId String
  project   Project  @relation(fields: [projectId], references: [id])
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}

model WorkflowExecution {
  id         String   @id @default(uuid())
  workflowId String
  workflow   Workflow @relation(fields: [workflowId], references: [id])
  status     String   // running | completed | failed | cancelled
  totalCost  Float    @default(0)
  totalTime  Int      @default(0)  // ms
  nodeStates Json     // Map<string, NodeRuntimeState>
  startedAt  DateTime
  endedAt    DateTime?
  createdAt  DateTime @default(now())
}

model Asset {
  id               String   @id @default(uuid())
  type             String   // image | video | script | style_profile | depth_map
  url              String
  thumbnailUrl     String?
  sourceNodeId     String
  sourceWorkflowId String
  generationParams Json
  version          Int      @default(1)
  parentAssetId    String?
  width            Int?
  height           Int?
  duration         Float?
  format           String
  sizeKB           Int
  tags             String[]
  createdAt        DateTime @default(now())
  
  // 血缘关系
  parentRelations   AssetRelation[] @relation("ParentRelation")
  childRelations    AssetRelation[] @relation("ChildRelation")
}

model AssetRelation {
  id             String   @id @default(uuid())
  parentAssetId  String
  parentAsset    Asset    @relation("ParentRelation", fields: [parentAssetId], references: [id])
  childAssetId   String
  childAsset     Asset    @relation("ChildRelation", fields: [childAssetId], references: [id])
  relationType   String   // generated_from | used_as_reference | used_as_depth_map | etc.
  weight         Float    @default(1.0)
  sourceNodeId   String
  sourceWorkflowId String
  taskSnapshotId String?
  createdAt      DateTime @default(now())
}

model PromptTemplate {
  id               String   @id @default(uuid())
  name             String
  category         String   // character | scene | style | general
  template         String   // {{variable}} 模板文本
  negativeTemplate String?
  variables        Json     // TemplateVariable[]
  tags             String[]
  usageCount       Int      @default(0)
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
}

model PromptVersion {
  id              String   @id @default(uuid())
  nodeId          String
  version         Int
  prompt          String
  templateId      String?
  templateVersion Int?
  variableValues  Json
  params          Json
  resultAssetIds  String[]
  score           Json?    // GenerationScore
  createdAt       DateTime @default(now())
  createdBy       String?
  note            String?
}

model NodeCache {
  id            String   @id @default(uuid())
  executionKey  String   @unique  // composite hash
  nodeId        String
  nodeVersion   String
  inputHash     String
  model         String
  modelVersion  String
  paramsHash    String
  referenceImageHash String?
  output        Json
  modelUsed     String
  cost          Float
  ttl           Int      @default(604800)  // 7 days
  taskSnapshotId String?
  createdAt     DateTime @default(now())
}

model AITaskSnapshot {
  id              String   @id @default(uuid())
  taskId          String
  fullRequest     Json
  modelConfig     Json
  upstreamSnapshots Json
  attemptNumber   Int
  retryStrategyId String?
  result          Json?
  nodeExecutionKey String?
  createdAt       DateTime @default(now())
  completedAt     DateTime?
}

model ConsistencyProfile {
  id             String   @id @default(uuid())
  name           String
  characterLock  Json
  sceneLock      Json
  styleLock      Json
  seedStrategy   String
  baseSeed       Int?
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
}

model Project {
  id                   String   @id @default(uuid())
  name                 String
  description          String?
  consistencyProfileId String?
  workflows            Workflow[]
  createdAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt
}
```

---

## 4. AI 执行层设计 (Python · FastAPI + gRPC)

### 4.1 为什么 AI 执行层独立为 Python 微服务？

核心原因只有一个：**所有 AI 模型 SDK 是 Python 的**。

- `diffusers` — Stable Diffusion / Flux 推理
- `transformers` — CLIP / InsightFace
- `controlnet_aux` — Canny / Depth 预处理
- `runway-sdk` / `kling-sdk` — 视频生成 API

如果 NestJS 直接调这些，只有两个方案：
1. `child_process.spawn('python script.py')` → 序列化开销大、无法流式、调试地狱
2. 用 Node.js 重写 → 不可行，SDK 不存在

因此：**Python 作为独立微服务，NestJS 通过 gRPC 调用**。网络开销 < 1ms（同机部署），远小于 AI 模型推理时间（10-120s），可忽略。

### 4.2 目录结构

```
ai-executor/
├── main.py                    # FastAPI + gRPC 双协议启动
├── server/
│   ├── grpc_server.py         # gRPC 服务实现
│   └── http_server.py         # FastAPI HTTP 端点（健康检查 + 管理）
├── executor/
│   ├── dag_runner.py          # DAG 执行器（核心）
│   ├── node_executor.py       # 单节点执行逻辑
│   ├── cache_manager.py       # NodeCache 管理
│   ├── retry_handler.py       # 重试策略执行
│   └── snapshot_manager.py    # AITaskSnapshot 管理
├── adapters/
│   ├── base.py                # 抽象基类
│   ├── registry.py            # Adapter Registry
│   ├── image/
│   │   ├── flux_adapter.py
│   │   ├── sd_adapter.py
│   │   └── __init__.py
│   ├── video/
│   │   ├── runway_adapter.py
│   │   ├── kling_adapter.py
│   │   ├── pika_adapter.py
│   │   └── fallback_handler.py # VideoFallbackStrategy 执行
│   └── llm/
│       └── openai_adapter.py
├── consistency/
│   ├── engine.py              # 一致性引擎主逻辑
│   ├── ip_adapter.py          # IP-Adapter 注入
│   ├── controlnet_depth.py    # ControlNet Depth 注入
│   ├── prompt_composer.py     # Prompt 模板渲染 + 注入
│   └── checker.py             # ConsistencyChecker 检测 + 修复闭环
├── scoring/
│   ├── engine.py              # 评分引擎主逻辑
│   ├── aesthetic.py           # LAION Aesthetic Predictor
│   ├── face_similarity.py     # InsightFace embedding 余弦相似度
│   └── style_match.py         # CLIP score
├── proto/
│   ├── execution.proto        # gRPC 服务定义
│   ├── execution_pb2.py       # 生成的 Python 类型
│   └── execution_pb2_grpc.py  # 生成的 gRPC stub
├── storage/
│   └── s3_client.py           # MinIO / S3 文件操作
├── config.py                  # 配置管理
├── pyproject.toml
└── Dockerfile
```

### 4.3 模块职责

| 模块 | 职责 | 关键类/函数 |
|------|------|-----------|
| `dag_runner` | 接收 NestJS 发来的执行请求，遍历 DAG 拓扑序，逐节点调用 `node_executor` | `DAGRunner.run(workflow, context)` |
| `node_executor` | 单节点执行：查缓存 → 注入一致性 → 调 adapter → 评分 → 存快照 | `NodeExecutor.execute(node, context)` |
| `cache_manager` | 基于 `NodeExecutionKey` 的复合键缓存查询/写入 | `CacheManager.get(key) → write(key, result)` |
| `retry_handler` | 执行 `RetryStrategy`，含参数降级和判停 | `RetryHandler.execute_with_retry(fn, strategy)` |
| `snapshot_manager` | 在 AI 调用前后保存完整 `AITaskSnapshot` | `SnapshotManager.save(…)` |
| `adapter.registry` | 注册/查找模型适配器 | `AdapterRegistry.get(modelId)` |
| `adapter.base` | 定义 `ImageAdapter` / `VideoAdapter` 抽象接口 | 见 §5 Model Adapter 设计 |
| `consistency.engine` | 合并一致性配置 → 注入参数 | `ConsistencyEngine.inject(params, profile)` |
| `consistency.checker` | 检测生成结果的一致性 → 触发修复 | `ConsistencyChecker.check(result, profile) → AutoFix` |
| `scoring.engine` | 对生成结果进行多维评分 | `ScoringEngine.evaluate(image, reference)` |
| `storage.s3_client` | 上传/下载/签名 URL | `S3Client.upload(file) → presigned_url()` |

---

## 5. 工作流引擎设计 ⭐ 核心

### 5.1 整体执行模型

```
                                NestJS                          Python AI Executor
┌──────────┐   REST    ┌──────────────┐   gRPC    ┌──────────────────────┐
│ Frontend │──────────→│ Orchestrator │──────────→│     DAG Runner        │
│          │←─WebSocket│              │←─WebSocket│                      │
└──────────┘           └──────┬───────┘  (回调)   └──────────┬───────────┘
                              │                              │
                              │ BullMQ Job                   │
                              ▼                              ▼
                       ┌──────────────┐            ┌──────────────────┐
                       │ Task Queue   │            │  Node Executor   │
                       │ (Redis)      │            │                  │
                       └──────┬───────┘            │ 1. Cache Check   │
                              │                    │ 2. Consistency   │
                              ▼                    │ 3. Adapter Call  │
                       ┌──────────────┐            │ 4. Score         │
                       │   Worker     │──────────→│ 5. Snapshot      │
                       │  (BullMQ)    │  gRPC call │                  │
                       └──────────────┘            └──────────────────┘
```

**执行流程（端到端）**：

```
1. Frontend POST /workflows/:id/execute
2. NestJS WorkflowOrchestratorService:
   a. 加载 WorkflowDefinition
   b. 验证 DAG 合法性（无环 + 端口类型匹配）
   c. 保存 WorkflowExecution 记录（status=running）
   d. 拓扑排序 → 得到节点执行层列表 [[A], [B,C], [D]]
   e. 对第一层节点：创建 BullMQ Job → 入队
3. BullMQ Worker 消费 Job:
   a. 通过 AIBridgeService (gRPC) 调用 Python DAG Runner
4. Python DAG Runner:
   a. NodeExecutor.execute(node, context)
   b. 查 NodeCache → 命中？直接返回
   c. 未命中 → ConsistencyEngine.inject(params) → adapter.generate(params)
   d. ScoringEngine.evaluate(result) → GenerationScore
   e. SnapshotManager.save() → AITaskSnapshot
   f. CacheManager.write() → NodeCache
   g. 返回结果（含评分）
5. NestJS WorkflowExecutionService 收到结果:
   a. 更新 WorkflowExecution.nodeStates
   b. WebSocket push → node:completed
   c. 检查该节点下游 → 依赖满足？→ 下一层节点入队
   d. 所有节点完成 → workflow:completed
```

### 5.2 拓扑排序与并行执行

```python
# ai-executor/executor/dag_runner.py

from collections import deque

class DAGRunner:
    """
    DAG 执行器：拓扑排序 + 层级并行执行。
    每一层内的节点无依赖关系，可并行执行。
    """
    
    async def run(self, workflow: WorkflowDef, context: ExecutionContext) -> ExecutionResult:
        # 1. 构建邻接表
        in_degree = {n.id: 0 for n in workflow.nodes}
        downstream = {n.id: [] for n in workflow.nodes}
        
        for edge in workflow.edges:
            in_degree[edge.targetNodeId] += 1
            downstream[edge.sourceNodeId].append(edge.targetNodeId)
        
        # 2. 拓扑排序 → 层级列表
        layers = []
        queue = deque([nid for nid, deg in in_degree.items() if deg == 0])
        
        while queue:
            layer = []
            for _ in range(len(queue)):
                node_id = queue.popleft()
                layer.append(node_id)
                for downstream_id in downstream[node_id]:
                    in_degree[downstream_id] -= 1
                    if in_degree[downstream_id] == 0:
                        queue.append(downstream_id)
            layers.append(layer)
        
        # 3. 按层级执行（层内并行）
        node_results = {}
        for layer_index, layer in enumerate(layers):
            # 并行执行当前层所有节点
            tasks = [
                self._execute_node(workflow, node_id, context, node_results)
                for node_id in layer
            ]
            layer_results = await asyncio.gather(*tasks, return_exceptions=True)
            
            for node_id, result in zip(layer, layer_results):
                if isinstance(result, Exception):
                    # 处理失败：根据策略决定继续/停止
                    if context.fail_fast:
                        raise result
                    node_results[node_id] = {"status": "failed", "error": str(result)}
                else:
                    node_results[node_id] = result
                    
                # 每个节点完成 → 通过 gRPC stream 回调 NestJS
                await self._report_progress(context, node_id, node_results[node_id])
        
        return ExecutionResult(node_results=node_results, total_cost=..., total_time=...)
```

### 5.3 节点执行器（含缓存 + 一致性 + 评分 + 重试 + 快照）

```python
# ai-executor/executor/node_executor.py

class NodeExecutor:
    def __init__(self, cache_mgr, consistency_engine, adapter_registry, 
                 scoring_engine, retry_handler, snapshot_mgr):
        self.cache = cache_mgr
        self.consistency = consistency_engine
        self.adapters = adapter_registry
        self.scoring = scoring_engine
        self.retry = retry_handler
        self.snapshot = snapshot_mgr
    
    async def execute(self, node: WorkflowNode, context: ExecutionContext, 
                      upstream_results: dict) -> NodeResult:
        # Step 1: 构建执行键 → 查缓存
        exec_key = self._build_execution_key(node, context, upstream_results)
        cached = await self.cache.get(exec_key)
        if cached:
            return NodeResult(
                status='completed', 
                output=cached.output, 
                cached=True, 
                cost=0,
                score=cached.output.get('score')
            )
        
        # Step 2: 注入一致性参数
        params = self.consistency.inject(node.params, context.consistency_profile, upstream_results)
        
        # Step 3: 获取适配器
        adapter = self.adapters.get(node.params['model'])
        
        # Step 4: 带快照的重试执行
        async def generate():
            # 调用前保存快照
            snapshot_id = await self.snapshot.save_start(node, params, context)
            
            result = await adapter.generate(params)
            
            # 调用后更新快照
            await self.snapshot.save_result(snapshot_id, result)
            return result, snapshot_id
        
        best_result, attempts = await self.retry.execute(
            generate_fn=generate,
            strategy=context.retry_strategy,
            scoring_fn=self.scoring.evaluate
        )
        
        # Step 5: 一致性检测 + 自动修复
        check_result = await self.consistency.check(
            best_result.result, 
            context.consistency_profile
        )
        if not check_result.overallPassed:
            best_result = await self.consistency.auto_fix(
                best_result, check_result, context.consistency_profile, 
                adapter, self.scoring
            )
        
        # Step 6: 评分
        score = await self.scoring.evaluate(best_result.result, context.references)
        
        # Step 7: 存入缓存
        await self.cache.write(exec_key, best_result.result, score, best_result.cost)
        
        return NodeResult(
            status='completed',
            output=best_result.result,
            cached=False,
            score=score,
            cost=best_result.total_cost,
            attempts=attempts,
            snapshotId=best_result.snapshot_id
        )
```

---

## 6. 模型适配层设计 ⭐ 关键

### 6.1 Adapter 架构

```
                     ┌─────────────────────┐
                     │   AdapterRegistry    │
                     │                     │
                     │ register(adapter)    │
                     │ get(modelId)         │
                     │ listCapabilities()   │
                     └──────────┬──────────┘
                                │
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                  ▼
    ┌─────────────────┐ ┌──────────────┐ ┌──────────────────┐
    │  ImageAdapter    │ │ VideoAdapter │ │   LLMAdapter     │
    │  (abstract)      │ │ (abstract)   │ │   (abstract)     │
    ├─────────────────┤ ├──────────────┤ ├──────────────────┤
    │ + generate()     │ │ + generate() │ │ + generate()     │
    │ + capabilities() │ │ +capabilities│ │ + capabilities() │
    │ + healthCheck()  │ │ +healthCheck │ │ + healthCheck()  │
    └────────┬────────┘ └──────┬───────┘ └───────┬──────────┘
             │                 │                  │
    ┌────────┼────────┐  ┌─────┼──────┐   ┌──────┼──────┐
    ▼        ▼        ▼  ▼     ▼      ▼   ▼      ▼      ▼
  Flux   SD/Comfy  DALLE Runway Kling Pika GPT-4 Claude Gemini
```

### 6.2 抽象基类

```python
# ai-executor/adapters/base.py

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Dict, Any, Optional

@dataclass
class AdapterCapabilities:
    """每个适配器声明自己的能力，引擎据此决定是否可用"""
    max_resolution: tuple[int, int]
    supported_aspect_ratios: list[str]
    supports_img2img: bool = False
    supports_controlnet: bool = False
    supports_ip_adapter: bool = False
    supports_inpainting: bool = False
    max_duration: float = 0.0          # 视频专用
    supports_image_to_video: bool = False
    supports_text_to_video: bool = False

@dataclass
class GenerationResult:
    images: list[dict]       # [{url, width, height, content_hash, ...}]
    seed: int
    model_used: str
    model_version: str
    generation_time_ms: int
    cost: float
    raw_response: Optional[dict] = None  # 原始 API 响应

@dataclass
class UnifiedImageParams:
    prompt: str
    negative_prompt: Optional[str] = None
    width: int = 1024
    height: int = 1024
    seed: Optional[int] = None
    steps: int = 28
    cfg_scale: float = 7.0
    
    # 一致性注入（由 ConsistencyEngine 填充）
    ip_adapter_image: Optional[str] = None   # base64 or URL
    ip_adapter_weight: float = 0.8
    controlnet_depth_image: Optional[str] = None
    controlnet_weight: float = 0.7
    
    # 模型特定参数（透传）
    extra: dict = None

class ImageAdapter(ABC):
    """图片生成模型适配器抽象基类"""
    
    @property
    @abstractmethod
    def model_id(self) -> str: ...
    
    @property
    @abstractmethod
    def model_version(self) -> str: ...
    
    @property
    @abstractmethod
    def provider(self) -> str: ...
    
    @abstractmethod
    async def generate(self, params: UnifiedImageParams) -> GenerationResult: ...
    
    @abstractmethod
    def capabilities(self) -> AdapterCapabilities: ...
    
    @abstractmethod
    async def health_check(self) -> bool: ...

class VideoAdapter(ABC):
    """视频生成模型适配器抽象基类"""
    
    @property
    @abstractmethod
    def model_id(self) -> str: ...
    
    @property
    @abstractmethod
    def model_version(self) -> str: ...
    
    @property
    @abstractmethod
    def provider(self) -> str: ...
    
    @abstractmethod
    async def generate(self, params: UnifiedVideoParams) -> GenerationResult: ...
    
    @abstractmethod
    def capabilities(self) -> AdapterCapabilities: ...
    
    @abstractmethod
    async def health_check(self) -> bool: ...
```

### 6.3 Adapter 实现示例：Flux

```python
# ai-executor/adapters/image/flux_adapter.py

class FluxAdapter(ImageAdapter):
    model_id = "flux-1.1-pro"
    model_version = "1.1"
    provider = "black-forest-labs"
    
    def __init__(self, api_key: str, api_url: str):
        self.api_key = api_key
        self.api_url = api_url
    
    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            max_resolution=(1440, 1440),
            supported_aspect_ratios=["1:1", "16:9", "9:16", "4:3", "3:4"],
            supports_img2img=False,
            supports_controlnet=False,
            supports_ip_adapter=False,
        )
    
    async def generate(self, params: UnifiedImageParams) -> GenerationResult:
        start_time = time.time()
        
        # 构建 Flux API 特有的请求体
        body = {
            "prompt": params.prompt,
            "aspect_ratio": self._infer_aspect_ratio(params.width, params.height),
            "guidance_scale": params.cfg_scale,
            "steps": params.steps,
            "seed": params.seed,
            "output_format": "png",
        }
        
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{self.api_url}/v1/generate",
                json=body,
                headers={"Authorization": f"Bearer {self.api_key}"},
                timeout=120.0
            )
            response.raise_for_status()
            data = response.json()
        
        elapsed = (time.time() - start_time) * 1000
        
        return GenerationResult(
            images=[{
                "url": data["image_url"],
                "width": params.width,
                "height": params.height,
                "content_hash": hashlib.sha256(data["image_url"].encode()).hexdigest(),
            }],
            seed=data.get("seed", params.seed),
            model_used=self.model_id,
            model_version=self.model_version,
            generation_time_ms=int(elapsed),
            cost=self._estimate_cost(params),
            raw_response=data,
        )
```

### 6.4 Adapter Registry

```python
# ai-executor/adapters/registry.py

class AdapterRegistry:
    """
    模型适配器注册中心。
    新增模型 = 实现 Adapter 接口 + 注册到此处 + 前端模型列表自动更新。
    """
    
    _image_adapters: dict[str, ImageAdapter] = {}
    _video_adapters: dict[str, VideoAdapter] = {}
    _llm_adapters: dict[str, LLMAdapter] = {}
    
    @classmethod
    def register_image(cls, adapter: ImageAdapter):
        cls._image_adapters[adapter.model_id] = adapter
    
    @classmethod
    def register_video(cls, adapter: VideoAdapter):
        cls._video_adapters[adapter.model_id] = adapter
    
    @classmethod
    def get_image(cls, model_id: str) -> ImageAdapter:
        if model_id not in cls._image_adapters:
            raise ModelNotFoundError(f"Image model '{model_id}' not registered")
        return cls._image_adapters[model_id]
    
    @classmethod
    def get_video(cls, model_id: str) -> VideoAdapter:
        if model_id not in cls._video_adapters:
            raise ModelNotFoundError(f"Video model '{model_id}' not registered")
        return cls._video_adapters[model_id]
    
    @classmethod
    def list_models(cls, model_type: str) -> list[dict]:
        """返回前端模型选择器的数据"""
        adapters = cls._image_adapters if model_type == 'image' else cls._video_adapters
        return [
            {
                "modelId": a.model_id,
                "modelName": a.model_id,
                "provider": a.provider,
                "version": a.model_version,
                "capabilities": asdict(a.capabilities()),
            }
            for a in adapters.values()
        ]
    
    @classmethod
    def get_fallbacks(cls, primary_model_id: str, model_type: str) -> list[VideoAdapter]:
        """获取 VideoFallbackStrategy 的备选模型列表"""
        adapters = cls._video_adapters if model_type == 'video' else cls._image_adapters
        return [a for mid, a in adapters.items() if mid != primary_model_id]

# 启动时注册（ai-executor/main.py）
def register_adapters():
    AdapterRegistry.register_image(FluxAdapter(api_key=os.getenv("FLUX_API_KEY"), ...))
    AdapterRegistry.register_image(SDAdapter(api_url=os.getenv("SD_API_URL"), ...))
    AdapterRegistry.register_video(RunwayAdapter(api_key=os.getenv("RUNWAY_API_KEY"), ...))
    AdapterRegistry.register_video(KlingAdapter(api_key=os.getenv("KLING_API_KEY"), ...))
    AdapterRegistry.register_video(PikaAdapter(api_key=os.getenv("PIKA_API_KEY"), ...))
```

### 6.5 视频降级策略执行

```python
# ai-executor/adapters/video/fallback_handler.py

class VideoFallbackHandler:
    """执行 VideoFallbackStrategy 的多层降级"""
    
    def __init__(self, registry: AdapterRegistry):
        self.registry = registry
    
    async def execute(self, params: UnifiedVideoParams, 
                      strategy: VideoFallbackStrategy) -> GenerationResult:
        models = [strategy.primary] + [
            fb for fb in sorted(strategy.fallbacks, key=lambda x: x.priority)
        ]
        
        last_error = None
        
        for model_ref in models:
            adapter = self.registry.get_video(model_ref.model_id)
            current_params = copy.deepcopy(params)
            
            # 对每个模型尝试参数降级链
            for degradation in strategy.param_degradation:
                try:
                    result = await adapter.generate(current_params)
                    if self._is_valid(result):
                        result.metadata = {
                            **result.metadata,
                            'degradation_path': {
                                'original_model': strategy.primary.model_id,
                                'used_model': model_ref.model_id,
                                'degraded_params': current_params != params,
                            }
                        }
                        return result
                except Exception as e:
                    last_error = e
                    # 应用降级参数
                    current_params = self._apply_degradation(
                        current_params, degradation.adjustments
                    )
                    continue
        
        raise VideoGenerationFailedError(
            f"All video generation attempts failed. Last error: {last_error}"
        )
```

### 6.6 gRPC 协议定义 (execution.proto) — 双通道流式模式 ⭐

**关键设计**：AI 生成耗时 30-120s，必须用 server-side streaming 实时推送进度、预览、最终结果。如果只用 req/res 模式，前端只能干等到超时——WebSocket 再好也是假实时。

```
传统 req/res（不可用）：Client ──req──→ Server ──120s later──→ Client
流式模式（必须）：     Client ──req──→ Server ──stream──→ Client
                                           ├── progress: 0.3
                                           ├── preview: url
                                           ├── progress: 0.8
                                           └── result: url
```

```protobuf
syntax = "proto3";

package cineflow.execution;

service AIExecutor {
  // ⭐ 所有生成类 RPC 改为 server-side streaming
  rpc ExecuteImageNode(ImageNodeRequest) returns (stream GenerationProgress);
  rpc ExecuteVideoNode(VideoNodeRequest) returns (stream GenerationProgress);
  rpc ExecuteLLMNode(LLMNodeRequest) returns (stream GenerationProgress);
  
  // 执行完整工作流（保持 streaming）
  rpc ExecuteWorkflow(WorkflowRequest) returns (stream NodeProgress);
  
  // 取消正在执行的任务
  rpc CancelExecution(CancelRequest) returns (CancelResponse);
  
  // 非流式 RPC
  rpc HealthCheck(HealthRequest) returns (HealthResponse);
  rpc ListModels(ListModelsRequest) returns (ListModelsResponse);
  rpc GetModelCapabilities(CapabilityRequest) returns (CapabilityResponse);
  rpc InvalidateCache(CacheInvalidationRequest) returns (CacheInvalidationResponse);
}

// ⭐ 流式消息：每个生成 RPC 返回此类型的 stream
message GenerationProgress {
  string node_id = 1;
  string execution_id = 2;
  
  // 消息类型分派（一次 stream 中混合多种类型）
  oneof event {
    ProgressUpdate progress = 3;   // 进度百分比
    PreviewImage preview = 4;       // 中间预览图
    FinalResult result = 5;         // 最终结果
    ErrorEvent error = 6;           // 错误
  }
}

message ProgressUpdate {
  float percentage = 1;            // 0.0-1.0
  string stage = 2;                // "encoding" | "diffusion" | "decoding" | "uploading"
  string message = 3;              // 用户可读的进度描述
}

message PreviewImage {
  string url = 1;                  // 中间结果的缩略图 URL
  int32 step = 2;                  // 当前 diffusion step
  int32 total_steps = 3;
}

message FinalResult {
  string status = 1;               // "completed" | "best_effort"
  bool cached = 2;
  repeated GeneratedAsset assets = 3;
  GenerationScore score = 5;
  float cost = 6;
  int32 generation_time_ms = 7;
  string snapshot_id = 8;
  int32 attempts = 9;              // 重试次数
  string degradation_path = 10;    // 降级路径，如 "runway→kling(3s)"
}

message ErrorEvent {
  string code = 1;
  string message = 2;
  bool retryable = 3;              // 是否可重试
  string suggested_action = 4;     // 建议操作
}

message CancelRequest {
  string execution_id = 1;
  string node_id = 2;              // 可选：取消特定节点
}

message CancelResponse {
  bool success = 1;
  string message = 2;
}

// --- 请求/响应消息定义（同前，略作调整）---

message ImageNodeRequest {
  string node_id = 1;
  string workflow_execution_id = 2;
  UnifiedImageParams params = 3;
  ConsistencyConfig consistency = 4;
  RetryConfig retry = 5;
  map<string, string> upstream_assets = 6;
}

message UnifiedImageParams {
  string prompt = 1;
  string negative_prompt = 2;
  int32 width = 3;
  int32 height = 4;
  int32 seed = 5;
  int32 steps = 6;
  float cfg_scale = 7;
  string model = 8;
  string ip_adapter_image_url = 9;
  float ip_adapter_weight = 10;
  string controlnet_depth_url = 11;
  float controlnet_weight = 12;
  map<string, string> extra = 13;
}

message ConsistencyConfig {
  bool character_lock_enabled = 1;
  float ip_adapter_weight = 2;
  string reference_image_id = 3;
  float face_similarity_threshold = 4;
  bool scene_lock_enabled = 5;
  float controlnet_weight = 6;
  string depth_image_id = 7;
  bool style_lock_enabled = 8;
  string style_template_id = 9;
}

message RetryConfig {
  int32 max_retries = 1;
  bool degrade_params = 2;
  float min_aesthetic_score = 3;
  float min_face_similarity = 4;
  float max_cost = 5;
  int32 max_time_seconds = 6;
  int32 parallel_attempts = 7;
}

message GeneratedAsset {
  string id = 1;
  string url = 2;
  string thumbnail_url = 3;
  string content_hash = 4;
  int32 width = 5;
  int32 height = 6;
  string format = 7;
}

message GenerationScore {
  float aesthetic_score = 1;
  float face_similarity = 2;
  float style_match = 3;
  float overall_score = 4;
}

message CapabilityRequest {
  string model_id = 1;
}

message CapabilityResponse {
  ModelCapability capability = 1;
}

message ModelCapability {
  string model_id = 1;
  bool supports_reference_image = 2;
  bool supports_controlnet = 3;
  bool supports_ip_adapter = 4;
  bool supports_video = 5;
  int32 max_resolution_width = 6;
  int32 max_resolution_height = 7;
  repeated string supported_aspect_ratios = 8;
  float max_duration_seconds = 9;
}

message NodeProgress {
  string node_id = 1;
  string status = 2;
  NodeResponse result = 3;
}

message NodeResponse {
  string node_id = 1;
  string status = 2;
  bool cached = 3;
  repeated GeneratedAsset assets = 4;
  GenerationScore score = 5;
  float cost = 6;
  int32 generation_time_ms = 7;
  string snapshot_id = 8;
  string error = 9;
}

// ... VideoNodeRequest, WorkflowRequest, Health*, ListModels*, etc.
```

**取消机制实现**（Python 侧）：

```python
# ai-executor/server/grpc_server.py

class AIExecutorServicer(AIExecutorServicer):
    _active_executions: dict[str, asyncio.Event] = {}  # execution_id → cancel event
    
    async def ExecuteImageNode(self, request: ImageNodeRequest, context):
        execution_id = request.workflow_execution_id
        cancel_event = asyncio.Event()
        self._active_executions[execution_id] = cancel_event
        
        try:
            async for progress in self._generate_with_progress(request, cancel_event):
                if cancel_event.is_set():
                    yield GenerationProgress(
                        error=ErrorEvent(code="CANCELLED", message="Execution cancelled by user")
                    )
                    return
                yield progress
        finally:
            self._active_executions.pop(execution_id, None)
    
    async def CancelExecution(self, request: CancelRequest, context):
        event = self._active_executions.get(request.execution_id)
        if event:
            event.set()
            return CancelResponse(success=True, message="Cancelled")
        return CancelResponse(success=False, message="Execution not found")
    
    async def _generate_with_progress(self, request, cancel_event):
        """生成器函数：yield 进度 → preview → 最终结果"""
        yield GenerationProgress(progress=ProgressUpdate(percentage=0.05, stage="preparing", message="Loading model..."))
        
        # 每完成一个 diffusion step 推送进度 + 可能的 preview
        for step in range(request.params.steps):
            if cancel_event.is_set():
                return
            # ... diffusion logic ...
            pct = 0.1 + 0.8 * (step / request.params.steps)
            yield GenerationProgress(progress=ProgressUpdate(percentage=pct, stage="diffusion"))
            
            # 每 5 步推送一次预览
            if step % 5 == 0 and step > 0:
                preview_url = self._generate_preview(intermediate_latent)
                yield GenerationProgress(preview=PreviewImage(url=preview_url, step=step, total_steps=request.params.steps))
        
        # 最终结果
        yield GenerationProgress(progress=ProgressUpdate(percentage=0.95, stage="uploading"))
        result = await self._finalize_and_upload()
        yield GenerationProgress(result=FinalResult(status="completed", assets=result.assets, score=result.score, ...))
```

**前端消费流式消息**（gRPC-Web 兼容）：

```typescript
// 前端通过 WebSocket 间接接收流式消息（NestJS 做中继）
// NestJS ExecutionGateway 订阅 gRPC stream → 转为 WebSocket 推送到前端

// 前端 WebSocket 事件：
ws.on('node:progress', (data: { nodeId: string; percentage: number; stage: string }) => {
  store.updateNodeProgress(data.nodeId, data.percentage, data.stage);
});

ws.on('node:preview', (data: { nodeId: string; url: string; step: number }) => {
  store.updateNodePreview(data.nodeId, data.url);
});

ws.on('node:completed', (data: NodeCompletedEvent) => {
  store.markNodeCompleted(data.nodeId, data.result);
});

ws.on('node:error', (data: { nodeId: string; error: string; retryable: boolean }) => {
  store.markNodeError(data.nodeId, data.error, data.retryable);
});
```

---

## 7. 一致性控制模块设计

### 7.1 模块架构

```
consistency/
├── engine.py          # 主逻辑：接收 params + profile → 注入后的 params
├── ip_adapter.py      # IP-Adapter 图像编码 + 注入
├── controlnet_depth.py # ControlNet Depth 预处理 + 注入
├── prompt_composer.py  # Prompt 模板变量替换 + 风格注入
└── checker.py         # 检测 + 自动修复闭环
```

### 7.2 ConsistencyEngine 核心流程

```python
# ai-executor/consistency/engine.py

class ConsistencyEngine:
    def __init__(self, ip_adapter: IPAdapterInjector, 
                 controlnet: ControlNetInjector,
                 prompt_composer: PromptComposer,
                 checker: ConsistencyChecker):
        self.ip_adapter = ip_adapter
        self.controlnet = controlnet
        self.prompt_composer = prompt_composer
        self.checker = checker
    
    def inject(self, params: UnifiedImageParams, 
               profile: ConsistencyProfile,
               upstream_results: dict) -> UnifiedImageParams:
        """将一致性配置注入到生成参数中"""
        injected = copy.deepcopy(params)
        
        # 1. 角色一致性 → IP-Adapter
        if profile.characterLock.enabled:
            ref_image = self._find_upstream_asset(upstream_results, 'character_ref')
            if ref_image:
                injected = self.ip_adapter.inject(
                    injected, 
                    reference_image_url=ref_image.url,
                    weight=profile.characterLock.ipAdapterWeight
                )
        
        # 2. 场景一致性 → ControlNet Depth
        if profile.sceneLock.enabled:
            depth_image = self._find_upstream_asset(upstream_results, 'depth_map')
            if depth_image:
                injected = self.controlnet.inject(
                    injected,
                    depth_image_url=depth_image.url,
                    weight=profile.sceneLock.controlNetWeight
                )
        
        # 3. 风格一致性 → Prompt 模板渲染
        if profile.styleLock.enabled:
            injected.prompt = self.prompt_composer.render(
                template_id=profile.styleLock.styleTemplateId,
                variables=self._extract_variables(upstream_results),
                base_prompt=injected.prompt
            )
        
        return injected
    
    async def auto_fix(self, result: GenerationResult, 
                       check: ConsistencyCheckResult,
                       profile: ConsistencyProfile,
                       adapter: ImageAdapter,
                       scorer: ScoringEngine) -> GenerationResult:
        """一致性检测失败 → 自动调整参数 → 重新生成"""
        return await self.checker.auto_fix(result, check, profile, adapter, scorer)
```

### 7.3 ConsistencyChecker 检测 + 修复

```python
# ai-executor/consistency/checker.py

class ConsistencyChecker:
    def __init__(self, face_sim: FaceSimilarity, 
                 style_match: StyleMatch,
                 composition_match: CompositionMatch):
        self.face_sim = face_sim
        self.style_match = style_match
        self.composition_match = composition_match
    
    async def check(self, result: GenerationResult,
                    profile: ConsistencyProfile,
                    reference_images: dict) -> ConsistencyCheckResult:
        """对生成结果进行多维度一致性检测"""
        checks = {}
        
        # 面部相似度
        if profile.characterLock.enabled:
            ref_img = reference_images.get('character_ref')
            gen_img = result.images[0]['url']
            score = await self.face_sim.compute(ref_img, gen_img)
            checks['faceSimilarity'] = {
                'score': score,
                'threshold': profile.characterLock.faceSimilarityThreshold,
                'passed': score >= profile.characterLock.faceSimilarityThreshold,
                'referenceImageId': ref_img,
                'generatedImageId': gen_img,
            }
        
        # 风格匹配
        if profile.styleLock.enabled:
            score = await self.style_match.compute(
                result.images[0]['url'], 
                profile.styleLock.styleTemplateId
            )
            checks['styleSimilarity'] = {
                'score': score, 'threshold': 0.7,
                'passed': score >= 0.7,
            }
        
        # 构建结果
        all_passed = all(c['passed'] for c in checks.values())
        failed = [k for k, c in checks.items() if not c['passed']]
        
        return ConsistencyCheckResult(
            checks=checks,
            overallPassed=all_passed,
            failedDimensions=failed,
        )
    
    async def auto_fix(self, result, check, profile, adapter, scorer,
                       max_attempts=2) -> GenerationResult:
        """自动修复闭环"""
        current_result = result
        current_params = self._extract_params_from_result(result)
        
        for attempt in range(max_attempts):
            if check.overallPassed:
                break
            
            # 调整参数
            if 'faceSimilarity' in check.failedDimensions:
                current_params.ip_adapter_weight = min(
                    current_params.ip_adapter_weight + 0.1, 1.0
                )
            
            if 'compositionMatch' in check.failedDimensions:
                current_params.controlnet_weight = min(
                    current_params.controlnet_weight + 0.1, 1.0
                )
            
            if 'styleSimilarity' in check.failedDimensions:
                current_params.prompt += ', highly detailed, professional lighting'
            
            # 重新生成
            current_result = await adapter.generate(current_params)
            check = await self.check(current_result, profile, reference_images)
        
        return current_result
```

---

## 8. Workflow 中断与恢复机制 ⭐ 生产必备

### 8.1 问题场景

DAG 执行过程中任意环节崩溃（服务器重启 / Redis 崩溃 / Python executor OOM）：
- 整个 WorkflowExecution 状态丢失
- 已完成的节点需要重新执行 → 成本翻倍
- 用户无法从断点继续

### 8.2 状态机设计

```
         ┌──────────────────────────────────────────┐
         │         WorkflowExecution 状态机           │
         │                                          │
         │  pending ──→ running ──→ completed       │
         │                │   │                     │
         │                │   └──→ failed           │
         │                │                         │
         │                └──→ paused ──→ running   │
         │                          │               │
         │                          └──→ cancelled  │
         └──────────────────────────────────────────┘
```

### 8.3 关键数据结构 — 节点执行持久化

每个节点的执行状态必须持久化到 PostgreSQL，不能只存内存：

```typescript
// Prisma Schema 补充
model NodeExecution {
  id              String   @id @default(uuid())
  nodeId          String
  workflowExecutionId String
  workflowExecution   WorkflowExecution @relation(fields: [workflowExecutionId], references: [id])
  
  // 状态
  status          String   // pending | queued | running | completed | failed | skipped
  attempt         Int      @default(0)   // 当前重试次数
  
  // 输入快照（恢复时不需要上游重新执行）
  inputParams     Json     // 该节点的完整输入参数
  upstreamAssetRefs Json   // 上游资产引用 {portId: assetId}
  
  // 输出
  output          Json?    // NodeResult
  cacheHit        Boolean  @default(false)
  executionKey    String?  // NodeExecutionKey.cacheKey
  
  // 时间
  startedAt       DateTime?
  completedAt     DateTime?
  duration        Int?     // ms
  
  // 错误
  error           String?
  errorRetryable  Boolean?
  
  // 幂等键（用于恢复时去重）
  idempotencyKey  String   @unique  // = sha256(executionId + nodeId + attempt)
  
  createdAt       DateTime @default(now())
}
```

### 8.4 幂等恢复执行

每个节点执行必须满足**幂等性**——同一节点同一 attempt 重复执行不会产生重复结果：

```python
# ai-executor/executor/dag_runner.py

class DAGRunner:
    async def resume(self, workflow_execution_id: str) -> ExecutionResult:
        """
        从断点恢复工作流执行。
        1. 加载 NodeExecution 记录
        2. 跳过已完成的节点（直接使用已持久化的 output）
        3. 对 pending/failed 节点，重新入队执行
        4. 对 running 但超时的节点，根据 idempotencyKey 判断是否重试
        """
        execution = await self._load_execution(workflow_execution_id)
        node_executions = await self._load_node_executions(workflow_execution_id)
        
        # 按拓扑序检查每个节点
        completed_ids = set()
        for ne in node_executions:
            if ne.status == 'completed':
                completed_ids.add(ne.nodeId)
            elif ne.status == 'running':
                # 检查是否超时（5分钟无心跳）
                if self._is_timed_out(ne):
                    # 幂等重试
                    ne.attempt += 1
                    ne.status = 'pending'
                    ne.idempotencyKey = self._new_idempotency_key(ne)
                    await self._save_node_execution(ne)
        
        # 重新计算待执行的节点（已完成的不再执行）
        pending_nodes = self._get_pending_nodes(workflow, completed_ids)
        
        # 正常执行
        return await self._execute_layers(pending_nodes)
    
    async def _execute_node_with_recovery(self, ne: NodeExecution, context):
        """
        幂等执行：先查 idempotencyKey，如果已有结果 → 直接返回
        """
        # 幂等检查
        existing = await self._find_by_idempotency_key(ne.idempotencyKey)
        if existing and existing.status == 'completed':
            return existing.output
        
        # 正常执行
        result = await self.node_executor.execute(ne, context)
        
        # 持久化
        ne.status = 'completed'
        ne.output = result
        ne.completedAt = datetime.utcnow()
        await self._save_node_execution(ne)
        
        return result
```

### 8.5 心跳与超时检测

```python
# Python executor 定期心跳
async def heartbeat_loop(execution_id: str, interval: float = 30.0):
    """每 30 秒更新 NodeExecution.startedAt 作为心跳"""
    while True:
        await asyncio.sleep(interval)
        await db.execute(
            "UPDATE NodeExecution SET startedAt = NOW() WHERE id = $1 AND status = 'running'",
            execution_id
        )

# NestJS 侧监控超时
@Cron('*/1 * * * *')  // 每分钟检查一次
async checkForStaleExecutions() {
    const stale = await this.prisma.nodeExecution.findMany({
        where: {
            status: 'running',
            startedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) } // 5 分钟无心跳
        }
    });
    for (const ne of stale) {
        await this.executionService.retryNodeExecution(ne.id);
    }
}
```

---

## 9. Python Executor GPU 任务隔离 ⭐ 生产必备

### 9.1 问题

多任务并发调用 Python executor 时：
- 多个 diffusion 任务同时占 GPU → CUDA out of memory
- 不同模型反复加载/卸载 → 效率极低
- 一个任务崩溃 → 影响所有任务

### 9.2 Worker Pool 模型

```
                    ┌─────────────────────────┐
                    │    Task Dispatcher       │
                    │  (gRPC Server 主进程)     │
                    │                         │
                    │  - 接收 gRPC 请求        │
                    │  - 分配到空闲 Worker     │
                    │  - 管理 Worker 生命周期   │
                    └──────┬──────────┬───────┘
                           │          │
              ┌────────────▼──┐  ┌───▼──────────────┐
              │  Worker 1     │  │  Worker 2         │
              │  (子进程)      │  │  (子进程)          │
              │               │  │                   │
              │  GPU: 0       │  │  GPU: 0 (共享)     │
              │  Model: Flux  │  │  Model: SD         │
              │  常驻内存      │  │  常驻内存           │
              │               │  │                   │
              │  ┌─────────┐  │  │  ┌─────────┐      │
              │  │ Req Queue│  │  │  │ Req Queue│     │
              │  │ (FIFO)  │  │  │  │ (FIFO)  │     │
              │  └─────────┘  │  │  └─────────┘      │
              └───────────────┘  └────────────────────┘
```

### 9.3 实现方案

```python
# ai-executor/server/worker_pool.py

import multiprocessing as mp
from queue import Queue
import torch

class GPUWorker(mp.Process):
    """每个 Worker 绑定一个 GPU，常驻一个模型"""
    
    def __init__(self, worker_id: int, gpu_id: int, model_type: str, model_id: str):
        super().__init__()
        self.worker_id = worker_id
        self.gpu_id = gpu_id
        self.model_type = model_type  # "image" | "video"
        self.model_id = model_id
        self.task_queue = mp.Queue()
        self.result_queue = mp.Queue()
    
    def run(self):
        """Worker 主循环：加载模型 → 处理任务队列"""
        torch.cuda.set_device(self.gpu_id)
        
        # 模型常驻内存，只加载一次
        adapter = self._load_adapter(self.model_type, self.model_id)
        logger.info(f"Worker {self.worker_id}: {self.model_id} loaded on GPU {self.gpu_id}")
        
        while True:
            task = self.task_queue.get()  # 阻塞等待
            if task is None:
                break  # 关闭信号
            
            try:
                # 生成（带进度推送）
                result = self._execute_with_streaming(task, adapter)
                self.result_queue.put(('success', task['request_id'], result))
            except Exception as e:
                self.result_queue.put(('error', task['request_id'], str(e)))


class WorkerPool:
    """
    Worker Pool 管理器。
    
    策略：
    - 每种模型类型启动 1-2 个 Worker（取决于 GPU 数量）
    - 同模型的任务排队到同一个 Worker
    - 不同模型的 Worker 可以共享 GPU（如果显存够）或分配到不同 GPU
    - Worker 崩溃自动重启（带健康检查）
    """
    
    def __init__(self, config: WorkerPoolConfig):
        self.config = config
        self.workers: dict[str, list[GPUWorker]] = {}  # model_id → [workers]
        self._init_workers()
    
    def _init_workers(self):
        """根据配置启动 Worker"""
        for model_cfg in self.config.models:
            workers = []
            for i in range(model_cfg.worker_count):
                worker = GPUWorker(
                    worker_id=i,
                    gpu_id=i % torch.cuda.device_count(),  # 轮询分配 GPU
                    model_type=model_cfg.type,
                    model_id=model_cfg.model_id,
                )
                worker.start()
                workers.append(worker)
            self.workers[model_cfg.model_id] = workers
    
    def dispatch(self, model_id: str, task: dict) -> str:
        """
        分派任务到对应模型的 Worker。
        简单策略：轮询选择同模型的 Worker。
        """
        workers = self.workers.get(model_id)
        if not workers:
            raise ModelNotAvailableError(f"No worker for {model_id}")
        
        # 轮询选择
        worker = workers[self._round_robin[model_id] % len(workers)]
        self._round_robin[model_id] += 1
        
        worker.task_queue.put(task)
        return task['request_id']
    
    def health_check(self):
        """定期检查 Worker 健康状态，崩溃则重启"""
        for model_id, workers in self.workers.items():
            for w in workers:
                if not w.is_alive():
                    logger.warning(f"Worker {w.worker_id} for {model_id} died, restarting...")
                    new_worker = GPUWorker(w.worker_id, w.gpu_id, w.model_type, w.model_id)
                    new_worker.start()
                    self.workers[model_id].remove(w)
                    self.workers[model_id].append(new_worker)

# 配置示例
@dataclass
class WorkerPoolConfig:
    models: list[ModelWorkerConfig]

@dataclass
class ModelWorkerConfig:
    model_id: str        # "flux-1.1-pro"
    type: str            # "image"
    worker_count: int    # 1-2，取决于 GPU 数量
    max_queue_size: int  # 10
```

**关键原则**：
- 单 GPU = 单 Worker 进程（模型常驻，不反复加载）
- 同模型任务排队（FIFO），避免显存碎片
- Worker 崩溃自动重启（supervisor 模式）
- 不同模型可以运行在不同 GPU 上，实现真正并行

---

## 10. Model Capability 声明 ⭐

### 10.1 问题

不同模型能力不同，前端如果不知道，用户会选不支持的参数 → 直接报错。

### 10.2 能力接口

```python
# ai-executor/adapters/base.py 补充

@dataclass
class ModelCapability:
    """每个 Adapter 必须声明自己的能力"""
    model_id: str
    model_version: str
    
    # 布尔声明
    supports_reference_image: bool = False      # 是否支持参考图注入
    supports_controlnet: bool = False           # 是否支持 ControlNet
    supports_ip_adapter: bool = False           # 是否支持 IP-Adapter
    supports_inpainting: bool = False
    supports_video: bool = False
    supports_image_to_video: bool = False
    supports_text_to_video: bool = False
    
    # 数值限制
    max_resolution: tuple[int, int] = (1024, 1024)
    max_duration_seconds: float = 0.0           # 视频专用
    max_steps: int = 50
    max_cfg_scale: float = 20.0
    
    # 枚举约束
    supported_aspect_ratios: list[str] = field(default_factory=lambda: ["1:1"])
    supported_samplers: list[str] = field(default_factory=list)
    
    # 质量声明
    estimated_cost_per_image: float = 0.0       # USD
    average_generation_time_ms: int = 0
```

**前端使用**：

```typescript
// 前端根据 capability 动态禁用不适用的选项
function ModelConfigPanel({ modelId }: { modelId: string }) {
  const { data: capability } = useQuery(['model-capability', modelId], 
    () => api.getModelCapability(modelId));
  
  return (
    <div>
      <ModelSelector />
      
      {/* 根据 capability 动态显示/隐藏控件 */}
      {capability.supports_ip_adapter && (
        <IPAdapterConfig maxWeight={1.0} />
      )}
      {capability.supports_controlnet && (
        <ControlNetConfig maxWeight={1.0} />
      )}
      
      <Select label="分辨率" options={
        capability.supported_aspect_ratios.map(r => ({ value: r, label: r }))
      } />
      
      <Slider label="Steps" max={capability.max_steps} />
    </div>
  );
}
```

---

## 11. 评分模块标准化 ⭐

### 11.1 ScoreThreshold — 可配置的评分阈值

```typescript
interface ScoreThreshold {
  // 每个维度的最低阈值 + 对应的动作
  thresholds: {
    faceSimilarity: {
      min: number;              // 0.7
      action: 'retry_with_higher_weight' | 'retry' | 'warn';
      actionConfig?: Record<string, any>;
    };
    aestheticScore: {
      min: number;              // 5.0
      action: 'retry' | 'warn' | 'ignore';
    };
    styleMatch: {
      min: number;              // 0.6
      action: 'retry_with_enhanced_prompt' | 'retry' | 'warn';
    };
    compositionMatch: {
      min: number;              // 0.5
      action: 'retry_with_higher_controlnet' | 'warn';
    };
  };
  
  // 全局策略
  overallMinScore: number;     // 60 (百分制)
  rejectIfBelow: boolean;      // true = 自动拒绝不合格结果
  keepBestOfAttempts: boolean; // true = 即使全部不达标，也返回最好的
}

// 与 RetryStrategy 集成
function shouldRetry(score: GenerationScore, threshold: ScoreThreshold): boolean {
  if (score.faceSimilarity < threshold.thresholds.faceSimilarity.min) return true;
  if (score.aestheticScore < threshold.thresholds.aestheticScore.min) return true;
  if (score.styleMatch < threshold.thresholds.styleMatch.min) return true;
  if (score.overallScore < threshold.overallMinScore) return true;
  return false;
}

function getRetryAction(score: GenerationScore, threshold: ScoreThreshold): RetryAction {
  if (score.faceSimilarity < threshold.thresholds.faceSimilarity.min) {
    return { type: 'increase_ip_adapter_weight', increment: 0.1 };
  }
  if (score.compositionMatch < threshold.thresholds.compositionMatch.min) {
    return { type: 'increase_controlnet_weight', increment: 0.1 };
  }
  if (score.styleMatch < threshold.thresholds.styleMatch.min) {
    return { type: 'enhance_prompt', append: ', highly detailed, professional lighting' };
  }
  return { type: 'simple_retry' };
}
```

---

## 12. Asset 存储策略 ⭐

### 12.1 存储架构

```
生成素材存储三层结构：

┌─────────────────────────────────────────┐
│                 CDN 层                    │
│  CloudFront / Cloudflare                │
│  - 缓存热门素材                           │
│  - 全球加速                               │
│  - URL 签名 24h 有效期                    │
└──────────────────┬──────────────────────┘
                   │
┌──────────────────▼──────────────────────┐
│              对象存储层                    │
│  S3 (生产) / MinIO (本地开发)             │
│  - 原图/原视频                            │
│  - 缩略图 (自动生成)                      │
│  - 中间产物 (preview images)              │
│  - 按 projectId/workflowId/ 组织         │
└──────────────────┬──────────────────────┘
                   │
┌──────────────────▼──────────────────────┐
│              本地缓存层 (可选)             │
│  - Worker 本地磁盘缓存最近 N 个资产         │
│  - 减少 S3 重复下载                       │
└─────────────────────────────────────────┘
```

### 12.2 Prisma Schema 更新

```prisma
model Asset {
  id               String   @id @default(uuid())
  type             String   // image | video | script | style_profile | depth_map
  
  // ⭐ 存储信息
  storageType      String   @default("s3")  // "s3" | "local"
  bucket           String                   // S3 bucket 名
  key              String                   // S3 object key，如 "projects/p1/wf_w1/node_n1/output.png"
  cdnUrl           String?                  // CDN 加速 URL
  originalUrl      String                   // S3 原始 URL（备用）
  
  thumbnailUrl     String?
  thumbnailKey     String?                  // 缩略图 S3 key
  
  // 内容标识
  contentHash      String                   // SHA-256，用于缓存键和去重
  
  // 溯源数据
  sourceNodeId     String
  sourceWorkflowId String
  generationParams Json
  
  // 版本
  version          Int      @default(1)
  parentAssetId    String?
  
  // 元数据
  width            Int?
  height           Int?
  duration         Float?
  format           String
  sizeKB           Int
  tags             String[]
  
  // 血缘
  parentRelations  AssetRelation[] @relation("ParentRelation")
  childRelations   AssetRelation[] @relation("ChildRelation")
  
  createdAt        DateTime @default(now())

  @@index([sourceWorkflowId])
  @@index([sourceNodeId])
  @@index([contentHash])
}
```

### 12.3 存储路径规范

```
S3 Key 格式：
  projects/{projectId}/workflows/{workflowId}/nodes/{nodeId}/{assetId}.{ext}
  
示例：
  projects/proj_abc/workflows/wf_001/nodes/node_img3/a1b2c3d4.png
  projects/proj_abc/workflows/wf_001/nodes/node_img3/a1b2c3d4_thumb.webp

CDN URL 格式（签名）：
  https://cdn.cineflow.app/projects/proj_abc/workflows/wf_001/nodes/node_img3/a1b2c3d4.png
      ?Expires=1740787200&Signature=xxx&Key-Pair-Id=xxx
```

### 12.4 生命周期管理

```python
# ai-executor/storage/s3_client.py

class StorageManager:
    def __init__(self, s3_client, cdn_domain: str):
        self.s3 = s3_client
        self.cdn = cdn_domain
    
    async def upload_asset(self, file_path: str, asset: Asset) -> str:
        """上传文件 → 返回 CDN URL"""
        key = f"projects/{asset.projectId}/workflows/{asset.sourceWorkflowId}/nodes/{asset.sourceNodeId}/{asset.id}.{asset.format}"
        
        with open(file_path, 'rb') as f:
            await self.s3.upload_fileobj(f, asset.bucket, key)
        
        cdn_url = f"https://{self.cdn}/{key}"
        signed_url = self._sign_url(cdn_url, ttl_hours=24)
        
        return signed_url
    
    async def generate_thumbnail(self, image_url: str, asset: Asset) -> str:
        """生成 WebP 缩略图 → 上传到 S3 → 返回 CDN URL"""
        thumb = await self._resize_image(image_url, width=400, format='webp')
        thumb_key = asset.key.replace(f'.{asset.format}', '_thumb.webp')
        await self.s3.upload_fileobj(thumb, asset.bucket, thumb_key)
        return self._sign_url(f"https://{self.cdn}/{thumb_key}", ttl_hours=168)  # 7 天
    
    def get_signed_url(self, key: str, ttl_hours: int = 24) -> str:
        """生成临时签名 URL"""
        pass
    
    async def cleanup_old_assets(self, older_than_days: int = 90):
        """定期清理过期资产（P2 功能）"""
        pass
```

---

## 13. Workflow 版本化 ⭐

### 13.1 需求

- 回滚 workflow 到任意历史版本
- A/B 测试：同一输入用两个版本的 workflow 跑，对比结果
- 可复现生成：知道当时用的哪个版本的 workflow

### 13.2 数据模型

```prisma
model WorkflowVersion {
  id            String   @id @default(uuid())
  workflowId    String
  workflow      Workflow @relation(fields: [workflowId], references: [id])
  version       Int
  
  // 完整快照
  nodesSnapshot Json     // 当时的 WorkflowNode[]
  edgesSnapshot Json     // 当时的 WorkflowEdge[]
  name          String   // 版本名称，如 "v3 - 加入角色一致性"
  description   String?
  
  // 关联的执行记录
  executions    WorkflowExecution[]
  
  // 元数据
  createdAt     DateTime @default(now())
  createdBy     String?

  @@unique([workflowId, version])
  @@index([workflowId])
}

// Workflow 模型补充
model Workflow {
  // ... existing fields ...
  versions      WorkflowVersion[]
  currentVersion Int      @default(1)
}
```

### 13.3 版本创建与回滚

```typescript
// NestJS WorkflowService

async createVersion(workflowId: string, name?: string): Promise<WorkflowVersion> {
  const workflow = await this.prisma.workflow.findUnique({
    where: { id: workflowId }
  });
  
  const latestVersion = await this.prisma.workflowVersion.findFirst({
    where: { workflowId },
    orderBy: { version: 'desc' }
  });
  
  const newVersion = latestVersion ? latestVersion.version + 1 : 1;
  
  return this.prisma.workflowVersion.create({
    data: {
      workflowId,
      version: newVersion,
      nodesSnapshot: workflow.nodes,
      edgesSnapshot: workflow.edges,
      name: name || `Version ${newVersion}`,
      createdBy: 'user', // TODO: auth
    }
  });
}

async rollback(workflowId: string, targetVersion: number): Promise<Workflow> {
  const version = await this.prisma.workflowVersion.findUnique({
    where: { workflowId_version: { workflowId, version: targetVersion } }
  });
  
  if (!version) throw new NotFoundException('Version not found');
  
  // 先保存当前状态为新版本
  await this.createVersion(workflowId, `Auto-saved before rollback to v${targetVersion}`);
  
  // 回滚
  return this.prisma.workflow.update({
    where: { id: workflowId },
    data: {
      nodes: version.nodesSnapshot,
      edges: version.edgesSnapshot,
      currentVersion: targetVersion,
    }
  });
}

// A/B 测试：用两个版本分别执行，对比结果
async abTest(workflowId: string, versionA: number, versionB: number) {
  const workflowA = await this.rollback(workflowId, versionA); // 临时回滚
  const resultA = await this.execute(workflowA.id);
  
  const workflowB = await this.rollback(workflowId, versionB);
  const resultB = await this.execute(workflowB.id);
  
  return { versionA: resultA, versionB: resultB, comparison: this.compareResults(resultA, resultB) };
}
```

---

## 14. 数据流总结

### 8.1 端到端数据流

```
用户操作                    NestJS                     BullMQ/Redis            Python AI Executor        外部AI
─────────                  ──────                     ───────────             ─────────────────        ──────
点击「运行」 ──REST──→  WorkflowOrchestrator
                          │
                          ├─ 加载 WorkflowDef (PG)
                          ├─ 拓扑排序
                          ├─ 创建 WorkflowExecution (PG)
                          ├─ 创建 BullMQ Job ──→ [Redis Queue] ──→ Worker
                          │                                            │
                          │                                    gRPC call │
                          │                                            ▼
                          │                                    DAG Runner
                          │                                      │
                          │                                      ├─ NodeExecutor.execute()
                          │                                      │   ├─ CacheManager.get()
                          │                                      │   │   └─ [Redis] 查询 NodeCache
                          │                                      │   ├─ ConsistencyEngine.inject()
                          │                                      │   ├─ Adapter.generate() ──HTTP──→ Flux/Runway API
                          │                                      │   ├─ ScoringEngine.evaluate()
                          │                                      │   ├─ SnapshotManager.save() → [PG]
                          │                                      │   └─ CacheManager.write() → [Redis]
                          │                                      │
                          │                                      └─ 返回 NodeResult
                          │                                            │
                          │←─────────── gRPC response ───────────────┘
                          │
                          ├─ 更新 WorkflowExecution.nodeStates (PG)
                          ├─ 保存 Asset + AssetRelation (PG)
                          ├─ 保存 PromptVersion (PG)
                          ├─ WebSocket push → node:completed → Frontend
                          │
                          ├─ 检查下游 → 下一层 Job 入队
                          │
                          └─ 全部完成 → WebSocket push → workflow:completed
```

---

## 15. 技术选型理由总结

| 技术 | 选型理由 |
|------|---------|
| **NestJS** (后端) | 成熟的 Node.js 企业框架，内置 DI/IoC、模块化、WebSocket、BullMQ 集成。TypeScript 全栈类型安全 |
| **Python FastAPI** (AI 层) | AI SDK 全部 Python first。FastAPI 性能优秀，原生 async。同时提供 gRPC server |
| **gRPC** (服务间通信) | protobuf 强类型，双向流，<1ms 延迟。比 REST 更适合高频小消息的场景（节点状态推送） |
| **BullMQ** (任务队列) | 基于 Redis，重试/延迟/优先级/进度上报开箱即用。NestJS @nestjs/bullmq 深度集成 |
| **Prisma** (ORM) | 类型安全的数据库访问，自动生成 TS 类型。Schema-first 开发，migration 管理成熟 |
| **React Flow** (节点编辑器) | 最成熟的开源 React 节点编辑器。内置拖拽/连线/缩放/小地图。支持自定义节点渲染 |
| **Zustand** (状态管理) | 轻量，无 boilerplate，支持中间件，性能优于 Redux。适合编辑器场景的高频状态更新 |
| **PostgreSQL** (主库) | 支持 JSON 列（WorkflowDefinition 的 nodes/edges）、ACID 事务、成熟的 ORM 生态 |
| **Redis** (缓存+队列) | BullMQ 的唯一依赖。同时做 NodeCache 热数据层、session、限流 |
| **MinIO / S3** (对象存储) | 生成素材是二进制大文件，不适合存 PG。MinIO 本地开发，S3 生产 |

---

> **下一步 (Sprint 0)**：项目脚手架搭建 — monorepo 结构（NestJS + Python + Next.js）+ 共享类型包 + Docker Compose 本地开发环境。
