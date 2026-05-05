# CineFlow 前端架构设计

| 字段 | 内容 |
|------|------|
| 文档版本 | v1.1 (Performance + UX Hardened) |
| 技术栈 | Next.js 14 (App Router) + React Flow 12 + Zustand 5 + Tailwind 4 + TanStack Query |
| 日期 | 2026-05-03 |
| 修订 | 节点级渲染隔离 / ViewModel / Schema表单 / DAG校验 / Undo / WS节流 / Build&Tune模式 |

---

## 1. 目录结构

```
frontend/
├── package.json
├── next.config.ts
├── tailwind.config.ts
├── tsconfig.json
│
├── src/
│   ├── app/                          # Next.js App Router 页面
│   │   ├── layout.tsx                # 根布局（AppShell）
│   │   ├── page.tsx                  # 首页 → 重定向到 /projects
│   │   ├── projects/
│   │   │   ├── page.tsx              # 项目列表
│   │   │   └── [projectId]/
│   │   │       ├── page.tsx          # 项目详情 / 工作流列表
│   │   │       └── workflows/
│   │   │           └── [workflowId]/
│   │   │               └── page.tsx  # ⭐ 工作流编辑器
│   │   └── assets/
│   │       └── page.tsx              # 资产管理
│   │
│   ├── components/                   # 共享 UI 组件
│   │   ├── ui/                       # shadcn/ui 基础组件
│   │   │   ├── button.tsx
│   │   │   ├── dialog.tsx
│   │   │   ├── dropdown-menu.tsx
│   │   │   ├── input.tsx
│   │   │   ├── select.tsx
│   │   │   ├── slider.tsx
│   │   │   ├── tabs.tsx
│   │   │   ├── tooltip.tsx
│   │   │   └── ...
│   │   ├── layout/
│   │   │   ├── app-shell.tsx         # 主布局（sidebar + main + right-panel）
│   │   │   ├── sidebar.tsx           # 左侧导航
│   │   │   └── topbar.tsx            # 顶部工具栏
│   │   └── shared/
│   │       ├── asset-card.tsx        # 资产缩略图卡片
│   │       ├── score-badge.tsx       # 评分标签
│   │       └── loading-spinner.tsx
│   │
│   ├── features/                     # 功能模块
│   │   ├── workflow-editor/          # ⭐ 核心：工作流编辑器
│   │   │   ├── components/
│   │   │   │   ├── workflow-editor.tsx       # 编辑器主组件
│   │   │   │   ├── canvas.tsx                # React Flow 画布
│   │   │   │   ├── node-palette.tsx          # 左侧可拖拽节点库
│   │   │   │   ├── toolbar.tsx               # 顶部工具栏
│   │   │   │   │
│   │   │   │   ├── nodes/                    # ⭐ 自定义节点组件
│   │   │   │   │   ├── base-node.tsx         # 节点外壳（所有节点共用）
│   │   │   │   │   ├── script-input-node.tsx
│   │   │   │   │   ├── image-gen-node.tsx
│   │   │   │   │   ├── video-gen-node.tsx
│   │   │   │   │   ├── character-gen-node.tsx
│   │   │   │   │   ├── scene-gen-node.tsx
│   │   │   │   │   └── consistency-config-node.tsx
│   │   │   │   │
│   │   │   │   ├── edges/                    # 自定义连线
│   │   │   │   │   └── workflow-edge.tsx
│   │   │   │   │
│   │   │   │   ├── panels/
│   │   │   │   │   ├── properties-panel.tsx  # 右侧参数面板
│   │   │   │   │   ├── prompt-editor.tsx     # Prompt 输入 + 模板选择
│   │   │   │   │   ├── model-selector.tsx    # 模型选择器（根据 capability 动态）
│   │   │   │   │   └── consistency-panel.tsx # 一致性参数配置
│   │   │   │   │
│   │   │   │   ├── quick-panel.tsx           # 双击节点浮动面板
│   │   │   │   └── execution-overlay.tsx     # 执行状态蒙层
│   │   │   │
│   │   │   ├── store/
│   │   │   │   ├── workflow-store.ts         # 编辑器状态
│   │   │   │   ├── execution-store.ts        # 执行状态（WebSocket 驱动）
│   │   │   │   └── ui-store.ts               # UI 面板状态
│   │   │   │
│   │   │   ├── hooks/
│   │   │   │   ├── use-workflow-query.ts     # React Query hooks
│   │   │   │   ├── use-execution-ws.ts       # ⭐ WebSocket 订阅
│   │   │   │   ├── use-node-operations.ts    # 节点增删改连线
│   │   │   │   └── use-canvas-keyboard.ts    # 画布快捷键
│   │   │   │
│   │   │   ├── types/
│   │   │   │   └── nodes.ts                  # 节点类型定义
│   │   │   │
│   │   │   └── utils/
│   │   │       ├── connection-validator.ts   # 端口类型校验
│   │   │       └── node-defaults.ts          # 默认参数
│   │   │
│   │   ├── asset-browser/
│   │   │   ├── components/
│   │   │   │   ├── asset-grid.tsx
│   │   │   │   ├── asset-detail.tsx
│   │   │   │   └── lineage-view.tsx          # 血缘图
│   │   │   └── store/
│   │   │       └── asset-store.ts
│   │   │
│   │   └── project-dashboard/
│   │       ├── components/
│   │       │   ├── project-list.tsx
│   │       │   └── workflow-card.tsx
│   │       └── store/
│   │
│   ├── lib/                          # 工具函数 / API 客户端
│   │   ├── api-client.ts             # Axios 实例 + 拦截器
│   │   ├── ws-client.ts              # ⭐ WebSocket 客户端封装
│   │   └── constants.ts
│   │
│   └── styles/
│       └── globals.css
│
├── public/
└── .env.local
```

---

## 2. 组件树与数据流

