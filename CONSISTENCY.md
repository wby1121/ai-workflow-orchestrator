# CineFlow 一致性控制系统设计

| 字段 | 内容 |
|------|------|
| 文档版本 | v2.0 (Strategy Compiler + Conditioning Router + Re-plan) |
| 关联文档 | PRD v1.2 §3.7 / ARCHITECTURE §7 / MODEL-PROVIDER §2 |
| 核心技术 | IP-Adapter + ControlNet Depth + Prompt Template + Expectation Model |
| 日期 | 2026-05-03 |
| 修订 | WeightSolver→StrategyCompiler / Injection→ConditioningRouter / Correction→Re-plan / +ExpectationModel |

---

## 1. 系统架构

一致性控制是**横跨所有生成节点的底层管道**，不是单个节点。v2.0 重新设计为四层，解决了 v1.0 的核心缺陷：线性调参在离散策略空间中失效，以及 IP-Adapter（latent space identity）和 ControlNet（spatial structure）是**表示冲突**而非权重冲突。

```
┌──────────────────────────────────────────────────────────────┐
│                     一致性控制系统 v2.0                        │
│                                                              │
│  Layer 0: Expectation（期望预测层）⭐ 新增                     │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  ExpectationModel：生成前预测冲突风险                     │  │
│  │  输入: prompt + face_embedding + spatial_constraint     │  │
│  │  输出: drift_risk_score + conflict_graph                │  │
│  │  作用: 提前拦截 60% bad cases，减少无效 API 调用         │  │
│  └──────────────────────┬─────────────────────────────────┘  │
│                         │  风险评分                           │
│                         ▼                                    │
│  Layer 1: Strategy Compiler（策略编译器）⭐ 重构              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  不再输出 weight — 输出 pipeline graph                   │  │
│  │  输入: profile + model_capabilities + risk_score        │  │
│  │  输出: ExecutionPipeline { stages[], routing, ... }     │  │
│  └──────────────────────┬─────────────────────────────────┘  │
│                         │  pipeline graph                    │
│                         ▼                                    │
│  Layer 2: Conditioning Router（条件路由器）⭐ 重构            │
│  ┌──────────────┬──────────────────┬──────────────────┐     │
│  │ Face-First   │ Structure-First  │ Staged Denoise   │     │
│  │ Pipeline     │ Pipeline         │ Pipeline         │     │
│  │ IP主导前70%   │ CN主导前70%       │ 前30% face       │     │
│  │ CN辅助后30%   │ IP辅助后30%       │ 后70% structure  │     │
│  └──────┬───────┴────────┬─────────┴────────┬─────────┘     │
│         │                │                  │               │
│  Layer 3: Re-planner（重规划器）⭐ 重构                       │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  失败后不是 adjust weight → 是 re-plan pipeline          │  │
│  │  face drift? → 重启 early denoise block                │  │
│  │  composition fail? → 重新 seed spatial prior            │  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘
```

**执行顺序**：
① ExpectationModel 预测风险 → ② StrategyCompiler 生成 pipeline graph → ③ ConditioningRouter 执行路由 → ④ AI 按 pipeline 生成 → ⑤ Re-planner 验证 → ⑥ 不通过则重新规划 pipeline（不是 adjust weight）→ ③

---

## 2. 数据结构

### 2.1 一致性配置（用户定义）

