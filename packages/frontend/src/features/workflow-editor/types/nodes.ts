/**
 * Workflow editor node type definitions.
 *
 * Defines node types, port types, and runtime presentation metadata
 * used within the React Flow canvas.
 *
 * @packageDocumentation
 */

import type { Node, NodeProps } from '@xyflow/react';
import { type ComponentType } from 'react';

// ─── Local type definitions (replaces @cineflow/shared dependency) ────────────

export enum PortDataType {
  SCRIPT = 'script',
  CHARACTER = 'character',
  SCENE = 'scene',
  STORYBOARD = 'storyboard',
  IMAGE = 'image',
  VIDEO = 'video',
  STYLE = 'style',
  CONSISTENCY = 'consistency',
  TEXT = 'text',
}

export enum WorkflowNodeType {
  SCRIPT = 'script',
  CHARACTER = 'character',
  SCENE = 'scene',
  STORYBOARD = 'storyboard',
  IMAGE_GEN = 'image_gen',
  VIDEO_GEN = 'video_gen',
  CONSISTENCY = 'consistency',
}

export interface Port {
  id: string;
  label: string;
  dataType: string;
  required?: boolean;
  description?: string;
}

/**
 * The data payload stored inside every React Flow node in the editor.
 *
 * This is the bridge between the shared WorkflowNode (used by the
 * backend / execution engine) and the React Flow canvas rendering.
 */
export interface WorkflowNodeData extends Record<string, unknown> {
  nodeKey?: string;
  nodeType: string;
  label: string;
  params: Record<string, unknown>;
  inputs: PortDef[];
  outputs: PortDef[];
}

/**
 * Simplified port definition used inside React Flow nodes.
 */
export interface PortDef {
  id: string;
  label: string;
  dataType: string;
  required?: boolean;
}

/**
 * A React Flow node whose data is our WorkflowNodeData.
 */
export type WorkflowRFNode = Node<WorkflowNodeData>;

export interface WorkflowEdge {
  id: string;
  sourceId: string;
  sourcePort: string;
  targetId: string;
  targetPort: string;
  condition?: Record<string, unknown>;
}

export interface WorkflowNode {
  id: string;
  nodeKey?: string;
  type: string;
  label: string;
  position: { x: number; y: number };
  params: Record<string, unknown>;
  inputs: Port[];
  outputs: Port[];
  [key: string]: unknown;
}

/**
 * Registry mapping each WorkflowNodeType string to its React component.
 */
export type WorkflowNodeComponent = ComponentType<NodeProps>;

/**
 * Visual node states mapped from execution status.
 */
export type NodeExecutionStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'cancelled';

/**
 * Presentation metadata for a node type.
 */
export interface NodeTypeMeta {
  category: 'Input' | 'Generate' | 'Control';
  label: string;
  color: string;
  description: string;
}

/**
 * Maps every built-in WorkflowNodeType to its display metadata.
 */
export const NODE_TYPE_META: Record<string, NodeTypeMeta> = {
  script: {
    category: 'Input',
    label: 'Script Input',
    color: 'indigo',
    description: 'Generate or import a screenplay',
  },
  image_gen: {
    category: 'Generate',
    label: 'Image Gen',
    color: 'emerald',
    description: 'Generate images from prompts',
  },
  video_gen: {
    category: 'Generate',
    label: 'Video Gen',
    color: 'violet',
    description: 'Generate video clips',
  },
  consistency: {
    category: 'Control',
    label: 'Consistency',
    color: 'amber',
    description: 'Enforce visual consistency',
  },
  character: {
    category: 'Input',
    label: 'Character',
    color: 'rose',
    description: 'Define a character profile',
  },
  scene: {
    category: 'Input',
    label: 'Scene',
    color: 'cyan',
    description: 'Scene breakdown data',
  },
};

/**
 * Default parameter values for each node type.
 */
export const NODE_DEFAULTS: Record<string, Record<string, unknown>> = {
  script: {
    model: 'gpt-4o',
    temperature: 0.7,
    maxTokens: 4096,
    shots: 3,
    systemPrompt:
      'You are a professional screenwriter. Write compelling, well-structured screenplays.',
  },
  image_gen: {
    model: 'stable-diffusion-xl',
    width: 1024,
    height: 1024,
    steps: 30,
    guidanceScale: 7.5,
    negativePrompt: '',
  },
  video_gen: {
    model: 'stable-video-diffusion',
    width: 1024,
    height: 576,
    framesPerClip: 25,
    fps: 24,
    duration: 5,
  },
  consistency: {
    strategy: 'ip-adapter',
    ipAdapterWeight: 0.6,
    controlNetStrength: 0.5,
    faceConsistency: true,
  },
  character: {
    model: 'gpt-4o',
    temperature: 0.5,
    maxTokens: 1024,
  },
  scene: {
    model: 'gpt-4o',
    temperature: 0.3,
    maxTokens: 2048,
  },
};

/**
 * Default parameter values for each node type (alias for NODE_DEFAULTS).
 * Used by the workflow store when creating new nodes.
 */
export const NODE_TYPE_REGISTRY = NODE_DEFAULTS;

/**
 * Returns the input port definitions for a given node type.
 */
export function getInputPorts(nodeType: string): PortDef[] {
  switch (nodeType) {
    case 'script':
      return [];
    case 'character':
      return [];
    case 'scene':
      return [];
    case 'image_gen':
      return [
        { id: 'script_in', label: 'Script', dataType: 'script', required: true },
        { id: 'character_in', label: 'Character', dataType: 'character', required: false },
        { id: 'scene_in', label: 'Scene', dataType: 'scene', required: false },
        { id: 'consistency_in', label: 'Consistency', dataType: 'consistency', required: false },
      ];
    case 'video_gen':
      return [
        { id: 'image_in', label: 'Image', dataType: 'image', required: true },
        { id: 'consistency_in', label: 'Consistency', dataType: 'consistency', required: false },
      ];
    case 'consistency':
      return [];
    default:
      return [];
  }
}

/**
 * Returns the output port definitions for a given node type.
 */
export function getOutputPorts(nodeType: string): PortDef[] {
  switch (nodeType) {
    case 'script':
      return [{ id: 'script_out', label: 'Script', dataType: 'script' }];
    case 'character':
      return [{ id: 'character_out', label: 'Character', dataType: 'character' }];
    case 'scene':
      return [{ id: 'scene_out', label: 'Scene', dataType: 'scene' }];
    case 'image_gen':
      return [{ id: 'image_out', label: 'Image', dataType: 'image' }];
    case 'video_gen':
      return [{ id: 'video_out', label: 'Video', dataType: 'video' }];
    case 'consistency':
      return [{ id: 'consistency_out', label: 'Consistency', dataType: 'consistency' }];
    default:
      return [];
  }
}
