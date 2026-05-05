/**
 * Directed Acyclic Graph (DAG) utilities for the CineFlow workflow engine.
 *
 * These functions operate on the graph representation defined in
 * {@link module:workflow} -- specifically the {@link WorkflowNode} and
 * {@link WorkflowEdge} interfaces.
 *
 * @packageDocumentation
 * @module dag
 */

import type { WorkflowEdge, WorkflowNode } from '../types/workflow';

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * A single "layer" (level) in a topologically sorted DAG.
 *
 * Each layer contains nodes that have no dependencies on nodes in later layers
 * and can therefore be executed in parallel.
 *
 * @public
 */
export interface DagLayer {
  /** 0-based depth index (0 = root nodes) */
  level: number;
  /** Node identifiers in this layer */
  nodeIds: string[];
}

/**
 * Alias for a list of DAG layers.
 *
 * @public
 */
export type DagLevel = DagLayer[];

// ─── topologicalSort ──────────────────────────────────────────────────────────

/**
 * Performs a topological sort of the workflow DAG, grouping nodes into layers
 * so that all dependencies of a node reside in strictly earlier layers.
 *
 * The algorithm uses Kahn's algorithm (BFS-based). Nodes in the same layer
 * have no inter-dependencies and **may** be executed in parallel.
 *
 * @param nodes - All nodes in the workflow.
 * @param edges - All edges in the workflow.
 * @returns An ordered list of layers from root (no dependencies) to leaves.
 *
 * @throws {Error} If the graph contains a cycle (not a valid DAG).
 *
 * @example
 * ```ts
 * const layers = topologicalSort(myNodes, myEdges);
 * for (const layer of layers) {
 *   console.log(`Level ${layer.level}: ${layer.nodeIds.join(', ')}`);
 * }
 * ```
 *
 * @public
 */
export function topologicalSort(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): DagLayer[] {
  const nodeIds = new Set(nodes.map((n) => n.id));

  // Build adjacency list and in-degree map for the DAG
  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const id of nodeIds) {
    adjacency.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of edges) {
    // Skip edges referencing non-existent nodes
    if (!nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId)) {
      continue;
    }
    adjacency.get(edge.sourceId)!.push(edge.targetId);
    inDegree.set(edge.targetId, (inDegree.get(edge.targetId) ?? 0) + 1);
  }

  // Kahn's algorithm
  const layers: DagLayer[] = [];
  let currentLayer = getNodesWithInDegreeZero(inDegree);

  while (currentLayer.length > 0) {
    layers.push({
      level: layers.length,
      nodeIds: [...currentLayer].sort(),
    });

    const nextLayer: string[] = [];

    for (const nodeId of currentLayer) {
      for (const neighbor of adjacency.get(nodeId) ?? []) {
        const newDegree = (inDegree.get(neighbor) ?? 1) - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          nextLayer.push(neighbor);
        }
      }
    }

    currentLayer = nextLayer;
  }

  // If not all nodes were visited, the graph contains a cycle
  const visitedCount = layers.reduce((sum, l) => sum + l.nodeIds.length, 0);
  if (visitedCount < nodeIds.size) {
    throw new Error(
      `Graph contains a cycle. Visited ${visitedCount} of ${nodeIds.size} nodes.`,
    );
  }

  return layers;
}

/**
 * Extracts all node IDs whose in-degree is zero.
 *
 * @param inDegree - Map of node ID to current in-degree count.
 * @returns Array of node IDs with in-degree zero.
 */
function getNodesWithInDegreeZero(
  inDegree: Map<string, number>,
): string[] {
  const result: string[] = [];
  for (const [id, degree] of inDegree) {
    if (degree === 0) {
      result.push(id);
    }
  }
  return result;
}

// ─── resolveUpstream ──────────────────────────────────────────────────────────

/**
 * Resolves the transitive upstream (ancestor) nodes for a given node.
 *
 * The result is a map where each key is an upstream node ID and the value is a
 * set of all paths (as arrays of edge IDs) from that ancestor to the target.
 * This is useful for tracing data provenance and for cache invalidation.
 *
 * @param nodeId - The target node whose upstream dependencies to resolve.
 * @param edges - All edges in the workflow.
 * @returns Map of ancestor node ID to the set of paths (edge-ID chains) from
 *          that ancestor to the target.
 *
 * @example
 * ```ts
 * const upstream = resolveUpstream('node-5', myEdges);
 * console.log(`node-5 depends on: ${[...upstream.keys()].join(', ')}`);
 * ```
 *
 * @public
 */
