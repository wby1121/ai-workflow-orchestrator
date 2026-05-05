# CineFlow Model Provider Layer 设计

| 字段 | 内容 |
|------|------|
| 文档版本 | v1.1 (Task Lifecycle + Auto Router) |
| 关联文档 | ARCHITECTURE v1.1 / BACKEND v1.1 |
| 设计模式 | Adapter + Registry + Strategy + Router |
| 日期 | 2026-05-03 |
| 修订 | 输入分层 / 异步任务生命周期 / 动态路由 / 策略可执行 / 标准化错误码 / Auto Router / Python侧实现 |
| 架构决策 | ⭐ TypeScript 接口为契约，实现层在 Python AI Executor。NestJS 仅通过 gRPC 调用。TS 侧不跑任何模型。 |

---

## 0. 架构决策：接口在 TS，实现在 Python

本文件定义的所有 TypeScript 接口（`ModelProvider`、`UnifiedImageInput`、`ModelRegistry` 等）是**契约文档**——定义 Python 侧必须实现的接口形状。实际运行时：

```
NestJS Worker (TS)
    │
    │  gRPC: ExecuteImageNode(ImageNodeRequest)
    │  request body = UnifiedImageInput 的 proto 编码
    ▼
Python AI Executor
    │
    ├── AdapterRegistry (Python)
    │   ├── FluxAdapter        ← 实现 ImageProvider 契约
    │   ├── ComfyUIAdapter     ← 同上
    │   └── RunwayAdapter      ← 实现 VideoProvider 契约
    │
    └── grpc_server.py  →  接收 gRPC → 翻译 → 调 Adapter → 返回
```

**TypeScript 侧不跑任何模型代码。** `ModelRegistry`、`FluxProvider` 等 TS 实现仅用于：
- 定义接口契约（类型安全）
- Mock Provider（开发/测试用）
- Auto Router 逻辑（可在 TS 侧做路由决策，但实际调用走 gRPC）

---

## 1. 设计目标

提供一个**统一的、可扩展的 AI 模型调用层**，使得：
- 上层（Workflow Engine / BullMQ Worker）只关心「我要生成一张图/一段视频」，不关心底层是 Flux 还是 Runway
- 新增模型 = 实现接口 + 注册，不修改任何已有代码
- API Key 集中管理，前端不可见
- 参考图注入和一致性参数是接口的一等公民

---

## 2. 核心接口

