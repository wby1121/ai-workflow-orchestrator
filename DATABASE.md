# CineFlow 数据库设计

| 字段 | 内容 |
|------|------|
| 文档版本 | v1.1 (Semi-structured + Hot/Cold) |
| 关联文档 | PRD v1.2 / ARCHITECTURE v1.1 |
| 数据库 | PostgreSQL 16+ |
| 范式 | 3NF 为主 + 高频字段结构化 + JSONB 只存长尾参数 |
| 日期 | 2026-05-03 |
| 修订 | 补全 JSONB 半结构化策略 / 租户隔离 / 参考图版本 / 冷热分层 / Feature Store |

---

## 1. ER 结构总览

```
┌──────────┐       ┌──────────────┐       ┌────────────────────┐
│  users   │──1:N──│   projects   │──1:N──│     workflows      │
└──────────┘       └──────┬───────┘       └────────┬───────────┘
                          │                        │ 1:N
              ┌───────────┼───────────┐            ▼
              │           │           │    ┌────────────────────┐
              ▼           ▼           ▼    │  workflow_versions  │
     ┌──────────┐ ┌──────────┐ ┌──────────┐ └────────┬───────────┘
     │characters│ │  scenes  │ │  shots   │          │ 1:N
     └────┬─────┘ └────┬─────┘ └────┬─────┘          ▼
          │            │            │         ┌────────────────────┐
          ▼            ▼            │         │   workflow_nodes   │
  ┌──────────────┐ ┌──────────────┐ │         └────────┬───────────┘
  │character_    │ │scene_        │ │                  │
  │assets        │ │assets        │ │         ┌────────▼───────────┐
  └──────┬───────┘ └──────┬───────┘ │         │  workflow_edges    │
         │                │         │         └────────────────────┘
         │       ┌────────▼─────────▼──┐
         │       │  shot_characters    │ (多对多)
         │       └─────────────────────┘
         │                │
         ▼                ▼
  ┌──────────────────────────────────────────────────────────────┐
  │                         assets                                │
  │  (所有图片/视频/深度图/风格配置 — 统一存储)                      │
  └──────┬───────────────────────────────────────┬───────────────┘
         │                                       │
         ▼                                       ▼
  ┌──────────────┐                       ┌────────────────────────┐
  │asset_relations│ (血缘)               │   reference_images     │
  └──────────────┘                       │ (哪张图作为谁的参考)    │
                                         └────────────────────────┘
```

```
┌──────────────┐       ┌───────────────────────────────────────────┐
│  workflows   │──1:N──│           workflow_executions             │
└──────────────┘       └────────────────┬──────────────────────────┘
                                        │ 1:N
                                        ▼
                               ┌───────────────────────────────────┐
                               │         node_executions           │
                               │ (每节点每次执行的持久化状态)        │
                               └────────┬──────────────────────────┘
                                        │ 1:N
                          ┌─────────────┼─────────────┐
                          ▼             ▼             ▼
                  ┌──────────┐  ┌──────────────┐  ┌──────────────┐
                  │ai_tasks  │  │prompt_versions│  │  node_cache  │
                  │(生成任务) │  │(Prompt快照)   │  │ (缓存)       │
                  └──────────┘  └──────────────┘  └──────────────┘
```

```
┌──────────────────┐       ┌─────────────────────────┐
│  model_providers │──1:N──│     model_configs       │
└──────────────────┘       │ (可用模型注册)           │
                           └─────────────────────────┘

┌──────────────┐
│consistency_  │ (项目级一致性配置)
│profiles      │
└──────────────┘

┌──────────────────────┐
│  prompt_templates     │ (可复用的 Prompt 模板)
└──────────────────────┘
```

**设计原则**：
- **强类型列** 用于查询、索引、外键（id, status, type, created_at）
- **JSONB 列** 用于结构多变的数据（params, variables, capabilities, score）
- **大文件不进 PG**：图片/视频存 S3/MinIO，PG 只存 URL + 元数据
- **SERIAL 或 UUID**：主键用 UUID（分布式友好），少量枚举表用 SERIAL

---

## 2. 完整建表 SQL

### 2.1 租户与用户

```sql
-- ⭐ 组织（租户）表 — 支持多团队/企业版
CREATE TABLE organizations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(200) NOT NULL,
    slug            VARCHAR(100) NOT NULL UNIQUE,
    plan            VARCHAR(30) NOT NULL DEFAULT 'free',  -- free | pro | enterprise
    
    settings        JSONB DEFAULT '{}',  -- 组织级设置
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 组织成员
CREATE TABLE organization_members (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            VARCHAR(20) NOT NULL DEFAULT 'member',  -- owner | admin | member
    
    PRIMARY KEY (organization_id, user_id)
);

-- 用户表
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    name            VARCHAR(100) NOT NULL,
    avatar_url      VARCHAR(500),
    
    -- 默认组织
    default_org_id  UUID REFERENCES organizations(id),
    
    encrypted_api_keys JSONB DEFAULT '{}',
    preferences     JSONB DEFAULT '{}',
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    name            VARCHAR(100) NOT NULL,
    avatar_url      VARCHAR(500),
    
    -- API Key（加密存储）
    encrypted_api_keys JSONB DEFAULT '{}',  -- {"flux": "encrypted...", "runway": "encrypted..."}
    
    -- 偏好设置
    preferences     JSONB DEFAULT '{}',     -- {"default_model": "flux", "language": "zh"}
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 项目表
CREATE TABLE projects (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            VARCHAR(200) NOT NULL,
    description     TEXT,
    
    -- 默认关联的一致性配置
    consistency_profile_id UUID,  -- FK added after consistency_profiles created
    
    status          VARCHAR(20) NOT NULL DEFAULT 'active',  -- active | archived | deleted
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 项目成员（P2）
CREATE TABLE project_members (
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            VARCHAR(20) NOT NULL DEFAULT 'editor',  -- owner | editor | viewer
    
    PRIMARY KEY (project_id, user_id)
);
```

### 2.2 工作流定义

