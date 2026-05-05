# CineFlow 前后端通信方案

| 字段 | 内容 |
|------|------|
| 文档版本 | v1.1 (WS Granularity + Recovery) |
| 协议 | REST (JSON) + WebSocket (Socket.IO) |
| Base URL | `http://localhost:3001/api` |
| WebSocket | `ws://localhost:3001/ws/execution` |
| 日期 | 2026-05-03 |
| 修订 | WS订阅粒度 / 事件幂等+sequence / Execute完整响应 / 取消语义 / CDN签名 / ModelSchema / 轮询策略 / Snapshot |

---

## 1. 约定

### 1.1 通用响应格式

```typescript
// 成功
{
  "success": true,
  "data": { ... },
  "meta": { "page": 1, "pageSize": 20, "total": 100 }
}

// 失败
{
  "success": false,
  "error": {
    "code": "WORKFLOW_NOT_FOUND",
    "message": "Workflow with id 'xxx' not found",
    "details": {}
  }
}
```

### 1.2 错误码

| HTTP | code | 说明 |
|------|------|------|
| 400 | `VALIDATION_ERROR` | 请求参数不合法 |
| 401 | `UNAUTHORIZED` | 未登录或 token 过期 |
| 403 | `FORBIDDEN` | 无权访问该资源 |
| 404 | `NOT_FOUND` | 资源不存在 |
| 409 | `CONFLICT` | 乐观锁冲突 / 重复操作 |
| 429 | `RATE_LIMITED` | 请求频率过高 |
| 500 | `INTERNAL_ERROR` | 服务端错误 |
| 502 | `AI_SERVICE_UNAVAILABLE` | AI 模型不可用 |

### 1.3 鉴权

```
Authorization: Bearer <jwt_token>
```

### 1.4 分页

```
GET /api/assets?page=1&pageSize=20&sortBy=createdAt&order=desc
```

---

## 2. REST API

### 2.1 Projects

```
GET    /api/projects                    # 列表
POST   /api/projects                    # 创建
GET    /api/projects/:id                # 详情
PUT    /api/projects/:id                # 更新
DELETE /api/projects/:id                # 软删除
```

<details>
<summary>POST /api/projects — 创建</summary>

```typescript
// Request
{
  "name": "My Short Film",
  "description": "A 3-minute AI-generated short film",
  "organizationId": "org_xxx"  // optional, defaults to user's default org
}

// Response 201
{
  "success": true,
  "data": {
    "id": "proj_abc123",
    "name": "My Short Film",
    "description": "A 3-minute AI-generated short film",
    "ownerId": "user_xyz",
    "status": "active",
    "workflowCount": 0,
    "assetCount": 0,
    "createdAt": "2026-05-03T10:00:00Z",
    "updatedAt": "2026-05-03T10:00:00Z"
  }
}
```
</details>

### 2.2 Workflows

```
GET    /api/projects/:projectId/workflows          # 列表（按项目）
GET    /api/workflows/:id                           # 详情（含 nodes + edges）
POST   /api/workflows                              # 创建
PUT    /api/workflows/:id                           # 更新（保存编辑）
DELETE /api/workflows/:id                           # 删除

# ⭐ 执行
POST   /api/workflows/:id/execute                   # 提交执行（异步）
POST   /api/workflows/:id/execute/cancel            # 取消执行

# 版本
GET    /api/workflows/:id/versions                  # 版本列表
POST   /api/workflows/:id/versions                  # 手动创建快照
POST   /api/workflows/:id/rollback/:version         # 回滚到指定版本
```

<details>
<summary>PUT /api/workflows/:id — 保存</summary>

```typescript
// Request
{
  "name": "Character Pipeline v2",
  "nodes": [
    {
      "nodeKey": "node_1714740001",
      "type": "image_gen",
      "label": "Character Portrait",
      "positionX": 100,
      "positionY": 200,
      "params": {
        "model": "flux-1.1-pro",
        "prompt": "{{character}} in cinematic lighting",
        "width": 1024,
        "height": 1024,
        "steps": 28,
        "cfgScale": 7.5
      },
      "inputPorts": [
        { "id": "node_1714740001_in_0", "label": "Character Ref", "type": "character", "direction": "input", "required": false }
      ],
      "outputPorts": [
        { "id": "node_1714740001_out_0", "label": "Image", "type": "image", "direction": "output", "required": false }
      ]
    }
  ],
  "edges": [
    {
      "sourceNodeKey": "node_1714740000",
      "sourcePortId": "node_1714740000_out_0",
      "targetNodeKey": "node_1714740001",
      "targetPortId": "node_1714740001_in_0"
    }
  ]
}

// Response 200
{
  "success": true,
  "data": {
    "id": "wf_abc",
    "name": "Character Pipeline v2",
    "version": 3,
    "updatedAt": "2026-05-03T10:05:00Z"
  }
}
```
</details>

