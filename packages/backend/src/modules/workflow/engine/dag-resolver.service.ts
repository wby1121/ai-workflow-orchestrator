import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WorkflowNodeType } from '../../../../../shared/src/types/workflow';

/**
 * Resolves DAG dependencies for workflow node execution.
 *
 * This service is responsible for:
 * - Finding the nearest upstream ConsistencyConfig node via BFS.
 * - Collecting all upstream node outputs for a given node.
 * - Building the final execution parameter set by merging node params,
 *   upstream assets, and consistency configuration.
 * - Saving node outputs to Asset, AssetRelation, and PromptVersion tables.
 */
@Injectable()
export class DagResolverService {
  private readonly logger = new Logger(DagResolverService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Finds the nearest upstream ConsistencyConfig node using BFS traversal
   * of the DAG's edges.
   *
   * @param nodeId - The target node whose upstream to search.
   * @param edges - All edges in the workflow.
   * @param nodes - All nodes in the workflow.
   * @returns The nearest upstream consistency configuration node, or null.
   */
  findConsistencyConfig(
    nodeId: string,
    edges: Array<{ sourceId: string; targetId: string; id: string }>,
    nodes: Array<{ id: string; type: string; params: Record<string, unknown> }>,
  ): (typeof nodes[0] & { nodeId: string }) | null {
    // Build reverse adjacency: target -> [source]
    const reverseAdj = new Map<string, string[]>();
    for (const edge of edges) {
      const list = reverseAdj.get(edge.targetId) ?? [];
      list.push(edge.sourceId);
      reverseAdj.set(edge.targetId, list);
    }

    // Build node type map for quick lookup
    const nodeTypeMap = new Map<string, string>();
    const nodeParamsMap = new Map<string, Record<string, unknown>>();
    for (const node of nodes) {
      nodeTypeMap.set(node.id, node.type);
      nodeParamsMap.set(node.id, node.params);
    }

    // BFS from nodeId backwards through upstream nodes
    const visited = new Set<string>();
    const queue: string[] = [nodeId];
    visited.add(nodeId);

    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const incomingSources = reverseAdj.get(currentId) ?? [];

      for (const sourceId of incomingSources) {
        if (visited.has(sourceId)) {
          continue;
        }
        visited.add(sourceId);

        const sourceType = nodeTypeMap.get(sourceId);
        if (
          sourceType === WorkflowNodeType.CONSISTENCY ||
          sourceType === 'consistency_config'
        ) {
          const params = nodeParamsMap.get(sourceId) ?? {};
          this.logger.debug(`Found consistency config node ${sourceId} upstream of ${nodeId}`);
          return { id: sourceId, nodeId: sourceId, type: sourceType!, params };
        }

        queue.push(sourceId);
      }
    }

    return null;
  }