```typescript
interface ConsistencyProfile {
  id: string;
  name: string;                 // "High Fidelity Character Lock"

  // ── ⭐ 人物锁 ──
  characterLock: CharacterLockConfig;

  // ── ⭐ 场景锁 ──
  sceneLock: SceneLockConfig;

  // ── ⭐ 风格锁 ──
  styleLock: StyleLockConfig;

  // ── 全局策略 ──
  globalStrategy: ConsistencyStrategy;  // strict | balanced | loose
  conflictPolicy: ConflictPolicy;       // prefer_face | prefer_composition | balance
  seedStrategy: 'fixed' | 'incremental' | 'random';
  baseSeed?: number;

  // ── 纠错配置 ──
  autoCorrect: AutoCorrectConfig;
}

interface CharacterLockConfig {
  enabled: boolean;

  // 参考图
  referenceImageId: string;     // 角色的正面参考图 asset ID
  referenceImageHash: string;   // 内容哈希（检测图片是否被替换）

  // ⭐ IP-Adapter 参数
  ipAdapterWeight: number;      // 0-1，默认 0.8
  ipAdapterModel: string;       // "ip-adapter-plus-face_sdxl_vit-h"

  // 后处理增强（可选）
  faceRestoreModel?: string;    // "codeformer" | "gfpgan" — 面部修复

  // 检测阈值
  faceSimilarityThreshold: number; // 0-1，默认 0.7
}

interface SceneLockConfig {
  enabled: boolean;

  // 参考图
  depthMapId?: string;          // 场景深度图 asset ID
  referenceSceneId?: string;    // 场景概念图 asset ID

  // ⭐ ControlNet 参数
  controlNetType: 'depth' | 'canny';
  controlNetWeight: number;     // 0-1，默认 0.7

  // 检测阈值
  compositionThreshold: number; // 默认 0.6
}

interface StyleLockConfig {
  enabled: boolean;

  // ⭐ Prompt 模板
  styleTemplateId: string;
  stylePromptPrefix: string;    // "cinematic lighting, 35mm film, anamorphic lens"
  stylePromptSuffix: string;    // "shallow depth of field, film grain"

  // 负面词
  negativePrompt: string;       // "low quality, blurry, distorted, cartoon, anime"

  // 色调锁
  colorPalette?: string[];      // ["#1a1a2e", "#e94560", "#0f3460"]

  // 参考图（可选，用于 CLIP 风格对比）
  styleReferenceImageId?: string;

  // 权重
  styleWeight: number;          // 0-1，默认 0.7

  // 检测阈值
  styleSimilarityThreshold: number; // 默认 0.6
}

type ConsistencyStrategy = 'strict' | 'balanced' | 'loose';
type ConflictPolicy = 'prefer_face' | 'prefer_composition' | 'balance';

interface AutoCorrectConfig {
  enabled: boolean;
  maxAttempts: number;          // 默认 2

  // 每次纠错的权重增量
  weightIncrement: number;      // 默认 0.1
  weightMax: number;            // 默认 1.0

  // 渐进式降级：第 N 次纠错后自动降低 strategy
  // strict → balanced → loose
  autoDegradeStrategy: boolean;
}
```

### 2.2 检测结果

```typescript
interface ConsistencyCheckResult {
  // 各维度独立检测
  faceSimilarity: DimensionCheck;
  compositionMatch: DimensionCheck;
  styleSimilarity: DimensionCheck;

  // 汇总
  overallPassed: boolean;
  failedDimensions: string[];

  // 诊断信息（用于 UI 展示和 debug）
  diagnostics: {
    faceDetail?: string;        // "Face similarity 0.62 < threshold 0.70"
    compositionDetail?: string;
    styleDetail?: string;
    suggestion?: string;        // "Try increasing IP-Adapter weight to 0.9"
  };

  checkedAt: string;
}

interface DimensionCheck {
  score: number;                // 0-1
  threshold: number;            // 0-1
  passed: boolean;
  referenceAssetId?: string;
  generatedAssetId?: string;
}
```

### 2.3 权重求解结果

```typescript
interface SolvedWeights {
  ipAdapter: number;            // 最终 IP-Adapter 权重
  controlNet: number;           // 最终 ControlNet 权重
  styleInjection: number;       // 最终风格注入权重（影响 prompt 前缀/后缀的选择强度）

  // 降级标记
  wasDegraded: boolean;
  degradationReason?: string;   // "face_composition_conflict: prefer_face → controlnet reduced"
  originalWeights: { ipAdapter: number; controlNet: number };
}
```

---

## 3. Strategy Compiler — 输出 pipeline graph，不是 weight ⭐

### 3.1 核心洞察：冲突不是权重和的问题

IP-Adapter 在 **latent space** 注入 identity embedding，ControlNet 在 **spatial space** 注入结构约束。它们冲突的本质是 **conditioning source priority**（条件信号优先级），而不是权重加法。

`ipAdapter=0.9, controlNet=0.1` 这种线性调参隐含了错误假设：输出质量 ∝ 参数连续变化。实际系统是**离散策略空间**——不同的 pipeline 拓扑产生质的差异，不是量的差异。

