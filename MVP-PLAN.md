# CineFlow MVP 开发计划

| 字段 | 内容 |
|------|------|
| 目标 | 剧本 → 分镜 → 图片 → 视频（单镜头），端到端可运行 |
| 周期 | 6 周 |
| 团队 | 1-2 人全栈 |
| 日期 | 2026-05-03 |

---

## MVP 范围界定

**做**：
- 手动分镜输入（Script Input 节点）
- 单模型图片生成（Flux，后续可换）
- 单模型视频生成（Runway，后续可换）
- 单角色面容一致性（IP-Adapter）
- 节点式工作流编辑器（4 核心节点 + 画布）
- DAG 执行 + NodeCache
- 异步任务队列（BullMQ）
- WebSocket 实时状态推送
- Prompt 模板 + 版本管理
- 结果评分 + 自动重试

**不做**：
- LLM 自动剧本解析
- 多模型切换 UI
- 多角色一致性
- 场景一致性（ControlNet Depth）
- 视频多镜头拼接
- 子工作流
- 用户登录（MVP 用单用户模式）
- 多人协作

---

## 第 1 周：脚手架 + 数据库 + 「能跑起来」

**目标**：`docker compose up` → 三个服务全启动 → `POST /api/workflows` 返回 201。

### 任务

| 天 | 任务 | 产出 |
|----|------|------|
| 1-2 | Monorepo 初始化：`packages/backend` (NestJS) + `packages/frontend` (Next.js) + `packages/shared` (类型)。Docker Compose：PostgreSQL + Redis + MinIO | `pnpm dev` 三服务启动 |
| 3-4 | Prisma Schema 迁移：users, projects, workflows, workflow_nodes, workflow_edges, assets, characters, scenes, shots 核心表。Seed 脚本插入测试数据 | `prisma migrate dev` + 测试数据可查 |
| 5 | NestJS 模块骨架：WorkflowModule, ProjectModule, AssetModule。`GET/POST /api/workflows` 可调用 | curl 创建/查询 workflow |
| 6-7 | Next.js App Router 骨架 + 空工作流编辑器页面 (`/projects/[:id]/workflows/[:id]`) | 浏览器看到空白编辑器页面 |

### 可运行成果

```bash
docker compose up            # PG + Redis + MinIO 启动
cd packages/backend && pnpm dev   # API 在 :3001
cd packages/frontend && pnpm dev  # 前端在 :3000

curl -X POST http://localhost:3001/api/workflows \
  -H "Content-Type: application/json" \
  -d '{"projectId":"proj_test","name":"Test Pipeline"}'
# → 201 { "id": "wf_xxx", "name": "Test Pipeline" }
```

### ⚠️ 风险

- Prisma + NestJS 版本兼容（用固定版本号）
- Docker 网络配置（确保三服务互通）

### 🔧 W1 关键补充：Execution Schema 先行定义

```typescript
// packages/shared/src/schemas/execution.ts
// ⭐ 在 W1 就定义好，W2-W3 全部依赖此契约

export const NODE_STATES = ['pending', 'queued', 'running', 'completed', 'failed', 'retrying', 'skipped', 'cancelled'] as const;
export type NodeState = typeof NODE_STATES[number];

export interface NodeExecutionSchema {
  nodeType: 'ai' | 'mock' | 'transform' | 'input';
  inputSchema: Record<string, any>;    // 入参 JSON Schema
  outputSchema: Record<string, any>;   // 出参 JSON Schema
  timeout: number;                      // ms，默认 120000
  retry: number;                        // 最大重试次数
  isIdempotent: boolean;               // 是否支持幂等重试
}
```

---

## 第 2 周：工作流引擎 + 「DAG 能跑」

**目标**：定义一个 3 节点 DAG（Script → Image → Video），`POST /execute` → 所有节点状态推进到 `completed`（Mock 模式，不真调 AI）。

### 任务

| 天 | 任务 | 产出 |
|----|------|------|
| 1-2 | `dag.util.ts`：`topologicalSort()` + `resolveUpstream()` + 单元测试（3 节点 / 10 节点 / 环检测） | `npm test` 全绿 |
| 3-4 | `WorkflowOrchestrator`：DB 驱动 + `enqueueRunnableNodes()` + `resume()` | 从 DB 查状态驱动执行 |
| 5 | `MockImageProvider` + `MockVideoProvider`：返回占位图/视频 URL + 模拟延迟 + 模拟评分 | Provider 注册到 Registry |
| 6 | `NodeExecutor`：查缓存 → 调 Mock Provider → 评分 → 存快照 → 回调 Orchestrator | 单节点 execute 返回结果 |
| 7 | 集成测试：创建 3 节点 workflow → execute → 所有 node_executions status=completed | 端到端 DAG 跑通 |