### 2.3 Executions — ⭐ 核心

```
GET    /api/workflows/:id/executions                # 历史执行列表
GET    /api/executions/:id                          # 单次执行详情（含 nodeExecutions）
GET    /api/executions/:id/snapshot                 # ⭐ 快照（WS 重连恢复用）

# ⭐ 取消 & 恢复 — 明确语义
POST   /api/executions/:id/cancel                   # 取消整个执行
DELETE /api/executions/:id/nodes/:nodeKey           # 取消单个节点
POST   /api/executions/:id/nodes/:nodeKey/retry     # 重试单个失败节点
POST   /api/executions/:id/resume?mode=from_failed  # 恢复执行
```

**取消范围**：

| 端点 | 范围 | 效果 |
|------|------|------|
| `POST /executions/:id/cancel` | 整个 execution | 取消所有 queued/running 节点，标记 execution=cancelled |
| `DELETE /executions/:id/nodes/:nodeKey` | 单个节点 | 取消该节点的 queued/running，不影响其他节点 |

**恢复策略**（`?mode=`）：

| mode | 行为 |
|------|------|
| `from_failed` (默认) | 只重试 failed 节点，已完成的跳过，缓存命中的秒返 |
| `from_cache` | 全部节点先查缓存 → 未命中则执行 |
| `full_restart` | 清除所有节点状态，全部重新跑（不删缓存记录） |

```typescript
// POST /api/executions/:id/resume?mode=from_failed
// Response 200
{
  "success": true,
  "data": {
    "executionId": "exec_def456",    // 同一个 execution，不新建
    "resumedFrom": "from_failed",
    "nodesToRetry": 2,                // 有 2 个 failed 节点将被重试
    "nodesSkipped": 3,                // 3 个已完成节点，跳过
    "cachedNodes": 1,                 // 1 个节点命中缓存，零成本
    "wsChannel": "execution:exec_def456"
  }
}
```

<details>
<summary>POST /api/workflows/:id/execute — 提交执行</summary>

```typescript
// Request
{
  "options": {
    "failFast": true,        // 任意节点失败则停止
    "maxParallel": 5,        // 最大并行节点数
    "retryStrategy": {       // 可选：覆盖默认重试策略
      "maxRetries": 3,
      "degradeParams": true
    }
  }
}

// Response 202 (Accepted — 异步执行)
{
  "success": true,
  "data": {
    "executionId": "exec_def456",
    "workflowId": "wf_abc",
    "status": "running",
    "totalLayers": 3,
    "totalNodes": 5,

    // ⭐ v1.1：初始状态 — 前端可立即渲染节点执行状态
    "initialState": {
      "resumedFromCache": false,
      "cachedNodeCount": 0,
      "nodes": [
        {
          "nodeKey": "node_script_1",
          "nodeType": "script",
          "status": "queued",
          "layerIndex": 0
        },
        {
          "nodeKey": "node_img_1",
          "nodeType": "image_gen",
          "status": "pending",
          "layerIndex": 1
        }
      ]
    },

    // ⭐ 执行配置（前端据此展示选项）
    "config": {
      "failFast": true,
      "maxRetries": 3,
      "degradeParams": true
    },

    "startedAt": "2026-05-03T10:10:00Z",
    "wsChannel": "execution:exec_def456"
  }
}
```
</details>

<details>
<summary>GET /api/executions/:id — 执行详情</summary>

```typescript
// Response 200
{
  "success": true,
  "data": {
    "id": "exec_def456",
    "workflowId": "wf_abc",
    "status": "running",
    "totalLayers": 3,
    "totalNodes": 5,
    "totalCost": 0.12,
    "totalDurationMs": 0,
    "startedAt": "2026-05-03T10:10:00Z",
    "nodeExecutions": [
      {
        "id": "ne_001",
        "nodeKey": "node_script_1",
        "nodeType": "script",
        "status": "completed",
        "layerIndex": 0,
        "attempt": 1,
        "cacheHit": false,
        "inputParams": { "shots": [...] },
        "outputAssets": ["asset_img_001"],
        "outputMetadata": { "cost": 0, "durationMs": 12 },
        "startedAt": "2026-05-03T10:10:00Z",
        "completedAt": "2026-05-03T10:10:01Z",
        "durationMs": 1200
      },
      {
        "id": "ne_002",
        "nodeKey": "node_img_1",
        "nodeType": "image_gen",
        "status": "running",
        "layerIndex": 1,
        "attempt": 1,
        "inputParams": { "prompt": "...", "model": "flux-1.1-pro", "seed": 42 },
        "startedAt": "2026-05-03T10:10:02Z"
      }
    ]
  }
}
```
</details>