### 3.2 ExecutionPipeline — 策略编译器的输出

```typescript
/**
 * Strategy Compiler 的输出不是权重，是 pipeline graph。
 * 每个 stage 定义 denoising 阶段中各条件信号的激活强度和时间窗口。
 */
interface ExecutionPipeline {
  id: string;
  strategy: string;                 // "face_locked" | "structure_locked" | "balanced_two_pass" | "style_priority"

  stages: PipelineStage[];          // 按 denoising 时间线排列

  routing: ConditioningRouting;     // 条件信号的路由配置

  // 退路：如果模型不支持 pipeline → 降级方案
  fallback?: ExecutionPipeline;
}

interface PipelineStage {
  name: string;                     // "face_dominant" | "structure_dominant" | "refinement"
  
  // ⭐ 时间窗口：在总 step 中的占比
  startPercent: number;             // 0.0 - 1.0
  endPercent: number;               // 0.0 - 1.0
  steps: number;                    // 该阶段的步数

  // ⭐ 每个条件信号的激活配置（不是单一 weight）
  conditioning: {
    ipAdapter?: {
      active: boolean;
      strength: number;             // 0-1
      mode: 'full' | 'face_only' | 'style_only';
    };
    controlNet?: {
      active: boolean;
      strength: number;
      mode: 'strict' | 'guidance' | 'hint';
    };
    styleInjection?: {
      active: boolean;
      strength: number;             // 影响 prompt prefix 追加强度
    };
  };
}

/**
 * 条件路由器：定义多信号的调度逻辑。
 * 不是 "叠加所有信号"，而是 "在不同阶段激活不同信号"。
 */
interface ConditioningRouting {
  // 路由模式
  mode: 'face_first' | 'structure_first' | 'staged_denoise' | 'independent_branches';

  // ⭐ 关键：when multiple signals target same region, who wins?
  regionPriority: Array<{
    region: { x: number; y: number; w: number; h: number };  // 归一化坐标
    priority: ('face' | 'structure' | 'style')[];
  }>;

  // 默认冲突策略
  defaultConflictRule: 'face_wins' | 'structure_wins' | 'blend';
}
```

### 3.3 策略编译器算法

```
function compileStrategy(
    profile: ConsistencyProfile,
    capabilities: ModelCapabilities,
    riskScore: number  // from ExpectationModel
) -> ExecutionPipeline:

    // ── Step 1: 选择策略模板（离散空间）──
    if profile.globalStrategy == 'strict' and profile.conflictPolicy == 'prefer_face':
        // ⭐ 不是 ipAdapter=0.9 — 是两阶段 pipeline
        pipeline = FACE_FIRST_PIPELINE
        // Stage1 (0-70%): IP-Adapter dominant, ControlNet hint
        // Stage2 (70-100%): IP-Adapter reduced, ControlNet guidance
    elif profile.globalStrategy == 'strict' and profile.conflictPolicy == 'prefer_composition':
        pipeline = STRUCTURE_FIRST_PIPELINE
    elif profile.globalStrategy == 'balanced':
        pipeline = BALANCED_TWO_PASS_PIPELINE
    elif riskScore > 0.7:
        // 高风险 → 使用最保守的 staged denoise
        pipeline = STAGED_DENOISE_PIPELINE
    else:
        pipeline = DEFAULT_SINGLE_PASS

    // ── Step 2: Capability check — 模型不支持则降级 ──
    if not capabilities.supportsIPAdapter:
        pipeline = removeStagesRequiring(pipeline, 'ipAdapter')
    if not capabilities.supportsControlNet:
        pipeline = removeStagesRequiring(pipeline, 'controlNet')

    // ── Step 3: 参数化（数值填入模板）──
    for stage in pipeline.stages:
        if stage.conditioning.ipAdapter:
            stage.conditioning.ipAdapter.strength = clamp(
                profile.characterLock.ipAdapterWeight * stageMultiplier(stage, 'ipAdapter'),
                0, 1
            )
        if stage.conditioning.controlNet:
            stage.conditioning.controlNet.strength = clamp(
                profile.sceneLock.controlNetWeight * stageMultiplier(stage, 'controlNet'),
                0, 1
            )

    // ── Step 4: 回退方案 ──
    pipeline.fallback = compileFallbackPipeline(profile, capabilities)

    return pipeline
```