### 可运行成果

```bash
# 1. 通过 API 创建一个 Script→Image→Video 的 workflow
# 2. POST /api/workflows/:id/execute
# 3. 轮询 GET /api/executions/:id
# → 所有 3 个节点 status = "completed"
# → assets 表多了 2 条记录（1 张占位图 + 1 段占位视频）
# → asset_relations 表记录了 generated_from 关系
```

### ⚠️ 风险

- **拓扑排序边界情况**：空图、单节点、多层、并行层。必须写够单元测试
- **Orchestrator 无状态正确性**：用集成测试验证 `resume()` 断点恢复

### 🔧 W2 关键补充：状态机中心化

**真正风险**不是拓扑排序，是 W2 不统一状态模型 → W3 前端/后端/队列三方状态不一致 → WebSocket UI 抖动。

```typescript
// ⭐ W2 必须定义统一状态机，所有模块引用同一个枚举

// packages/shared/src/state-machine.ts
export const NODE_STATE_TRANSITIONS: Record<NodeState, NodeState[]> = {
  pending:   ['queued', 'skipped'],
  queued:    ['running', 'cancelled'],
  running:   ['completed', 'failed', 'cancelled'],
  completed: [],                          // 终态
  failed:    ['retrying'],
  retrying:  ['queued'],                  // 重新入队
  skipped:   [],
  cancelled: [],
};

export function canTransition(from: NodeState, to: NodeState): boolean {
  return NODE_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

// NodeExecution 状态变更必须经过此函数
// if (!canTransition(current, next)) throw new InvalidStateTransitionError(...)
```

---

## 第 3 周：任务队列 + WebSocket + 「异步执行 + 实时状态」

**目标**：执行 workflow → BullMQ 异步处理 → WebSocket 实时推送进度 → 前端能看到节点状态变化。

### 任务

| 天 | 任务 | 产出 |
|----|------|------|
| 1-2 | BullMQ 集成：`AiTaskQueueService` + `AiTaskProcessor`（单队列，Mock 模式） | Worker 消费 Job，回调 Orchestrator |
| 3-4 | `ExecutionGateway` (WebSocket)：10 种事件 + 订阅粒度过滤 + 事件序列号 | `wscat` 连接收事件 |
| 5-6 | 前端 WebSocket 集成：`useExecutionWS` hook + `useExecutionStore` → 节点变色 | 前端看到节点 queued(黄)→running(蓝)→completed(绿) |
| 7 | Snapshot 恢复：`GET /executions/:id/snapshot` → WS 重连后从 lastSequence 续订 | 刷新页面不丢状态 |

### 可运行成果

```bash
# 1. POST /execute → 202 { executionId }
# 2. ws://localhost:3001/ws/execution → subscribe
# 3. 接收事件序列：
#    node:state (queued) → node:state (running) → node:progress (0.3)
#    → node:completed (result + score) → ... → workflow:completed
# 4. 刷新页面 → GET /snapshot → 恢复 → 继续收增量
```

### ⚠️ 风险

- **BullMQ 与 NestJS 生命周期**：`@Processor` 必须在 Module 中正确注册，否则 Worker 不启动
- **WebSocket 鉴权**：MVP 可用简单的 token query param，但要预留 JWT 中间件位置
- ⭐ **事件风暴**：BullMQ retry → job repeat event → double emit → UI flicker（黄→蓝→黄→蓝）

### 🔧 W3 关键补充：Event Bus + 事件去重

**真正风险**不是 WebSocket 连接，是 BullMQ + NestJS 产生事件重复 + 前端状态乱序。

```typescript
// ⭐ 架构：不直接 WS push，中间加 EventBus 层
// BullMQ Worker → EventBus → Deduplicator → WebSocket Gateway → Frontend

// 事件去重键
const eventDedupKey = `${nodeExecutionId}:${state}:${attempt}`;

class EventDeduplicator {
  private processed = new Set<string>(); // 或 Redis SET

  shouldProcess(event: NodeStateEvent): boolean {
    const key = `${event.nodeExecutionId}:${event.state}:${event.attempt}`;
    if (this.processed.has(key)) return false;
    this.processed.add(key);
    return true;
  }
}
```

---

## 第 4 周：工作流编辑器 + 「前端能搭管线」

**目标**：React Flow 画布 → 拖入 4 种节点 → 连线 → 配置参数 → 保存 → 加载。

### 任务