### 2.4 AI Tasks

```
GET    /api/ai-tasks                        # 列表（可按 execution/node/status 过滤）
GET    /api/ai-tasks/:id                    # 单任务详情（含 request/response 摘要）
```

<details>
<summary>GET /api/ai-tasks/:id</summary>

```typescript
// Response 200
{
  "success": true,
  "data": {
    "id": "task_ghi789",
    "nodeExecutionId": "ne_002",
    "taskType": "image_gen",
    "modelId": "flux-1.1-pro",
    "modelVersion": "1.1",
    "provider": "black-forest-labs",
    "status": "completed",
    "requestSummary": {
      "prompt": "A cinematic portrait of...",
      "model": "flux-1.1-pro",
      "resolution": "1024x1024"
    },
    "responseSummary": {
      "assetIds": ["asset_img_001"],
      "score": { "aestheticScore": 7.8, "faceSimilarity": 0.91, "overallScore": 78 }
    },
    "costUsd": 0.04,
    "durationMs": 8234,
    "attempt": 1,
    "isFallback": false,
    "createdAt": "2026-05-03T10:10:02Z",
    "completedAt": "2026-05-03T10:10:10Z"
  }
}
```
</details>

### 2.5 Assets

```
GET    /api/assets                          # 列表（可按 project/workflow/shot/type 过滤）
GET    /api/assets/:id                      # 详情 + CDN URLs
GET    /api/assets/:id/lineage              # 血缘图
GET    /api/assets/:id/download             # ⭐ 下载 → 302 → CDN 签名 URL
DELETE /api/assets/:id                      # 软删除
```

<details>
<summary>GET /api/assets/:id — CDN + 签名 URL</summary>

```typescript
// Response 200
{
  "success": true,
  "data": {
    "id": "asset_img_005",
    "type": "image",
    "storageType": "s3",
    "bucket": "cineflow-prod",
    "key": "projects/proj_abc/workflows/wf_001/nodes/node_img_3/asset_img_005.png",

    // ⭐ 多层 URL 策略
    "urls": {
      "cdn": "https://cdn.cineflow.app/.../asset_img_005.png",       // CDN 基础 URL（快，有缓存）
      "signed": "https://cdn.cineflow.app/.../asset_img_005.png?Expires=...&Signature=...", // 签名 URL（24h 有效）
      "original": "https://s3.amazonaws.com/cineflow-prod/.../asset_img_005.png"  // 原始 S3 URL（兜底）
    },
    "thumbnailUrl": "https://cdn.cineflow.app/.../asset_img_005_thumb.webp",

    "signatureExpiresAt": "2026-05-04T10:00:00Z",  // ⭐ 签名过期时间

    "width": 1920, "height": 1080, "format": "png", "fileSizeKb": 2456,
    "contentHash": "sha256:abc123...",
    "score": { "aestheticScore": 7.8, "faceSimilarity": 0.91, "overallScore": 78 },

    "createdAt": "2026-05-03T10:10:10Z"
  }
}
```
</details>