```typescript
// ============================================================
// 统一输入
// ============================================================

/**
 * 图片生成统一输入。
 * 所有模型适配器接收此结构，内部翻译为模型专用参数。
 */
/**
 * ⭐ v1.1：分层输入结构。
 * core = 所有模型通用的字段，永不改签名。
 * references = 参考图（一等公民）。
 * consistency = 一致性策略（可执行）。
 * extensions = 模型特有参数（按 modelId 命名空间隔离，避免「上帝结构」）。
 */
interface UnifiedImageInput {
  // ── ⭐ Core：所有模型通用，稳定不变 ──
  core: {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    seed?: number;
    steps?: number;               // 默认 28
    cfgScale?: number;            // 默认 7.5
  };

  // ── ⭐ References：参考图（语义分层）──
  references: ReferenceImage[];

  // ── ⭐ Consistency：可执行的一致性策略 ──
  consistency: ConsistencyParams;

  // ── ⭐ Extensions：模型特有参数，按命名空间隔离 ──
  extensions?: {
    comfyui?: ComfyUIExtensions;   // ComfyUI 特有：workflow 覆盖、节点注入
    runway?: RunwayExtensions;     // Runway 特有：motion brush、camera control
    flux?: FluxExtensions;         // Flux 特有：finetune_id、safety_tolerance
    sd?: SDExtensions;             // SD 特有：sampler、scheduler、refiner
    [modelId: string]: Record<string, any>;  // 未来模型自由扩展
  };

  // ── 路由提示（可选，供 Auto Router 使用）──
  routing?: RoutingHint;
}

interface UnifiedVideoInput {
  core: {
    prompt?: string;
    startImageUrl: string;         // 起始帧（必填）
    duration: number;              // 3-5
    width: number;
    height: number;
    seed?: number;
    motionStrength?: number;
  };
  references: ReferenceImage[];
  consistency: ConsistencyParams;
  extensions?: {
    runway?: RunwayExtensions;
    kling?: KlingExtensions;
    pika?: PikaExtensions;
    [modelId: string]: Record<string, any>;
  };
  routing?: RoutingHint;
}

// ── 路由提示 ──
interface RoutingHint {
  prefer?: 'cheapest' | 'fastest' | 'highest_quality' | 'most_consistent';
  maxCost?: number;
  maxLatency?: number;
  requiredCapabilities?: string[];  // ["IP_ADAPTER", "CONTROL_NET"]
}

// ============================================================
// ⭐ 参考图
// ============================================================

/**
 * ⭐ v1.1：参考图语义分层。
 * 不同 type 对应完全不同的注入方式（IP-Adapter / ControlNet / img2img）。
 * region 和 priority 让 ComfyUI 等高级后端的全部能力得以暴露。
 */
interface ReferenceImage {
  url: string;
  contentHash?: string;

  // ⭐ 语义分层：不同类型对应不同的注入策略
  type: ReferenceImageType;
  // face   → IP-Adapter face embedding → 锁住面容
  // style  → IP-Adapter style → 锁住画风
  // pose   → ControlNet OpenPose → 锁住姿态
  // depth  → ControlNet Depth → 锁住空间结构
  // canny  → ControlNet Canny → 锁住边缘构图
  // general → img2img → 通用参考

  weight: number;               // 0-1

  // ⭐ 区域控制（ComfyUI / SD 专属能力）
  region?: {
    x: number; y: number;       // 区域左上角（0-1 比例）
    w: number; h: number;       // 区域宽高
  };

  // ⭐ 优先级：当多张参考图冲突时，谁优先
  priority?: number;            // 越大越优先
}

type ReferenceImageType = 'face' | 'style' | 'pose' | 'depth' | 'canny' | 'general';

// ============================================================
// ⭐ 一致性参数
// ============================================================

/**
 * ⭐ v1.1：可执行的一致性策略。
 * Provider 不需要猜测「该用什么权重」，直接读取 strategy 执行。
 * conflictPolicy 解决了多控制信号叠加时的冲突。
 */
interface ConsistencyParams {
  // ⭐ 执行策略 — Provider 的唯一真相来源
  strategy: ConsistencyStrategy;

  // 各维度权重（可被 strategy 覆盖）
  ipAdapter: {
    enabled: boolean;
    weight: number;             // 0-1
    imageUrl: string;
    imageHash: string;
  };

  controlNet: {
    enabled: boolean;
    type: 'depth' | 'canny' | 'openpose';
    weight: number;             // 0-1
    imageUrl: string;
  };

  style: {
    enabled: boolean;
    promptPrefix?: string;
    promptSuffix?: string;
    negativePrompt?: string;
    weight: number;             // 0-1，风格强度
  };

  // ⭐ 冲突策略：当 ipAdapter 和 controlNet 都想要最大权重时，谁优先
  conflictPolicy: 'prefer_face' | 'prefer_composition' | 'balance';

  seedStrategy: 'fixed' | 'incremental' | 'random';
  fixedSeed?: number;
}

type ConsistencyStrategy = 
  | 'strict'       // 严格模式：所有权重拉满，宁可重试也不放松
  | 'balanced'     // 平衡模式：默认权重，允许轻微漂移（默认）
  | 'loose';       // 宽松模式：低权重，追求多样性而非一致性

// ⭐ Provider 内部执行伪代码
function applyConsistency(input: UnifiedImageInput, caps: ModelCapabilities): void {
  const c = input.consistency;

  switch (c.strategy) {
    case 'strict': {
      if (caps.supportsIPAdapter) c.ipAdapter.weight = Math.max(c.ipAdapter.weight, 0.9);
      if (caps.supportsControlNet) c.controlNet.weight = Math.max(c.controlNet.weight, 0.85);
      c.style.weight = Math.max(c.style.weight, 0.9);
      break;
    }
    case 'balanced': {
      // 保持用户设置，不做调整
      break;
    }
    case 'loose': {
      c.ipAdapter.weight = Math.min(c.ipAdapter.weight, 0.5);
      c.controlNet.weight = Math.min(c.controlNet.weight, 0.4);
      break;
    }
  }

  // 冲突处理
  if (c.conflictPolicy === 'prefer_face') {
    c.controlNet.weight *= 0.8;     // 降低构图控制，让面容优先
  } else if (c.conflictPolicy === 'prefer_composition') {
    c.ipAdapter.weight *= 0.8;      // 降低面容控制，让构图优先
  }
  // 'balance': 保持原值
}

// ============================================================
// 统一输出
// ============================================================

interface GenerationOutput {
  // 生成的资产
  assets: GeneratedAsset[];

  // 元数据
  modelId: string;
  modelVersion: string;
  seed: number;                 // 实际使用的 seed
  generationTimeMs: number;
  costUsd: number;

  // ⭐ 评分（由评分引擎填充）
  score?: GenerationScore;

  // 缓存信息
  cached: boolean;
  cacheKey?: string;

  // 降级信息（视频）
  degradationPath?: string;     // "runway→kling(3s)"
  fallbackUsed?: boolean;
}

interface GeneratedAsset {
  id: string;
  url: string;
  thumbnailUrl: string;
  contentHash: string;
  width: number;
  height: number;
  format: string;               // "png" | "mp4" | "webm"
  duration?: number;            // 视频时长
}

// ============================================================
// 评分
// ============================================================

interface GenerationScore {
  aestheticScore: number;       // 0-10
  faceSimilarity: number;       // 0-1
  styleMatch: number;           // 0-1
  compositionMatch?: number;    // 0-1
  overallScore: number;         // 0-100 加权
}

// ============================================================
// 视频降级配置
// ============================================================

interface VideoFallbackConfig {
  enabled: boolean;
  primaryModel: string;
  fallbackModels: Array<{
    modelId: string;
    priority: number;
    paramOverrides?: {          // 降级参数覆盖
      duration?: number;        // 5s → 3s
      motionStrength?: number;  // 0.6 → 0.3
      resolution?: { w: number; h: number };
    };
  }>;
}
```

---

## 3. ModelProvider 统一接口