```sql
-- 工作流表
CREATE TABLE workflows (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name            VARCHAR(200) NOT NULL,
    description     TEXT,
    current_version INT NOT NULL DEFAULT 1,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 工作流版本快照
CREATE TABLE workflow_versions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id     UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    version         INT NOT NULL,
    name            VARCHAR(200),           -- "v3 - 加入角色一致性"
    description     TEXT,
    
    -- 完整快照（此时不存 normalized nodes/edges，版本快照追求完整性）
    nodes_snapshot  JSONB NOT NULL,         -- WorkflowNode[]
    edges_snapshot  JSONB NOT NULL,         -- WorkflowEdge[]
    
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (workflow_id, version)
);

-- 工作流节点（当前版本的结构化存储 — 方便查询和索引）
CREATE TABLE workflow_nodes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id     UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    
    -- 节点标识
    node_key        VARCHAR(100) NOT NULL,  -- 与前端 React Flow node.id 对应
    type            VARCHAR(50) NOT NULL,   -- script_input | image_gen | video_gen | consistency_config | character_gen | scene_gen
    label           VARCHAR(200) NOT NULL,
    
    -- 画布位置
    position_x      FLOAT NOT NULL DEFAULT 0,
    position_y      FLOAT NOT NULL DEFAULT 0,
    
    -- 参数（JSONB — 不同节点类型参数结构不同）
    params          JSONB NOT NULL DEFAULT '{}',
    -- 例 image_gen: {"prompt":"...", "seed":42, "steps":28, "cfg_scale":7.5, "model":"flux-1.1-pro", "width":1024, "height":1024}
    -- 例 consistency_config: {"characterLock": {"enabled":true, "ipAdapterWeight":0.8, "referenceImageId":"..."}}
    
    -- 端口定义
    input_ports     JSONB NOT NULL DEFAULT '[]',  -- Port[]
    output_ports    JSONB NOT NULL DEFAULT '[]',  -- Port[]
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (workflow_id, node_key)
);

-- 工作流连线
CREATE TABLE workflow_edges (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id     UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    
    source_node_id  UUID NOT NULL REFERENCES workflow_nodes(id) ON DELETE CASCADE,
    source_port_id  VARCHAR(100) NOT NULL,
    target_node_id  UUID NOT NULL REFERENCES workflow_nodes(id) ON DELETE CASCADE,
    target_port_id  VARCHAR(100) NOT NULL,
    
    -- 连线元数据（可选）
    label           VARCHAR(100),
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    -- 防止重复连线
    UNIQUE (workflow_id, source_node_id, source_port_id, target_node_id, target_port_id)
);
```

### 2.3 角色、场景、分镜

```sql
-- 角色表
CREATE TABLE characters (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    
    name            VARCHAR(100) NOT NULL,
    description     TEXT NOT NULL,          -- 角色外貌/性格描述
    importance      VARCHAR(20) NOT NULL DEFAULT 'supporting', -- protagonist | supporting | extra
    
    -- 锁定用的 Prompt 模板
    base_prompt     TEXT,                   -- "30-year-old Asian male, round face, almond eyes..."
    negative_prompt TEXT,
    
    -- 风格引用
    style_ref       VARCHAR(100),           -- "cinematic", "anime", "realistic"
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 场景表
CREATE TABLE scenes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    
    name            VARCHAR(200) NOT NULL,
    location        VARCHAR(300),           -- "城市街道", "未来实验室"
    time_of_day     VARCHAR(50),            -- "day" | "night" | "dusk" | "dawn"
    description     TEXT NOT NULL,          -- 场景描述
    
    -- 场景特征
    color_palette   TEXT[],                 -- ["#2C3E50", "#E74C3C", "#F1C40F"]
    style_ref       VARCHAR(100),
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 分镜表
CREATE TABLE shots (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    scene_id        UUID REFERENCES scenes(id) ON DELETE SET NULL,
    
    index           INT NOT NULL,           -- 分镜序号
    shot_type       VARCHAR(30) NOT NULL DEFAULT 'medium',
    -- wide | medium | close-up | extreme-close-up | over-shoulder | aerial | tracking | static
    
    camera_angle    VARCHAR(200),           -- 镜头角度描述
    camera_movement VARCHAR(50) DEFAULT 'static',
    -- static | pan-left | pan-right | tilt-up | tilt-down | dolly-in | dolly-out
    
    description     TEXT NOT NULL,          -- 该镜头的动作描述
    duration        FLOAT NOT NULL DEFAULT 3.0, -- 估算秒数
    
    transition      VARCHAR(20) DEFAULT 'cut', -- cut | fade | dissolve | wipe
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (project_id, index)
);

-- 分镜-角色关联（多对多）
CREATE TABLE shot_characters (
    shot_id         UUID NOT NULL REFERENCES shots(id) ON DELETE CASCADE,
    character_id    UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    
    -- 该角色在本镜头中的特定信息
    emotion         VARCHAR(50),            -- "neutral" | "angry" | "happy" | "sad"
    action_note     TEXT,                   -- "从左侧走入画面"
    
    PRIMARY KEY (shot_id, character_id)
);

-- 分镜-对话
CREATE TABLE shot_dialogues (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shot_id         UUID NOT NULL REFERENCES shots(id) ON DELETE CASCADE,
    character_id    UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    
    line_index      INT NOT NULL,           -- 对话序号
    text            TEXT NOT NULL,
    emotion         VARCHAR(50),
    
    UNIQUE (shot_id, line_index)
);
```

### 2.4 资产 — 图片/视频/深度图统⼀存储 ⭐

