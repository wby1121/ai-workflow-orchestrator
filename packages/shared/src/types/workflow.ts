/**
 * Core workflow type definitions for CineFlow's graph-based pipeline.
 *
 * A **workflow** is modelled as a directed acyclic graph (DAG) where each node
 * represents an atomic operation (e.g. script generation, image generation) and
 * edges represent data-flow dependencies between nodes.
 *
 * @packageDocumentation
 * @module workflow
 */

// ─── Port Data Types ──────────────────────────────────────────────────────────

/**
 * Enumerates all possible data types that can flow through a port connection.
 *
 * @public
 */
export enum PortDataType {
  /** AI-generated or user-written screenplay text */
  SCRIPT = 'script',
  /** Character definition / casting data */
  CHARACTER = 'character',
  /** Scene-level breakdown data */
  SCENE = 'scene',
  /** Storyboard frame descriptions or layout data */
  STORYBOARD = 'storyboard',
  /** Raster image data (generated or uploaded) */
  IMAGE = 'image',
  /** Video clip data */
  VIDEO = 'video',
  /** Visual style / aesthetic reference embedding */
  STYLE = 'style',
  /** Consistency-preservation parameters (IP-Adapter, ControlNet, etc.) */
  CONSISTENCY = 'consistency',
  /** Arbitrary text payload not covered by other types */
  TEXT = 'text',
}

// ─── Port ─────────────────────────────────────────────────────────────────────

/**
 * A typed input or output port on a workflow node.
 *
 * Ports are the connection points that edges link together. Every port has a
 * unique identifier within its parent node, a human-readable label, and an
 * associated {@link PortDataType}.
 *
 * @public
 */
export interface Port {
  /** Unique identifier within the parent node (e.g. `"image_out"`) */
  id: string;
  /** Human-readable label shown in the workflow editor */
  label: string;
  /** The data type this port accepts or produces */
  dataType: PortDataType;
  /**
   * Whether this port is required to be connected before the node can
   * execute. Defaults to `true` for input ports.
   */
  required?: boolean;
  /** Free-form description of the port's purpose */
  description?: string;
}

// ─── Workflow Node Type ───────────────────────────────────────────────────────

/**
 * Enumerates every node type the CineFlow engine supports.
 *
 * Each value corresponds to a registered handler in the execution runtime.
 *
 * @public
 */
export enum WorkflowNodeType {
  /** Generate a screenplay from a prompt */
  SCRIPT = 'script',
  /** Define or refine a character profile */
  CHARACTER = 'character',
  /** Break a script down into individual scenes */
  SCENE = 'scene',
  /** Generate storyboard frames from scene descriptions */
  STORYBOARD = 'storyboard',
  /** Generate images / frames (text-to-image or image-to-image) */
  IMAGE_GEN = 'image_gen',
  /** Generate video clips from a sequence of frames */
  VIDEO_GEN = 'video_gen',
  /** Apply consistency-preservation transforms across outputs */
  CONSISTENCY = 'consistency',
}

// ─── Node Type Default Params ─────────────────────────────────────────────────

/**
 * Default parameter values keyed by node type.
 *
 * @internal
 */
export interface NodeTypeDefaultParams {
  /** Defaults for {@link WorkflowNodeType.SCRIPT} */
  [WorkflowNodeType.SCRIPT]?: Record<string, unknown>;
  /** Defaults for {@link WorkflowNodeType.CHARACTER} */
  [WorkflowNodeType.CHARACTER]?: Record<string, unknown>;
  /** Defaults for {@link WorkflowNodeType.SCENE} */
  [WorkflowNodeType.SCENE]?: Record<string, unknown>;
  /** Defaults for {@link WorkflowNodeType.STORYBOARD} */
  [WorkflowNodeType.STORYBOARD]?: Record<string, unknown>;
  /** Defaults for {@link WorkflowNodeType.IMAGE_GEN} */
  [WorkflowNodeType.IMAGE_GEN]?: Record<string, unknown>;
  /** Defaults for {@link WorkflowNodeType.VIDEO_GEN} */
  [WorkflowNodeType.VIDEO_GEN]?: Record<string, unknown>;
  /** Defaults for {@link WorkflowNodeType.CONSISTENCY} */
  [WorkflowNodeType.CONSISTENCY]?: Record<string, unknown>;
}

// ─── Workflow Node ────────────────────────────────────────────────────────────