```
AppShell
├── Sidebar
│   ├── Logo
│   ├── NavItem("Projects")     → /projects
│   ├── NavItem("Assets")       → /assets
│   └── ModelHealthIndicator    → GET /api/models/health
│
├── Topbar
│   ├── Breadcrumb (Project > Workflow)
│   ├── SaveButton              → PUT /api/workflows/:id
│   ├── RunButton               → POST /api/workflows/:id/execute
│   └── VersionSelector         → GET /api/workflows/:id/versions
│
├── Main Content
│   ┌─────────────────────────────────────────────┐
│   │  WorkflowEditor                              │
│   │  ┌──────────┬──────────────────┬──────────┐  │
│   │  │          │                  │          │  │
│   │  │  Node    │   React Flow     │ Proper-  │  │
│   │  │  Palette │   Canvas         │ ties     │  │
│   │  │          │                  │ Panel    │  │
│   │  │ ┌──────┐ │ ┌──┐ ┌──┐ ┌──┐ │ ┌──────┐ │  │
│   │  │ │Script│ │ │S │→│I │→│V │ │ │Prompt│ │  │
│   │  │ │Input │ │ │c │ │m │ │i │ │ │Seed  │ │  │
│   │  │ ├──────┤ │ │r │ │g │ │d │ │ │Model │ │  │
│   │  │ │Image │ │ │i │ │e │ │e │ │ │Steps │ │  │
│   │  │ │Gen   │ │ │p │ │n │ │o │ │ └──────┘ │  │
│   │  │ ├──────┤ │ │t │ │  │ │  │ │          │  │
│   │  │ │Video │ │ └──┘ └──┘ └──┘ │          │  │
│   │  │ │Gen   │ │                  │          │  │
│   │  │ └──────┘ │                  │          │  │
│   │  └──────────┴──────────────────┴──────────┘  │
│   │                                              │
│   │  QuickPanel (Floating — 双击节点时出现)        │
│   │  ExecutionOverlay (运行时遮盖画布，显示进度)     │
│   └─────────────────────────────────────────────┘
│
└── AssetBrowser (底部抽屉 — 可按需展开)
    ├── AssetGrid (缩略图网格)
    └── LineageView (选中资产时显示血缘)
```

**数据流**：

```
Zustand (客户端状态)
  ├── useWorkflowStore   → nodes[], edges[], selectedNodeId, isDirty
  ├── useExecutionStore  → isRunning, nodeStates{}, overallProgress
  ├── useUIStore         → activeRightPanel, isQuickPanelOpen, focusedNodeId
  └── useAssetStore      → selectedAssetId, lineage

TanStack Query (服务端状态)
  ├── useWorkflows(projectId)     → GET /api/workflows
  ├── useWorkflow(id)             → GET /api/workflows/:id
  ├── useWorkflowVersions(id)     → GET /api/workflows/:id/versions
  ├── useAssets(workflowId)       → GET /api/assets
  ├── useAssetLineage(id)         → GET /api/assets/:id/lineage
  ├── useModels()                 → GET /api/models → 模型选择器数据
  └── useModelCapabilities(id)    → GET /api/models/:id/capabilities

WebSocket (实时状态)
  └── useExecutionWS(executionId) → ws://host/ws/execution
       ├── node:state    → useExecutionStore.updateNodeState()
       ├── node:completed → useExecutionStore.markCompleted() + invalidate assets query
       ├── node:error    → useExecutionStore.markError()
       └── workflow:completed → useExecutionStore.markWorkflowDone()
```

---

## 3. Zustand Store 设计 — 状态是架构的核心

### 3.1 WorkflowStore — 编辑器状态

```typescript
// src/features/workflow-editor/store/workflow-store.ts

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import {
  Node, Edge, Connection, addEdge,
  type WorkflowNode, type WorkflowNodeType,
} from '../types/nodes';

interface WorkflowState {
  // ── 工作流元数据 ──
  workflowId: string | null;
  workflowName: string;
  isDirty: boolean;

  // ── 画布数据 ──
  nodes: Node<WorkflowNode>[];
  edges: Edge[];

  // ── 选中状态 ──
  selectedNodeId: string | null;
  selectedEdgeId: string | null;

  // ── Actions ──
  loadWorkflow: (id: string) => Promise<void>;
  addNode: (type: WorkflowNodeType, position: { x: number; y: number }) => void;
  removeNode: (id: string) => void;
  updateNodeParams: (id: string, params: Record<string, any>) => void;
  onConnect: (connection: Connection) => boolean;  // 返回 false 阻止非法连线
  onEdgesChange: (changes: any) => void;
  onNodesChange: (changes: any) => void;
  setSelectedNode: (id: string | null) => void;
  saveWorkflow: () => Promise<void>;
}

export const useWorkflowStore = create<WorkflowState>()(
  immer((set, get) => ({
    workflowId: null,
    workflowName: 'Untitled Workflow',
    isDirty: false,
    nodes: [],
    edges: [],
    selectedNodeId: null,
    selectedEdgeId: null,

    // ⭐ 加载工作流：API → Zustand
    loadWorkflow: async (id: string) => {
      const response = await apiClient.get(`/api/workflows/${id}`);
      const { nodes, edges, name } = response.data.data;
      set(state => {
        state.workflowId = id;
        state.workflowName = name;
        state.nodes = nodes.map(n => ({
          id: n.nodeKey,
          type: n.type,
          position: { x: n.positionX, y: n.positionY },
          data: {
            nodeKey: n.nodeKey,
            nodeType: n.type,
            label: n.label,
            params: n.params,
            inputs: n.inputPorts,
            outputs: n.outputPorts,
          },
        }));
        state.edges = edges.map(e => ({
          id: e.id,
          source: e.sourceNodeId,
          sourceHandle: e.sourcePortId,
          target: e.targetNodeId,
          targetHandle: e.targetPortId,
        }));
        state.isDirty = false;
      });
    },

    // ⭐ 添加节点
    addNode: (type, position) => {
      const nodeId = `node_${Date.now()}`;
      const defaults = NODE_DEFAULTS[type];
      set(state => {
        state.nodes.push({
          id: nodeId,
          type: type,
          position,
          data: {
            nodeKey: nodeId,
            nodeType: type,
            label: defaults.label,
            params: defaults.params,
            inputs: defaults.inputs.map((p, i) => ({ ...p, id: `${nodeId}_in_${i}` })),
            outputs: defaults.outputs.map((p, i) => ({ ...p, id: `${nodeId}_out_${i}` })),
          },
        });
        state.isDirty = true;
      });
    },

    removeNode: (id) => {
      set(state => {
        state.nodes = state.nodes.filter(n => n.id !== id);
        state.edges = state.edges.filter(e => e.source !== id && e.target !== id);
        if (state.selectedNodeId === id) state.selectedNodeId = null;
        state.isDirty = true;
      });
    },

    // ⭐ 更新节点参数（右侧面板 / QuickPanel 驱动）
    updateNodeParams: (id, params) => {
      set(state => {
        const node = state.nodes.find(n => n.id === id);
        if (node) {
          node.data.params = { ...node.data.params, ...params };
          state.isDirty = true;
        }
      });
    },

    // ⭐ 连线：端口类型校验
    onConnect: (connection) => {
      const { nodes } = get();
      const sourceNode = nodes.find(n => n.id === connection.source);
      const targetNode = nodes.find(n => n.id === connection.target);
      if (!sourceNode || !targetNode) return false;

      const sourcePort = sourceNode.data.outputs.find(p => p.id === connection.sourceHandle);
      const targetPort = targetNode.data.inputs.find(p => p.id === connection.targetHandle);
      if (!sourcePort || !targetPort) return false;

      // ⭐ 类型校验
      if (!isCompatible(sourcePort.type, targetPort.type)) {
        toast.error(`Cannot connect ${sourcePort.type} → ${targetPort.type}`);
        return false;
      }

      set(state => {
        state.edges = addEdge(connection, state.edges);
        state.isDirty = true;
      });
      return true;
    },

    onEdgesChange: (changes) => {
      set(state => {
        // 委托给 applyEdgeChanges（React Flow 内置）
      });
    },

    onNodesChange: (changes) => {
      set(state => {
        // 委托给 applyNodeChanges（React Flow 内置）
      });
    },

    setSelectedNode: (id) => {
      set({ selectedNodeId: id });
    },

    saveWorkflow: async () => {
      const { workflowId, nodes, edges, workflowName } = get();
      await apiClient.put(`/api/workflows/${workflowId}`, {
        name: workflowName,
        nodes: nodes.map(n => ({
          nodeKey: n.id,
          type: n.data.nodeType,
          label: n.data.label,
          positionX: n.position.x,
          positionY: n.position.y,
          params: n.data.params,
          inputPorts: n.data.inputs,
          outputPorts: n.data.outputs,
        })),
        edges: edges.map(e => ({
          sourceNodeKey: e.source,
          sourcePortId: e.sourceHandle,
          targetNodeKey: e.target,
          targetPortId: e.targetHandle,
        })),
      });
      set({ isDirty: false });
    },
  }))
);
```

