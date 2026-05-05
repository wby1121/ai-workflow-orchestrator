# CineFlow 全文档审计报告

| 字段 | 内容 |
|------|------|
| 审计日期 | 2026-05-03 |
| 审计范围 | 9 份设计文档 + 1 份 MVP 计划 |
| 方法 | 5 个并行 Agent 交叉审查 + 人工合成 |
| 严重程度 | 🔴 Critical / 🟡 Major / 🟢 Minor |

---

## 一、关键发现总览

| # | 类别 | 严重度 | 问题 |
|---|------|--------|------|
| 1 | 架构矛盾 | 🔴 | ModelProvider 层位置分歧：TypeScript vs Python |
| 2 | 数据缺失 | 🔴 | DB 表缺 3 个字段（Orchestrator 写入但表没有） |
| 3 | 代码不完整 | 🔴 | WebSocket 缺 2 个关键 push 方法 |
| 4 | 运行时 bug | 🔴 | 前端 store 读取 API 响应路径错误 |
| 5 | 文档过时 | 🟡 | CONSISTENCY §6.2 伪代码用 v1.0 API |
| 6 | 未定义类型 | 🟡 | 10+ 个类型名在多处引用但无定义 |
| 7 | 端点缺失 | 🟡 | 6 个 API 端点无对应 controller |
| 8 | 设计分歧 | 🟡 | WS 事件 eventId：API.md 说 UUID，BACKEND 说自增整数 |
| 9 | P0 未覆盖 | 🟡 | 3 个 PRD P0 项无对应 MVP 周 |
| 10 | 时间风险 | 🟡 | W5 7 天内需完成 4+ 独立组件 |

---

## 二、逐项详解

### 🔴 1. ModelProvider 层位置矛盾

**问题**：`MODEL-PROVIDER.md` 设计 Provider 层在 TypeScript/NestJS 侧，Worker 直接调用 `modelRegistry.get('flux').generateImage()`。但 `ARCHITECTURE.md` 和 `BACKEND.md` 明确设计 Python 微服务做 AI 执行层，NestJS 通过 gRPC 调用。

```
MODEL-PROVIDER.md：  Worker → modelRegistry.get() → FluxProvider → HTTP → Flux API
ARCHITECTURE.md：     Worker → GrpcClientService → gRPC → Python Executor → FluxAdapter → HTTP → Flux API
```

这是**两个完全不同的架构路径**，不可共存。`GrpcClientService` 从未实例化 `ModelProvider` 接口。

**修复**：确认一个路径。推荐路径：ModelProvider 接口作为**契约定义**在 TypeScript 侧，但**实现**在 Python 侧。NestJS 的 gRPC 调用参数应翻译为 `UnifiedImageInput` 结构 → Python 侧的 `FluxAdapter` 实现 `ImageAdapter` 接口（Python 版 ModelProvider）。`MODEL-PROVIDER.md` 中的 TypeScript 实现（`FluxProvider` 等）改为接口文档 + Mock 实现说明。

---

### 🔴 2. DB 表缺少 Orchestrator 写入的字段

**问题**：BACKEND.md 的 Orchestrator 代码写入以下字段，但 DATABASE.md 的 SQL 建表语句中**不存在**：

| BACKEND.md 写入的字段 | 目标表 | DATABASE.md 有无 |
|------------------------|--------|-----------------|
| `layersSnapshot` | `workflow_executions` | ❌ 无此列 |
| `totalLayers` | `workflow_executions` | ❌ 无此列 |
| `inputParams` | `node_executions` | ❌ 只有 `extra_params` |
| `resolvedInputsSnapshot` | `node_executions` | ❌ 无此列 |

运行时会抛 Prisma 错误 `Unknown field`。

**修复**：DATABASE.md `workflow_executions` 加 `total_layers INT, layers_snapshot JSONB`。`node_executions` 加 `input_params JSONB, resolved_inputs_snapshot JSONB`。同步更新 Prisma schema。

---

### 🔴 3. WebSocket Gateway 缺 `node:progress` 和 `node:preview`

**问题**：`API.md` §3.3 定义了 `node:progress` 和 `node:preview` 事件。gRPC Bridge 确实收到了 Python 端推送的 `event.progress` 和 `event.preview`。但 `BACKEND.md` §7 的 `ExecutionGateway` **没有对应的 push 方法**——这些数据被丢弃了。

这意味着前端永远收不到进度条百分比和中间预览图。

**修复**：`ExecutionGateway` 加 `pushNodeProgress(executionId, nodeKey, percentage, stage)` 和 `pushNodePreview(executionId, nodeKey, url, step, totalSteps)`。gRPC Bridge 的 stream 处理中调用这两个方法。

---

### 🔴 4. 前端 store `loadWorkflow` 响应路径错误

**问题**：`FRONTEND.md` 中 `loadWorkflow`:
```typescript
const { nodes, edges, name } = response.data;  // ❌
```
但 API 返回格式是 `{ success: true, data: { id, nodes, edges, name } }`。

axios interceptor 只剥离了一层（`res.data` → `{ success, data }`），所以 `response.data` 是 `{ success, data }`，`response.data.nodes` 是 `undefined`。

**修复**：
```typescript
const { nodes, edges, name } = response.data.data;  // ✅
// 或让 interceptor 返回 res.data.data
```

---

### 🟡 5. CONSISTENCY.md §6.2 伪代码使用 v1.0 API