```typescript
// ============================================================
// ⭐ 核心接口 — 所有模型适配器必须实现
// ============================================================

/**
 * ⭐ v1.1：异步任务生命周期。
 * generate() 返回任务句柄（taskId + status），
 * 调用方通过 poll() 或事件回调获取最终结果。
 * Provider 只负责「启动任务」，不负责「等待完成」。
 */
interface ModelProvider {
  // ── 身份 ──
  readonly modelId: string;
  readonly modelVersion: string;
  readonly provider: string;
  readonly modelType: 'image' | 'video';

  // ── ⭐ 生成（异步任务模型）──
  generateImage(input: UnifiedImageInput): Promise<GenerationTask>;
  generateVideo(input: UnifiedVideoInput): Promise<GenerationTask>;

  // ── ⭐ 任务状态查询 ──
  getTaskStatus(taskId: string): Promise<TaskStatus>;

  // ── ⭐ 等待任务完成（可选：阻塞式）──
  waitForCompletion(taskId: string, timeoutMs?: number): Promise<GenerationOutput>;

  // ── 能力声明 ──
  getCapabilities(): ModelCapabilities;

  // ── 生命周期 ──
  healthCheck(): Promise<boolean>;
  cancel(taskId: string): Promise<void>;
}

// ⭐ 异步任务句柄
interface GenerationTask {
  taskId: string;                // 任务 ID，用于查询状态和取消
  status: TaskStatus;
  estimatedTimeMs: number;       // 预估剩余时间
  progress?: number;             // 0-100
  previewUrl?: string;           // 中间预览图（某些模型支持）
  result?: GenerationOutput;     // 如果已完成，直接返回结果
}

type TaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

// ⭐ 标准化错误码
enum ProviderErrorCode {
  RATE_LIMITED       = 'RATE_LIMITED',        // 429 → 自动退避重试
  MODEL_UNAVAILABLE  = 'MODEL_UNAVAILABLE',    // 503 → fallback 到备选模型
  INVALID_PARAMS     = 'INVALID_PARAMS',      // 400 → 不重试，通知用户
  TIMEOUT            = 'TIMEOUT',             // 超时 → 重试或 fallback
  CONTENT_FILTERED   = 'CONTENT_FILTERED',    // 内容审核拦截 → 换 prompt
  CUDA_OOM           = 'CUDA_OOM',            // GPU 显存不足 → 降分辨率重试
  AUTH_FAILED        = 'AUTH_FAILED',         // API Key 失效 → 告警
  UNKNOWN            = 'UNKNOWN',
}

class ProviderError extends Error {
  constructor(
    public code: ProviderErrorCode,
    public modelId: string,
    public taskId?: string,
    public retryable: boolean = false,
    public suggestedAction?: string,
  ) {
    super(`[${code}] ${modelId}: ${suggestedAction ?? 'Unknown error'}`);
  }
}

// ============================================================
// ⭐ 能力声明 — 上层（前端 UI / 引擎）据此动态决策
// ============================================================

interface ModelCapabilities {
  // ── 基础能力 ──
  modelId: string;
  modelType: 'image' | 'video';
  maxResolution: { width: number; height: number };
  supportedAspectRatios: string[];      // ["1:1", "16:9", "9:16", "4:3"]
  estimatedCostPerImage: number;        // USD

  // ── 高级能力（布尔开关）──
  supportsReferenceImage: boolean;      // 是否支持参考图注入
  supportsControlNet: boolean;          // 是否支持 ControlNet
  supportsIPAdapter: boolean;           // 是否支持 IP-Adapter
  supportsInpainting: boolean;          // 是否支持修复
  supportsImg2Img: boolean;             // 是否支持图生图
  supportsTextToVideo: boolean;         // 是否支持文生视频
  supportsImageToVideo: boolean;        // 是否支持图生视频

  // ── 参数限制 ──
  maxSteps: number;                     // 最大步数
  maxCfgScale: number;                  // 最大 CFG
  maxPromptLength: number;              // 最大 prompt 长度
  maxDuration?: number;                 // 视频最大时长（秒）

  // ── API 限制 ──
  rateLimitPerMinute: number;           // 每分钟限流
  maxConcurrency: number;               // 最大并发
  averageGenerationTimeMs: number;      // 平均耗时（调度参考）
}
```

---

## 4. ModelRegistry — 模型注册中心

```typescript
// ============================================================
// ⭐ 注册中心：管理所有已注册的模型适配器
// ============================================================

class ModelRegistry {
  private providers: Map<string, ModelProvider> = new Map();
  private defaultImageModel: string | null = null;
  private defaultVideoModel: string | null = null;

  /**
   * 注册一个模型适配器。
   * 启动时调用，新增模型只需加一行 register()。
   */
  register(provider: ModelProvider, isDefault: boolean = false): void {
    const key = provider.modelId;
    if (this.providers.has(key)) {
      throw new Error(`Model '${key}' already registered`);
    }
    this.providers.set(key, provider);

    if (isDefault) {
      if (provider.modelType === 'image') this.defaultImageModel = key;
      if (provider.modelType === 'video') this.defaultVideoModel = key;
    }
  }

  /** 获取指定模型 */
  get(modelId: string): ModelProvider {
    const provider = this.providers.get(modelId);
    if (!provider) throw new ModelNotFoundError(modelId);
    return provider;
  }

  /** 获取默认图片模型 */
  getDefaultImage(): ModelProvider {
    if (!this.defaultImageModel) throw new Error('No default image model registered');
    return this.get(this.defaultImageModel);
  }

  /** 获取默认视频模型 */
  getDefaultVideo(): ModelProvider {
    if (!this.defaultVideoModel) throw new Error('No default video model registered');
    return this.get(this.defaultVideoModel);
  }

  /** 获取视频模型的降级链 */
  getVideoFallbackChain(primaryModelId: string): ModelProvider[] {
    const primary = this.get(primaryModelId);
    if (primary.modelType !== 'video') throw new Error('Not a video model');
    
    return Array.from(this.providers.values())
      .filter(p => p.modelType === 'video' && p.modelId !== primaryModelId)
      .sort((a, b) => {
        // 优先选择不同的 provider（Runway 挂了 → Kling 比另一个 Runway 好）
        const aSameProvider = a.provider === primary.provider;
        const bSameProvider = b.provider === primary.provider;
        if (aSameProvider !== bSameProvider) return aSameProvider ? 1 : -1;
        return 0;
      });
  }

  /** 列出所有模型及其能力（前端模型选择器用） */
  listModels(modelType?: 'image' | 'video'): ModelSummary[] {
    return Array.from(this.providers.values())
      .filter(p => !modelType || p.modelType === modelType)
      .map(p => ({
        modelId: p.modelId,
        modelVersion: p.modelVersion,
        provider: p.provider,
        modelType: p.modelType,
        capabilities: p.getCapabilities(),
      }));
  }

  /** 按能力筛选模型 */
  findModelsByCapability(filter: Partial<ModelCapabilities>): ModelProvider[] {
    return Array.from(this.providers.values()).filter(p => {
      const caps = p.getCapabilities();
      return Object.entries(filter).every(([key, val]) => (caps as any)[key] === val);
    });
  }

  /** ⭐ 智能路由：根据输入特征自动选择最优模型 */
  async autoRoute(input: UnifiedImageInput | UnifiedVideoInput): Promise<ModelProvider> {
    const isVideo = 'core' in input && 'startImageUrl' in (input as any).core;
    const modelType = isVideo ? 'video' : 'image';
    const routing = input.routing;

    // 1. 按类型初筛
    let candidates = Array.from(this.providers.values())
      .filter(p => p.modelType === modelType);

    // 2. 按能力过滤（一致性需求 → 必须支持 IP-Adapter/ControlNet）
    if (input.consistency.strategy === 'strict') {
      candidates = candidates.filter(p => {
        const caps = p.getCapabilities();
        return caps.supportsIPAdapter && caps.supportsControlNet;
      });
    }

    // 3. 按用户偏好排序
    const prefer = routing?.prefer ?? 'balanced';
    candidates.sort((a, b) => {
      const ca = a.getCapabilities();
      const cb = b.getCapabilities();

      switch (prefer) {
        case 'cheapest':
          return ca.estimatedCostPerImage - cb.estimatedCostPerImage;
        case 'fastest':
          return ca.averageGenerationTimeMs - cb.averageGenerationTimeMs;
        case 'highest_quality':
          // 质量 = 能力分：IP-Adapter + ControlNet + 高分辨率 = 质量更高
          return this.qualityScore(cb) - this.qualityScore(ca);
        case 'most_consistent':
          return (cb.supportsIPAdapter ? 10 : 0) + (cb.supportsControlNet ? 10 : 0)
               - (ca.supportsIPAdapter ? 10 : 0) - (ca.supportsControlNet ? 10 : 0);
        default:
          return 0;
      }
    });

    // 4. 过滤超预算/超延迟
    if (routing?.maxCost) {
      candidates = candidates.filter(p => p.getCapabilities().estimatedCostPerImage <= routing.maxCost!);
    }
    if (routing?.maxLatency) {
      candidates = candidates.filter(p => p.getCapabilities().averageGenerationTimeMs <= routing.maxLatency!);
    }

    if (candidates.length === 0) {
      throw new Error(`No model matches criteria: ${JSON.stringify(routing)}`);
    }

    return candidates[0];
  }

  /** 质量分：综合能力评分 */
  private qualityScore(caps: ModelCapabilities): number {
    let score = 0;
    if (caps.supportsIPAdapter) score += 30;
    if (caps.supportsControlNet) score += 30;
    if (caps.supportsReferenceImage) score += 10;
    if (caps.supportsImg2Img) score += 5;
    score += Math.min(caps.maxResolution.width / 100, 10);
    return score;
  }

  /** 健康检查所有模型 */
  async healthCheckAll(): Promise<Record<string, boolean>> {
    const results: Record<string, boolean> = {};
    await Promise.all(
      Array.from(this.providers.entries()).map(async ([id, p]) => {
        results[id] = await p.healthCheck().catch(() => false);
      })
    );
    return results;
  }
}

// 全局单例
const modelRegistry = new ModelRegistry();
```