```typescript
// Response 200
{
  "success": true,
  "data": {
    "asset": {
      "id": "asset_img_005",
      "type": "image",
      "cdnUrl": "https://cdn.cineflow.app/projects/.../img_005.png",
      "thumbnailUrl": "https://cdn.cineflow.app/.../img_005_thumb.webp",
      "width": 1920, "height": 1080, "format": "png"
    },
    "upstreamChain": [
      { "parentAssetId": "asset_depth_001", "childAssetId": "asset_img_005", "relationType": "depth_map_of" },
      { "parentAssetId": "asset_img_001", "childAssetId": "asset_img_005", "relationType": "ip_adapter_of" },
      { "parentAssetId": "asset_img_003", "childAssetId": "asset_img_005", "relationType": "reference_of" }
    ],
    "downstreamImpact": [
      { "childAssetId": "asset_vid_001", "relationType": "generated_from" }
    ],
    "lineageTree": {
      "nodes": [
        { "assetId": "asset_depth_001", "assetType": "depth_map", "depth": 0 },
        { "assetId": "asset_img_001", "assetType": "image", "depth": 0 },
        { "assetId": "asset_img_003", "assetType": "image", "depth": 0 },
        { "assetId": "asset_img_005", "assetType": "image", "depth": 1 },
        { "assetId": "asset_vid_001", "assetType": "video", "depth": 2 }
      ],
      "edges": [
        { "from": "asset_depth_001", "to": "asset_img_005", "relationType": "depth_map_of" },
        { "from": "asset_img_001", "to": "asset_img_005", "relationType": "ip_adapter_of" },
        { "from": "asset_img_003", "to": "asset_img_005", "relationType": "reference_of" },
        { "from": "asset_img_005", "to": "asset_vid_001", "relationType": "generated_from" }
      ]
    }
  }
}
```
</details>

### 2.6 Prompt Templates & Versions

```
GET    /api/prompt-templates                # 列表（可按 category 过滤）
POST   /api/prompt-templates                # 创建模板
PUT    /api/prompt-templates/:id            # 更新模板

GET    /api/prompt-versions                 # 版本列表（?nodeExecutionId=xxx）
POST   /api/prompt-versions/:id/rollback    # 回滚 → 重新执行该节点
```

<details>
<summary>POST /api/prompt-templates</summary>

```typescript
// Request
{
  "name": "Cinematic Character Close-up",
  "category": "character",
  "template": "Close-up portrait of {{character}}, {{expression}} expression, {{scene}} background, cinematic lighting, anamorphic lens, shallow depth of field f/2.8",
  "negativeTemplate": "blurry, low quality, deformed face, extra fingers, watermark, text",
  "variables": [
    {
      "name": "character",
      "type": "text",
      "label": "Role Description",
      "autoFillFrom": { "source": "upstream_node", "path": "character.description" }
    },
    {
      "name": "expression",
      "type": "select",
      "label": "Expression",
      "options": [
        { "label": "Neutral", "value": "neutral" },
        { "label": "Smiling", "value": "smiling" },
        { "label": "Sad", "value": "sad" }
      ]
    },
    {
      "name": "scene",
      "type": "text",
      "label": "Scene Description"
    }
  ],
  "tags": ["cinematic", "portrait", "character"]
}

// Response 201
{ "success": true, "data": { "id": "tmpl_xyz", "name": "Cinematic Character Close-up", ... } }
```
</details>

### 2.7 Models

```
GET    /api/models                          # 列出所有可用模型
GET    /api/models/:id/capabilities         # 模型能力详情
GET    /api/models/:id/schema               # ⭐ 参数 Schema（前端动态表单用）
POST   /api/models/health                   # 健康检查全部模型
```

<details>
<summary>GET /api/models/:id/schema — 前端动态表单</summary>

```typescript
// Response 200
{
  "success": true,
  "data": {
    "modelId": "flux-1.1-pro",
    "params": [
      {
        "name": "prompt",
        "label": "Prompt",
        "type": "textarea",
        "required": true,
        "maxLength": 4000,
        "placeholder": "Describe the image you want to generate..."
      },
      {
        "name": "negativePrompt",
        "label": "Negative Prompt",
        "type": "textarea",
        "required": false,
        "maxLength": 1000
      },
      {
        "name": "seed",
        "label": "Seed",
        "type": "number",
        "required": false,
        "default": null,        // null = random
        "description": "Same seed + same params = similar result"
      },
      {
        "name": "steps",
        "label": "Steps",
        "type": "slider",
        "min": 10,
        "max": 50,
        "step": 1,
        "default": 28,
        "description": "More steps = higher quality, slower"
      },
      {
        "name": "cfgScale",
        "label": "CFG Scale",
        "type": "slider",
        "min": 1,
        "max": 20,
        "step": 0.5,
        "default": 7.5
      },
      {
        "name": "width",
        "label": "Width",
        "type": "select",
        "options": [
          { "value": 1024, "label": "1024px (1:1)" },
          { "value": 1920, "label": "1920px (16:9)" }
        ],
        "default": 1024
      },
      {
        "name": "ipAdapterWeight",
        "label": "IP-Adapter Strength",
        "type": "slider",
        "min": 0,
        "max": 1,
        "step": 0.05,
        "default": 0.8,
        "visibleWhen": { "capability": "supportsIPAdapter" }  // ⭐ 条件显隐
      }
    ],
    "supportedResolutions": [
      { "width": 1024, "height": 1024, "aspect": "1:1" },
      { "width": 1920, "height": 1080, "aspect": "16:9" }
    ]
  }
}
```
</details>