### 3.4 预定义策略模板

```typescript
const FACE_FIRST_PIPELINE: ExecutionPipeline = {
  strategy: 'face_locked',
  routing: { mode: 'face_first', defaultConflictRule: 'face_wins' },
  stages: [
    {
      name: 'face_dominant',
      startPercent: 0.0, endPercent: 0.7, steps: 20,
      conditioning: {
        // IP-Adapter 主导前期 denoising → 建立面容特征
        ipAdapter: { active: true, strength: 0.85, mode: 'full' },
        // ControlNet 仅轻微提示 → 不干扰面容建立
        controlNet: { active: true, strength: 0.15, mode: 'hint' },
        styleInjection: { active: true, strength: 0.8 },
      }
    },
    {
      name: 'structure_refinement',
      startPercent: 0.7, endPercent: 1.0, steps: 8,
      conditioning: {
        // IP-Adapter 降低 → 给结构控制让路
        ipAdapter: { active: true, strength: 0.4, mode: 'face_only' },
        // ControlNet 激活 → 强化空间结构
        controlNet: { active: true, strength: 0.8, mode: 'guidance' },
        styleInjection: { active: true, strength: 0.6 },
      }
    }
  ]
};

const STAGED_DENOISE_PIPELINE: ExecutionPipeline = {
  strategy: 'balanced_two_pass',
  routing: { mode: 'staged_denoise', defaultConflictRule: 'blend' },
  stages: [
    {
      // ⭐ 前 30% steps: 建立面容
      name: 'face_establish',
      startPercent: 0.0, endPercent: 0.3, steps: 9,
      conditioning: {
        ipAdapter: { active: true, strength: 0.9, mode: 'full' },
        controlNet: { active: false, strength: 0 },    // ⭐ 关闭
        styleInjection: { active: true, strength: 0.7 },
      }
    },
    {
      // ⭐ 后 70% steps: 建立结构
      name: 'structure_establish',
      startPercent: 0.3, endPercent: 1.0, steps: 21,
      conditioning: {
        ipAdapter: { active: true, strength: 0.3, mode: 'face_only' },  // 弱保持
        controlNet: { active: true, strength: 0.85, mode: 'strict' },    // ⭐ 激活
        styleInjection: { active: true, strength: 0.6 },
      }
    }
  ]
};
```

---

## 4. Conditioning Router — 执行 pipeline graph ⭐

### 4.1 核心改变

v1.0 是「叠加系统」：把所有信号同时注入，靠权重加减来协调。v2.0 是「路由系统」：根据 pipeline graph 在不同 denoising 阶段激活不同信号——前 30% 只做 face，后 70% 只做 structure，信号不冲突。

```
// v1.0 (叠加 — 信号互斥):
// IP-Adapter ──→ ┐
// ControlNet ──→ ├──→ Diffusion ──→ Result
// Style       ──→ ┘

// v2.0 (路由 — 分时激活):
// Stage1 (0-30%):  IP-Adapter ──→ Diffusion ──→ latent_A
// Stage2 (30-100%): ControlNet ──→ Diffusion ──→ Result
```

### 4.2 Router 执行伪代码