### 3.2 ExecutionStore — 运行时状态（WebSocket 驱动）

```typescript
// src/features/workflow-editor/store/execution-store.ts

import { create } from 'zustand';

interface NodeExecutionState {
  nodeKey: string;
  status: 'idle' | 'queued' | 'running' | 'completed' | 'failed';
  progress?: number;       // 0-100
  previewUrl?: string;     // 中间结果预览
  result?: {
    assetUrls: string[];
    score: { aesthetic: number; face: number; overall: number };
  };
  error?: string;
  cached?: boolean;
}

interface ExecutionState {
  executionId: string | null;
  isRunning: boolean;
  nodeStates: Record<string, NodeExecutionState>;
  overallProgress: number;
  totalCost: number;

  // WebSocket 驱动
  handleWSMessage: (event: WSExecutionEvent) => void;
  startExecution: (workflowId: string) => Promise<void>;
  reset: () => void;
}

export const useExecutionStore = create<ExecutionState>()((set, get) => ({
  executionId: null,
  isRunning: false,
  nodeStates: {},
  overallProgress: 0,
  totalCost: 0,

  handleWSMessage: (event) => {
    set(state => {
      switch (event.type) {
        case 'node:state':
          state.nodeStates[event.nodeKey] = {
            ...state.nodeStates[event.nodeKey],
            nodeKey: event.nodeKey,
            status: event.status as any,
          };
          break;

        case 'node:completed':
          state.nodeStates[event.nodeKey] = {
            nodeKey: event.nodeKey,
            status: 'completed',
            result: { assetUrls: event.output.assetUrls, score: event.score },
            cached: event.cacheHit,
          };
          break;

        case 'node:error':
          state.nodeStates[event.nodeKey] = {
            nodeKey: event.nodeKey,
            status: 'failed',
            error: event.error,
          };
          break;

        case 'workflow:completed':
          state.isRunning = false;
          state.totalCost = event.totalCost;
          break;

        case 'workflow:failed':
          state.isRunning = false;
          break;
      }
    });
  },

  startExecution: async (workflowId) => {
    const response = await apiClient.post(`/api/workflows/${workflowId}/execute`);
    set({ executionId: response.data.executionId, isRunning: true, nodeStates: {}, overallProgress: 0, totalCost: 0 });
  },

  reset: () => set({ executionId: null, isRunning: false, nodeStates: {}, overallProgress: 0, totalCost: 0 }),
}));
```

---

## 4. 工作流编辑器 — 核心实现 ⭐

### 4.1 编辑器主组件