<details>
<summary>GET /api/models</summary>

```typescript
// Response 200
{
  "success": true,
  "data": [
    {
      "modelId": "flux-1.1-pro",
      "modelVersion": "1.1",
      "provider": "black-forest-labs",
      "modelType": "image",
      "capabilities": {
        "maxResolution": { "width": 1440, "height": 1440 },
        "supportedAspectRatios": ["1:1", "16:9", "9:16", "4:3", "3:4"],
        "estimatedCostPerImage": 0.04,
        "supportsIPAdapter": false,
        "supportsControlNet": false,
        "supportsReferenceImage": false,
        "supportsImg2Img": false,
        "maxSteps": 50,
        "maxCfgScale": 20,
        "averageGenerationTimeMs": 8000,
        "rateLimitPerMinute": 10,
        "maxConcurrency": 2
      }
    },
    {
      "modelId": "sdxl-comfyui",
      "modelType": "image",
      "capabilities": {
        "supportsIPAdapter": true,
        "supportsControlNet": true,
        ...
      }
    },
    {
      "modelId": "runway-gen3",
      "modelType": "video",
      "capabilities": {
        "maxDuration": 10,
        "supportsImageToVideo": true,
        ...
      }
    }
  ]
}
```
</details>

### 2.8 Characters, Scenes, Shots

```
# Characters
GET    /api/projects/:id/characters
POST   /api/projects/:id/characters
PUT    /api/characters/:id
DELETE /api/characters/:id

# Scenes
GET    /api/projects/:id/scenes
POST   /api/projects/:id/scenes

# Shots
GET    /api/projects/:id/shots
POST   /api/projects/:id/shots
PUT    /api/shots/:id
```

### 2.9 Consistency Profiles

```
GET    /api/consistency-profiles            # 列表
POST   /api/consistency-profiles            # 创建
PUT    /api/consistency-profiles/:id        # 更新
```

---

## 3. WebSocket — 执行实时推送 ⭐

### 3.1 连接

```
ws://localhost:3001/ws/execution

Query: ?token=<jwt_token>
```

### 3.2 客户端 → 服务端

| Event | Payload | 说明 |
|-------|---------|------|
| `subscribe:execution` | `{ executionId, nodeIds?, eventTypes? }` | ⭐ 订阅粒度：可按节点+事件类型过滤 |
| `unsubscribe:execution` | `{ executionId }` | 取消订阅 |

**订阅过滤示例**：
```json
// 只订阅特定节点的进度事件（减少 90% 流量）
{
  "event": "subscribe:execution",
  "executionId": "exec_xxx",
  "nodeIds": ["node_img_1", "node_img_2"],
  "eventTypes": ["node:progress", "node:completed"]
}
```

### 3.3 服务端 → 客户端（⭐ 所有事件含幂等+顺序字段）

**每条事件必须包含**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `eventId` | `string (UUID)` | 全局唯一事件 ID，幂等去重 |
| `sequence` | `number` | 全局单调递增序号，前端按此排序 |
| `timestamp` | `ISO 8601` | 事件发生时间 |
| `executionId` | `string` | 执行 ID |
| `nodeKey` | `string` | 节点标识 |

| Event | 额外 Payload | 说明 |
|-------|-------------|------|
| `subscribed` | `{ executionId }` | 订阅确认 |
| `workflow:started` | `{ totalLayers, totalNodes }` | 执行开始 |
| `node:state` | `{ nodeExecutionId, status }` | `queued\|running\|completed\|failed` |
| `node:progress` | `{ percentage, stage, message }` | AI 生成进度（⭐ throttled ≤ 10/s per node） |
| `node:preview` | `{ url, step, totalSteps }` | 中间预览 |
| `node:completed` | `{ output: {assetUrls,assetIds}, score, cacheHit }` | 节点完成 |
| `node:error` | `{ error, retryable }` | 节点失败 |
| `workflow:completed` | `{ totalCost, totalTimeMs }` | 全部完成 |
| `workflow:failed` | `{ error }` | 执行失败 |