```sql
-- 资产主表（所有生成/上传的文件）
CREATE TABLE assets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    
    -- 资产类型
    asset_type      VARCHAR(30) NOT NULL,
    -- image | video | depth_map | style_profile | script
    
    -- ⭐ 存储信息
    storage_type    VARCHAR(20) NOT NULL DEFAULT 's3',  -- s3 | local | url
    bucket          VARCHAR(100),          -- S3 bucket 名
    storage_key     VARCHAR(500) NOT NULL, -- S3 object key
    -- 格式: projects/{project_id}/workflows/{wf_id}/nodes/{node_id}/{asset_id}.{ext}
    
    cdn_url         VARCHAR(500),          -- CDN 加速 URL（签名后）
    original_url    VARCHAR(500) NOT NULL, -- 原始 URL
    
    thumbnail_key   VARCHAR(500),          -- 缩略图 S3 key
    thumbnail_url   VARCHAR(500),
    
    -- ⭐ 内容标识（用于缓存键和去重）
    content_hash    VARCHAR(64) NOT NULL,   -- SHA-256
    
    -- 溯源信息
    source_type     VARCHAR(30) NOT NULL,  -- generated | uploaded | derived
    source_node_id  UUID,                  -- 哪个节点生成的（对应 workflow_nodes.id）
    source_execution_id UUID,             -- 哪次执行生成的
    
    -- 生成参数完整快照（可复现）
    generation_params JSONB,               -- {"prompt":"...", "seed":42, "model":"flux", ...}
    
    -- 关联的业务实体
    character_id    UUID REFERENCES characters(id) ON DELETE SET NULL,
    scene_id        UUID REFERENCES scenes(id) ON DELETE SET NULL,
    shot_id         UUID REFERENCES shots(id) ON DELETE SET NULL,
    
    -- 版本
    version         INT NOT NULL DEFAULT 1,
    parent_asset_id UUID,                  -- 衍生自哪个资产
    
    -- 文件元数据
    format          VARCHAR(10) NOT NULL,  -- png | jpg | webp | mp4 | webm
    width           INT,
    height          INT,
    duration        FLOAT,                 -- 视频时长（秒）
    file_size_kb    INT,
    
    -- 评分（冗余存储，方便查询；权威来源是 prompt_versions.score）
    aesthetic_score FLOAT,                 -- 0-10
    face_similarity FLOAT,                 -- 0-1
    overall_score   FLOAT,                 -- 0-100
    
    tags            TEXT[] DEFAULT '{}',
    
    is_deleted      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ⭐ 资产血缘关系表（方向语义明确）
CREATE TABLE asset_relations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_asset_id     UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    child_asset_id      UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    
    -- ⭐ 方向语义 — 明确区分「生成来源」和「参考来源」
    relation_type       VARCHAR(30) NOT NULL,
    -- ── 生成类（child 是 parent 的产物）──
    -- generated_from      子资产由父资产生成（主生成链路）
    -- derived_from        子资产由父资产衍生（裁剪/缩放/格式转换）
    -- upscaled_from       子资产是父资产的超分版
    -- ── 参考类（parent 被用于生成 child）──
    -- reference_of        parent 是 child 的参考图（父→子的参考关系）
    -- depth_map_of        parent 是 child 的深度图
    -- ip_adapter_of       parent 是 child 的 IP-Adapter 输入
    -- style_ref_of        parent 是 child 的风格参考
    -- ── 组合类 ──
    -- composed_from       child 由多个 parent 组合而成（如视频拼接）
    
    -- 方向（冗余，但方便 UI 直接读取）
    direction           VARCHAR(10) NOT NULL DEFAULT 'forward',
    -- forward: parent → child（正常方向）
    -- 在 UI 中表现为 parent 指向 child 的箭头
    
    weight              FLOAT NOT NULL DEFAULT 1.0,
    
    source_node_id      UUID,
    source_execution_id UUID,
    
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (parent_asset_id, child_asset_id, relation_type)
);

-- 快速查询某个资产的所有「生成来源」
CREATE INDEX idx_asset_relations_child ON asset_relations(child_asset_id, relation_type)
    WHERE relation_type IN ('generated_from', 'derived_from', 'upscaled_from');
-- 快速查询某个资产的所有「下游影响」
CREATE INDEX idx_asset_relations_parent ON asset_relations(parent_asset_id, relation_type);

-- ⭐ 参考图专门索引表（带版本控制 — 保证历史可复现）
CREATE TABLE reference_images (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id        UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    
    -- 参考类型
    reference_type  VARCHAR(30) NOT NULL,
    -- character_face | character_full | scene_depth | scene_concept | style_ref | ip_adapter_ref
    
    -- 关联到哪个业务实体
    character_id    UUID REFERENCES characters(id) ON DELETE CASCADE,
    scene_id        UUID REFERENCES scenes(id) ON DELETE CASCADE,
    
    -- IP-Adapter / ControlNet 权重
    weight          FLOAT DEFAULT 0.8,
    
    -- ⭐ 版本控制 — 保证历史可复现
    version         INT NOT NULL DEFAULT 1,      -- 同一个角色的参考图第几版
    is_active       BOOLEAN NOT NULL DEFAULT TRUE, -- 当前有效版本
    valid_from      TIMESTAMPTZ NOT NULL DEFAULT NOW(), -- 生效时间
    valid_to        TIMESTAMPTZ,                 -- 失效时间（被新版本替换时设置）
    
    -- 替换原因
    replaced_by     UUID REFERENCES reference_images(id), -- 被哪个新版本替换
    replace_reason  TEXT,                        -- "新角色三视图生成，面容匹配度更高"
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 关键索引：快速找到某角色在当前时间的活跃参考图
CREATE INDEX idx_reference_images_lookup 
    ON reference_images(character_id, reference_type, is_active) 
    WHERE is_active = TRUE;

-- ⚠️ 软删除旧版本触发器：插入新版本时，自动设置旧版本 valid_to
CREATE OR REPLACE FUNCTION deactivate_old_reference()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE reference_images 
    SET is_active = FALSE, valid_to = NEW.valid_from, replaced_by = NEW.id
    WHERE character_id = NEW.character_id 
      AND reference_type = NEW.reference_type 
      AND is_active = TRUE
      AND id != NEW.id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_reference_version
    BEFORE INSERT ON reference_images
    FOR EACH ROW
    WHEN (NEW.is_active = TRUE)
    EXECUTE FUNCTION deactivate_old_reference();
```

### 2.5 工作流执行 — 运行时状态 ⭐