```typescript
// src/features/workflow-editor/components/workflow-editor.tsx

'use client';

import { useCallback, useRef } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Controls,
  MiniMap,
  Background,
  BackgroundVariant,
  type Node,
  type Edge,
  type OnConnect,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { useWorkflowStore } from '../store/workflow-store';
import { useExecutionStore } from '../store/execution-store';
import { useExecutionWS } from '../hooks/use-execution-ws';
import { nodeTypes } from './nodes';
import { edgeTypes } from './edges/workflow-edge';
import { Canvas } from './canvas';

export function WorkflowEditor() {
  const store = useWorkflowStore();
  const execStore = useExecutionStore();
  
  // ⭐ WebSocket 订阅
  useExecutionWS(execStore.executionId);

  const onConnect: OnConnect = useCallback(
    (connection) => store.onConnect(connection),
    [store.onConnect]
  );

  const onNodeClick = useCallback(
    (_: any, node: Node) => store.setSelectedNode(node.id),
    []
  );

  const onNodeDoubleClick = useCallback(
    (_: any, node: Node) => {
      // 打开 QuickPanel
      useUIStore.getState().openQuickPanel(node.id);
    },
    []
  );

  const onPaneClick = useCallback(() => {
    store.setSelectedNode(null);
  }, []);

  // ⭐ 从 NodePalette 拖入新节点
  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const nodeType = event.dataTransfer.getData('application/reactflow-type');
      if (!nodeType) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      store.addNode(nodeType as any, position);
    },
    [store.addNode]
  );

  return (
    <div className="h-full w-full relative">
      <ReactFlow
        nodes={store.nodes}
        edges={store.edges}
        onNodesChange={store.onNodesChange}
        onEdgesChange={store.onEdgesChange}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onNodeDoubleClick={onNodeDoubleClick}
        onPaneClick={onPaneClick}
        onDragOver={onDragOver}
        onDrop={onDrop}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        deleteKeyCode={['Backspace', 'Delete']}
        multiSelectionKeyCode="Shift"
        connectionLineStyle={{ stroke: '#6366f1', strokeWidth: 2 }}
        defaultEdgeOptions={{
          animated: false,
          style: { stroke: '#6366f1', strokeWidth: 2 },
        }}
      >
        <Controls position="bottom-left" />
        <MiniMap position="bottom-right" nodeColor={nodeColor} />
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#e2e8f0" />
      </ReactFlow>

      {/* 执行中蒙层 */}
      {execStore.isRunning && <ExecutionOverlay />}
    </div>
  );
}

// 节点颜色映射（MiniMap + 执行状态用）
function nodeColor(node: Node): string {
  const execState = useExecutionStore.getState().nodeStates[node.id];
  if (!execState || execState.status === 'idle') return '#e2e8f0';
  switch (execState.status) {
    case 'queued':   return '#fbbf24';
    case 'running':  return '#3b82f6';
    case 'completed': return '#22c55e';
    case 'failed':   return '#ef4444';
    default:         return '#e2e8f0';
  }
}
```

### 4.2 自定义节点组件

```typescript
// src/features/workflow-editor/components/nodes/image-gen-node.tsx

import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Image, Sliders } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BaseNode } from './base-node';

/**
 * ⭐ Image Gen 节点。
 * 左侧 Handle = 输入端口，右侧 Handle = 输出端口。
 * 节点颜色和执行状态由 BaseNode 管理。
 */
export function ImageGenNode({ data, selected }: NodeProps) {
  const { label, nodeType, inputs, outputs, params } = data;

  return (
    <BaseNode selected={selected} nodeType={nodeType}>
      {/* ── 输入端口 (左侧) ── */}
      {inputs.map((port: any, index: number) => (
        <div key={port.id} className="flex items-center gap-2">
          <Handle
            type="target"
            position={Position.Left}
            id={port.id}
            style={{ top: 20 + index * 24 }}
            className={cn('!w-3 !h-3 !border-2', portColor(port.type))}
          />
        </div>
      ))}

      {/* ── 节点主体 ── */}
      <div className="flex flex-col gap-2 px-4 py-3">
        <div className="flex items-center gap-2">
          <Image className="w-4 h-4 text-blue-500" />
          <span className="font-medium text-sm">{label}</span>
        </div>

        {/* 参数摘要（小字显示当前配置） */}
        <div className="text-xs text-muted-foreground space-y-0.5">
          <div>Model: {params.model ?? 'flux-1.1-pro'}</div>
          <div>{params.width}x{params.height}</div>
          {params.prompt && (
            <div className="truncate max-w-[160px]">{params.prompt}</div>
          )}
        </div>

        {/* 预览缩略图（如果有结果） */}
        {data.previewUrl && (
          <img src={data.previewUrl} className="w-full h-20 object-cover rounded" />
        )}
      </div>

      {/* ── 输出端口 (右侧) ── */}
      {outputs.map((port: any, index: number) => (
        <div key={port.id} className="flex items-center justify-end gap-2">
          <Handle
            type="source"
            position={Position.Right}
            id={port.id}
            style={{ top: 20 + index * 24 }}
            className={cn('!w-3 !h-3 !border-2', portColor(port.type))}
          />
        </div>
      ))}
    </BaseNode>
  );
}

// 端口颜色映射
function portColor(type: string): string {
  const map: Record<string, string> = {
    image: '!bg-green-400 !border-green-600',
    video: '!bg-purple-400 !border-purple-600',
    text: '!bg-gray-400 !border-gray-600',
    character: '!bg-orange-400 !border-orange-600',
    scene: '!bg-blue-400 !border-blue-600',
    consistency: '!bg-yellow-400 !border-yellow-600',
  };
  return map[type] ?? '!bg-gray-400 !border-gray-600';
}
```

### 4.3 BaseNode — 执行状态可视化

```typescript
// src/features/workflow-editor/components/nodes/base-node.tsx

import { useExecutionStore } from '../../store/execution-store';
import { cn } from '@/lib/utils';

export function BaseNode({
  children,
  selected,
  nodeType,
  data,
  id,
}: {
  children: React.ReactNode;
  selected: boolean;
  nodeType: string;
  data?: any;
  id?: string;
}) {
  // ⭐ 读取执行状态 → 动态边框颜色
  const execState = id ? useExecutionStore(s => s.nodeStates[id]) : null;

  const statusBorder = !execState
    ? 'border-gray-200'
    : execState.status === 'running'
    ? 'border-blue-500 animate-pulse'
    : execState.status === 'completed'
    ? 'border-green-500'
    : execState.status === 'failed'
    ? 'border-red-500'
    : execState.status === 'queued'
    ? 'border-yellow-500'
    : 'border-gray-200';

  return (
    <div
      className={cn(
        'bg-white rounded-lg shadow-sm border-2 min-w-[180px]',
        statusBorder,
        selected && 'ring-2 ring-indigo-500 border-indigo-500'
      )}
    >
      {children}

      {/* 进度条 */}
      {execState?.status === 'running' && execState.progress !== undefined && (
        <div className="h-1 bg-gray-100 rounded-b-lg overflow-hidden">
          <div
            className="h-full bg-blue-500 transition-all duration-300"
            style={{ width: `${execState.progress}%` }}
          />
        </div>
      )}
    </div>
  );
}
```

