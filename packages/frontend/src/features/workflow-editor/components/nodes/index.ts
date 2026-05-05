/**
 * Barrel export for all custom Workflow Editor nodes.
 *
 * Re-exports every node component and the nodeTypes mapping that you pass
 * to React Flow's <ReactFlow nodeTypes={...} />.
 */

import type { ComponentType } from 'react';
import type { NodeProps } from '@xyflow/react';

import { ScriptInputNode } from './script-input-node';
import { ImageGenNode } from './image-gen-node';
import { VideoGenNode } from './video-gen-node';
import { ConsistencyConfigNode } from './consistency-config-node';
import { CharacterConfigNode } from './character-config-node';

export { ScriptInputNode } from './script-input-node';
export { ImageGenNode } from './image-gen-node';
export { VideoGenNode } from './video-gen-node';
export { ConsistencyConfigNode } from './consistency-config-node';
export { CharacterConfigNode } from './character-config-node';

/**
 * Record mapping workflow node type strings to their React component.
 *
 * Usage:
 * ```tsx
 * import { workflowNodeTypes } from './components/nodes';
 *
 * <ReactFlow nodeTypes={workflowNodeTypes} ... />
 * ```
 */
export const workflowNodeTypes: Record<
  string,
  ComponentType<NodeProps>
> = {
  script: ScriptInputNode,
  image_gen: ImageGenNode,
  video_gen: VideoGenNode,
  consistency: ConsistencyConfigNode,
  character: CharacterConfigNode,
  scene: ScriptInputNode, // Scene uses the same shell as Script for now
};