```sql
-- 工作流执行记录
CREATE TABLE workflow_executions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id         UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    workflow_version_id UUID REFERENCES workflow_versions(id),
    
    -- 状态机
    status              VARCHAR(20) NOT NULL DEFAULT 'pending',
    -- pending | running | paused | completed | failed | cancelled
    
    -- 触发信息
    triggered_by        UUID REFERENCES users(id),
    trigger_type        VARCHAR(20) NOT NULL DEFAULT 'manual', -- manual | scheduled | api
    
    -- 汇总
    total_cost          FLOAT DEFAULT 0,
    total_duration_ms   INT DEFAULT 0,
    
    -- DAG 拓扑信息
    total_layers        INT,                        -- 拓扑排序的总层数
    layers_snapshot     JSONB,                      -- 拓扑层级快照 [{"layerIndex":0,"nodeIds":["n1"]},...]
    
    -- 错误信息
    error_message       TEXT,
    failed_node_id      UUID,              -- 导致失败的节点
    
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ⭐ 节点执行记录（半结构化 — 高频字段单独列 + 长尾参数 JSONB）
CREATE TABLE node_executions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id        UUID NOT NULL REFERENCES workflow_executions(id) ON DELETE CASCADE,
    
    -- 该执行对应的节点
    node_id             UUID NOT NULL REFERENCES workflow_nodes(id) ON DELETE CASCADE,
    node_key            VARCHAR(100) NOT NULL,
    node_type           VARCHAR(50) NOT NULL,
    
    -- 状态
    status              VARCHAR(20) NOT NULL DEFAULT 'pending',
    attempt             INT NOT NULL DEFAULT 1,
    
    -- ⭐ 节点在 DAG 中的层级（用于拓扑并行执行）
    layer_index         INT,                        -- 拓扑排序中的层号
    
    -- ⭐ 输入参数快照（执行时冻结，保证可复现）
    input_params        JSONB NOT NULL DEFAULT '{}', -- 节点创建时的原始参数
    resolved_inputs_snapshot JSONB,                  -- 解析上游依赖后的完整输入快照
    
    -- ⭐ 高频查询字段 — 结构化列（快速过滤/排序/聚合）
    model_id            VARCHAR(100),       -- "flux-1.1-pro"
    model_version       VARCHAR(50),        -- "1.1"
    prompt              TEXT,               -- 渲染后的最终 prompt（全文搜索用）
    seed                INT,                -- 常用过滤条件
    cfg_scale           FLOAT,              -- 常用聚合统计
    steps               INT,                -- 常用聚合统计
    width               INT,                -- 分辨率过滤
    height               INT,
    
    -- ⭐ 长尾参数字典（只存结构化列放不下的：negative_prompt, ip_adapter_weight, controlnet_weight...）
    extra_params        JSONB DEFAULT '{}',
    
    -- 关联
    prompt_version_id   UUID,               -- → prompt_versions
    consistency_profile_id UUID,            -- → consistency_profiles
    
    upstream_asset_refs JSONB DEFAULT '{}',  -- {portId: assetId}
    
    -- 一致性配置快照
    consistency_config  JSONB,
    
    -- 输出
    output_assets       UUID[] DEFAULT '{}',
    output_metadata     JSONB,
    
    -- 缓存
    cache_hit           BOOLEAN NOT NULL DEFAULT FALSE,
    execution_key       VARCHAR(64),
    
    -- 幂等键
    idempotency_key     VARCHAR(64) NOT NULL UNIQUE,
    
    -- 时间
    queued_at           TIMESTAMPTZ,
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    duration_ms         INT,
    
    -- 错误
    error_message       TEXT,
    error_retryable     BOOLEAN,
    degradation_path    VARCHAR(200),
    
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ⭐ 长尾参数独立表（1:1，避免主表行过大 TOAST）
CREATE TABLE node_execution_params (
    node_execution_id   UUID PRIMARY KEY REFERENCES node_executions(id) ON DELETE CASCADE,
    params              JSONB NOT NULL DEFAULT '{}',
    -- 包含：所有不在 node_executions 结构化列中的参数
    -- 如：sampler, scheduler, ip_adapter_image_url, controlnet_depth_url,
    --     negative_prompt, refiner_params, model_specific_extra...
    
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_node_executions_status ON node_executions(execution_id, status);
CREATE INDEX idx_node_executions_idempotency ON node_executions(idempotency_key);
-- ⭐ 结构化列索引 — 高频查询快 10-100x
CREATE INDEX idx_node_executions_model ON node_executions(model_id, model_version);
CREATE INDEX idx_node_executions_score ON node_executions((output_metadata->>'score'));
CREATE INDEX idx_node_executions_cfg ON node_executions(cfg_scale) WHERE cfg_scale IS NOT NULL;
```

### 2.6 AI 任务 — 冷热分层存储 ⭐

```sql
-- AI 生成任务表（热数据 — 实时查询用）
CREATE TABLE ai_tasks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    node_execution_id   UUID NOT NULL REFERENCES node_executions(id) ON DELETE CASCADE,
    project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    
    task_type           VARCHAR(20) NOT NULL,   -- image_gen | video_gen | llm_parse
    
    -- ⭐ 模型信息（结构化列，高频过滤）
    model_id            VARCHAR(100) NOT NULL,
    model_version       VARCHAR(50) NOT NULL,
    provider            VARCHAR(50) NOT NULL,
    
    -- ⭐ 状态
    status              VARCHAR(20) NOT NULL DEFAULT 'pending',
    
    -- ⭐ 请求摘要（高频过滤字段）
    request_endpoint    VARCHAR(500) NOT NULL,
    request_method      VARCHAR(10) NOT NULL DEFAULT 'POST',
    
    -- ⭐ 冷热分层：热数据存 DB，冷数据存 S3
    request_summary     JSONB,                  -- 请求摘要（小，用于快速展示）
    -- 包含：prompt 摘要、参数摘要、不存完整 body
    
    request_body_url    VARCHAR(500),           -- → S3 完整请求 JSON 文件
    -- S3 key: ai-tasks/{task_id}/request.json
    
    request_headers     JSONB,                  -- 脱敏后的 headers（小，可以留）
    
    -- 响应（同理）
    response_status     INT,
    response_summary    JSONB,                  -- 响应摘要（小）
    response_body_url   VARCHAR(500),           -- → S3 完整响应 JSON 文件
    
    -- 上游依赖快照
    upstream_image_urls TEXT[],
    upstream_image_hashes TEXT[],
    
    -- 结果
    result_asset_ids    UUID[],
    
    -- 成本（结构化）
    cost_usd            FLOAT DEFAULT 0,
    duration_ms         INT,
    
    -- 重试
    attempt             INT NOT NULL DEFAULT 1,
    retry_strategy      JSONB,
    
    -- 降级
    is_fallback         BOOLEAN NOT NULL DEFAULT FALSE,
    primary_model_id    VARCHAR(100),
    fallback_reason     TEXT,
    
    -- ⭐ 冷热标记
    storage_tier        VARCHAR(10) NOT NULL DEFAULT 'hot',  -- hot | warm | cold
    hot_until           TIMESTAMPTZ,            -- 热数据保留截止时间（默认 30 天）
    
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ
);

-- AI 任务重试日志（同理冷热分层）
CREATE TABLE ai_task_retries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ai_task_id      UUID NOT NULL REFERENCES ai_tasks(id) ON DELETE CASCADE,
    attempt         INT NOT NULL,
    
    -- 摘要（热）
    request_summary JSONB,
    response_summary JSONB,
    
    -- 完整数据（冷）
    request_body_url VARCHAR(500),    -- → S3
    response_body_url VARCHAR(500),   -- → S3
    
    score           JSONB,
    cost_usd        FLOAT DEFAULT 0,
    duration_ms     INT,
    error_message   TEXT,
    
    is_best         BOOLEAN NOT NULL DEFAULT FALSE,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ⭐ 冷数据迁移任务（定期执行）
-- 将 hot_until 已过期的 ai_tasks 的 request_body 迁移到 S3
-- UPDATE ai_tasks SET request_body_url = upload_to_s3(request_body), 
--                     request_body = NULL, storage_tier = 'cold'
-- WHERE storage_tier = 'hot' AND hot_until < NOW();
```