---

## 5. 完整实现示例

### 5.1 Mock Provider（测试/开发用）

```typescript
// ============================================================
// MockImageProvider — 零外部依赖，开发/测试/CI 用
// ============================================================

class MockImageProvider implements ModelProvider {
  readonly modelId = 'mock-image-v1';
  readonly modelVersion = '1.0.0';
  readonly provider = 'mock';
  readonly modelType = 'image' as const;

  private apiKey: string;

  constructor(config: { apiKey: string }) {
    this.apiKey = config.apiKey;
  }

  async generateImage(input: UnifiedImageInput): Promise<GenerationOutput> {
    // 模拟延迟
    const delay = 200 + Math.random() * 800;
    await new Promise(r => setTimeout(r, delay));

    // ⭐ 模拟一致性：如果给了 IP-Adapter 参考图，改变生成结果的行为
    const hasCharacterRef = input.referenceImages?.some(r => r.type === 'character_face');
    const hasDepthMap = input.referenceImages?.some(r => r.type === 'scene_depth');

    const seed = input.seed ?? Math.floor(Math.random() * 2147483647);
    const assetId = `mock-img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    return {
      assets: [{
        id: assetId,
        url: `https://mock.cdn.cineflow.app/images/${assetId}.png`,
        thumbnailUrl: `https://mock.cdn.cineflow.app/images/${assetId}_thumb.webp`,
        contentHash: this.fakeHash(input.prompt + seed),
        width: input.width,
        height: input.height,
        format: 'png',
      }],
      modelId: this.modelId,
      modelVersion: this.modelVersion,
      seed,
      generationTimeMs: Math.round(delay),
      costUsd: 0,                    // mock 免费
      cached: false,
      score: {
        aestheticScore: 6 + Math.random() * 3,      // 6-9
        faceSimilarity: hasCharacterRef ? 0.85 + Math.random() * 0.1 : 0.5 + Math.random() * 0.3,
        styleMatch: 0.7 + Math.random() * 0.2,
        overallScore: 65 + Math.random() * 25,
      },
    };
  }

  async generateVideo(_input: UnifiedVideoInput): Promise<GenerationOutput> {
    throw new Error('MockImageProvider does not support video generation');
  }

  getCapabilities(): ModelCapabilities {
    return {
      modelId: this.modelId,
      modelType: 'image',
      maxResolution: { width: 2048, height: 2048 },
      supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
      estimatedCostPerImage: 0,
      supportsReferenceImage: true,
      supportsControlNet: true,
      supportsIPAdapter: true,
      supportsInpainting: false,
      supportsImg2Img: true,
      supportsTextToVideo: false,
      supportsImageToVideo: false,
      maxSteps: 50,
      maxCfgScale: 20,
      maxPromptLength: 4000,
      rateLimitPerMinute: 999,
      maxConcurrency: 10,
      averageGenerationTimeMs: 500,
    };
  }

  async healthCheck(): Promise<boolean> { return true; }
  async cancel(_requestId: string): Promise<void> {}

  private fakeHash(input: string): string {
    return Array.from(input).reduce((h, c) => (Math.imul(31, h) + c.charCodeAt(0)) | 0, 0).toString(16);
  }
}
```

### 5.2 Flux Provider（真实实现骨架）

```typescript
// ============================================================
// FluxProvider — 对接 Black Forest Labs Flux API
// ============================================================

class FluxProvider implements ModelProvider {
  readonly modelId = 'flux-1.1-pro';
  readonly modelVersion = '1.1';
  readonly provider = 'black-forest-labs';
  readonly modelType = 'image' as const;

  private apiKey: string;
  private baseUrl: string;
  private httpClient: HttpClient;    // 注入 HTTP 客户端