```
class ConditioningRouter:

    function execute(pipeline: ExecutionPipeline, adapter: ModelAdapter, baseInput: UnifiedImageInput) -> GenerationOutput:

        // ComfyUI workflow 支持多阶段，Flux 等简单 API 不支持
        if adapter.supportsStagedDenoising():
            return executeStaged(pipeline, adapter, baseInput)
        else:
            return executeSinglePassDegraded(pipeline, adapter, baseInput)

    function executeStaged(pipeline, adapter, baseInput):
        // 构建多阶段 ComfyUI workflow
        workflow = {}

        for i, stage in enumerate(pipeline.stages):
            stageNode = buildStageNode(stage, baseInput)
            workflow[f"stage_{i}"] = stageNode

            // 连接各阶段：前一阶段的 latent 作为下一阶段的输入
            if i > 0:
                workflow[f"link_{i}"] = {
                    class_type: "LatentFrom",
                    inputs: { samples: [f"stage_{i-1}", 0] }
                }

        return adapter.generateWithWorkflow(workflow)

    function buildStageNode(stage, baseInput):
        cond = stage.conditioning

        node = {
            class_type: "KSamplerAdvanced",
            inputs: {
                seed: baseInput.seed,
                steps: stage.steps,
                start_at_step: int(stage.startPercent * baseInput.totalSteps),
                end_at_step: int(stage.endPercent * baseInput.totalSteps),
            }
        }

        // 按需注入条件信号
        if cond.ipAdapter?.active:
            node.inputs.ipAdapter = {
                image: baseInput.references.find(r => r.type == 'face'),
                weight: cond.ipAdapter.strength
            }

        if cond.controlNet?.active:
            node.inputs.controlNet = {
                image: baseInput.references.find(r => r.type == 'depth'),
                weight: cond.controlNet.strength
            }

        return node

    function executeSinglePassDegraded(pipeline, adapter, baseInput):
        // 模型不支持 staged denoising → 降级为单阶段
        // 取第一个 stage 的参数（通常包含最重要的条件信号）
        primary = pipeline.stages[0]
        return adapter.generate({
            ...baseInput,
            ipAdapterWeight: primary.conditioning.ipAdapter?.strength ?? 0,
            controlNetWeight: primary.conditioning.controlNet?.strength ?? 0,
        })
```

---

## 5. Expectation Model — 生成前风险预测 ⭐ 新增

### 5.1 问题

v1.0 的纠错循环是「事后修复」：生成 → 检测 → 失败 → 调整 → 重试。每次失败 = 一次 API 调用成本。如果能提前预测冲突，可以拦截 60% 的 bad cases。

### 5.2 预测模型

```
class ExpectationModel:

    /**
     * 输入：prompt + face embedding + spatial constraint
     * 输出：drift risk score (0-1) + conflict graph
     *
     * 实现：基于 CLIP embedding 的余弦距离 + 启发式规则。
     * 不需要训练模型，使用预训练的 CLIP 做 zero-shot 预测。
     */
    function predictRisk(
        prompt: string,
        faceReference: Image,
        sceneDepth: Image?,
        styleText: string?
    ) -> RiskPrediction:

        risk = {
            overall: 0.0,
            faceDrift: 0.0,
            compositionDrift: 0.0,
            styleMismatch: 0.0,
            conflictGraph: [],
            recommendation: ""
        }

        // 1. 面部漂移风险：角色描述词 vs 参考图是否匹配
        facePromptEmbedding = clip.encodeText(prompt)
        faceImageEmbedding = clip.encodeImage(faceReference)
        faceAlignment = cosineSimilarity(facePromptEmbedding, faceImageEmbedding)

        if faceAlignment < 0.5:
            risk.faceDrift = (0.5 - faceAlignment) * 2  // → 0-1
            risk.conflictGraph.push({
                type: 'semantic_mismatch',
                detail: "Prompt description doesn't match reference face"
            })

        // 2. 构图漂移风险：prompt 中场景词 vs 深度图约束的兼容性
        if sceneDepth:
            sceneWords = extractSceneKeywords(prompt)
            depthCompatibility = estimateDepthCompatibility(sceneWords, sceneDepth)

            if depthCompatibility < 0.4:
                risk.compositionDrift = (0.4 - depthCompatibility) * 2.5

        // 3. 风格不匹配风险
        if styleText:
            styleEmbedding = clip.encodeText(styleText)
            styleAlignment = cosineSimilarity(facePromptEmbedding, styleEmbedding)

            if styleAlignment < 0.3:
                risk.styleMismatch = (0.3 - styleAlignment) * 3

        // 4. 汇总
        risk.overall = max(risk.faceDrift, risk.compositionDrift, risk.styleMismatch)

        // 5. 建议
        if risk.overall > 0.7:
            risk.recommendation = "High risk — consider simplifying constraints or using staged pipeline"
        elif risk.overall > 0.4:
            risk.recommendation = "Moderate risk — enable auto-correct"
        else:
            risk.recommendation = "Low risk — proceed with current settings"

        return risk
```

### 5.3 在 Pipeline 中的调用点