### 2.7 Prompt 管理 ⭐

```sql
-- Prompt 模板表
CREATE TABLE prompt_templates (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id          UUID REFERENCES projects(id) ON DELETE SET NULL, -- NULL = 全局模板
    
    name                VARCHAR(200) NOT NULL,
    category            VARCHAR(30) NOT NULL DEFAULT 'general',
    -- character | scene | style | general
    
    -- ⭐ 模板内容
    template            TEXT NOT NULL,
    -- "Close-up portrait of {{character}}, {{expression}} expression..."
    negative_template   TEXT,
    
    -- ⭐ 变量定义（JSONB — 不同模板变量不同）
    variables           JSONB NOT NULL DEFAULT '[]',
    -- [{"name":"character", "type":"text", "label":"角色描述", "autoFillFrom":{"source":"upstream_node","path":"character.description"}},
    --  {"name":"expression", "type":"select", "label":"表情", "options":[{"label":"平静","value":"neutral"}]}]
    
    tags                TEXT[] DEFAULT '{}',
    usage_count         INT NOT NULL DEFAULT 0,
    
    created_by          UUID REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ⭐ Prompt 版本表（每次生成自动创建）
CREATE TABLE prompt_versions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    node_execution_id   UUID NOT NULL REFERENCES node_executions(id) ON DELETE CASCADE,
    
    version             INT NOT NULL,          -- 该节点下的版本号，自增
    prompt              TEXT NOT NULL,         -- 渲染后的最终 prompt
    
    -- 模板追溯
    template_id         UUID REFERENCES prompt_templates(id) ON DELETE SET NULL,
    template_version    INT,                   -- 模板当时的版本
    variable_values     JSONB NOT NULL DEFAULT '{}', -- {"character":"30岁亚洲男性...", "expression":"neutral"}
    
    -- ⭐ 完整的参数快照
    params              JSONB NOT NULL DEFAULT '{}',
    -- {"model":"flux-1.1-pro", "seed":42, "steps":28, "cfg_scale":7.5,
    --  "width":1024, "height":1024, "negative_prompt":"...",
    --  "ip_adapter_weight":0.8, "controlnet_weight":0.7}
    
    -- 结果
    result_asset_ids    UUID[],
    
    -- 评分
    score               JSONB,
    -- {"aesthetic_score":7.8, "face_similarity":0.91, "style_match":0.82, "overall_score":78}
    
    -- 用户备注
    note                TEXT,                  -- "v3 把 cfg 调到 7.5 效果好"
    
    created_by          UUID REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (node_execution_id, version)
);
```

### 2.8 节点缓存

```sql
-- ⭐ 节点缓存表（DAG 执行层的核心优化）
CREATE TABLE node_cache (
    -- ⭐ 复合缓存键（不是简单 hash — 包含模型版本等）
    execution_key       VARCHAR(64) PRIMARY KEY,  -- sha256(nodeVersion + inputHash + model + modelVersion + paramsHash + refImageHash)
    
    node_id             UUID NOT NULL,
    node_type           VARCHAR(50) NOT NULL,
    node_version        VARCHAR(50) NOT NULL,    -- 节点代码版本（代码升级 → 缓存失效）
    
    -- 键的组成部分（冗余，方便调试和选择性清除）
    input_hash          VARCHAR(64) NOT NULL,    -- prompt + params
    model_id            VARCHAR(100) NOT NULL,   -- "flux-1.1-pro"
    model_version       VARCHAR(50) NOT NULL,    -- "1.1"
    params_hash         VARCHAR(64) NOT NULL,
    reference_image_hash VARCHAR(64),
    
    -- 缓存内容
    output_assets       UUID[] NOT NULL,          -- 生成的资产 ID
    output_metadata     JSONB NOT NULL DEFAULT '{}',
    
    -- 评分
    score               JSONB,
    
    -- 关联的快照
    ai_task_snapshot_id UUID,
    
    -- 元数据
    cost_usd            FLOAT DEFAULT 0,
    generation_time_ms   INT,
    
    ttl_seconds         INT NOT NULL DEFAULT 604800,  -- 7 天
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    -- 自动过期（PG 不支持原生 TTL，通过定期任务清理）
    -- DELETE FROM node_cache WHERE created_at + ttl_seconds * INTERVAL '1 second' < NOW()
);

-- 方便按 node_id 批量清除缓存
CREATE INDEX idx_node_cache_node_id ON node_cache(node_id);
-- 方便定期清理过期缓存
CREATE INDEX idx_node_cache_expires ON node_cache((created_at + (ttl_seconds || ' seconds')::INTERVAL));
```

### 2.9 一致性配置与模型管理