### 4.4 NodePalette — 可拖拽节点库

```typescript
// src/features/workflow-editor/components/node-palette.tsx

import { NODE_TYPE_REGISTRY } from '../types/nodes';

const nodeCategories = {
  'Input': ['script'],
  'Generate': ['image_gen', 'video_gen', 'character', 'scene', 'storyboard'],
  'Control': ['consistency'],
};

export function NodePalette() {
  const onDragStart = (event: React.DragEvent, nodeType: string) => {
    event.dataTransfer.setData('application/reactflow-type', nodeType);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className="w-56 bg-gray-50 border-r h-full overflow-y-auto p-3">
      <h3 className="text-sm font-semibold text-gray-500 mb-3">Nodes</h3>

      {Object.entries(nodeCategories).map(([category, types]) => (
        <div key={category} className="mb-4">
          <h4 className="text-xs font-medium text-gray-400 mb-2">{category}</h4>
          {types.map(type => {
            const def = NODE_TYPE_REGISTRY[type];
            return (
              <div
                key={type}
                draggable
                onDragStart={(e) => onDragStart(e, type)}
                className="flex items-center gap-2 px-3 py-2 mb-1 bg-white rounded border border-gray-200
                           cursor-grab active:cursor-grabbing hover:border-indigo-300 hover:shadow-sm
                           transition-all"
              >
                <span className="text-xs font-medium">{def.label}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
```

### 4.5 PropertiesPanel — 动态表单

```typescript
// src/features/workflow-editor/components/panels/properties-panel.tsx

import { useWorkflowStore } from '../../store/workflow-store';
import { PromptEditor } from './prompt-editor';
import { ModelSelector } from './model-selector';
import { ConsistencyPanel } from './consistency-panel';

export function PropertiesPanel() {
  const selectedNodeId = useWorkflowStore(s => s.selectedNodeId);
  const node = useWorkflowStore(s => s.nodes.find(n => n.id === selectedNodeId));
  const updateParams = useWorkflowStore(s => s.updateNodeParams);

  if (!node) {
    return (
      <div className="w-72 bg-white border-l h-full p-4 flex items-center justify-center text-sm text-gray-400">
        Select a node to edit its properties
      </div>
    );
  }

  // ⭐ 根据节点类型渲染不同的参数表单
  const renderParams = () => {
    switch (node.data.nodeType) {
      case 'image_gen':
      case 'storyboard':
        return (
          <div className="space-y-4">
            <PromptEditor
              value={node.data.params.prompt ?? ''}
              templateId={node.data.params.promptTemplateId}
              onChange={(prompt, templateId) =>
                updateParams(node.id, { prompt, promptTemplateId: templateId })
              }
            />
            <ModelSelector
              modelType="image"
              value={node.data.params.model}
              onChange={(model) => updateParams(node.id, { model })}
              requirements={{
                needsIPAdapter: node.data.params.referenceCharacter,
                needsControlNet: node.data.params.referenceScene,
              }}
            />
            {/* Resolution, Seed, Steps, CFG sliders */}
            <SliderControl
              label="Steps"
              value={node.data.params.steps ?? 28}
              min={10} max={50}
              onChange={(v) => updateParams(node.id, { steps: v })}
            />
            <SliderControl
              label="CFG Scale"
              value={node.data.params.cfgScale ?? 7.5}
              min={1} max={20} step={0.5}
              onChange={(v) => updateParams(node.id, { cfgScale: v })}
            />
            <ConsistencyPanel
              config={node.data.params.consistency}
              onChange={(c) => updateParams(node.id, { consistency: c })}
            />
          </div>
        );

      case 'video_gen':
        return (
          <div className="space-y-4">
            <ModelSelector modelType="video" value={node.data.params.model} onChange={...} />
            <SliderControl label="Duration (s)" value={node.data.params.duration ?? 4} min={3} max={5} />
            <SliderControl label="Motion" value={node.data.params.motionStrength ?? 0.5} min={0} max={1} step={0.1} />
          </div>
        );

      case 'script':
        return <ScriptEditor shots={node.data.params.shots} onChange={...} />;

      case 'consistency':
        return <ConsistencyPanel config={node.data.params} onChange={...} isConfig={true} />;

      default:
        return <pre className="text-xs">{JSON.stringify(node.data.params, null, 2)}</pre>;
    }
  };

  return (
    <div className="w-72 bg-white border-l h-full overflow-y-auto">
      <div className="p-4 border-b">
        <h3 className="font-semibold text-sm">{node.data.label}</h3>
        <p className="text-xs text-gray-400">{node.data.nodeType}</p>
      </div>
      <div className="p-4">{renderParams()}</div>
    </div>
  );
}
```

### 4.6 QuickPanel — 快速调参

