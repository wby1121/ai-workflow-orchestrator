# AI 影视生成工作流平台 — 产品需求文档 (PRD)

| 字段 | 内容 |
|------|------|
| 项目代号 | CineFlow |
| 文档版本 | v1.2 (Engineering Review) |
| 作者 | Architecture Team |
| 日期 | 2026-05-03 |
| 状态 | Reviewed → Ready for Sprint 0 |

---

## 目录

1. [产品背景](#1-产品背景)
2. [用户画像](#2-用户画像)
3. [核心功能详解](#3-核心功能详解)
4. [功能优先级矩阵](#4-功能优先级矩阵)
5. [用户流程图](#5-用户流程图)
6. [系统架构与流程图](#6-系统架构与流程图)
7. [非功能性需求](#7-非功能性需求)
8. [附录：术语表](#8-附录术语表)

---

## 1. 产品背景

### 1.1 行业现状

AI 视频生成正从单次 prompt → 图片/视频的"玩具阶段"进入工业化生产阶段。现有工具（Midjourney、Runway、Pika、Kling、Sora 等）存在结构性 gap：

- **无工作流编排能力**：各环节靠人工搬运，缺乏端到端管线
- **无一致性控制**：同一角色多张图面容不同，同一场景风格漂移
- **模型孤岛**：不同模型 API 和参数体系不统一，切换成本高
- **无资产管理**：素材散落，无版本管理和可追溯性

### 1.2 产品定位

CineFlow 是一个**节点式 AI 影视生成工作流平台**，对标 ComfyUI 在 SD 生态的角色，面向**影视级内容生产**。

### 1.3 核心差异化

| 维度 | 现有工具 | CineFlow |
|------|---------|----------|
| 工作流 | 单步操作 | 可视化 DAG 节点编排 |
| 角色一致性 | 无或弱（seed 依赖） | IP-Adapter 参考图注入 + Prompt 模板锁定 |
| 场景一致性 | 无 | ControlNet Depth 空间约束 |
| 模型接入 | 单一模型 | 统一 Adapter 层，热插拔多模型 |
| 资产追溯 | 无 | 全链路版本化 + Prompt 版本管理 + 资产血缘 |
| 结果筛选 | 人工挑选 | 自动评分 + 智能重试 + 一致性检测闭环 |
| 调参体验 | 手写 prompt | Prompt 模板 + QuickPanel 快速调参 |

---

## 2. 用户画像

### 2.1 用户分层

**P0 — AI 影视创作者（核心用户）**：独立导演、短视频创作者、AI 艺术家。会用 SD/Midjourney，不需写代码。痛点是角色面容不一致、多工具切换繁琐。

**P1 — 影视工作室 / MCN 机构**：小型内容团队，有标准化产出需求。痛点是风格不统一、资产管理混乱。

**P2 — 专业影视制作公司**：传统影视公司探索 AI 辅助。痛点是 AI 产出不可控、与现有 DCC 工具链割裂。

### 2.2 用户使用场景

```
场景 A (MVP)：独立创作者想做 1 个角色的短视频
→ 手动输入分镜 → 锁定角色形象 → 逐镜生成图片 → 图片转视频 → 导出

场景 B (P1)：MCN 团队每周产出 10 条风格统一的 AI 短视频
→ 建立风格模板 → 可复用工作流 → 批量输入 → 自动管线 → 人工审核 → 导出

场景 C (P2)：影视公司概念设计
→ 导入剧本片段 → 自动生成角色概念图 → 场景概念图 → 导出到传统流程
```

---

## 3. 核心功能详解

### 3.1 剧本解析 (Script Parser)

**MVP 策略**：手动输入为主 — 用户直接输入/粘贴结构化分镜列表。P1 阶段再引入 LLM 自动解析。

**数据模型**：

```typescript
interface Shot {
  id: string; index: number;
  type: 'wide' | 'medium' | 'close-up' | 'over-shoulder' | 'tracking' | 'static';
  characters: string[]; action: string; duration: number;
  dialogue?: { characterId: string; text: string; emotion?: string }[];
}
```

### 3.2 角色生成 — 三视图 (Character Generator)

**描述**：为每个角色生成三视图（正面/侧面/背面），作为一致性控制的锚定图像。

**一致性方法 (MVP)**：
1. Prompt 模板锁定角色面部特征
2. IP-Adapter 参考图注入
3. Seed 记录

> MVP 不做 Embedding 训练和 LoRA 微调。只解决人脸一致性。

```typescript
interface CharacterAsset {
  id: string; characterId: string; name: string;
  views: { front: ImageRef; side: ImageRef; back: ImageRef };
  expressions?: { neutral: ImageRef; happy: ImageRef; angry: ImageRef };
  styleRef: string; basePrompt: string; seed: number; modelUsed: string;
}
```

### 3.3 场景生成 (Scene Generator)

```typescript
interface SceneAsset {
  id: string; sceneId: string;
  conceptArt: ImageRef; lightingRef: ImageRef; colorPalette: string[];
  depthMap?: ImageRef;
  styleRef: string; basePrompt: string; modelUsed: string;
}
```

### 3.4 分镜生成 (Storyboard Generator)

每个镜头输出分镜图（结合角色+场景参考）+ 镜头参数。MVP 阶段手动输入分镜为主。

### 3.5 图片生成节点 (Image Gen)

**MVP**：对接 1 个模型（Flux 或 SD），P1+ 支持多模型切换。

**统一 Adapter 层**：

```typescript
interface UnifiedImageParams {
  prompt: string; negativePrompt?: string;
  width: number; height: number; seed?: number;
  steps?: number; cfgScale?: number;
  referenceImages?: ReferenceImage[];
  controlNetInputs?: ControlNetInput[];
  ipAdapterInput?: IPAdapterInput;
}

interface GenerationResult {
  images: ImageRef[]; seed: number; modelUsed: string;
  generationTime: number; cost: number;
}
```

### 3.6 视频生成节点 (Video Gen)

#### MVP 真实边界
- **单张图 → 短视频（3-5s）**
- 不做多帧一致性控制
- 不做复杂相机运动
- 视频一致性靠上游图片一致性保证

**MVP 模型**：Runway（推荐）、Kling（备选）、Pika（备选）

#### 视频降级策略 ⭐

```typescript
interface VideoFallbackStrategy {
  primary: { modelId: string; config: Record<string, any> };
  fallbacks: Array<{ modelId: string; config: Record<string, any>; priority: number }>;
  paramDegradation: Array<{
    attemptThreshold: number;
    adjustments: {
      duration?: { from: number; to: number };     // 5s → 3s
      motionStrength?: { from: number; to: number };
    };
  }>;
  degradationOrder: 'param_first' | 'model_first';
}
```

### 3.7 一致性控制系统 ⭐ 核心

#### MVP 三维度

```
┌──────────────────────────────────────────────────┐
│              一致性控制体系 (MVP)                   │
├──────────────┬──────────────┬────────────────────┤
│  人物一致性   │  场景一致性   │    风格一致性        │
├──────────────┼──────────────┼────────────────────┤
│ IP-Adapter   │ ControlNet   │ Prompt 模板          │
│ 参考图注入    │ Depth        │ 变量替换             │
└──────────────┴──────────────┴────────────────────┘
```

明确删除（非 MVP）：❌ Face ID、Embedding 训练、LoRA 微调、Face Swap、Vector DB

```typescript
interface ConsistencyProfile {
  id: string; name: string;
  characterLock: {
    enabled: boolean; ipAdapterWeight: number; referenceImageId: string;
    faceSimilarityThreshold: number;
  };
  sceneLock: {
    enabled: boolean; controlNetWeight: number; depthImageId?: string;
  };
  styleLock: {
    enabled: boolean; styleTemplateId: string; negativePromptTemplate?: string;
  };
  seedStrategy: 'fixed' | 'incremental' | 'random';
  baseSeed?: number;
}
```

#### 一致性检测与自动修复闭环 ⭐

```typescript
interface ConsistencyCheckResult {
  faceSimilarity: { score: number; threshold: number; passed: boolean };
  styleSimilarity: { score: number; threshold: number; passed: boolean };
  compositionMatch: { score: number; threshold: number; passed: boolean };
  overallPassed: boolean;
  failedDimensions: string[];
}

interface AutoFixStrategy {
  enabled: boolean; maxFixAttempts: number;
  fixActions: {
    faceSimilarity: { action: 'increase_weight'; weightIncrement: number; maxWeight: number };
    compositionMatch: { action: 'increase_controlnet_weight'; weightIncrement: number; maxWeight: number };
    styleSimilarity: { action: 'enhance_prompt' | 'switch_template'; promptAppend?: string };
  };
}
```

闭环逻辑：生成 → 检测 → 不通过 → 自动增 weight → 重试 → 再检测（最多 N 次）。从「生成工具」进化为「半自动导演系统」。

### 3.8 NodeCache 缓存机制 ⭐

缓存键必须是**复合键**，否则换模型/换 provider 会错误命中：

```typescript
interface NodeExecutionKey {
  nodeId: string; nodeVersion: string;
  inputHash: string;           // prompt + 参数
  model: string;               // 模型名
  modelVersion: string;        // 模型版本（API 升级 → 缓存自动失效）
  paramsHash: string;
  referenceImageHash?: string; // 参考图内容 hash（图变了 → 缓存失效）
  cacheKey: string;            // = sha256(all above)
}
```

**缓存策略**：命中→零成本即时返回；未命中→执行后存入；TTL 7天；手动可清除。

### 3.9 Prompt 模板系统 ⭐

```typescript
interface PromptTemplate {
  id: string; name: string; category: 'character' | 'scene' | 'style' | 'general';
  template: string;  // "{{character}} in {{scene}}, cinematic lighting"
  negativeTemplate?: string;
  variables: TemplateVariable[];
}

interface TemplateVariable {
  name: string; type: 'text' | 'select' | 'image_ref' | 'number';
  label: string; defaultValue?: string;
  autoFillFrom?: { source: 'upstream_node' | 'project_config'; path: string };
}
```

### 3.10 Prompt 版本管理 ⭐

```typescript
interface PromptVersion {
  id: string; nodeId: string; version: number;
  prompt: string; templateId?: string; variableValues: Record<string, string>;
  params: { model: string; seed: number; width: number; height: number; steps?: number; cfgScale?: number };
  resultAssetIds: string[]; score?: GenerationScore;
  createdAt: string; note?: string;
}
```

每次生成自动保存快照，支持版本回滚和 A/B 对比。

### 3.11 失败重试策略 ⭐

```typescript
interface RetryStrategy {
  maxRetries: number;           // 默认 3
  degradeParams: boolean;       // 逐次降级参数
  degradeSteps: { stepsReduction: number; cfgScaleAdjustment: number; seedIncrement: number };
  fallbackModel?: string;
  stopConditions: { minAestheticScore?: number; minFaceSimilarity?: number; maxCost?: number };
  parallelAttempts?: number;    // 并行重试
}
```

### 3.12 AI 任务快照 ⭐

在每次调用 AI 模型**之前**保存完整请求/响应快照：

```typescript
interface AITaskSnapshot {
  id: string; taskId: string;
  fullRequest: { endpoint: string; method: string; headers: Record<string, string>; body: Record<string, any> };
  modelConfig: { modelId: string; modelVersion: string };
  upstreamSnapshots: { referenceImageUrls: string[]; referenceImageHashes: string[] };
  attemptNumber: number;
  result?: { status: 'success' | 'failed'; assetIds: string[]; score?: GenerationScore; cost: number; rawResponse?: any };
  nodeExecutionKey: string;
  createdAt: string; completedAt?: string;
}
```

⚠️ 关键：不是存参数摘要，是存完整的请求 body。

### 3.13 结果评分系统 ⭐

```typescript
interface GenerationScore {
  aestheticScore: number;       // 0-10 (LAION Aesthetic Predictor)
  faceSimilarity: number;       // 0-1 (InsightFace embedding)
  styleMatch: number;           // 0-1 (CLIP score)
  technicalQuality: { sharpness: number; artifacts: number; composition: number };
  overallScore: number;         // 0-100 加权
}
```

### 3.14 工作流编辑器

**MVP 节点（4 必须 + 2 可选）**：

```
📁 MVP — 必须
  ├── Script Input         — 手动输入分镜列表
  ├── Image Gen            — 文生图 / 图生图
  ├── Video Gen            — 图生视频 3-5s
  └── Consistency Config   — 一致性参数配置

📁 MVP — 可选增强
  ├── Character Gen        — 角色三视图生成
  └── Scene Gen            — 场景概念图生成
```

P1 扩展：Script Parser、Image-to-Image、Storyboard Gen、Video Composer、Image Exporter
P2 扩展：Sub-workflow、Inpainting、Audio Mixer

#### QuickPanel 快速调参 ⭐

双击节点弹出轻量面板：prompt 输入、seed 调节、一键重生成、历史版本速览+回滚。对标 Midjourney 变体操作体验。

#### 节点数据模型

```typescript
interface WorkflowNode {
  id: string; type: string; label: string;
  position: { x: number; y: number };
  inputs: Port[]; outputs: Port[];
  params: Record<string, any>;
}

interface Port {
  id: string; label: string;
  type: 'image' | 'video' | 'text' | 'script' | 'character' | 'scene' | 'storyboard' | 'style' | 'consistency_config';
  direction: 'input' | 'output'; required: boolean;
}
```

### 3.15 项目与资产管理

#### 资产血缘系统 ⭐

```typescript
interface AssetRelation {
  id: string;
  parentAssetId: string; childAssetId: string;
  relationType: 'generated_from' | 'used_as_reference' | 'used_as_depth_map' | 'used_as_ip_adapter' | 'used_as_style_ref' | 'derived_from';
  weight: number;
  sourceNodeId: string; sourceWorkflowId: string; taskSnapshotId?: string;
}

interface AssetLineage {
  asset: Asset;
  upstreamChain: AssetRelation[];
  downstreamImpact: AssetRelation[];
  lineageTree: {
    nodes: Array<{ assetId: string; assetType: string; depth: number }>;
    edges: Array<{ from: string; to: string; relationType: string }>;
  };
}
```

---

## 4. 功能优先级矩阵

### 4.1 P0 — 真实 MVP（17 项）

| 功能 | 验收标准 |
|------|---------|
| 手动分镜输入 | 支持 3+ 个分镜，每镜可填角色+场景+动作 |
| 单模型图片生成 | 对接 1 个模型，稳定出图，seed 可控 |
| 单模型视频生成 | 单张图 → 3-5s 视频成功 |
| 节点式工作流编辑器 | 拖拽+连线+执行+WebSocket 状态推送，端到端管线 |
| 一致性控制（基础） | IP-Adapter（面容） + Prompt 模板（风格）。同角色 3 图面容相似度 > 0.85 |
| NodeCache 缓存 | 复合键缓存，参数不变零 API 调用 |
| Prompt 模板系统 | 选模板→填变量→出图 |
| Prompt 版本管理 | 自动保存快照，可回滚 |
| 重试策略 | 结构化重试，自动选最优 |
| 结果评分 | 美学+面部+风格，每图附评分 |
| AITaskSnapshot | 完整请求/响应快照，可追溯可 debug |
| VideoFallbackStrategy | 多层降级，用户不会看到「生成失败」 |
| ConsistencyChecker 闭环 | 不达标自动优化，无需人工调参 |
| QuickPanel 快速调参 | 双击→一键重生成/换 seed/回滚 |
| 工作流保存/加载 | JSON 持久化，关闭重开可恢复 |
| 资产浏览/下载 | 预览、下载原图/视频 |
| 系统架构（NestJS+Python） | 工作流引擎 + Adapter 层 + gRPC |

### 4.2 P1 — 可交付产品

LLM 自动剧本解析、多角色一致性、场景一致性（ControlNet Depth → 多角度场景保持一致空间结构）、多模型接入、视频多镜头拼接、资产血缘可视化、Character/Scene Gen 节点、子工作流、并行重试、自动筛选、导出格式扩展

### 4.3 P2 — 平台化

模板市场、多人协作、Embedding/LoRA 训练、队列优先级调度、计费、开放 API、Vector DB

---

## 5. 用户流程图

### 5.1 核心用户旅程 (MVP)

```mermaid
flowchart TD
    A[开始] --> B[创建项目]
    B --> C[手动输入分镜列表]
    C --> D[进入工作流编辑器]
    D --> E[拖入节点：Script Input → Image Gen → Video Gen → Consistency Config]
    E --> F[配置 Prompt 模板 + 一致性参数]
    F --> G[运行工作流]
    G --> H{NodeCache 命中?}
    H -->|是| H2[即时返回 零成本]
    H -->|否| I[API 生成图片]
    I --> J[自动评分]
    J --> K{评分通过?}
    K -->|否| L[自动重试 最多3次]
    L --> J
    K -->|是| M[返回最佳结果]
    H2 --> N[展示分镜图 + 评分]
    M --> N
    N --> O[运行 Video Gen 图片→3-5s视频]
    O --> P[预览视频]
    P --> Q{满意?}
    Q -->|否| R[QuickPanel 调参 → 重跑]
    R --> G
    Q -->|是| S[导出]
```

---

## 6. 系统架构

详见 [ARCHITECTURE.md](./ARCHITECTURE.md) —— 包含完整的：
- 四层架构图（NestJS + Python AI Executor + gRPC + Data Layer）
- 工作流引擎 DAG 执行器设计（拓扑排序 + 层级并行）
- 模型适配层设计（抽象基类 + Registry + Flux/Runway 实现示例）
- gRPC protobuf 协议定义
- 一致性控制模块设计
- Prisma Schema
- 数据流与技术选型理由

### 6.1 架构分层速览

```
Frontend (Next.js + React Flow + Zustand)
       │ REST + WebSocket
       ▼
Backend (NestJS · Prisma · BullMQ)
       │ gRPC
       ▼
AI Executor (Python · FastAPI · diffusers)
       │ HTTP / SDK
       ▼
External AI (Flux · Runway · Kling · OpenAI)
```

```
Data Layer: PostgreSQL ── Redis ── MinIO/S3
```

### 6.2 执行时序

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant NestJS as NestJS Backend
    participant Queue as BullMQ/Redis
    participant Python as Python AI Executor
    participant AI as External AI
    
    FE->>NestJS: POST /workflows/:id/execute
    NestJS->>NestJS: 拓扑排序 → 分层
    NestJS->>Queue: Job 入队
    NestJS-->>FE: WebSocket: node → queued
    
    Queue->>Python: gRPC ExecuteImageNode
    Python->>Python: Cache check → Consistency inject
    Python->>AI: HTTP 生成请求
    AI-->>Python: 返回结果
    Python->>Python: Score → Snapshot → Cache write
    Python-->>NestJS: gRPC NodeResult
    
    NestJS->>NestJS: 保存 Asset + Version + Relation
    NestJS-->>FE: WebSocket: node → completed + score
    
    alt 还有下游节点
        NestJS->>Queue: 下一层 Job 入队
    else 全部完成
        NestJS-->>FE: WebSocket: workflow → completed
    end
```

---

## 7. 非功能性需求

### 7.1 性能指标

| 指标 | 目标 |
|------|------|
| 编辑器加载 | < 2s（100 节点） |
| 节点拖拽 | < 16ms（60fps） |
| 单节点超时 | 可配置，默认 300s |
| 图片预览 | < 1s（缩略图） |
| API P95 | < 500ms（非生成类） |

### 7.2 可扩展性

- 新增模型：实现 Adapter 接口 → 注册 → 前端自动更新
- 新增节点：注册 Node Schema + 执行器 + UI 组件
- 新增一致性方法：实现接口 → 注册到引擎
- 新增评分维度：实现 ScoreEvaluator → 注册

### 7.3 安全性

- API Key AES-256 加密存储，前端不可见
- Worker 执行隔离
- 按用户 + 模型 API 双重限流
- URL 签名，默认 24h 有效

### 7.4 可维护性

- gRPC protobuf 生成 TS + Python 双端类型
- 节点参数 Schema 驱动 UI 表单渲染
- OpenTelemetry 全链路追踪
- Playwright E2E 测试覆盖

---

## 8. 术语表

| 术语 | 英文 | 定义 |
|------|------|------|
| 工作流 | Workflow | 节点和连线组成的 DAG |
| DAG | Directed Acyclic Graph | 工作流核心数据结构 |
| 一致性控制 | Consistency Control | 角色/场景/风格保持一致的技术体系 |
| IP-Adapter | Image Prompt Adapter | 图像作为 prompt 特征注入，锁住角色面容 |
| ControlNet Depth | - | 深度图条件控制图像空间结构 |
| Prompt 模板 | Prompt Template | 参数化 prompt，{{variable}} 语法 |
| Prompt 版本 | Prompt Version | 生成时自动保存的完整快照 |
| NodeCache | 节点缓存 | 复合键缓存，零成本返回 |
| AITaskSnapshot | AI 任务快照 | 完整请求/响应存储，可追溯可 debug |
| VideoFallbackStrategy | 视频降级 | 失败自动换模型+降参数 |
| ConsistencyChecker | 一致性检测 | 检测→反馈→修复闭环 |
| QuickPanel | 快速调参 | 双击节点轻量调参面板 |
| AssetRelation | 资产血缘 | 完整生成链路追溯 |
| Adapter | 适配器 | 统一不同 AI 模型 API 的中间层 |
| Embedding / LoRA | (P2) | 角色/风格定制技术，MVP 不做 |

---

> **下一步 (Sprint 0)**：项目脚手架搭建 — monorepo（NestJS + Python + Next.js）+ 共享类型包 + Docker Compose 本地环境。