```sql
-- 一致性配置
CREATE TABLE consistency_profiles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID REFERENCES projects(id) ON DELETE CASCADE,
    name            VARCHAR(200) NOT NULL,
    
    -- ⭐ 三维度配置（JSONB — 灵活扩展）
    character_lock  JSONB NOT NULL DEFAULT '{}',
    -- {"enabled":true, "ipAdapterWeight":0.8, "referenceImageId":"uuid", "faceSimilarityThreshold":0.7}
    
    scene_lock      JSONB NOT NULL DEFAULT '{}',
    -- {"enabled":true, "controlNetWeight":0.7, "depthImageId":"uuid"}
    
    style_lock      JSONB NOT NULL DEFAULT '{}',
    -- {"enabled":true, "styleTemplateId":"uuid", "negativePromptTemplate":"..."}
    
    seed_strategy   VARCHAR(20) NOT NULL DEFAULT 'random',  -- fixed | incremental | random
    base_seed       INT,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 补充 projects 表的外键
ALTER TABLE projects 
    ADD CONSTRAINT fk_projects_consistency 
    FOREIGN KEY (consistency_profile_id) REFERENCES consistency_profiles(id) ON DELETE SET NULL;

-- ⭐ 模型注册表（可扩展性核心）
CREATE TABLE model_providers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(100) NOT NULL UNIQUE,  -- "black-forest-labs"
    display_name    VARCHAR(200),
    api_base_url    VARCHAR(500),
    website_url     VARCHAR(500),
    
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE model_configs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id     UUID NOT NULL REFERENCES model_providers(id) ON DELETE CASCADE,
    
    model_id        VARCHAR(100) NOT NULL,       -- "flux-1.1-pro"
    model_version   VARCHAR(50) NOT NULL,        -- "1.1"
    display_name    VARCHAR(200) NOT NULL,       -- "Flux 1.1 Pro"
    
    model_type      VARCHAR(20) NOT NULL,        -- image | video | llm
    
    -- ⭐ 能力声明（JSONB — 前端据此动态展示 UI）
    capabilities    JSONB NOT NULL DEFAULT '{}',
    -- {
    --   "supports_reference_image": true,
    --   "supports_controlnet": false,
    --   "supports_ip_adapter": false,
    --   "supports_video": false,
    --   "max_resolution": {"width": 1440, "height": 1440},
    --   "max_steps": 50,
    --   "max_cfg_scale": 20.0,
    --   "supported_aspect_ratios": ["1:1", "16:9", "9:16", "4:3", "3:4"],
    --   "estimated_cost_per_image": 0.04,
    --   "average_generation_time_ms": 8000
    -- }
    
    -- 定价
    cost_per_image  FLOAT,
    cost_per_second FLOAT,                     -- 视频
    
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    priority        INT NOT NULL DEFAULT 0,     -- 模型优先级（排序用）
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (model_id, model_version)
);
```

### 2.10 评分阈值配置

```sql
-- 评分阈值配置表
CREATE TABLE score_thresholds (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id      UUID REFERENCES consistency_profiles(id) ON DELETE CASCADE,
    -- NULL = 全局默认阈值
    name            VARCHAR(200) NOT NULL,
    
    -- ⭐ 各维度阈值（JSONB）
    thresholds      JSONB NOT NULL DEFAULT '{}',
    -- {
    --   "faceSimilarity": {"min": 0.7, "action": "retry_with_higher_weight"},
    --   "aestheticScore": {"min": 5.0, "action": "retry"},
    --   "styleMatch": {"min": 0.6, "action": "warn"},
    --   "compositionMatch": {"min": 0.5, "action": "retry_with_higher_controlnet"}
    -- }
    
    overall_min_score   FLOAT NOT NULL DEFAULT 60,
    reject_if_below     BOOLEAN NOT NULL DEFAULT FALSE,
    keep_best_of_attempts BOOLEAN NOT NULL DEFAULT TRUE,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### 2.11 Feature Store — AI 参数资产化 ⭐

**问题**：用户反复试验 prompt + 参数组合，但没有系统来沉淀「好的参数组合」。`prompt_versions` 只是历史记录，缺少聚合分析能力。

**方案**：`GenerationRecipe` — 推荐的参数组合，来自高频使用的成功案例。

```sql
CREATE TABLE generation_recipes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id      UUID REFERENCES projects(id) ON DELETE CASCADE,  -- NULL = 全局共享
    name            VARCHAR(200) NOT NULL,    -- "高质感电影人像（Flux）"
    
    recipe_type     VARCHAR(30) NOT NULL,     -- character | scene | shot | style
    
    -- ⭐ 参数组合
    model_id        VARCHAR(100) NOT NULL,
    params          JSONB NOT NULL DEFAULT '{}',
    -- {"prompt_template":"...", "cfg_scale":7.5, "steps":28, "seed_strategy":"random", ...}
    
    -- ⭐ 聚合评分
    avg_score       FLOAT,                   -- 历史平均分数
    success_rate    FLOAT,                   -- 成功率（score >= 阈值的比例）
    usage_count     INT NOT NULL DEFAULT 0,  -- 被使用次数
    generation_count INT NOT NULL DEFAULT 0, -- 生成次数（含历史）
    
    -- 来源
    source_type     VARCHAR(20) NOT NULL DEFAULT 'manual', -- manual | auto_generated | community
    source_prompt_version_ids UUID[],        -- 来源于哪些 prompt_versions
    
    tags            TEXT[] DEFAULT '{}',
    is_public       BOOLEAN NOT NULL DEFAULT FALSE,
    
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 推荐查询
CREATE INDEX idx_recipes_score ON generation_recipes(recipe_type, is_public, avg_score DESC);
CREATE INDEX idx_recipes_project ON generation_recipes(project_id) WHERE project_id IS NOT NULL;
```

**自动发现优秀 Recipe**（后台任务）：

```sql
-- 从 prompt_versions 中找出高分组合，自动生成 Recipe
INSERT INTO generation_recipes (name, recipe_type, model_id, params, avg_score, usage_count, source_type)
SELECT 
    CONCAT('Auto-recipe-', pv.template_id, '-', ROUND(AVG((pv.score->>'overall_score')::float))),
    COALESCE(pt.category, 'general'),
    pv.params->>'model',
    pv.params,
    AVG((pv.score->>'overall_score')::float),
    COUNT(*),
    'auto_generated'
FROM prompt_versions pv
LEFT JOIN prompt_templates pt ON pv.template_id = pt.id
WHERE pv.score IS NOT NULL 
  AND (pv.score->>'overall_score')::float > 75