```typescript
// src/features/workflow-editor/components/quick-panel.tsx

import { useUIStore } from '../store/ui-store';
import { useWorkflowStore } from '../store/workflow-store';
import { useExecutionStore } from '../store/execution-store';
import { useQuery } from '@tanstack/react-query';

export function QuickPanel() {
  const { focusedNodeId, isQuickPanelOpen, closeQuickPanel } = useUIStore();
  const node = useWorkflowStore(s => s.nodes.find(n => n.id === focusedNodeId));
  const updateParams = useWorkflowStore(s => s.updateNodeParams);
  const execState = useExecutionStore(s => focusedNodeId ? s.nodeStates[focusedNodeId] : null);

  const { data: versions } = useQuery({
    queryKey: ['prompt-versions', focusedNodeId],
    queryFn: () => apiClient.get(`/api/prompt-versions?nodeId=${focusedNodeId}`),
    enabled: !!focusedNodeId,
    select: (res) => res.data.slice(0, 5),  // 最近 5 个版本
  });

  if (!isQuickPanelOpen || !node) return null;

  return (
    <div className="fixed bottom-4 right-4 w-80 bg-white rounded-lg shadow-xl border z-50">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold">{node.data.label}</h3>
        <button onClick={closeQuickPanel} className="text-gray-400 hover:text-gray-600">×</button>
      </div>

      {/* Quick Edit */}
      <div className="px-4 py-3 space-y-3">
        <div>
          <label className="text-xs text-gray-500">Prompt</label>
          <input
            className="w-full mt-1 text-sm border rounded px-2 py-1"
            value={node.data.params.prompt ?? ''}
            onChange={(e) => updateParams(node.id, { prompt: e.target.value })}
          />
        </div>

        <div className="flex gap-3">
          <div className="flex-1">
            <label className="text-xs text-gray-500">Seed</label>
            <div className="flex gap-1 mt-1">
              <input
                className="flex-1 text-sm border rounded px-2 py-1"
                type="number"
                value={node.data.params.seed ?? ''}
                onChange={(e) => updateParams(node.id, { seed: parseInt(e.target.value) || undefined })}
              />
              <button
                className="px-2 py-1 text-xs bg-gray-100 rounded hover:bg-gray-200"
                onClick={() => updateParams(node.id, { seed: undefined })}
              >🎲</button>
            </div>
          </div>
          <div className="w-20">
            <label className="text-xs text-gray-500">Steps</label>
            <input
              className="w-full mt-1 text-sm border rounded px-2 py-1"
              type="number"
              value={node.data.params.steps ?? 28}
              onChange={(e) => updateParams(node.id, { steps: parseInt(e.target.value) })}
            />
          </div>
        </div>

        {/* Score */}
        {execState?.result?.score && (
          <div className="flex gap-2 text-xs">
            <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded">
              ★ {execState.result.score.overall?.toFixed(0)}
            </span>
            {execState.cached && (
              <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded">Cached</span>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex gap-2 px-4 py-3 border-t">
        <button
          className="flex-1 py-1.5 text-sm bg-indigo-500 text-white rounded hover:bg-indigo-600"
          onClick={() => updateParams(node.id, { seed: undefined })}
        >
          🔄 Regenerate
        </button>
      </div>

      {/* Version History */}
      {versions && versions.length > 0 && (
        <div className="border-t px-4 py-2 max-h-32 overflow-y-auto">
          <h4 className="text-xs text-gray-400 mb-1">History</h4>
          {versions.map((v: any) => (
            <div key={v.id} className="flex items-center justify-between text-xs py-1">
              <span>v{v.version} ★ {v.score?.overallScore?.toFixed(0) ?? '-'}</span>
              <button
                className="text-indigo-500 hover:underline"
                onClick={() => {
                  updateParams(node.id, v.params);
                  closeQuickPanel();
                }}
              >Rollback</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

---

## 5. WebSocket 客户端与执行状态

```typescript
// src/features/workflow-editor/hooks/use-execution-ws.ts

import { useEffect, useRef } from 'react';
import { useExecutionStore } from '../store/execution-store';
import { useQueryClient } from '@tanstack/react-query';

export function useExecutionWS(executionId: string | null) {
  const wsRef = useRef<WebSocket | null>(null);
  const store = useExecutionStore();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!executionId) return;

    const ws = new WebSocket(`${process.env.NEXT_PUBLIC_WS_URL}/ws/execution`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ event: 'subscribe:execution', executionId }));
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      store.handleWSMessage(data);

      // ⭐ 节点完成 → 刷新资产缓存
      if (data.type === 'node:completed') {
        queryClient.invalidateQueries({ queryKey: ['assets'] });
      }
    };

    ws.onerror = (err) => console.error('WS error:', err);

    return () => {
      ws.close();
      store.reset();
    };
  }, [executionId]);
}
```

---

## 6. 页面路由与布局

```typescript
// src/app/layout.tsx (AppShell)

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="h-screen overflow-hidden bg-gray-50">
        <div className="flex h-full">
          <Sidebar />
          <div className="flex-1 flex flex-col">
            <Topbar />
            <main className="flex-1 overflow-hidden">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}

// src/app/projects/[projectId]/workflows/[workflowId]/page.tsx
// ⭐ 工作流编辑器页面

export default function WorkflowEditorPage({ params }: { params: { workflowId: string } }) {
  return (
    <div className="flex h-full">
      <NodePalette />
      <div className="flex-1">
        <ReactFlowProvider>
          <WorkflowEditor />
        </ReactFlowProvider>
      </div>
      <PropertiesPanel />
      <QuickPanel />
    </div>
  );
}
```

---

> **关联文档**：BACKEND.md §§2-7（后端 API 与 WebSocket 对应端点）。

---

## 7. v1.1 性能与 UX 升级 ⭐

### 7.1 节点级渲染隔离 — 防止全量重渲染

**问题**：`updateNodeParams(nodeId)` 更新了 `nodes[]` 数组引用 → React Flow 认为所有节点都变了 → 50 个自定义组件全部 re-render。

**解决**：`nodesMap` + `shallow` selector — 只订阅自己关心的那一个节点。

```typescript
// ✅ 优化后：每个 BaseNode 只订阅自己的数据
function useNodeData(nodeId: string) {
  return useWorkflowStore(
    (state) => ({
      params: state.nodesMap[nodeId]?.data.params,
      label: state.nodesMap[nodeId]?.data.label,
      isSelected: state.selectedNodeId === nodeId,
    }),
    shallow  // ⭐ 浅比较 — 只有这三个值变了才 re-render
  );
}

// ✅ 只在 params 真的变化时重渲染
const { params, label, isSelected } = useNodeData(nodeId);

// ✅ 或者更极致的：只订阅 params
function useNodeParams(nodeId: string) {
  return useWorkflowStore(
    (state) => state.nodesMap[nodeId]?.data.params,
    shallow
  );
}
```

**Store 同步**：每次 `nodes[]` 变化时自动同步 `nodesMap`：

```typescript
// 在 immer set 中
addNode: (type, position) => set(state => {
  const node = { id: nodeId, type, position, data: {...} };
  state.nodes.push(node);
  state.nodesMap[node.id] = node;  // ⭐ 同步
}),
updateNodeParams: (id, params) => set(state => {
  const node = state.nodes.find(n => n.id === id);
  if (node) {
    node.data.params = { ...node.data.params, ...params };
    state.nodesMap[id] = node;  // ⭐ 同步
  }
}),
```

### 7.2 ViewModel 层 — 绑定 WorkflowStore + ExecutionStore

```typescript
// src/features/workflow-editor/hooks/use-node-view-model.ts