  constructor(config: FluxConfig, httpClient: HttpClient) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl ?? 'https://api.bfl.ml';
    this.httpClient = httpClient;
  }

  // ⭐ 核心：将统一输入翻译为 Flux API 参数
  async generateImage(input: UnifiedImageInput): Promise<GenerationOutput> {
    const startTime = Date.now();

    // 1. 翻译 prompt：注入风格前缀/后缀
    let prompt = input.prompt;
    if (input.consistency?.style?.enabled) {
      if (input.consistency.style.promptPrefix) {
        prompt = input.consistency.style.promptPrefix + ', ' + prompt;
      }
      if (input.consistency.style.promptSuffix) {
        prompt = prompt + ', ' + input.consistency.style.promptSuffix;
      }
    }

    // 2. 翻译分辨率 → Flux aspect_ratio
    const aspectRatio = this.inferAspectRatio(input.width, input.height);

    // 3. 构建 Flux 请求体
    const body: Record<string, any> = {
      prompt,
      aspect_ratio: aspectRatio,
      guidance_scale: input.cfgScale ?? 7.5,
      steps: input.steps ?? 28,
      seed: input.seed,
      output_format: 'png',
      safety_tolerance: 2,
    };

    if (input.negativePrompt) {
      body.negative_prompt = input.negativePrompt;
    }

    // ⚠️ Flux 不支持 IP-Adapter/ControlNet natively。
    //    如果需要一致性控制，只能用 prompt 工程（注入角色描述词）。
    //    真正的 IP-Adapter 需要走 Stable Diffusion + ComfyUI。
    if (input.consistency?.ipAdapter?.enabled) {
      // Flux 不支持 → 降级为 prompt 注入
      this.logWarn('Flux does not support IP-Adapter. Consistency may be weaker than with SD+ComfyUI.');
      // 可以将参考图的视觉特征作为文本描述追加到 prompt
    }

    // 4. 调用 API
    const response = await this.httpClient.post(
      `${this.baseUrl}/v1/flux-pro-1.1`,
      body,
      { headers: { 'x-key': this.apiKey } }
    );

    if (response.status !== 200) {
      throw new ModelAPIError(this.modelId, response.status, response.data);
    }

    const data = response.data;
    const generationTime = Date.now() - startTime;

    // 5. 翻译响应 → 统一输出
    const asset = await this.downloadAndStore(data.result.sample, input);

    return {
      assets: [asset],
      modelId: this.modelId,
      modelVersion: this.modelVersion,
      seed: data.result.seed ?? input.seed ?? 0,
      generationTimeMs: generationTime,
      costUsd: this.estimateCost(input),
      cached: false,
    };
  }

  async generateVideo(_input: UnifiedVideoInput): Promise<GenerationOutput> {
    throw new Error('Flux does not support video generation');
  }

  getCapabilities(): ModelCapabilities {
    return {
      modelId: this.modelId,
      modelType: 'image',
      maxResolution: { width: 1440, height: 1440 },
      supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'],
      estimatedCostPerImage: 0.04,
      supportsReferenceImage: false,       // ← 不支持！
      supportsControlNet: false,           // ← 不支持！
      supportsIPAdapter: false,            // ← 不支持！
      supportsInpainting: false,
      supportsImg2Img: false,
      supportsTextToVideo: false,
      supportsImageToVideo: false,
      maxSteps: 50,
      maxCfgScale: 20,
      maxPromptLength: 4000,
      rateLimitPerMinute: 10,
      maxConcurrency: 2,
      averageGenerationTimeMs: 8000,
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.httpClient.get(`${this.baseUrl}/v1/my/finetunes`, {
        headers: { 'x-key': this.apiKey },
        timeout: 5000,
      });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  async cancel(requestId: string): Promise<void> {
    // Flux API 不支持取消正在进行的生成
    this.logWarn('Flux does not support cancellation mid-generation');
  }

  // ── helpers ──
  private inferAspectRatio(w: number, h: number): string {
    const ratio = w / h;
    if (ratio > 1.7) return '21:9';
    if (ratio > 1.6) return '16:9';
    if (ratio > 1.2) return '4:3';
    if (ratio > 0.9) return '1:1';
    if (ratio > 0.7) return '3:4';
    return '9:16';
  }

  private estimateCost(input: UnifiedImageInput): number {
    const pixels = input.width * input.height;
    if (pixels <= 1024 * 1024) return 0.04;
    return 0.06;
  }

  private async downloadAndStore(url: string, input: UnifiedImageInput): Promise<GeneratedAsset> {
    // 下载图片 → 上传到 S3 → 返回 CDN URL + contentHash
    throw new Error('Not implemented in skeleton');
  }

  private logWarn(msg: string) {
    console.warn(`[FluxProvider] ${msg}`);
  }
}

// ⚠️ 重点：Flux 不支持 IP-Adapter/ControlNet。
//    如果用户需要强一致性，应该自动切换到 SD+ComfyUI（通过 ModelRegistry 路由）。
```

### 5.3 ComfyUI Provider（支持 IP-Adapter / ControlNet）

```typescript
// ============================================================
// ComfyUIProvider — 对接本地 ComfyUI（SDXL + IP-Adapter + ControlNet）
// ============================================================

class ComfyUIProvider implements ModelProvider {
  readonly modelId = 'sdxl-comfyui';
  readonly modelVersion = '1.0';
  readonly provider = 'stability-ai';
  readonly modelType = 'image' as const;

  private wsUrl: string;          // ComfyUI WebSocket 地址

  constructor(config: ComfyUIConfig) {
    this.wsUrl = config.wsUrl;
  }

  async generateImage(input: UnifiedImageInput): Promise<GenerationOutput> {
    // ComfyUI 需要构建 JSON workflow，而非简单的 API 参数。
    // 这里构建一个包含 IP-Adapter + ControlNet 的 workflow JSON。
    const workflow = this.buildComfyUIWorkflow(input);
    const result = await this.queueAndWait(workflow);
    return this.translateComfyUIOutput(result, input);
  }

  /**
   * ⭐ 构建 ComfyUI workflow JSON。
   *   这是 ComfyUI 的核心：节点 + 连线 → JSON。
   */
  private buildComfyUIWorkflow(input: UnifiedImageInput): Record<string, any> {
    const nodes: Record<string, any> = {};
    let nodeId = 0;
    const nextId = () => String(++nodeId);

    // ── 基础链路：Checkpoint → CLIP → KSampler → VAE Decode → Save ──
    const checkpoint = nextId();
    nodes[checkpoint] = {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' }
    };

    const clipPos = nextId();
    const clipNeg = nextId();

    // ⭐ IP-Adapter 注入
    let ipAdapterNode: string | null = null;
    if (input.consistency?.ipAdapter?.enabled && input.consistency.ipAdapter.imageUrl) {
      const loadImg = nextId();
      nodes[loadImg] = {
        class_type: 'LoadImage',
        inputs: { image: input.consistency.ipAdapter.imageUrl }
      };

      ipAdapterNode = nextId();
      nodes[ipAdapterNode] = {
        class_type: 'IPAdapter',
        inputs: {
          model: [checkpoint, 0],
          ipadapter_file: 'ip-adapter-plus-face_sdxl_vit-h.safetensors',
          image: [loadImg, 0],
          weight: input.consistency.ipAdapter.weight,
          weight_type: 'linear',
        }
      };
    }

    // ⭐ ControlNet Depth 注入
    let controlNetNode: string | null = null;
    if (input.consistency?.controlNet?.enabled && input.consistency.controlNet.imageUrl) {
      const loadDepth = nextId();
      nodes[loadDepth] = {
        class_type: 'LoadImage',
        inputs: { image: input.consistency.controlNet.imageUrl }
      };

      controlNetNode = nextId();
      nodes[controlNetNode] = {
        class_type: 'ControlNetApplyAdvanced',
        inputs: {
          positive: [clipPos, 0],
          negative: [clipNeg, 0],
          control_net: 'diffusers_xl_depth_full.safetensors',
          image: [loadDepth, 0],
          strength: input.consistency.controlNet.weight,
          start_percent: 0, end_percent: 1,
        }
      };
    }

    // ── 文本编码 ──
    let prompt = input.prompt;
    if (input.consistency?.style?.enabled) {
      prompt = (input.consistency.style.promptPrefix ?? '') + prompt + (input.consistency.style.promptSuffix ?? '');
    }

    const posEncode = nextId();
    nodes[posEncode] = {
      class_type: 'CLIPTextEncode',
      inputs: { clip: [checkpoint, 1], text: prompt }
    };

    const negEncode = nextId();
    nodes[negEncode] = {
      class_type: 'CLIPTextEncode',
      inputs: {
        clip: [checkpoint, 1],
        text: input.negativePrompt ?? input.consistency?.style?.negativePrompt ?? 'low quality, blurry, distorted'
      }
    };

    // ── KSampler ──
    const sampler = nextId();
    nodes[sampler] = {
      class_type: 'KSampler',
      inputs: {
        model: ipAdapterNode ? [ipAdapterNode, 0] : [checkpoint, 默认0],
        positive: controlNetNode ? [controlNetNode, 0] : [posEncode, 0],
        negative: controlNetNode ? [controlNetNode, 1] : [negEncode, 0],
        seed: input.seed ?? Math.floor(Math.random() * 2147483647),
        steps: input.steps ?? 28,
        cfg: input.cfgScale ?? 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0,
      }
    };

    // ── 输出 ──
    const vaeDecode = nextId();
    nodes[vaeDecode] = { class_type: 'VAEDecode', inputs: { samples: [sampler, 0], vae: [checkpoint, 2] } };

    const save = nextId();
    nodes[save] = { class_type: 'SaveImage', inputs: { images: [vaeDecode, 0], filename_prefix: 'cineflow' } };

    return nodes;
  }

  async generateVideo(_input: UnifiedVideoInput): Promise<GenerationOutput> {
    throw new Error('ComfyUI does not support video generation');
  }

  getCapabilities(): ModelCapabilities {
    return {
      modelId: this.modelId,
      modelType: 'image',
      maxResolution: { width: 2048, height: 2048 },
      supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
      estimatedCostPerImage: 0.01,     // 本地运行，只算电费
      supportsReferenceImage: true,
      supportsControlNet: true,        // ← ✅
      supportsIPAdapter: true,         // ← ✅ 这就是为什么需要 ComfyUI
      supportsInpainting: true,
      supportsImg2Img: true,
      supportsTextToVideo: false,
      supportsImageToVideo: false,
      maxSteps: 150,
      maxCfgScale: 30,
      maxPromptLength: 10000,
      rateLimitPerMinute: 60,          // 本地，不限流
      maxConcurrency: 2,               // GPU 限制
      averageGenerationTimeMs: 5000,
    };
  }

  async healthCheck(): Promise<boolean> { /* WebSocket ping ComfyUI */ return true; }
  async cancel(_requestId: string): Promise<void> { /* 中断 ComfyUI queue prompt */ }

  private async queueAndWait(workflow: Record<string, any>): Promise<any> { /* 实现略 */ }
  private translateComfyUIOutput(result: any, input: UnifiedImageInput): GenerationOutput {
    throw new Error('Not implemented');
  }
}
```

### 5.4 Runway Provider（视频）

```typescript
// ============================================================
// RunwayProvider — 对接 Runway Gen-3 Alpha API（图生视频）
// ============================================================

class RunwayProvider implements ModelProvider {
  readonly modelId = 'runway-gen3';
  readonly modelVersion = 'gen3-alpha';
  readonly provider = 'runway';
  readonly modelType = 'video' as const;

  private apiKey: string;
  private baseUrl = 'https://api.runwayml.com';

  constructor(config: { apiKey: string }, private httpClient: HttpClient) {
    this.apiKey = config.apiKey;
  }

  async generateImage(_input: UnifiedImageInput): Promise<GenerationOutput> {
    throw new Error('Runway is a video model, not image');
  }

  async generateVideo(input: UnifiedVideoInput): Promise<GenerationOutput> {
    const startTime = Date.now();

    // 1. 上传起始帧
    const imageId = await this.uploadImage(input.startImageUrl);

    // 2. 发起生成任务
    const body: Record<string, any> = {
      mode: 'gen3a',
      imageId,
      duration: input.duration,
      promptImage: true,
    };
    if (input.prompt) body.promptText = input.prompt;
    if (input.motionStrength) body.motion = input.motionStrength;
    if (input.seed) body.seed = input.seed;

    const taskResponse = await this.httpClient.post(
      `${this.baseUrl}/v1/tasks`,
      body,
      { headers: { Authorization: `Bearer ${this.apiKey}` } }
    );
    const taskId = taskResponse.data.id;

    // 3. 轮询直到完成
    const result = await this.pollTask(taskId, 120000); // 2 分钟超时

    // 4. 下载视频 → 上传 S3 → 返回
    const asset = await this.downloadAndStore(result.output[0], input);

    return {
      assets: [asset],
      modelId: this.modelId,
      modelVersion: this.modelVersion,
      seed: input.seed ?? 0,
      generationTimeMs: Date.now() - startTime,
      costUsd: this.estimateCost(input),
      cached: false,
    };
  }

  getCapabilities(): ModelCapabilities {
    return {
      modelId: this.modelId,
      modelType: 'video',
      maxResolution: { width: 1280, height: 720 },
      supportedAspectRatios: ['16:9'],
      estimatedCostPerImage: 0.05,
      supportsReferenceImage: true,
      supportsControlNet: false,
      supportsIPAdapter: false,
      supportsInpainting: false,
      supportsImg2Img: false,
      supportsTextToVideo: true,
      supportsImageToVideo: true,
      maxSteps: 0,
      maxCfgScale: 0,
      maxPromptLength: 500,
      maxDuration: 10,
      rateLimitPerMinute: 2,
      maxConcurrency: 1,
      averageGenerationTimeMs: 60000,
    };
  }

  async healthCheck(): Promise<boolean> { /* ping Runway */ return true; }
  async cancel(taskId: string): Promise<void> {
    await this.httpClient.delete(`${this.baseUrl}/v1/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${this.apiKey}` }
    });
  }

  // ── helpers ──
  private async uploadImage(url: string): Promise<string> { /* 实现略 */ }
  private async pollTask(taskId: string, timeoutMs: number): Promise<any> { /* 实现略 */ }
  private async downloadAndStore(url: string, input: UnifiedVideoInput): Promise<GeneratedAsset> { /* 实现略 */ }
  private estimateCost(input: UnifiedVideoInput): number { return input.duration > 5 ? 0.10 : 0.05; }
}
```

---

## 6. Provider 注册（Python 侧实现）

```python
# ============================================================
# Python AI Executor: ai-executor/adapters/registry.py
# ⭐ 实际运行时注册在 Python 侧，NestJS 通过 gRPC 查询
# ============================================================