**前端排序逻辑**：
```typescript
// 按 sequence 排序 → 按 eventId 去重 → 应用状态
ws.onmessage = (msg) => {
  const event = JSON.parse(msg.data);
  // 幂等：已处理过则跳过
  if (processedEvents.has(event.eventId)) return;
  processedEvents.add(event.eventId);
  // 按 sequence 插入有序队列
  eventQueue.insertSorted(event, e => e.sequence);
  // 批量消费
  flushEventQueue();
};
```

### 3.4 ⭐ Execution Snapshot — 页面刷新恢复

**问题**：用户刷新页面 → WebSocket 断开 → 重连后丢失中间状态。

**方案**：重连时先拉 REST snapshot，再订阅增量事件。

```
GET /api/executions/:id/snapshot

Response 200:
{
  "success": true,
  "data": {
    "executionId": "exec_def456",
    "status": "running",
    "lastSequence": 142,              // ⭐ 下次 WS 事件从 >142 开始消费
    "nodes": [
      {
        "nodeKey": "node_script_1",
        "status": "completed",
        "output": { "assetUrls": [...], "assetIds": [...] },
        "score": { "aesthetic": 7.8, "overall": 78 },
        "cached": false
      },
      {
        "nodeKey": "node_img_1",
        "status": "running",
        "progress": 0.45,
        "previewUrl": "https://cdn.cineflow.app/previews/img_1_step12.png"
      },
      {
        "nodeKey": "node_vid_1",
        "status": "queued"
      }
    ]
  }
}
```

**前端重连流程**：
```typescript
// 1. 页面加载 / WS 重连
const snapshot = await api.get(`/api/executions/${executionId}/snapshot`);
executionStore.hydrateFromSnapshot(snapshot.data);

// 2. 订阅增量（从 lastSequence 之后）
ws.send(JSON.stringify({
  event: 'subscribe:execution',
  executionId,
  fromSequence: snapshot.data.lastSequence + 1,
}));
```

### 3.4 完整时序

```
Client                          Server
  │                                │
  │──── subscribe:execution ──────→│
  │←─── subscribed ───────────────│
  │                                │
  │←─── workflow:started ─────────│  (layer info)
  │                                │
  │←─── node:state (queued) ──────│  (node A)
  │←─── node:state (running) ─────│
  │←─── node:progress (0.3) ──────│  (AI generating)
  │←─── node:preview (url) ───────│  (intermediate)
  │←─── node:progress (0.8) ──────│
  │←─── node:completed ───────────│  (result + score)
  │                                │
  │←─── node:state (B queued) ────│  (next layer)
  │←─── node:state (C queued) ────│  (parallel)
  │←─── node:state (B running) ───│
  │←─── node:state (C running) ───│
  │←─── node:completed (B) ───────│
  │←─── node:completed (C) ───────│
  │                                │
  │←─── workflow:completed ───────│  (summary)
  │                                │
```

---

## 4. 关键交互流程示例

### 4.1 创建工作流并保存

```typescript
// 1. 创建空工作流
const { data: workflow } = await api.post('/api/workflows', {
  projectId: 'proj_abc',
  name: 'My First Pipeline',
});
// → { id: 'wf_001', version: 1 }

// 2. 用户在前端拖节点、连线...

// 3. 保存（前端每 30s 自动保存 + 手动 Ctrl+S）
await api.put(`/api/workflows/${workflow.id}`, {
  name: 'My First Pipeline',
  nodes: [...],    // 来自 Zustand store.nodes
  edges: [...],    // 来自 Zustand store.edges
});
// → { version: 2 }
```

### 4.2 执行工作流（端到端）⭐

