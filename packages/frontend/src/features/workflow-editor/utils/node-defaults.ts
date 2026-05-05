/**
 * Node default parameter generators.
 *
 * Provides functions to generate default parameter values for new nodes
 * placed on the canvas. These wrap the NODE_DEFAULTS constant from the
 * types module and add any dynamic defaults (e.g. timestamps, random seeds).
 *
 * @packageDocumentation
 */

import { NODE_DEFAULTS, getInputPorts, getOutputPorts } from '../types/nodes';
import type { WorkflowNodeData, PortDef } from '../types/nodes';

/**
 * Generates a complete WorkflowNodeData object for a new node of the given
 * type, with default parameters and port definitions.
 *
 * @param nodeType - The workflow node type string (e.g. "script", "image_gen").
 * @param label - Optional override label. If omitted, uses the display name.
 * @returns A new WorkflowNodeData instance with defaults populated.
 */
export function createDefaultNodeData(
  nodeType: string,
  label?: string,
): WorkflowNodeData {
  const baseParams = NODE_DEFAULTS[nodeType] ?? {};

  // Generate any dynamic defaults
  const dynamicDefaults = getDynamicDefaults(nodeType);

  const params = {
    ...baseParams,
    ...dynamicDefaults,
  };

  const inputs: PortDef[] = getInputPorts(nodeType);
  const outputs: PortDef[] = getOutputPorts(nodeType);

  // Derive a sensible default label from the node type
  const defaultLabel = label ?? getDefaultLabel(nodeType);

  return {
    nodeKey: '',
    nodeType,
    label: defaultLabel,
    params,
    inputs,
    outputs,
  };
}

/**
 * Returns any dynamic defaults that should be set at creation time
 * (not stored in the static NODE_DEFAULTS table).
 */
function getDynamicDefaults(nodeType: string): Record<string, unknown> {
  switch (nodeType) {
    case 'image_gen':
      return {
        seed: Math.floor(Math.random() * 2_147_483_647),
      };
    case 'video_gen':
      return {
        seed: Math.floor(Math.random() * 2_147_483_647),
      };
    default:
      return {};
  }
}

/**
 * Returns a human-readable default label for a node type.
 */
function getDefaultLabel(nodeType: string): string {
  const labels: Record<string, string> = {
    script: 'Script Input',
    image_gen: 'Image Generation',
    video_gen: 'Video Generation',
    consistency: 'Consistency Config',
    character: 'Character Config',
    scene: 'Scene Breakdown',
  };

  return labels[nodeType] ?? nodeType.replace(/_/g, ' ');
}

/**
 * Deep-merges user-supplied params on top of the node type defaults.
 *
 * @param nodeType - The workflow node type.
 * @param userParams - The user-supplied parameter overrides.
 * @returns The merged parameters record.
 */
export function mergeNodeParams(
  nodeType: string,
  userParams: Record<string, unknown>,
): Record<string, unknown> {
  const defaults = NODE_DEFAULTS[nodeType] ?? {};
  return { ...defaults, ...userParams };
}