class AdapterRegistry:
    """Python 侧的模型注册中心"""
    _image_adapters: dict[str, ImageAdapter] = {}
    _video_adapters: dict[str, VideoAdapter] = {}

    @classmethod
    def register_image(cls, adapter: ImageAdapter):
        cls._image_adapters[adapter.model_id] = adapter

    @classmethod
    def get_image(cls, model_id: str) -> ImageAdapter:
        return cls._image_adapters[model_id]

    # ... 同 TS 接口契约


# ============================================================
# 启动时注册（ai-executor/main.py）
# ============================================================

def register_adapters():
    # 图片模型
    AdapterRegistry.register_image(FluxAdapter(
        api_key=os.getenv("FLUX_API_KEY"),
        api_url=os.getenv("FLUX_API_URL", "https://api.bfl.ml"),
    ))
    AdapterRegistry.register_image(ComfyUIAdapter(
        ws_url=os.getenv("COMFYUI_WS_URL", "ws://localhost:8188"),
    ))
    
    # 开发环境 Mock
    if os.getenv("ENV") != "production":
        AdapterRegistry.register_image(MockImageAdapter())
    
    # 视频模型
    AdapterRegistry.register_video(RunwayAdapter(
        api_key=os.getenv("RUNWAY_API_KEY"),
    ))
    AdapterRegistry.register_video(KlingAdapter(
        api_key=os.getenv("KLING_API_KEY"),
    ))

    logger.info(f"Registered {len(AdapterRegistry._image_adapters)} image + "
                f"{len(AdapterRegistry._video_adapters)} video adapters")