| 天 | 任务 | 产出 |
|----|------|------|
| 1-2 | React Flow 集成：`WorkflowEditor` + `Canvas` + 自定义节点（Script/Image/Video/Consistency） | 画布可拖拽、缩放、选中节点 |
| 3 | `NodePalette`：左侧可拖拽节点库（4 个节点类型，drag → drop 到画布） | 拖入节点到画布 |
| 4-5 | 连线系统：端口渲染 + `onConnect` 校验（类型匹配 + DAG 防环） + 状态边样式 | 节点间可连线，非法连接被拦截 |
| 6 | `PropertiesPanel`：Schema 驱动表单。点击 Image Gen 节点 → 右侧显示 prompt/model/seed/steps 控件 | 改参数 → 保存 → 重新加载参数还在 |
| 7 | `Toolbar`：Save 按钮（`PUT /api/workflows/:id`）+ Run 按钮（`POST /execute`） | 保存/加载/执行全链路 |

### 可运行成果

```
浏览器操作：
1. 打开 /projects/proj_test/workflows/wf_test
2. 从左侧 NodePalette 拖入 Script Input → Image Gen → Video Gen
3. 连线：Script.out → Image.in_script, Image.out → Video.in_image
4. 点击 Image Gen → 右侧配置 prompt="A warrior in the rain", model="mock-image-v1"
5. 点击 Save → 刷新页面 → 节点和参数仍在
6. 点击 Run → 节点开始变色（蓝 → 绿）→ Video Gen 完成后显示结果
```

### ⚠️ 风险

- **React Flow 渲染性能**：使用 `nodesMap` + `shallow` selector，从第一周就用节点级订阅
- **自定义节点复杂**：BaseNode 抽象要做好，否则 4 个节点类型会产生大量重复代码

### 🔧 W4 关键补充：3 个必须的性能优化

```
① debounce node update: 拖拽节点时每 16ms 才更新一次 Zustand（否则拖拽卡）
② local DAG cache: edges/nodes 变更只 diff，不全量 re-render
③ optimistic save: Ctrl+S 立即更新 UI → 后台异步 PUT，失败才回滚
```

---

## 第 5 周：真实 AI 接入 + 「端到端生成真实图片」

**目标**：Mock Provider → 真实 Flux API。`Run` → 真的调 AI → 返回真实图片/视频 → 前端展示。

### 任务

| 天 | 任务 | 产出 |
|----|------|------|
| 1-2 | `FluxProvider` 实现：翻译 UnifiedInput → Flux API → 下载图片 → 上传 S3 | 调 Flux API 返回真实图片 URL |
| 3 | `RunwayProvider` 实现：上传起始帧 → 轮询 → 下载视频 → 上传 S3 | 调 Runway 返回真实视频 |
| 4 | Prompt 模板系统：`PromptTemplate` CRUD + 变量替换 + 前端模板选择器 | 选模板 → 填 3 个变量 → 渲染出完整 prompt |
| 5-6 | 前端集成：Prompt 模板选择器 + 变量填入 UI + 保存/加载全链路 | 前端可选模板、填入变量、保存加载 |
| 7 | 端到端测试：创建一个真实 workflow → Run → 等待 2 分钟 → 看到真图真视频 | 全链路打穿 |

### 可运行成果

```
1. 创建工作流：Script(手动分镜) → Image(Flux) → Video(Runway)
2. 配置 Prompt 模板 + 参考图
3. 点击 Run → 等待 → 真实 AI 生成的图片 + 视频出现在资产面板
4. 图片附带 Prompt 版本历史
5. 视频来自图片的图生视频
```

### ⚠️ 风险

- **API Key 安全**：Flux/Runway Key 存环境变量，前端不可见
- **Runway 轮询时长**：可能 60-120s，BullMQ job timeout ≥ 180s
- ⭐ **真正风险：成本爆炸 + latency 不可控**：单次 10-90s，并发直接炸 cost，用户体验卡死 DAG

### 🔧 W5 关键补充：Async Job Abstraction + Provider 层

```
不是直接调 AI → 是 submit() → poll() → callback()

NodeExecutor {
  submit()    → 入队，立即返回 taskId
  poll()      → 查状态（不阻塞 DAG）
  callback()  → 完成后推进下游
  fallback()  → 主模型挂了自动切 mock/备选
}
```

所有 Provider 实现统一接口（已设计在 MODEL-PROVIDER.md），支持 MockProvider / FluxProvider / RunwayProvider 热插拔。W5 只做 Flux + Runway + Mock fallback。

---

## 第 6 周：面容一致性 + 结果评分 + QuickPanel + Bug 修复

**目标**：角色面容一致性（IP-Adapter，ONLY face）可工作 + 结果评分（InsightFace + CLIP）+ QuickPanel 快速调参 + 稳定性和体验打磨。

### 任务