**问题**：CONSISTENCY §6.2（Workflow 集成）的 Python 伪代码引用 `weight_solver`、`consistency_engine`、`consistency_checker`——这些是 v1.0 的模块名。v2.0 已改为 `StrategyCompiler`、`ConditioningRouter`、`RePlanner`。

**修复**：更新伪代码为 v2.0 API。

---

### 🟡 6. 未定义类型清单

以下类型在多份文档中引用，但**无接口/类定义**：

| 类型名 | 引用位置 | 建议 |
|--------|---------|------|
| `ModelAdapter` | CONSISTENCY.md | 应等于 `ImageModelAdapter` (ARCHITECTURE.md) |
| `ScoringEngine` | CONSISTENCY.md, ARCHITECTURE.md | 需补充接口定义 |
| `ImageGenRequest` | BACKEND.md | 来自 gRPC proto，应标注为 proto 生成 |
| `VideoGenRequest` | BACKEND.md | 同上 |
| `ResolvedInputs` | BACKEND.md | 应直接定义接口 |
| `ComfyUIConfig` | MODEL-PROVIDER.md | 应定义 |
| `HttpClient` | MODEL-PROVIDER.md | 应等于 NestJS HttpService |
| `KlingProvider` | MODEL-PROVIDER.md | 应补充实现或标注为 P1 |

**修复**：在各自文档中补充定义，或标注来源（proto 生成 / NestJS 内置）。

---

### 🟡 7. 6 个 API 端点无对应 Controller

| API 端点 (API.md) | BACKEND.md 有无 Controller |
|--------------------|---------------------------|
| `GET/POST/PUT /api/consistency-profiles` | ❌ 无 |
| `POST /api/executions/:id/resume` | ❌ 无 |
| `POST /api/executions/:id/nodes/:key/retry` | ❌ 无 |
| `GET /api/models/:id/schema` | ❌ 无 |
| `GET /api/ai-tasks` | ❌ 无 |
| `POST /api/prompt-versions/:id/rollback` | ❌ 无 |

**修复**：在 BACKEND.md 目录结构中补充对应 controller，或标注为「W6 实现」。

---

### 🟡 8. WebSocket 事件 ID 设计分歧

| 文档 | eventId 定义 |
|------|-------------|
| API.md §3.3 | `eventId: string (UUID)` + 独立 `sequence: number` |
| BACKEND.md §7 | `eventId: ++this.globalSequence`（自增整数，无 sequence 字段） |

**修复**：统一为 API.md 的方案（UUID + sequence）。BACKEND gateway 改为 `eventId = uuid()`, `sequence = ++this.globalSequence`。

---

### 🟡 9. PRD P0 项未在 MVP-PLAN 分配具体周

| PRD P0 项 | MVP-PLAN 状态 |
|-----------|--------------|
| ControlNet Depth 场景一致性（3 维度之一） | 明确排除，但 PRD 要求 P0 |
| AITaskSnapshot | 未列出，虽然架构已设计 |
| Asset 浏览器 UI | 无专门前端任务 |

**建议**：PRD 将「场景一致性」降为 P1，或 W6 补充一个简化版 ControlNet Depth 注入。AITaskSnapshot 在 W2 的 NodeExecutor 中默认实现（已有伪代码）。Asset 浏览器在 W4 PropertiesPanel 中附带一个简易缩略图网格。

---

### 🟡 10. W5 时间风险

W5 计划 7 天内完成：Flux Provider + Runway Provider + Prompt 模板 CRUD 前后端 + 评分系统 + 端到端测试。

对于 1-2 人团队，评分系统（需 Docker 化的 Python 环境跑 InsightFace + CLIP）是最大的瓶颈。

**建议**：评分系统延迟到 W6，W5 只做「调用 Flux/Runway 出图 + 展示」。评分用 Mock 数据（`aestheticScore: 6-9 random`）先占位。

---

## 三、跨文档一致性总结

| 维度 | 评估 |
|------|------|
| 文档间引用完整性 | ✅ 所有交叉引用路径存在 |
| PRD → 实现覆盖 | ✅ 14/17 P0 项有对应设计 |
| API ↔ Backend 对齐 | ⚠️ 6 端点无 controller + WS 事件缺失 |
| DB ↔ Backend 对齐 | 🔴 4 字段缺失 |
| Frontend ↔ API 对齐 | 🔴 1 运行时路径错误 |
| Consistency ↔ Model Provider | ⚠️ 使用了不存在的 `ModelAdapter` 类型 |
| 总体可执行性 | ⚠️ 修复 4 个 red + 6 个 yellow 后可进入 Sprint 0 |

---

## 四、修复优先级

| 优先级 | 问题 | 预估工时 | 阻塞什么 |
|--------|------|---------|---------|
| **P0** | DB 补字段 | 30 min | W2 DAG 执行 |
| **P0** | 前端 loadWorkflow 路径 | 5 min | W4 编辑器加载 |
| **P0** | ModelProvider 架构统一 | 2h 文档 | W2-W5 所有 AI 接入 |
| **P0** | WS 补 progress/preview 方法 | 30 min | W3 WebSocket |
| **P1** | CONSISTENCY 伪代码更新 | 30 min | W6 实现 |
| **P1** | 补充未定义类型 | 1h | 代码编写 |
| **P1** | WS eventId 统一 | 15 min | W3 |
| **P1** | W5 评分延期到 W6 | - | W5 排期 |
| **P2** | 补 controller 列表 | 1h | P1+ |