GROUP BY pv.template_id, pv.params->>'model', pv.params, pt.category
HAVING COUNT(*) >= 5  -- 至少 5 次成功生成
ORDER BY AVG((pv.score->>'overall_score')::float) DESC;
```

---

### 2.12 执行图快照 — UI 回放与 Debug ⭐

```sql
-- 执行图快照（用于 UI 回放和 debug）
CREATE TABLE execution_snapshots (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_execution_id   UUID NOT NULL REFERENCES workflow_executions(id) ON DELETE CASCADE,
    
    -- ⭐ 完整执行图（所有节点 + 连线 + 状态 + 结果）
    full_graph              JSONB NOT NULL,
    -- {
    --   "nodes": [{"id":"n1","type":"image_gen","status":"completed","position":{...},"result":{...}}, ...],
    --   "edges": [{"source":"n1","target":"n2"}, ...],
    --   "layers": [["n1"], ["n2","n3"], ["n4"]]  // 拓扑层级
    -- }
    
    -- 快照时机
    snapshot_type           VARCHAR(20) NOT NULL,  -- initial | in_progress | completed | failed
    snapshot_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    -- 执行统计
    total_cost              FLOAT,
    total_duration_ms       INT,
    
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- UI 回放查询：加载某次执行的初始状态 → 按 snapshot_at 递增播放
CREATE INDEX idx_snapshots_execution ON execution_snapshots(workflow_execution_id, snapshot_at);
```

---

### 2.13 冷热数据分层策略

**设计原则**：DB 存热数据（高频查询），S3 存冷数据（低频但需要保留）。避免未来数据膨胀后迁移成本爆炸。

```
┌─────────────────────────────────────────────────────────────┐
│                     数据温度分级                              │
├──────────┬─────────────────┬────────────────────────────────┤
│   热层    │      温层        │            冷层                 │
│  (PG)    │    (PG + S3)     │           (S3)                 │
├──────────┼─────────────────┼────────────────────────────────┤
│ projects │ ai_tasks        │ ai_tasks.request_body (>30d)   │
│ workflows│ (最近30天)       │ ai_task_retries (>30d)          │
│ assets   │ workflow_       │ node_execution_params (>90d)    │
│ users    │  executions     │ execution_snapshots (>90d)      │
│ 元数据表  │ node_executions │ prompt_versions (>90d)          │
│ 配置表    │ prompt_versions │                                │
│          │ (最近90天)       │                                │
└──────────┴─────────────────┴────────────────────────────────┘
```

**冷迁移任务**（每天凌晨执行）：

```sql
-- 1. 迁移过期 ai_tasks 的 request_body 到 S3
-- (应用层执行：读取 PG → 上传 S3 → 更新 PG 字段)
UPDATE ai_tasks 
SET request_body_url = '<s3 upload result>',
    response_body_url = '<s3 upload result>',
    storage_tier = 'cold'
WHERE storage_tier = 'hot' 
  AND hot_until < NOW()
  AND request_body_url IS NULL;

-- 2. 清理超过 90 天的冷数据（已完成、无保留价值）
DELETE FROM ai_tasks 
WHERE storage_tier = 'cold' 
  AND completed_at < NOW() - INTERVAL '90 days'
  AND status IN ('completed', 'failed', 'cancelled');
```

---

## 3. 索引设计

### 3.1 性能关键索引

```sql
-- ============ 资产查询 ============
-- 按项目查资产（最常用）
CREATE INDEX idx_assets_project ON assets(project_id, asset_type) WHERE is_deleted = FALSE;
-- 按内容 hash 查重
CREATE INDEX idx_assets_content_hash ON assets(content_hash);
-- 按溯源查资产
CREATE INDEX idx_assets_source ON assets(source_execution_id);
-- 按角色/场景查资产
CREATE INDEX idx_assets_character ON assets(character_id) WHERE character_id IS NOT NULL;
CREATE INDEX idx_assets_scene ON assets(scene_id) WHERE scene_id IS NOT NULL;

-- ============ 资产血缘 ============
CREATE INDEX idx_asset_relations_parent ON asset_relations(parent_asset_id);
CREATE INDEX idx_asset_relations_child ON asset_relations(child_asset_id);

-- ============ 工作流执行 ============
-- 按工作流查执行历史
CREATE INDEX idx_executions_workflow ON workflow_executions(workflow_id, created_at DESC);
-- 按状态查（监控用）
CREATE INDEX idx_executions_status ON workflow_executions(status) WHERE status IN ('running', 'pending');

-- ============ 节点执行 ============
-- 按执行 ID + 状态查（恢复/监控最常用）
CREATE INDEX idx_node_executions_exec_status ON node_executions(execution_id, status);
-- 按幂等键查重
CREATE UNIQUE INDEX idx_node_executions_idempotency ON node_executions(idempotency_key);
-- 查找超时节点
CREATE INDEX idx_node_executions_stale 
    ON node_executions(status, started_at) 
    WHERE status = 'running';

-- ============ AI 任务 ============
-- 按节点执行查关联任务
CREATE INDEX idx_ai_tasks_node ON ai_tasks(node_execution_id);
-- 按状态 + 创建时间查（队列处理）
CREATE INDEX idx_ai_tasks_status ON ai_tasks(status, created_at) WHERE status = 'pending';
-- 按模型 + 状态查（监控模型健康）
CREATE INDEX idx_ai_tasks_model ON ai_tasks(model_id, status);
-- 按项目 + 时间查（用户历史）
CREATE INDEX idx_ai_tasks_project ON ai_tasks(project_id, created_at DESC);
-- 成本统计
CREATE INDEX idx_ai_tasks_cost ON ai_tasks(project_id, cost_usd) WHERE cost_usd > 0;

-- ============ Prompt 版本 ============
-- 按节点查版本历史
CREATE INDEX idx_prompt_versions_node ON prompt_versions(node_execution_id, version DESC);

-- ============ 节点缓存 ============
-- 按 node_id 清除缓存
CREATE INDEX idx_node_cache_node ON node_cache(node_id);
-- 清理过期缓存
CREATE INDEX idx_node_cache_ttl ON node_cache(created_at) 
    WHERE (created_at + (ttl_seconds || ' seconds')::INTERVAL) < NOW();

-- ============ 通用查询 ============
-- 全文搜索（prompt 模板）
CREATE INDEX idx_prompt_templates_search ON prompt_templates USING GIN(to_tsvector('english', name || ' ' || template));
-- 资产标签
CREATE INDEX idx_assets_tags ON assets USING GIN(tags);
```

### 3.2 外键索引（JOIN 性能）

```sql
-- 高频 JOIN 的外键列必须建索引（PostgreSQL 不会自动建）
CREATE INDEX idx_workflows_project ON workflows(project_id);
CREATE INDEX idx_workflow_nodes_workflow ON workflow_nodes(workflow_id);
CREATE INDEX idx_workflow_edges_workflow ON workflow_edges(workflow_id);
CREATE INDEX idx_workflow_edges_source ON workflow_edges(source_node_id);
CREATE INDEX idx_workflow_edges_target ON workflow_edges(target_node_id);
CREATE INDEX idx_characters_project ON characters(project_id);
CREATE INDEX idx_scenes_project ON scenes(project_id);
CREATE INDEX idx_shots_project ON shots(project_id);
CREATE INDEX idx_shots_scene ON shots(scene_id);
CREATE INDEX idx_workflow_versions_workflow ON workflow_versions(workflow_id);
CREATE INDEX idx_prompt_templates_project ON prompt_templates(project_id);
```

---

## 4. 关键设计决策说明

### 4.1 为什么 workflow_nodes 是表而不是 JSONB？

`workflow_nodes` 和 `workflow_edges` 需要独立查询：
- 「找出所有使用 Flux 模型的节点」→ `WHERE params->>'model' LIKE 'flux%'`
- 「找出连接了 Character Gen 节点的所有 Image Gen」→ JOIN 查询
- 「删除节点时级联删除连线」→ 外键约束

同时保留 `workflow_versions.nodes_snapshot` JSONB 做完整快照——查询用表，回滚用快照。

### 4.2 「参考图」怎么存？

三层结构：

```
assets 表：存图片文件本身的 S3 URL + 元数据
    ↓
reference_images 表：标记「这个 asset 被用作谁的角色面部参考」
    ↓
node_executions.input_params JSONB：记录「这次生成用了哪个 asset 作为 IP-Adapter 输入」
```

**查询链路**：角色 → reference_images → assets.url → 下载 → 注入模型。

### 4.3 「Prompt 版本」怎么存？

```
prompt_templates  ← 模板定义（可复用）
        ↓
prompt_versions   ← 每次生成时自动创建
    ├── prompt: 渲染后的最终文本
    ├── template_id: 用了哪个模板（可追溯）
    ├── variable_values: 填充了什么变量
    ├── params: 完整的生成参数（model, seed, steps...）
    ├── result_asset_ids: 生成结果
    └── score: 质量评分
```

**回滚**：`prompt_versions` 存了完整快照 → 点「回滚」→ 取该版本的 `params` → 重新执行。

### 4.4 「模型参数」怎么存？— 半结构化策略

**问题**：全放 JSONB → 历史查询/聚合/统计性能差。全放固定列 → 不同模型参数不同，列会爆炸。

**方案**：高频字段结构化（独立列，支持索引和聚合），长尾字段 JSONB。

```
node_executions 结构化列：
  model_id       VARCHAR    -- 可索引过滤
  model_version  VARCHAR    -- 可索引过滤
  prompt         TEXT       -- 全文搜索
  seed           INT        -- 排序/过滤
  cfg_scale      FLOAT      -- 聚合统计（AVG/MAX/MIN）
  steps          INT        -- 聚合统计
  width/height   INT        -- 分辨率过滤

node_execution_params JSONB：  -- 1:1 分离，避免主表 TOAST
  { "negative_prompt": "...", "ip_adapter_weight": 0.8, 
    "controlnet_weight": 0.7, "sampler": "euler", ... }
```

**查询对比**：

```sql
-- ❌ 旧方式（全 JSONB）：慢，无法用索引
SELECT * FROM node_executions 
WHERE (input_params->>'cfg_scale')::float > 10;

-- ✅ 新方式（结构化列）：快，走 B-tree 索引
SELECT * FROM node_executions WHERE cfg_scale > 10;

-- ✅ 聚合也变得简单
SELECT model_id, AVG(cfg_scale), PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY cfg_scale)
FROM node_executions
WHERE cfg_scale IS NOT NULL
GROUP BY model_id;
```

---

## 5. 清理与维护

```sql
-- 定期清理过期缓存（每天凌晨执行）
DELETE FROM node_cache 
WHERE created_at + (ttl_seconds || ' seconds')::INTERVAL < NOW();