import { useWorkflowStore } from '../store/workflow-store';
import { useExecutionStore } from '../store/execution-store';
import { shallow } from 'zustand/shallow';

/**
 * ⭐ 节点 ViewModel：合并结构数据 + 执行状态 + UI 状态。
 * 组件只用这一个 hook，不再分别订阅两个 store。
 */
export function useNodeViewModel(nodeId: string) {
  // 结构数据（从 WorkflowStore 节点级 selector）
  const nodeData = useWorkflowStore(
    (s) => {
      const node = s.nodesMap[nodeId];
      if (!node) return null;
      return {
        label: node.data.label,
        nodeType: node.data.nodeType,
        params: node.data.params,
        inputs: node.data.inputs,
        outputs: node.data.outputs,
        isSelected: s.selectedNodeId === nodeId,
      };
    },
    shallow
  );

  // 执行状态（从 ExecutionStore）
  const execState = useExecutionStore(
    (s) => s.nodeStates[nodeId] ?? null,
    shallow
  );

  // 预览缓存
  const previewUrl = useExecutionStore(
    (s) => s.nodePreviews[nodeId] ?? null
  );

  return {
    ...nodeData,
    status: execState?.status ?? 'idle',
    progress: execState?.progress,
    result: execState?.result,
    error: execState?.error,
    cached: execState?.cached,
    previewUrl: previewUrl ?? nodeData?.params?._lastPreview,
  };
}
```

**BaseNode 中使用（简化）**：

```typescript
export function ImageGenNode({ id, selected }: NodeProps) {
  const vm = useNodeViewModel(id);  // ⭐ 一个 hook 拿到全部数据
  if (!vm) return null;

  return (
    <BaseNode selected={vm.isSelected} nodeType={vm.nodeType} status={vm.status}>
      {/* 直接用 vm.xxx，不分别订阅两个 store */}
    </BaseNode>
  );
}
```

### 7.3 Schema 驱动动态表单 — 防止 if-else 爆炸

**问题**：`if (type === 'image_gen') renderImageForm(); else if ...` → 新增节点类型 = 改 PropertiesPanel 源码。

**解决**：每个节点类型注册自己的 Schema，PropertiesPanel 完全动态渲染。

```typescript
// src/features/workflow-editor/types/node-schemas.ts

interface FieldSchema {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'slider' | 'toggle' | 'template';
  defaultValue?: any;
  options?: { label: string; value: string }[];  // for select
  min?: number; max?: number; step?: number;      // for slider/number
  visibleWhen?: (params: any) => boolean;          // 条件显隐
  disabledWhen?: (params: any) => boolean;         // 条件禁用
}

interface NodeSchema {
  nodeType: string;
  fields: FieldSchema[];
}

// ⭐ 每种节点类型注册自己的表单 Schema
export const NODE_FORM_SCHEMAS: Record<string, NodeSchema> = {
  image_gen: {
    nodeType: 'image_gen',
    fields: [
      { name: 'prompt', label: 'Prompt', type: 'textarea', defaultValue: '' },
      { name: 'promptTemplateId', label: 'Template', type: 'template', defaultValue: null },
      { name: 'model', label: 'Model', type: 'select',
        options: [],  // ← 运行时从 API 填充
      },
      { name: 'seed', label: 'Seed', type: 'number', defaultValue: undefined },
      { name: 'steps', label: 'Steps', type: 'slider', min: 10, max: 50, step: 1, defaultValue: 28 },
      { name: 'cfgScale', label: 'CFG Scale', type: 'slider', min: 1, max: 20, step: 0.5, defaultValue: 7.5 },
      { name: 'width', label: 'Width', type: 'number', defaultValue: 1024 },
      { name: 'height', label: 'Height', type: 'number', defaultValue: 1024 },
      { name: 'ipAdapterWeight', label: 'IP-Adapter', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.8,
        visibleWhen: (p) => p.referenceCharacter,
      },
      { name: 'controlNetWeight', label: 'ControlNet', type: 'slider', min: 0, max: 1, step: 0.05, defaultValue: 0.7,
        visibleWhen: (p) => p.referenceScene,
      },
    ],
  },
  video_gen: {
    nodeType: 'video_gen',
    fields: [
      { name: 'model', label: 'Model', type: 'select' },
      { name: 'duration', label: 'Duration (s)', type: 'slider', min: 3, max: 5, step: 1, defaultValue: 4 },
      { name: 'motionStrength', label: 'Motion', type: 'slider', min: 0, max: 1, step: 0.1, defaultValue: 0.5 },
      { name: 'prompt', label: 'Action Description', type: 'text', defaultValue: '' },
    ],
  },
  // ... 其他节点类型
};

// src/features/workflow-editor/components/panels/schema-form.tsx

export function SchemaForm({ schema, values, onChange }: {
  schema: NodeSchema;
  values: Record<string, any>;
  onChange: (name: string, value: any) => void;
}) {
  return (
    <div className="space-y-4">
      {schema.fields
        .filter(f => !f.visibleWhen || f.visibleWhen(values))
        .map(field => (
          <SchemaField
            key={field.name}
            schema={field}
            value={values[field.name] ?? field.defaultValue}
            disabled={field.disabledWhen?.(values)}
            onChange={(v) => onChange(field.name, v)}
          />
        ))}
    </div>
  );
}

// ⭐ 新增节点类型 = 只加 Schema，不改组件代码
```

### 7.4 连线校验增强 — DAG 防环 + 语义校验

```typescript
// src/features/workflow-editor/utils/connection-validator.ts

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