# ⭐ NestJS 通过 gRPC 查询模型列表和调用生成：
#   gRPC ListModels → 返回 AdapterRegistry 中的所有模型 + capabilities
#   gRPC ExecuteImageNode(imageNodeRequest) → 翻译为 UnifiedImageInput → adapter.generate()
```

```typescript
// ============================================================
// TypeScript 侧：仅用于类型契约 + Mock 开发 + Auto Router 决策
// ============================================================

// NestJS AiTaskProcessor 中的实际调用路径：
// processor → grpcClient.executeImageGen(params)
//   → Python AdapterRegistry.get(params.model).generate(unifiedInput)
//   → 返回 GenerationOutput

// TypeScript 侧不直接实例化 FluxProvider / RunwayProvider
// MockImageProvider 仅在 dev/test 环境绕过 gRPC 使用
```

---

## 7. Provider 调用路径

```typescript
// ============================================================
// ⭐ 实际运行时调用路径
// ============================================================

// 路径：NestJS Worker → gRPC → Python Adapter → AI API

// NestJS AiTaskProcessor.process():
//   const result = await this.grpcClient.executeImageGen({
//     nodeExecutionId, params, consistencyConfig, upstreamAssetRefs
//   });
//
// gRPC proto 消息 ImageNodeRequest 的结构 = UnifiedImageInput + 执行上下文
// Python grpc_server 收到后翻译为 UnifiedImageInput → AdapterRegistry.get(model).generate()

// ============================================================
// 开发/测试：Mock Provider (TypeScript 侧，绕过 gRPC)
// ============================================================

// 仅 DEV 模式使用，不经过 Python 微服务
const mockProvider = new MockImageProvider({ apiKey: 'dev' });

const result = await mockProvider.generateImage({
  core: { prompt: 'A cinematic portrait', width: 1024, height: 1024, seed: 42 },
  references: [],
  consistency: { strategy: 'balanced', /* ... */ },
});
// → 返回占位图 URL + 模拟评分，延迟 200-1000ms
```

```python
# ============================================================
# Python 侧：gRPC Handler → Adapter 调用
# ============================================================

# ai-executor/server/grpc_server.py