-- 清理 90 天前的失败任务记录
DELETE FROM ai_tasks 
WHERE status = 'failed' 
  AND created_at < NOW() - INTERVAL '90 days';

-- 清理已删除项目的软删除资产（P2）
DELETE FROM assets 
WHERE is_deleted = TRUE 
  AND created_at < NOW() - INTERVAL '30 days';

-- 更新 prompt_templates 的 usage_count（触发器）
CREATE OR REPLACE FUNCTION update_template_usage_count()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.template_id IS NOT NULL THEN
        UPDATE prompt_templates 
        SET usage_count = usage_count + 1 
        WHERE id = NEW.template_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prompt_version_usage
    AFTER INSERT ON prompt_versions
    FOR EACH ROW
    EXECUTE FUNCTION update_template_usage_count();
```

---

## 6. 表统计

| 类别 | 表名 | 行数预估 | 存储策略 |
|------|------|---------|---------|
| 租户 | organizations, organization_members | 10²-10³ | 热 |
| 用户 | users | 10³-10⁴ | 热 |
| 业务 | projects | 10³-10⁴ | 热 |
| 业务 | characters, scenes, shots | 10⁴-10⁵/项目 | 热 |
| 工作流 | workflows, workflow_nodes, workflow_edges | 10⁵ | 热 |
| 工作流 | workflow_versions | 10⁶ | 温 |
| 资产 | assets | 10⁶-10⁷ | 热 |
| 资产 | asset_relations | 10⁷ | 温 |
| 资产 | reference_images | 10⁴ | 热 |
| 执行 | workflow_executions | 10⁵ | 温 |
| 执行 | node_executions | 10⁶-10⁷ | 温 (结构化列) |
| 执行 | node_execution_params | 10⁶-10⁷ | 冷 → S3 (>90d) |
| 执行 | node_cache | 10⁵-10⁶ | 热 (TTL 7d) |
| 执行 | execution_snapshots | 10⁵ | 冷 → S3 (>90d) |
| AI任务 | ai_tasks | 10⁶-10⁷ | 温 (摘要) / 冷 (body → S3) |
| AI任务 | ai_task_retries | 10⁶-10⁷ | 冷 → S3 (>30d) |
| Prompt | prompt_templates | 10²-10³ | 热 |
| Prompt | prompt_versions | 10⁶ | 温 (最近90d) / 冷 → S3 |
| Feature | generation_recipes | 10²-10⁴ | 热 |
| 配置 | model_providers, model_configs | 10¹-10² | 热 |
| 配置 | consistency_profiles, score_thresholds | 10²-10³ | 热 |

**DB 体积预估**：热数据 ~50GB（1年运营），温数据 ~200GB，冷数据 → S3 后 DB 只存指针。

---

> **下一步 (Sprint 0)**：生成 Prisma migration + Docker Compose PostgreSQL 初始化脚本。