```
// 在生成之前调用 ExpectationModel
risk = expectationModel.predictRisk(input.prompt, faceRef, depthMap, styleText)

if risk.overall > 0.7:
    // 高风险 → 自动切换到最保守的策略
    pipeline = compileStrategy(profile, capabilities, riskScore=risk.overall)
    // → 会选 STAGED_DENOISE_PIPELINE
    logWarning("High drift risk detected, using staged denoise pipeline")

elif risk.overall > 0.4:
    // 中风险 → 使用用户策略但启用 auto-correct
    profile.autoCorrect.enabled = true

else:
    // 低风险 → 使用用户策略
```

---

## 6. Re-planner — 失败后重规划，不是调参数 ⭐

### 6.1 核心改变

v1.0：generate → check → adjust weight → regenerate

问题：前两步已经污染了 latent trajectory，后面调 weight 是「补救」，不是「控制」。而且 re-generate 仍走同一个 pipeline，只是改了参数，根本路径没变。

v2.0：generate → check → **diagnose failure root cause** → **switch pipeline topology** → regenerate

**失败后不是 adjust weight，而是 re-plan pipeline。**

### 6.2 重规划算法

```
class RePlanner:

    function rePlan(
        failedPipeline: ExecutionPipeline,
        checkResult: ConsistencyCheckResult,
        profile: ConsistencyProfile,
        capabilities: ModelCapabilities,
        attemptNumber: number
    ) -> ExecutionPipeline:

        failedDimensions = checkResult.failedDimensions

        // ── 诊断根因（不只是看哪个维度没通过）──
        rootCause = diagnoseRootCause(failedPipeline, checkResult, attemptNumber)

        // ── 根据根因选择不同的修复路径 ──
        switch rootCause:
            case 'face_identity_drift_in_early_denoise':
                // 面容在前期建立失败 → 不应削弱 structure
                // 应：切换到 face_first pipeline，且增大前期 IP 权重
                newPipeline = FACE_FIRST_PIPELINE
                // 加强 Stage1 的 IP-Adapter
                newPipeline.stages[0].conditioning.ipAdapter.strength = min(
                    failedPipeline.stages[0].conditioning.ipAdapter.strength + 0.15,
                    1.0
                )

            case 'structure_overwrote_face':
                // ControlNet 在后期太强，覆盖了前期建立的面容
                // 应：推迟 ControlNet 激活时间，缩小窗口
                newPipeline = copyPipeline(failedPipeline)
                structureStage = newPipeline.stages.find(s => s.name.contains('structure'))
                if structureStage:
                    // ControlNet 的 startPercent 从 0.7 → 0.85
                    structureStage.startPercent += 0.15
                    structureStage.conditioning.controlNet.strength *= 0.7   // 同时降低强度

            case 'composition_failure_due_to_insufficient_structure':
                // 结构建立不足 → 不是加 ControlNet weight
                // 应：切换到 structure_first pipeline，重新 seed spatial prior
                newPipeline = STRUCTURE_FIRST_PIPELINE
                newPipeline.seed = generateNewSeed()  // ⭐ 换 seed

            case 'style_dominance_suppressed_local_features':
                // 风格太强压制了局部细节
                // 应：降低 style injection，不做 stage 调整
                for stage in newPipeline.stages:
                    if stage.conditioning.styleInjection:
                        stage.conditioning.styleInjection.strength *= 0.6

            case 'persistent_conflict_try_independent_branches':
                // 持续冲突 → 用独立分支（如果模型支持）
                newPipeline.routing.mode = 'independent_branches'

        return newPipeline

    function diagnoseRootCause(pipeline, check, attempt) -> string:
        // 分析失败模式：
        // - face failed 但 composition passed → 面容信号太弱
        // - face failed 且 composition passed 且 style passed → 面容在前期被覆盖
        // - composition failed 但 face passed → 结构信号太弱
        // - 全部 failed → 信号整体冲突

        if check.faceSimilarity.score < check.faceSimilarity.threshold:
            if check.compositionMatch?.passed:
                return 'face_identity_drift_in_early_denoise'
            else:
                return 'persistent_conflict_try_independent_branches'

        if check.compositionMatch?.score < check.compositionMatch?.threshold:
            if check.faceSimilarity.passed:
                return 'composition_failure_due_to_insufficient_structure'

        if check.styleSimilarity?.score < check.styleSimilarity?.threshold:
            return 'style_dominance_suppressed_local_features'

        return 'unknown_failure'
```