```typescript
// ============ 前端 ============

// 1. 发起执行
const { data } = await api.post(`/api/workflows/${workflowId}/execute`, {
  options: { failFast: true }
});
const executionId = data.executionId;

// 2. 建立 WebSocket
const ws = new WebSocket(`${WS_URL}/ws/execution?token=${jwt}`);
ws.onopen = () => {
  ws.send(JSON.stringify({ event: 'subscribe:execution', executionId }));
};

// 3. 监听事件，驱动 UI
ws.onmessage = (event) => {
  const { type, ...payload } = JSON.parse(event.data);
  
  switch (type) {
    case 'node:state':
      executionStore.handleWSMessage({ type, ...payload });
      break;
    case 'node:completed':
      executionStore.handleWSMessage({ type, ...payload });
      // ⭐ 刷新资产缓存
      queryClient.invalidateQueries({ queryKey: ['assets'] });
      break;
    case 'node:progress':
      executionStore.updateProgress(payload.nodeKey, payload.percentage);
      break;
    case 'workflow:completed':
      executionStore.markWorkflowDone(payload);
      toast.success(`Done! Cost: $${payload.totalCost.toFixed(2)}`);
      break;
    case 'workflow:failed':
      executionStore.markWorkflowFailed(payload);
      toast.error(payload.error);
      break;
  }
};

// 4. 用户可随时取消
await api.post(`/api/executions/${executionId}/cancel`);

// ============ 后端 NestJS ============

// WorkflowController
@Post(':id/execute')
async execute(@Param('id') id: string, @Body() dto: ExecuteWorkflowDto, @CurrentUser() user: any) {
  const { executionId } = await this.orchestrator.execute(id, user.id);
  return { success: true, data: { executionId, wsChannel: `execution:${executionId}` } };
}

// ExecutionGateway — WebSocket 推送
// @SubscribeMessage('subscribe:execution')
// handleSubscribe() { client.join(`execution:${executionId}`); }

// WorkflowOrchestrator — 驱动执行
// execute() → topologicalSort → enqueueRunnableNodes() → BullMQ Jobs
// onNodeCompleted() → DB update → wsGateway.pushNodeCompleted() → enqueueRunnableNodes()
// all done → wsGateway.pushWorkflowCompleted()
```

### 4.3 获取生成结果

```typescript
// ============ 前端 ============

// 1. 获取某次执行的所有资产
const { data: assets } = await api.get('/api/assets', {
  params: { executionId: 'exec_def456' }
});

// 2. 展示缩略图网格
assets.data.forEach(asset => (
  <AssetCard
    key={asset.id}
    thumbnailUrl={asset.thumbnailUrl}
    score={asset.overallScore}
    onClick={() => openDetail(asset.id)}
  />
));

// 3. 查看资产详情 + 血缘
const { data: detail } = await api.get(`/api/assets/${assetId}`);
const { data: lineage } = await api.get(`/api/assets/${assetId}/lineage`);

// 4. 下载原始文件
window.open(`/api/assets/${assetId}/download`);  // → 302 → CDN signed URL

// ============ 后端 ============

// AssetController
@Get()
async list(@Query() query: AssetQueryDto) {
  return this.assetService.findAll(query);
}

@Get(':id/lineage')
async lineage(@Param('id') id: string) {
  return this.assetLineageService.buildLineage(id);
}

@Get(':id/download')
async download(@Param('id') id: string, @Res() res: Response) {
  const signedUrl = await this.storageService.getSignedUrl(asset.key, 3600);
  res.redirect(signedUrl);
}
```

### 4.4 轮询模式（无 WebSocket 时的降级）⭐

```typescript
// ⭐ v1.1：指数退避轮询策略
class ExecutionPoller {
  private baseInterval = 2000;    // 起始 2s
  private maxInterval = 15000;    // 最大 15s
  private backoffFactor = 1.5;   // 每次 1.5x
  private currentInterval: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private isStopped = false;

  constructor(private executionId: string) {
    this.currentInterval = this.baseInterval;
  }

  async start() {
    this.isStopped = false;
    await this.poll();
  }

  stop() {
    this.isStopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private async poll() {
    if (this.isStopped) return;

    try {
      const { data } = await api.get(`/api/executions/${this.executionId}`);

      // 推送状态到 store
      executionStore.updateFromPoll(data);

      if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled') {
        return; // ⭐ 停止轮询
      }

      // ⭐ 有活跃节点 → 缩短间隔（快更新）；无变化 → 指数退避
      const hasRunningNodes = data.nodeExecutions?.some(
        (ne: any) => ne.status === 'running' || ne.status === 'queued'
      );
      
      if (hasRunningNodes) {
        this.currentInterval = this.baseInterval;  // reset
      } else {
        this.currentInterval = Math.min(
          this.currentInterval * this.backoffFactor,
          this.maxInterval
        );
      }

    } catch (error) {
      // 出错也退避
      this.currentInterval = Math.min(this.currentInterval * 2, this.maxInterval);
    }

    this.timer = setTimeout(() => this.poll(), this.currentInterval);
  }
}

// 使用
const poller = new ExecutionPoller(executionId);
await poller.start();
// 有 WS 时 → poller.stop(); ws.connect();
```

---

## 5. TypeScript API Client 封装