class AIExecutorServicer(AIExecutorServicer):

    async def ExecuteImageNode(self, request: ImageNodeRequest, context):
        # 1. 翻译 gRPC 请求 → UnifiedImageInput
        unified_input = self._proto_to_unified(request)
        
        # 2. 获取适配器
        model_id = request.unified_image_params.model  # e.g. "flux-1.1-pro"
        adapter = AdapterRegistry.get_image(model_id)
        
        # 3. 生成（流式推送进度）
        task = await adapter.generate_image(unified_input)
        
        # 4. 流式返回进度 + 结果
        async for progress in adapter.wait_for_completion_streaming(task.task_id):
            if progress.status == 'completed':
                yield GenerationProgress(result=FinalResult(
                    status='completed',
                    assets=progress.result.assets,
                    score=progress.result.score,
                    cost=progress.result.cost,
                    generation_time_ms=progress.result.generation_time_ms,
                ))
            elif progress.preview_url:
                yield GenerationProgress(preview=PreviewImage(url=progress.preview_url))
            else:
                yield GenerationProgress(progress=ProgressUpdate(
                    percentage=progress.progress_pct,
                    stage=progress.stage,
                ))
```

---

## 8. 扩展指南 — 新增一个模型只需 3 步

```
第 1 步：在 Python 侧创建 Adapter 类

  # ai-executor/adapters/image/new_model_adapter.py

  class NewModelAdapter(ImageAdapter):
      model_id = 'new-model-v1'
      model_version = '1.0'
      provider = 'new-company'

      async def generate(self, params: UnifiedImageParams) -> GenerationResult:
          # 1. 翻译 UnifiedImageParams → New Model API 参数
          # 2. 调用 API
          # 3. 翻译响应 → GenerationResult

      def capabilities(self) -> AdapterCapabilities:
          return AdapterCapabilities(
              max_resolution=(2048, 2048),
              supports_ip_adapter=True,
              # ... 如实声明能力
          )

第 2 步：注册到 AdapterRegistry（ai-executor/main.py）

  AdapterRegistry.register_image(NewModelAdapter(api_key=os.getenv("NEW_MODEL_KEY")))

第 3 步：NestJS 和前端自动感知

  # gRPC ListModels → 自动包含新模型
  # GET /api/models → 前端模型选择器自动出现新模型
  # 前端根据 capabilities 动态显示/隐藏 IP-Adapter/ControlNet 配置项
```

**不修改任何 NestJS 代码，不修改任何前端代码。** 这就是 Adapter + Registry + gRPC 的威力。

---

## 9. 错误处理 — 标准化错误码 + 自动 fallback

```typescript
// ⭐ v1.1：基于标准化错误码的自动 fallback 决策

function shouldFallback(error: ProviderError): boolean {
  switch (error.code) {
    case ProviderErrorCode.MODEL_UNAVAILABLE:
    case ProviderErrorCode.TIMEOUT:
    case ProviderErrorCode.CUDA_OOM:
      return true;  // 这些错误 → 直接换模型
    case ProviderErrorCode.RATE_LIMITED:
      return true;  // 限流 → 换模型或等待
    case ProviderErrorCode.INVALID_PARAMS:
    case ProviderErrorCode.CONTENT_FILTERED:
    case ProviderErrorCode.AUTH_FAILED:
      return false; // 这些错误换模型也没用
    default:
      return true;
  }
}

function shouldRetry(error: ProviderError): boolean {
  return error.code === ProviderErrorCode.RATE_LIMITED 
      || error.code === ProviderErrorCode.TIMEOUT;
}
```

---

## 10. Auto Model Router — 智能路由 🔥

```typescript
// ============================================================
// ⭐ AutoRouter 在 NestJS 侧做路由决策，实际调用走 gRPC
// ============================================================

@Injectable()
class AutoModelRouter {
  constructor(
    private grpcClient: GrpcClientService,  // ← 唯一 AI 调用入口
    private modelQueryService: ModelQueryService,  // gRPC ListModels 缓存
  ) {}

  /**
   * 根据输入 + 用户偏好，自动选择最优模型。
   * 决策在 NestJS 侧完成（查询 Python 的 capabilities），
   * 但实际生成调用走 gRPC。
   */
  async selectAndGenerate(
    input: UnifiedImageInput,
    preferredModelId?: string,
  ): Promise<GenerationOutput> {
    // 1. 查询可用模型列表（gRPC ListModels → 缓存）
    const models = await this.modelQueryService.listModels('image');

    // 2. 按 routing 偏好排序
    const candidates = this.rankByPreference(models, input.routing);

    // 3. 逐个尝试（gRPC 调用，每次都可能路由到 Python 的不同 Adapter）
    for (const model of candidates) {
      try {
        return await this.grpcClient.executeImageGen({
          params: input,
          modelId: model.modelId,
          // ... other gRPC fields
        });
      } catch (error) {
        if (error.code === ProviderErrorCode.MODEL_UNAVAILABLE) continue;
        throw error;
      }
    }
    throw new Error('All models failed');
  }

  private rankByPreference(models: ModelSummary[], routing?: RoutingHint): ModelSummary[] {
    const prefer = routing?.prefer ?? 'balanced';
    return [...models].sort((a, b) => {
      switch (prefer) {
        case 'cheapest': return a.capabilities.estimatedCostPerImage - b.capabilities.estimatedCostPerImage;
        case 'fastest': return a.capabilities.averageGenerationTimeMs - b.capabilities.averageGenerationTimeMs;
        case 'most_consistent': return (b.capabilities.supportsIPAdapter ? 10 : 0) - (a.capabilities.supportsIPAdapter ? 10 : 0);
        default: return 0;
      }
    });
  }
}
```

**调用路径**：

```
AutoRouter.selectAndGenerate(input)
  → grpcClient.executeImageGen(params, modelId='comfyui')
    → Python AdapterRegistry.get('comfyui').generate(unifiedInput)
      → ComfyUI WebSocket → diffusion → result
    ← gRPC stream: GenerationProgress { preview, progress, result }
  ← GenerationOutput { assets, score, cost }
```

---

> **关联文档**：BACKEND.md §6（gRPC Bridge 连接 Python executor 实际调用这些 Provider）。