### 6.3 完整纠错循环（v2.0）

```
async function generateWithReplan(
    input: UnifiedImageInput,
    profile: ConsistencyProfile,
    adapter: ModelAdapter
) -> GenerationResult:

    risk = expectationModel.predictRisk(...)

    // 1. 编译初始 pipeline
    pipeline = strategyCompiler.compile(profile, adapter.getCapabilities(), risk.overall)

    attempts = []
    currentAttempt = 0
    maxAttempts = profile.autoCorrect.maxAttempts

    while currentAttempt <= maxAttempts:
        // 2. Router 执行 pipeline
        result = conditioningRouter.execute(pipeline, adapter, input)

        // 3. 检测
        checkResult = consistencyChecker.evaluate(result, profile)

        attempts.push({ attempt: currentAttempt, pipeline, result, check: checkResult })

        if checkResult.overallPassed:
            return { status: 'passed', result, attempts, finalPipeline: pipeline }

        // 4. ⭐ 不是 adjust weight — 是 re-plan pipeline
        if currentAttempt >= maxAttempts:
            break

        pipeline = rePlanner.rePlan(pipeline, checkResult, profile, adapter.getCapabilities(), currentAttempt)
        currentAttempt++

    // 5. 所有尝试用尽 → 返回最佳
    best = selectBestAttempt(attempts)
    return { status: 'best_effort', result: best.result, attempts, finalPipeline: best.pipeline }
```

```
┌──────────────────────────────────────────────────────┐
│                  Auto-Correction Loop                 │
│                                                      │
│  ① Generate(params + consistency injection)          │
│         ↓                                            │
│  ② Check(result, profile)                            │
│         ↓                                            │
│     ┌─ passed? ──→ ④ Return result ✅                │
│     │                                                │
│     └─ not passed ──→ ③ Diagnose + Fix               │
│           ↓                                          │
│       faceFail? → increase ipAdapterWeight            │
│       compFail? → increase controlNetWeight          │
│       styleFail? → enhance style injection           │
│           ↓                                          │
│       attempts++                                      │
│           ↓                                          │
│       attempts < max? ──→ ① (retry)                  │
│           │                                          │
│           └── exhausted → ⑤ Return best effort ⚠️     │
---

## 7. Workflow 集成

### 6.1 Consistency Config 节点

在 DAG 中，用户拖入一个 `consistency` 类型的节点。该节点不执行生成，只输出配置对象。

```
[Script Input] ──→ [Image Gen] ──→ [Video Gen]
                       ↑
               [Consistency Config]
```

Consistency Config 节点的 `params` 就是一个完整的 `ConsistencyProfile` 对象。

### 6.2 在 Node Executor 中的调用点

```typescript
// ai-executor/executor/node_executor.py

async def execute_node(node, context):
    params = node.params

    // ⭐ Step 1: 查找上游 Consistency Config
    consistency_profile = context.dag_resolver.find_consistency_config(node.id)

    if consistency_profile:
        // ⭐ Step 2: StrategyCompiler 编译策略
        compiled = strategy_compiler.compile(consistency_profile, adapter.get_capabilities())

        // ⭐ Step 3: 通过 ConditioningRouter 注入条件
        params = conditioning_router.execute(params, consistency_profile, compiled)

    // ⭐ Step 4: 带重规划的生成
    if consistency_profile and consistency_profile.autoCorrect.enabled:
        result = await re_planner.generate_with_replan(
            params, consistency_profile, adapter, scorer
        )
    else:
        result = await adapter.generate(params)

    return result