```typescript
// src/lib/api-client.ts

import axios from 'axios';

const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api',
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

// 请求拦截器：注入 JWT
apiClient.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// 响应拦截器：统一错误处理
apiClient.interceptors.response.use(
  (res) => res.data,  // 直接返回 { success, data, meta }
  (error) => {
    if (error.response?.status === 401) {
      redirectToLogin();
    }
    return Promise.reject(error.response?.data?.error ?? error);
  }
);

// ⭐ Typed API 方法
export const cineflowApi = {
  // Projects
  projects: {
    list: () => apiClient.get('/api/projects'),
    create: (data: CreateProjectDto) => apiClient.post('/api/projects', data),
    get: (id: string) => apiClient.get(`/api/projects/${id}`),
  },

  // Workflows
  workflows: {
    list: (projectId: string) => apiClient.get(`/api/projects/${projectId}/workflows`),
    get: (id: string) => apiClient.get(`/api/workflows/${id}`),
    create: (data: CreateWorkflowDto) => apiClient.post('/api/workflows', data),
    update: (id: string, data: UpdateWorkflowDto) => apiClient.put(`/api/workflows/${id}`, data),
    execute: (id: string, options?: ExecuteOptions) =>
      apiClient.post(`/api/workflows/${id}/execute`, { options }),
    cancel: (id: string) => apiClient.post(`/api/workflows/${id}/execute/cancel`),
    versions: (id: string) => apiClient.get(`/api/workflows/${id}/versions`),
    rollback: (id: string, version: number) =>
      apiClient.post(`/api/workflows/${id}/rollback/${version}`),
  },

  // Executions
  executions: {
    history: (workflowId: string) => apiClient.get(`/api/workflows/${workflowId}/executions`),
    get: (id: string) => apiClient.get(`/api/executions/${id}`),
    cancel: (id: string) => apiClient.post(`/api/executions/${id}/cancel`),
    resume: (id: string) => apiClient.post(`/api/executions/${id}/resume`),
  },

  // Assets
  assets: {
    list: (params?: AssetQueryParams) => apiClient.get('/api/assets', { params }),
    get: (id: string) => apiClient.get(`/api/assets/${id}`),
    lineage: (id: string) => apiClient.get(`/api/assets/${id}/lineage`),
    downloadUrl: (id: string) => `/api/assets/${id}/download`,
  },

  // Models
  models: {
    list: () => apiClient.get('/api/models'),
    capabilities: (id: string) => apiClient.get(`/api/models/${id}/capabilities`),
  },

  // Prompt
  prompts: {
    templates: () => apiClient.get('/api/prompt-templates'),
    createTemplate: (data: CreateTemplateDto) => apiClient.post('/api/prompt-templates', data),
    versions: (nodeExecutionId: string) =>
      apiClient.get('/api/prompt-versions', { params: { nodeExecutionId } }),
    rollback: (versionId: string) => apiClient.post(`/api/prompt-versions/${versionId}/rollback`),
  },
};
```

---

## 6. React Query Hooks 示例

```typescript
// src/features/workflow-editor/hooks/use-workflow-query.ts

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { cineflowApi } from '@/lib/api-client';

// 查询工作流
export function useWorkflow(id: string) {
  return useQuery({
    queryKey: ['workflow', id],
    queryFn: () => cineflowApi.workflows.get(id),
    enabled: !!id,
  });
}

// 查询资产（按工作流）
export function useWorkflowAssets(workflowId: string) {
  return useQuery({
    queryKey: ['assets', { workflowId }],
    queryFn: () => cineflowApi.assets.list({ workflowId }),
  });
}

// ⭐ 执行工作流（mutation）
export function useExecuteWorkflow() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (workflowId: string) => cineflowApi.workflows.execute(workflowId),
    onSuccess: (data) => {
      // 建立 WebSocket 连接由 useExecutionWS hook 处理
      queryClient.invalidateQueries({ queryKey: ['executions'] });
    },
  });
}

// 模型列表（前端模型选择器用）
export function useModels(modelType?: 'image' | 'video') {
  return useQuery({
    queryKey: ['models', modelType],
    queryFn: () => cineflowApi.models.list(),
    select: (data) => modelType
      ? data.data.filter((m: any) => m.modelType === modelType)
      : data.data,
    staleTime: 5 * 60 * 1000,  // 5 分钟缓存
  });
}
```

---

> **关联文档**：BACKEND.md §8 (DTO设计) / FRONTEND.md §3 (Store设计) / ARCHITECTURE.md §6.6 (gRPC Proto)。