/**
 * A single node within a workflow DAG.
 *
 * Nodes form the vertices of the workflow graph. Each node belongs to a
 * specific {@link WorkflowNodeType}, carries typed input/output ports, and
 * stores an arbitrary parameters payload that the execution handler will
 * consume.
 *
 * @public
 */
export interface WorkflowNode {
  /** Globally unique node identifier (UUID v4 recommended) */
  id: string;
  /** The type of operation this node performs */
  type: WorkflowNodeType;
  /** Human-readable label displayed in the workflow editor */
  label: string;
  /** Canvas position (used by the frontend graph editor) */
  position: { x: number; y: number };
  /** Input ports */
  inputs: Port[];
  /** Output ports */
  outputs: Port[];
  /**
   * Node-specific parameters passed to the execution handler at runtime.
   * The shape depends on {@link WorkflowNodeType}.
   */
  params: Record<string, unknown>;
}

// ─── Workflow Edge ────────────────────────────────────────────────────────────

/**
 * A directed edge connecting two workflow nodes.
 *
 * Edges model data flow from a **source** node's output port to a **target**
 * node's input port. The execution engine traverses edges to resolve
 * dependencies and build the topological execution order.
 *
 * @public
 */
export interface WorkflowEdge {
  /** Globally unique edge identifier (UUID v4 recommended) */
  id: string;
  /** Identifier of the source (upstream) node */
  sourceId: string;
  /** Identifier of the source node's output port */
  sourcePort: string;
  /** Identifier of the target (downstream) node */
  targetId: string;
  /** Identifier of the target node's input port */
  targetPort: string;
  /** Optional condition under which this edge is active */
  condition?: Record<string, unknown>;
}

// ─── Workflow Definition ──────────────────────────────────────────────────────

/**
 * Complete definition of a CineFlow workflow.
 *
 * A workflow is a DAG composed of nodes and edges. It carries top-level
 * metadata that is used by the orchestration layer for scheduling, versioning,
 * and display purposes.
 *
 * @public
 */
export interface WorkflowDefinition {
  /** Unique workflow identifier (UUID v4 recommended) */
  id: string;
  /** Human-readable workflow name */
  name: string;
  /** Optional longer description of what this workflow does */
  description?: string;
  /** The set of all nodes in the workflow DAG */
  nodes: WorkflowNode[];
  /** The set of all edges in the workflow DAG */
  edges: WorkflowEdge[];
  /** Workflow-level parameters (e.g. output resolution, FPS, etc.) */
  params?: Record<string, unknown>;
  /** ISO-8601 timestamp of workflow creation */
  createdAt?: string;
  /** ISO-8601 timestamp of last modification */
  updatedAt?: string;
  /** Arbitrary version label (semver or auto-generated) */
  version?: string;
  /** Optional tags for categorization */
  tags?: string[];
}

// ─── Node Type Registry ───────────────────────────────────────────────────────

/**
 * Default parameter values for every built-in node type.
 *
 * The execution engine merges these defaults with any user-supplied params at
 * runtime. This ensures that every node always has a valid set of parameters
 * even when the user only specifies a subset.
 *
 * @public
 */
export const NODE_TYPE_REGISTRY: NodeTypeDefaultParams = {
  [WorkflowNodeType.SCRIPT]: {
    model: 'gpt-4o',
    temperature: 0.7,
    maxTokens: 4096,
    systemPrompt:
      'You are a professional screenwriter. Write compelling, well-structured screenplays.',
  },
  [WorkflowNodeType.CHARACTER]: {
    model: 'gpt-4o',
    temperature: 0.5,
    maxTokens: 1024,
  },
  [WorkflowNodeType.SCENE]: {
    model: 'gpt-4o',
    temperature: 0.3,
    maxTokens: 2048,
  },
  [WorkflowNodeType.STORYBOARD]: {
    width: 1024,
    height: 768,
    framesPerScene: 3,
  },
  [WorkflowNodeType.IMAGE_GEN]: {
    model: 'stable-diffusion-xl',
    width: 1024,
    height: 1024,
    steps: 30,
    guidanceScale: 7.5,
    negativePrompt: '',
  },
  [WorkflowNodeType.VIDEO_GEN]: {
    model: 'stable-video-diffusion',
    width: 1024,
    height: 576,
    framesPerClip: 25,
    fps: 24,
  },
  [WorkflowNodeType.CONSISTENCY]: {
    strategy: 'ip-adapter',
    ipAdapterWeight: 0.6,
    controlNetStrength: 0.5,
    faceConsistency: true,
  },
};