export function resolveUpstream(
  nodeId: string,
  edges: WorkflowEdge[],
): Map<string, Set<string[]>> {
  // Build reverse adjacency: target -> [edge with that target]
  const reverseAdj = new Map<string, { edge: WorkflowEdge }[]>();
  for (const edge of edges) {
    const list = reverseAdj.get(edge.targetId) ?? [];
    list.push({ edge });
    reverseAdj.set(edge.targetId, list);
  }

  const result = new Map<string, Set<string[]>>();
  const visited = new Set<string>();

  function dfs(currentId: string, path: string[]): void {
    const incoming = reverseAdj.get(currentId);
    if (!incoming || incoming.length === 0) {
      // Root node (no incoming edges) -- record it if it isn't the target itself
      if (currentId !== nodeId) {
        const existing = result.get(currentId) ?? new Set<string[]>();
        existing.add([...path]);
        result.set(currentId, existing);
      }
      return;
    }

    for (const { edge } of incoming) {
      const sourceId = edge.sourceId;

      if (sourceId === nodeId) {
        // Self-loop guard (shouldn't happen in a valid DAG)
        continue;
      }

      if (visited.has(sourceId)) {
        // Already fully explored this branch
        const existing = result.get(sourceId) ?? new Set<string[]>();
        existing.add([...path, edge.id]);
        result.set(sourceId, existing);
        continue;
      }

      visited.add(sourceId);
      dfs(sourceId, [...path, edge.id]);
    }
  }

  visited.add(nodeId);
  dfs(nodeId, []);

  return result;
}

// ─── wouldCreateCycle ─────────────────────────────────────────────────────────

/**
 * Checks whether adding a set of edges to an existing DAG would introduce
 * a cycle.
 *
 * This is an **online** cycle-detection utility: it simulates the addition of
 * proposed edges without mutating the original graph. The algorithm uses DFS
 * to test for the existence of a back-edge.
 *
 * @param existingNodeIds - All node IDs currently in the graph.
 * @param existingEdges - All edges currently in the graph.
 * @param proposedEdges - The candidate edges to test.
 * @returns `true` if adding the proposed edges would create a cycle.
 *
 * @example
 * ```ts
 * if (wouldCreateCycle(nodeIds, edges, [{ sourceId: 'B', targetId: 'A', ... }])) {
 *   console.log('Cannot add edge B -> A -- cycle detected');
 * }
 * ```
 *
 * @public
 */
export function wouldCreateCycle(
  existingNodeIds: string[],
  existingEdges: WorkflowEdge[],
  proposedEdges: Pick<WorkflowEdge, 'sourceId' | 'targetId'>[],
): boolean {
  // Build adjacency from existing + proposed edges
  const adjacency = new Map<string, string[]>();
  for (const id of existingNodeIds) {
    adjacency.set(id, []);
  }

  for (const edge of existingEdges) {
    adjacency.get(edge.sourceId)?.push(edge.targetId);
  }

  for (const edge of proposedEdges) {
    const list = adjacency.get(edge.sourceId);
    if (list) {
      list.push(edge.targetId);
    }
  }

  // DFS-based cycle detection (three-colour DFS)
  const WHITE = 0; // Unvisited
  const GRAY = 1;  // In current DFS path
  const BLACK = 2; // Fully explored

  const color = new Map<string, number>();
  for (const id of existingNodeIds) {
    color.set(id, WHITE);
  }

  function hasCycle(nodeId: string): boolean {
    color.set(nodeId, GRAY);

    for (const neighbor of adjacency.get(nodeId) ?? []) {
      const neighborColor = color.get(neighbor);

      if (neighborColor === GRAY) {
        // Back-edge found -- cycle detected
        return true;
      }

      if (neighborColor === WHITE) {
        if (hasCycle(neighbor)) {
          return true;
        }
      }
      // BLACK nodes are safe to skip
    }

    color.set(nodeId, BLACK);
    return false;
  }

  for (const id of existingNodeIds) {
    if (color.get(id) === WHITE) {
      if (hasCycle(id)) {
        return true;
      }
    }
  }

  return false;
}