| 天 | 任务 | 产出 |
|----|------|------|
| 1-2 | IP-Adapter face consistency（ONLY face，ControlNet Depth 场景一致性定为 P1，不在 MVP 范围内）：`ComfyUIProvider`（如果需要）或 Flux prompt 工程降级。同一角色 3 张不同构图图片 → 面容相似度 > 0.85 | 一致性 Demo 可演 |
| 3-4 | 结果评分：`InsightFace` + `CLIP` 评分服务（Python executor 侧）。生成图片附带面容相似度 + 美学评分 | 图片卡片上显示 ★ 7.8 + 面容分 0.92 |
| 5 | `QuickPanel`：双击节点浮出 → prompt/seed 快速编辑 → 一键 Regenerate → 历史版本回滚 | 调参体验对标 MJ |
| 6 | NodeCache 验证：同一参数重新执行 → 缓存命中 → 零 API 调用 + 即时返回 | 缓存标记 "⚡ Cached" |
| 7 | Bug bash + 边界情况修复 + README + Demo 视频录制 | 可演示的 MVP |

### 可运行成果

```
一致性 Demo：
1. 用同一张角色参考图生成 3 张不同构图的图片
2. 3 张图片中面容相似度均 > 0.85（IP-Adapter face consistency ONLY，不涉及场景一致性）
3. 关闭一致性 → 重新生成 → 面容漂移明显（对比效果）

评分 Demo：
1. InsightFace 计算生成图片与参考图的面容相似度
2. CLIP 计算生成图片的美学/构图评分
3. 图片卡片上显示合并评分（★ 7.8 + 面容分 0.92）

QuickPanel Demo：
1. 双击 Image Gen 节点 → QuickPanel 浮出
2. 改 prompt → 点 🔄 Regenerate → 新图出现
3. 查看历史版本 → 点 v1 Rollback → 恢复到旧 prompt → 重新生成
```

### ⚠️ 风险

- **IP-Adapter face consistency 需要 ComfyUI**：Flux 不支持原生 IP-Adapter。MVP 可能需要 `ComfyUIProvider` 或接受「prompt 工程降级」。ControlNet Depth（场景一致性）定为 P1，不在 MVP 范围内
- **QuickPanel 状态同步**：确保 QuickPanel 参数同步到 PropertiesPanel 和 Zustand store
- **评分 Python executor 部署**：InsightFace + CLIP 需 Python 环境，考虑容器化或独立微服务

### 🔧 W6 关键补充：Identity Cache Layer + Scoring Cache

每次生成都重新提取 face embedding → 成本高 + 累积 drift。应缓存 `character_id → embedding_store`。

```typescript
// IdentityCache: 角色第一次生成时提取 embedding → 后续直接复用
// character_id → { face_embedding: float[], created_at, source_asset_id }
// 后续 IP-Adapter 注入直接用缓存的 embedding，不再重新提取

// ScoringCache: InsightFace + CLIP 评分结果缓存
// asset_id → { face_similarity: number, aesthetic_score: number, cached_at }
// 同一个 asset 多次请求评分时命中缓存，避免重复计算
```

---

## 风险总览

| 风险 | 严重程度 | 影响周 | 缓解措施 |
|------|---------|--------|---------|
| Flask/ComfyUI 本地部署复杂 | 🔴 高 | W5-6 | W2 提前调研，准备 Docker 化 ComfyUI |
| Runway API 限流/不稳定 | 🟡 中 | W5 | 准备 Kling 作为 fallback |
| React Flow 大数据量性能 | 🟡 中 | W4 | W1 就用 nodesMap + shallow |
| BullMQ + NestJS 集成坑 | 🟡 中 | W3 | W1 建一个独立 BullMQ POC |
| API 费用失控 | 🟡 中 | W5 | W5 加 hard limit + 告警 |
| 类型共享（shared 包）版本漂移 | 🟢 低 | W1 | 用 pnpm workspace protocol |

---

## 时间线总览

```
Week 1 ──── Week 2 ──── Week 3 ──── Week 4 ──── Week 5 ──── Week 6
  │           │           │           │           │           │
  │ 脚手架     │ DAG引擎    │ 队列+WS    │ 前端编辑器  │ 真实AI接入  │ 面容一致+评分
  │ +DB+API   │ +Mock跑通  │ +实时推送  │ +拖拽连线  │ Flux+Runway│ +QuickPanel
  │           │           │           │           │ +模板      │ +打磨
  │           │           │           │           │           │
  ▼           ▼           ▼           ▼           ▼           ▼
 docker up   3节点DAG    WS推送     拖拽+连线    真图真视频   面容一致
 POST 201    completed   节点变色    保存/加载    模板+版本    InsightFace
                                                           +CLIP评分
```

---

> **关键原则**：每周必须有可运行成果。Mock 先行，真实 AI 后置。前端和后端可并行但每周五对齐接口。