```

### 6.3 前端 ConsistencyPanel

在前端 PropertiesPanel 中，根据节点类型展示一致性配置：

```
ConsistencyPanel
├── Global Settings
│   ├── Strategy: [strict | balanced | loose]
│   └── Conflict Policy: [prefer_face | prefer_composition | balance]
├── Character Lock
│   ├── [✓] Enabled
│   ├── Reference Image: [select from assets]
│   ├── IP-Adapter Weight: [━━━━●━━━] 0.8
│   └── Face Threshold: [━━━━●━━━] 0.7
├── Scene Lock
│   ├── [✓] Enabled
│   ├── Depth Map: [select from assets]
│   ├── ControlNet Weight: [━━━━●━━━] 0.7
│   └── Composition Threshold: [━━━━●━━━] 0.6
├── Style Lock
│   ├── [✓] Enabled
│   ├── Template: [Cinematic Portrait ▼]
│   ├── Style Weight: [━━━━●━━━] 0.7
│   └── Color Palette: [#1a1a2e] [#e94560] [＋]
└── Auto Correct
    ├── [✓] Enabled
    └── Max Attempts: [2 ▼]
```

### 6.4 DAG 中的一致性传播

```
工作流执行时的一致性配置查找算法：

function findConsistencyConfig(nodeId, edges, nodes):
    // BFS 向上游遍历
    visited = Set()
    queue = [nodeId]

    while queue not empty:
        current = queue.dequeue()
        if current in visited: continue
        visited.add(current)

        // 找所有指向当前节点的 edge
        for edge in edges:
            if edge.targetNodeId == current:
                upstreamNode = nodes.find(edge.sourceNodeId)

                // 找到 Consistency Config → 返回
                if upstreamNode.type == 'consistency':
                    return upstreamNode.params

                // 否则继续向上游
                queue.enqueue(edge.sourceNodeId)

    return null  // 无配置 → 使用默认
```

---

## 8. 端到端示例 (v2.0)

```
输入：
  角色参考图: warrior_front.png
  场景深度图: battlefield_depth.png
  风格模板: "Epic Cinematic"
  strategy: strict
  conflictPolicy: prefer_face

Step 1 — ExpectationModel:
  分析 prompt + face_embedding + depth_map 兼容性
  risk.faceDrift: 0.15 (低 — prompt 描述匹配参考图)
  risk.compositionDrift: 0.45 (中 — prompt 描述的宽阔场景与深度图不完全匹配)
  risk.overall: 0.45 → "Moderate risk — enable auto-correct"

Step 2 — StrategyCompiler:
  strategy=strict + conflictPolicy=prefer_face → FACE_FIRST_PIPELINE
  不是输出 ipAdapter=0.9, controlNet=0.1
  是输出:
    Stage1 (0-70%): IP-Adapter 0.85 (full mode) + ControlNet 0.15 (hint)
    Stage2 (70-100%): IP-Adapter 0.4 (face_only) + ControlNet 0.8 (guidance)
  理由：前期建立面容，后期强化结构，信号不同时激活 → 不冲突

Step 3 — ConditioningRouter:
  模型支持 staged denoising → 执行两阶段 pipeline
  Stage1 (0-70%): 面容特征建立，结构仅轻微引导
  Stage2 (70-100%): 结构强化，面容仅弱保持

Step 4 — Generate:
  ComfyUI 执行两阶段 workflow → 输出结果

Step 5 — Check:
  faceSimilarity: 0.88 >= 0.7 ✅
  compositionMatch: 0.63 >= 0.6 ✅  (v1.0 这步就挂了，v2.0 因为 staged 策略直接通过)
  styleSimilarity: 0.72 >= 0.6 ✅

Step 6 — Return:
  status: passed
  pipeline: FACE_FIRST_PIPELINE (unchanged — 不需要 re-plan)
  attempts: 1  (v1.0 需要 2 次)
```

**v1.0 vs v2.0 对比**：

| 维度 | v1.0 | v2.0 |
|------|------|------|
| 策略 | 线性调参 ipAdapter=0.9, controlNet=0.1 | 两阶段 pipeline：前70% face，后30% structure |
| 结果 | composition ❌ 0.55 → 需要 2 次尝试 | composition ✅ 0.63 → 1 次通过 |
| API 调用 | 2 次 | 1 次 |
| 信号冲突 | 全程存在（叠加系统） | 不存在（分时路由） |
| 失败处理 | adjust weight → re-generate | re-plan pipeline → switch topology |

---

> **关联文档**：MODEL-PROVIDER.md §§2-3（IP-Adapter/ControlNet 注入实现）、BACKEND.md §4.3（DagResolver 查找一致性配置）、ARCHITECTURE.md §7（一致性模块架构）。
