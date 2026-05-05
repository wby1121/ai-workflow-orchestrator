/**
 * Connection validation utilities for the workflow editor.
 *
 * Validates whether a proposed edge between two nodes is valid according to
 * type compatibility, semantic rules, and DAG acyclicity.
 *
 * @packageDocumentation
 */

import type { Node, Edge } from '@xyflow/react';

// ─── Local cycle detection (replaces @cineflow/shared dependency) ───────────

/**
 * Checks whether adding a proposed edge to the graph would create a cycle.
 * Uses DFS-based cycle detection (three-colour method).
 */
function wouldCreateCycle(
  existingNodeIds: string[],
  existingEdges: { sourceId: string; targetId: string }[],
  proposedEdges: { sourceId: string; targetId: string }[],
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const id of existingNodeIds) {
    adjacency.set(id, []);
  }
  for (const edge of existingEdges) {
    adjacency.get(edge.sourceId)?.push(edge.targetId);
  }
  for (const edge of proposedEdges) {
    adjacency.get(edge.sourceId)?.push(edge.targetId);
  }

  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  for (const id of existingNodeIds) {
    color.set(id, WHITE);
  }

  function hasCycle(nodeId: string): boolean {
    color.set(nodeId, GRAY);
    for (const neighbor of adjacency.get(nodeId) ?? []) {
      const neighborColor = color.get(neighbor);
      if (neighborColor === GRAY) return true;
      if (neighborColor === WHITE && hasCycle(neighbor)) return true;
    }
    color.set(nodeId, BLACK);
    return false;
  }

  for (const id of existingNodeIds) {
    if (color.get(id) === WHITE && hasCycle(id)) return true;
  }
  return false;
}

/**
 * Maps a data type string to the set of types it is compatible with.
 *
 * Connections are only valid when the source port's data type matches
 * the target port's data type (strict typing).
 */
const TYPE_COMPATIBILITY: Record<string, string[]> = {
  script: ['script'],
  character: ['character'],
  scene: ['scene'],
  storyboard: ['storyboard'],
  image: ['image'],
  video: ['video'],
  style: ['style'],
  consistency: ['consistency'],
  text: ['text', 'script', 'character', 'scene'],
};

/**
 * Semantic rules that disallow certain connections even if types match.
 *
 * Key principles:
 * - Upstream direction only: data flows left-to-right, so video cannot feed
 *   into image generation (video has more temporal info than image needs).
 * - A script node should not receive input from generation nodes.
 */
const SEMANTIC_RULES: { sourceType: string; targetType: string; reason: string }[] = [
  {
    sourceType: 'video_gen',
    targetType: 'image_gen',
    reason: 'Video output cannot be used as input for Image generation',
  },
  {
    sourceType: 'video_gen',
    targetType: 'script',
    reason: 'Video output cannot be used as input for Script generation',
  },
  {
    sourceType: 'image_gen',
    targetType: 'script',
    reason: 'Image output cannot be used as input for Script generation',
  },
  {
    sourceType: 'consistency',
    targetType: 'script',
    reason: 'Consistency data cannot be used as input for Script generation',
  },
];

interface ValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Checks whether two port data types are compatible for connection.
 *
 * @param sourceType - The data type of the source port.
 * @param targetType - The data type of the target port.
 * @returns `true` if the types are compatible.
 */
export function isCompatible(sourceType: string, targetType: string): boolean {
  const allowed = TYPE_COMPATIBILITY[sourceType];
  if (!allowed) return false;
  return allowed.includes(targetType);
}

/**
 * Validates a proposed connection between two nodes in the workflow graph.
 *
 * Checks performed:
 * 1. Self-connection is disallowed.
 * 2. Port data type compatibility (source → target).
 * 3. Connection already exists (duplicate prevention).
 * 4. Semantic rules (e.g., video → image disallowed).
 * 5. Cycle detection — adding this edge must not create a cycle in the DAG.
 *
 * @param sourceNode - The source React Flow node.
 * @param targetNode - The target React Flow node.
 * @param sourcePort - The source port data type string.
 * @param targetPort - The target port data type string.
 * @param existingNodes - All current React Flow nodes in the canvas.
 * @param existingEdges - All current React Flow edges in the canvas.
 * @returns An object with `{ valid, reason }`.
 */
export function validateConnection(
  sourceNode: Node | undefined | null,
  targetNode: Node | undefined | null,
  sourcePort: string | undefined | null,
  targetPort: string | undefined | null,
  existingNodes: Node[],
  existingEdges: Edge[],
): ValidationResult {
  // — Self-connection check —
  if (!sourceNode || !targetNode) {
    return { valid: false, reason: 'Source or target node not found' };
  }

  if (sourceNode.id === targetNode.id) {
    return { valid: false, reason: 'Cannot connect a node to itself' };
  }

  // — Type compatibility —
  if (!sourcePort || !targetPort) {
    return { valid: false, reason: 'Source or target port not specified' };
  }

  if (!isCompatible(sourcePort, targetPort)) {
    return {
      valid: false,
      reason: `Type mismatch: "${sourcePort}" is not compatible with "${targetPort}"`,
    };
  }

  // — Duplicate edge check —
  const duplicate = existingEdges.some(
    (e) =>
      e.source === sourceNode.id &&
      e.target === targetNode.id &&
      e.sourceHandle === sourcePort &&
      e.targetHandle === targetPort,
  );
  if (duplicate) {
    return { valid: false, reason: 'This connection already exists' };
  }

  // — Semantic rules —
  const sourceNodeType = (
    sourceNode.data as { nodeType?: string; type?: string }
  )?.nodeType ?? (sourceNode.data as Record<string, unknown>)?.type as string ?? '';
  const targetNodeType = (
    targetNode.data as { nodeType?: string; type?: string }
  )?.nodeType ?? (targetNode.data as Record<string, unknown>)?.type as string ?? '';

  for (const rule of SEMANTIC_RULES) {
    if (sourceNodeType === rule.sourceType && targetNodeType === rule.targetType) {
      return { valid: false, reason: rule.reason };
    }
  }

  // — Cycle detection —
  const allNodeIds = existingNodes.map((n) => n.id);
  const workflowEdges = existingEdges.map((e) => ({
    sourceId: e.source,
    targetId: e.target,
  }));

  const proposedEdge = {
    sourceId: sourceNode.id,
    targetId: targetNode.id,
  };

  try {
    if (wouldCreateCycle(allNodeIds, workflowEdges, [proposedEdge])) {
      return { valid: false, reason: 'Adding this edge would create a cycle' };
    }
  } catch {
    // If cycle detection itself fails, still allow (better UX than blocking
    // everything due to a computation error)
  }

  return { valid: true };
}