  /**
   * Collects all upstream asset outputs for a given node execution.
   *
   * Queries the Asset table for assets produced by upstream node executions
   * within the same workflow execution.
   *
   * @param nodeId - The downstream node ID.
   * @param executionId - The workflow execution ID.
   * @returns A record mapping upstream node keys or port IDs to their asset data.
   */
  async collectUpstreamAssets(
    nodeId: string,
    executionId: string,
  ): Promise<Record<string, unknown>> {
    try {
      // Get the node's edges to determine upstream nodes
      const upstreamEdges = await this.prisma.workflowEdge.findMany({
        where: { targetNodeId: nodeId },
        include: {
          sourceNode: {
            select: {
              id: true,
              nodeKey: true,
            },
          },
        },
      });

      if (upstreamEdges.length === 0) {
        return {};
      }

      // Collect assets from each upstream node's completed executions
      const upstreamAssets: Record<string, unknown> = {};

      for (const edge of upstreamEdges) {
        const sourceNodeId = edge.sourceNodeId;

        // Find the completed NodeExecution for the upstream node in this execution
        const upstreamNodeExecution = await this.prisma.nodeExecution.findFirst({
          where: {
            executionId,
            nodeId: sourceNodeId,
            status: 'completed',
          },
          select: {
            outputAssets: true,
            outputMetadata: true,
          },
          orderBy: { completedAt: 'desc' },
        });

        if (upstreamNodeExecution) {
          const nodeKey = edge.sourceNode.nodeKey;

          // Fetch the actual asset records
          const assetIds = upstreamNodeExecution.outputAssets;
          if (assetIds.length > 0) {
            const assets = await this.prisma.asset.findMany({
              where: { id: { in: assetIds } },
            });

            upstreamAssets[nodeKey] = {
              assets,
              outputMetadata: upstreamNodeExecution.outputMetadata,
            };

            // Also index by port ID for more specific resolution
            upstreamAssets[edge.sourcePortId] = {
              assets,
              outputMetadata: upstreamNodeExecution.outputMetadata,
            };
          }
        }
      }

      return upstreamAssets;
    } catch (error) {
      this.logger.error(
        `Failed to collect upstream assets for node ${nodeId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {};
    }
  }

  /**
   * Builds the final execution parameters by merging:
   * 1. The node's own parameters.
   * 2. Resolved upstream asset references.
   * 3. The nearest upstream consistency configuration.
   *
   * @param node - The node being executed.
   * @param upstreamAssets - Collected upstream asset data.
   * @param consistencyConfig - The resolved consistency configuration, if any.
   * @returns The merged parameter object for execution.
   */
  buildExecutionParams(
    node: {
      id: string;
      params: Record<string, unknown>;
      inputPorts?: Array<{ id: string; label: string; type: string }>;
    },
    upstreamAssets: Record<string, unknown>,
    consistencyConfig: Record<string, unknown> | null,
  ): Record<string, unknown> {
    const merged: Record<string, unknown> = {
      ...node.params,
    };

    // Merge upstream assets into params, keyed by port ID
    for (const [key, value] of Object.entries(upstreamAssets)) {
      if (value && typeof value === 'object' && 'assets' in (value as object)) {
        const assetEntry = value as { assets: Array<{ originalUrl: string; cdnUrl?: string | null }> };
        if (assetEntry.assets.length > 0) {
          // Use CDN URL if available, fall back to original URL
          const urls = assetEntry.assets.map((a) => a.cdnUrl ?? a.originalUrl);
          merged[`${key}_urls`] = urls;
          merged[`${key}_asset`] = assetEntry.assets[0];
        }
      }
    }

    // Merge consistency configuration if provided
    if (consistencyConfig) {
      merged.consistencyConfig = consistencyConfig;
    }

    return merged;
  }

  /**
   * Saves the output of a node execution to the database.
   *
   * Creates:
   * - Asset records for each generated output.
   * - AssetRelation records linking upstream parent assets to child outputs.
   * - PromptVersion records for traceability.
   *
   * @param executionId - The workflow execution ID.
   * @param nodeExecutionId - The node execution ID.
   * @param output - The output data from the node execution.
   * @param score - The optional score data from the node execution.
   */
  async saveNodeOutput(
    executionId: string,
    nodeExecutionId: string,
    output: Record<string, unknown>,
    score: Record<string, unknown> | null,
  ): Promise<void> {
    try {
      const nodeExecution = await this.prisma.nodeExecution.findUnique({
        where: { id: nodeExecutionId },
        select: {
          nodeId: true,
          nodeKey: true,
          execution: {
            select: {
              workflowId: true,
              workflow: {
                select: { projectId: true },
              },
            },
          },
        },
      });

      if (!nodeExecution) {
        this.logger.warn(`NodeExecution ${nodeExecutionId} not found, cannot save output`);
        return;
      }

      const { workflowId, workflow } = nodeExecution.execution;
      const projectId = workflow.projectId;
      const nodeId = nodeExecution.nodeId;

      // Extract assets from output
      const assets = Array.isArray(output.assets) ? output.assets : [];
      const outputAssetIds: string[] = [];

      for (const asset of assets) {
        const assetRecord = await this.prisma.asset.create({
          data: {
            projectId,
            assetType: this.inferAssetType(output),
            storageType: 'url',
            storageKey: asset.url as string,
            originalUrl: asset.url as string,
            cdnUrl: (asset.url as string) ?? null,
            contentHash: (asset.contentHash as string) ?? '',
            sourceType: 'generated',
            sourceNodeId: nodeId,
            sourceExecutionId: executionId,
            format: (asset.format as string) ?? 'png',
            width: (asset.width as number) ?? null,
            height: (asset.height as number) ?? null,
            duration: (asset.duration as number) ?? null,
            aestheticScore: (score?.aestheticScore as number) ?? null,
            faceSimilarity: (score?.faceSimilarity as number) ?? null,
            overallScore: (score?.overallScore as number) ?? null,
            generationParams: (output as any).params ?? undefined,
          },
        });

        outputAssetIds.push(assetRecord.id);
      }

      // Update the NodeExecution with output asset IDs
      if (outputAssetIds.length > 0) {
        await this.prisma.nodeExecution.update({
          where: { id: nodeExecutionId },
          data: {
            outputAssets: outputAssetIds,
            outputMetadata: output as any,
          },
        });

        // Create AssetRelation entries for upstream connections
        await this.createAssetRelations(nodeExecutionId, outputAssetIds);

        // Create PromptVersion record for the node execution
        await this.createPromptVersion(
          nodeExecutionId,
          output,
          score,
          outputAssetIds,
        );
      }

      this.logger.debug(
        `Saved ${outputAssetIds.length} output assets for NodeExecution ${nodeExecutionId}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to save node output for NodeExecution ${nodeExecutionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  // ─── Private Helpers ──────────────────────────────────────────

  private inferAssetType(output: Record<string, unknown>): string {
    if (output.text) return 'script';
    if (Array.isArray(output.assets)) {
      const first = output.assets[0] as Record<string, unknown> | undefined;
      if (first?.format === 'mp4' || first?.format === 'webm' || first?.duration) {
        return 'video';
      }
      return 'image';
    }
    return 'image';
  }

  private async createAssetRelations(
    nodeExecutionId: string,
    outputAssetIds: string[],
  ): Promise<void> {
    try {
      // Find upstream NodeExecutions and their output assets
      const upstreamExecutions = await this.prisma.nodeExecution.findMany({
        where: {
          executionId: (
            await this.prisma.nodeExecution.findUnique({
              where: { id: nodeExecutionId },
              select: { executionId: true },
            })
          )?.executionId,
          status: 'completed',
          id: { not: nodeExecutionId },
        },
        select: {
          id: true,
          outputAssets: true,
        },
      });

      const existingRelations: Array<{
        parentAssetId: string;
        childAssetId: string;
      }> = await this.prisma.assetRelation.findMany({
        where: {
          childAssetId: { in: outputAssetIds },
        },
        select: {
          parentAssetId: true,
          childAssetId: true,
        },
      });

      const existingSet = new Set(
        existingRelations.map(
          (r) => `${r.parentAssetId}:${r.childAssetId}`,
        ),
      );

      for (const upstream of upstreamExecutions) {
        for (const parentId of upstream.outputAssets) {
          for (const childId of outputAssetIds) {
            const key = `${parentId}:${childId}`;
            if (!existingSet.has(key)) {
              await this.prisma.assetRelation.create({
                data: {
                  parentAssetId: parentId,
                  childAssetId: childId,
                  relationType: 'generated_from',
                  direction: 'forward',
                  weight: 1.0,
                  sourceNodeId: (
                    await this.prisma.nodeExecution.findUnique({
                      where: { id: nodeExecutionId },
                      select: { nodeId: true },
                    })
                  )?.nodeId,
                  sourceExecutionId: (
                    await this.prisma.nodeExecution.findUnique({
                      where: { id: nodeExecutionId },
                      select: { executionId: true },
                    })
                  )?.executionId,
                },
              });
              existingSet.add(key);
            }
          }
        }
      }
    } catch (error) {
      this.logger.warn(
        `Failed to create asset relations for NodeExecution ${nodeExecutionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async createPromptVersion(
    nodeExecutionId: string,
    output: Record<string, unknown>,
    score: Record<string, unknown> | null,
    outputAssetIds: string[],
  ): Promise<void> {
    try {
      const nodeExecution = await this.prisma.nodeExecution.findUnique({
        where: { id: nodeExecutionId },
        select: { executionId: true, nodeKey: true, prompt: true, modelId: true },
      });

      if (!nodeExecution) {
        return;
      }

      // Get the current highest version for this node execution
      const latestVersion = await this.prisma.promptVersion.findFirst({
        where: { nodeExecutionId },
        orderBy: { version: 'desc' },
        select: { version: true },
      });

      // Extract prompt from resolved inputs if not directly available
      const promptText =
        nodeExecution.prompt ??
        ((output as Record<string, unknown>).prompt as string) ??
        '';

      await this.prisma.promptVersion.create({
        data: {
          nodeExecutionId,
          version: (latestVersion?.version ?? 0) + 1,
          prompt: promptText,
          params: output as any,
          resultAssetIds: outputAssetIds,
          score: score as any,
        },
      });

      this.logger.debug(
        `Created PromptVersion for NodeExecution ${nodeExecutionId}`,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to create PromptVersion for NodeExecution ${nodeExecutionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