export function validateConnection(params: {
  sourceNodeId: string;
  sourcePortType: string;
  targetNodeId: string;
  targetPortType: string;
  nodes: Node[];
  edges: Edge[];
}): ValidationResult {
  const { sourceNodeId, sourcePortType, targetNodeId, targetPortType, nodes, edges } = params;

  // 1. ⭐ 类型兼容
  if (!isCompatible(sourcePortType, targetPortType)) {
    return { valid: false, reason: `Type mismatch: ${sourcePortType} → ${targetPortType}` };
  }

  // 2. ⭐ 自身连线
  if (sourceNodeId === targetNodeId) {
    return { valid: false, reason: 'Cannot connect node to itself' };
  }

  // 3. ⭐ DAG 防环：模拟添加这条边后检查是否形成环
  const tempEdges = [...edges, { source: sourceNodeId, target: targetNodeId }];
  if (wouldCreateCycle(nodes.map(n => n.id), tempEdges)) {
    return { valid: false, reason: 'Would create a cycle — DAG must be acyclic' };
  }

  // 4. ⭐ 语义校验
  const targetType = nodes.find(n => n.id === targetNodeId)?.type;
  // video → image: 不允许
  if (nodes.find(n => n.id === sourceNodeId)?.type === 'video_gen' && targetType === 'image_gen') {
    return { valid: false, reason: 'Video output cannot feed back into image generation' };
  }

  // 5. ⭐ 必填端口检查
  const targetNode = nodes.find(n => n.id === targetNodeId);
  const targetPort = targetNode?.data.inputs.find((p: any) => p.id === targetPortType);
  if (targetPort?.required) {
    const alreadyConnected = edges.some(e => e.target === targetNodeId && e.targetHandle === targetPortType);
    if (alreadyConnected) {
      return { valid: false, reason: 'Required port already connected — remove existing connection first' };
    }
  }

  return { valid: true };
}

// DFS 防环检测
function wouldCreateCycle(nodeIds: string[], edges: { source: string; target: string }[]): boolean {
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) adj.set(id, []);
  for (const e of edges) adj.get(e.source)?.push(e.target);

  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>();
  for (const id of nodeIds) color.set(id, WHITE);

  function dfs(u: string): boolean {
    color.set(u, GRAY);
    for (const v of adj.get(u) ?? []) {
      if (color.get(v) === GRAY) return true;
      if (color.get(v) === WHITE && dfs(v)) return true;
    }
    color.set(u, BLACK);
    return false;
  }

  for (const id of nodeIds) {
    if (color.get(id) === WHITE && dfs(id)) return true;
  }
  return false;
}
```

### 7.5 WebSocket 节流 — 防止高频更新抖动

```typescript
// src/features/workflow-editor/store/execution-store.ts

import { throttle } from 'lodash';

// ⭐ 批处理：100ms 内聚合所有 WS 消息，一次性提交到 Zustand
const batchedHandleWS = throttle(
  (events: WSExecutionEvent[]) => {
    useExecutionStore.setState(state => {
      for (const event of events) {
        switch (event.type) {
          case 'node:state':
            state.nodeStates[event.nodeKey] = {
              ...state.nodeStates[event.nodeKey],
              nodeKey: event.nodeKey,
              status: event.status as any,
            };
            break;
          case 'node:completed':
            state.nodeStates[event.nodeKey] = {
              nodeKey: event.nodeKey,
              status: 'completed',
              result: { assetUrls: event.output.assetUrls, score: event.score },
            };
            // ⭐ 存入预览缓存
            if (event.output.assetUrls?.[0]) {
              state.nodePreviews[event.nodeKey] = event.output.assetUrls[0];
            }
            break;
          // ... other cases
        }
      }
    });
  },
  100,  // ⭐ 100ms 批处理窗口
  { leading: true, trailing: true }
);

// WS onmessage → 推入 batch 队列 → 每 100ms 批量更新 Zustand
let pendingBatch: WSExecutionEvent[] = [];
function enqueueEvent(event: WSExecutionEvent) {
  pendingBatch.push(event);
  batchedHandleWS(pendingBatch);
  pendingBatch = [];
}
```

### 7.6 Build Mode vs Tune Mode

```
┌─────────────────────────────────────────────────────┐
│  🟢 Build Mode（当前默认）                           │
│                                                     │
│  • NodePalette 可见 — 拖入新节点                      │
│  • 连线可编辑                                         │
│  • 节点可移动/删除                                    │
│  • PropertiesPanel 可见 — 完整参数表单                 │
│  • Ctrl+Z / Ctrl+Shift+Z 撤销/重做                    │
│                                                     │
│  适用：搭结构（低频，每天几次）                         │
├─────────────────────────────────────────────────────┤
│  🔵 Tune Mode（快速调参，一键切换）                     │
│                                                     │
│  • NodePalette 隐藏                                   │
│  • 连线、节点位置锁定（不可编辑）                       │
│  • 双击节点 → QuickPanel 浮出（原生 prompt、seed、steps）│
│  • 侧边栏缩为历史版本时间线                             │
│  • 一键重新生成（沿用当前参数）                         │
│  • 快捷键 R = Regenerate selected node                │
│                                                     │
│  适用：调参数（高频，每分钟几次）                        │
│  对标：Midjourney 变体操作 + Leonardo AI 快速调参       │
└─────────────────────────────────────────────────────┘
```

```typescript
// src/features/workflow-editor/store/ui-store.ts

interface UIState {
  editorMode: 'build' | 'tune';
  toggleMode: () => void;
}

export const useUIStore = create<UIState>()((set) => ({
  editorMode: 'build',
  toggleMode: () => set(s => ({
    editorMode: s.editorMode === 'build' ? 'tune' : 'build'
  })),
}));

// React Flow props 根据 mode 动态切换
const isTuneMode = useUIStore(s => s.editorMode === 'tune');

<ReactFlow
  nodesDraggable={!isTuneMode}
  nodesConnectable={!isTuneMode}
  elementsSelectable={!isTuneMode}
  // ...
/>
```

---

> **v1.1 升级总结**：6 个性能/UX 风险全部闭合。新增节点类型 = 只加 Schema 不改组件。编辑器从「能用」升级为「可持续开发 + 产品级体验」。
