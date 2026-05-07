import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';

@Injectable()
export class WorkflowService {
  private readonly logger = new Logger(WorkflowService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.prisma.workflow.findMany({
      include: {
        project: true,
        _count: {
          select: {
            nodes: true,
            edges: true,
            executions: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string) {
    const workflow = await this.prisma.workflow.findUnique({
      where: { id },
      include: {
        project: true,
        nodes: {
          orderBy: { createdAt: 'asc' },
        },
        edges: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!workflow) {
      throw new NotFoundException(`Workflow with ID "${id}" not found`);
    }

    return workflow;
  }

  async create(dto: CreateWorkflowDto) {
    const { nodes, edges, ...workflowData } = dto;

    return this.prisma.$transaction(async (tx) => {
      // Create the workflow
      const workflow = await tx.workflow.create({
        data: {
          name: workflowData.name,
          projectId: workflowData.projectId,
          description: workflowData.description ?? null,
        },
      });

      // Create nodes if provided
      const createdNodes: Array<{ id: string; nodeKey: string }> = [];
      if (nodes && nodes.length > 0) {
        for (const node of nodes) {
          const createdNode = await tx.workflowNode.create({
            data: {
              workflowId: workflow.id,
              nodeKey: node.nodeKey,
              type: node.type,
              label: node.label,
              positionX: node.positionX ?? 0,
              positionY: node.positionY ?? 0,
              params: (node.params ?? {}) as any,
              inputPorts: (node.inputPorts ?? []) as Array<{ id: string; label: string; type: string }>,
              outputPorts: (node.outputPorts ?? []) as Array<{ id: string; label: string; type: string }>,
            },
          });
          createdNodes.push({ id: createdNode.id, nodeKey: createdNode.nodeKey });
        }
      }

      // Build a map of nodeKey -> nodeId for edge creation
      const nodeKeyToId = new Map(createdNodes.map((n) => [n.nodeKey, n.id]));

      // Create edges if provided
      if (edges && edges.length > 0) {
        for (const edge of edges) {
          const sourceNodeId = edge.sourceNodeId ?? nodeKeyToId.get(edge.sourceNodeKey);
          const targetNodeId = edge.targetNodeId ?? nodeKeyToId.get(edge.targetNodeKey);

          if (!sourceNodeId) {
            throw new Error(`Edge references unknown source node key: "${edge.sourceNodeKey}"`);
          }
          if (!targetNodeId) {
            throw new Error(`Edge references unknown target node key: "${edge.targetNodeKey}"`);
          }

          await tx.workflowEdge.create({
            data: {
              workflowId: workflow.id,
              sourceNodeId,
              sourcePortId: edge.sourcePortId,
              targetNodeId,
              targetPortId: edge.targetPortId,
              label: edge.label ?? null,
            },
          });
        }
      }

      // Return the full workflow with relations
      return tx.workflow.findUnique({
        where: { id: workflow.id },
        include: {
          project: true,
          nodes: { orderBy: { createdAt: 'asc' } },
          edges: { orderBy: { createdAt: 'asc' } },
        },
      });
    });
  }

  async update(id: string, dto: UpdateWorkflowDto) {
    const existing = await this.prisma.workflow.findUnique({ where: { id } });

    if (!existing) {
      throw new NotFoundException(`Workflow with ID "${id}" not found`);
    }

    const { nodes, edges, ...workflowData } = dto;
    this.logger.debug(`Nodes: ${nodes?.length ?? 0} items, Edges: ${edges?.length ?? 0} items`);

    return this.prisma.$transaction(async (tx) => {
      try {
      // Update basic workflow fields if provided
      if (Object.keys(workflowData).length > 0) {
        await tx.workflow.update({
          where: { id },
          data: {
            ...(workflowData.name !== undefined && { name: workflowData.name }),
            ...(workflowData.description !== undefined && { description: workflowData.description }),
          },
        });
      }

      // Replace nodes if provided
      if (nodes) {
        // Get existing node keys for diff-based update
        const existingNodes = await tx.workflowNode.findMany({
          where: { workflowId: id },
          select: { id: true, nodeKey: true },
        });
        const existingNodeKeys = new Map(existingNodes.map((n) => [n.nodeKey, n.id]));

        const validNodes = nodes.filter((n: any) => n.nodeKey);
        const incomingKeys = new Set(validNodes.map((n: any) => n.nodeKey));

        // Delete nodes that are no longer in the incoming DAG (keep history intact)
        const keysToRemove = existingNodes
          .filter((n) => !incomingKeys.has(n.nodeKey))
          .map((n) => n.nodeKey);
        if (keysToRemove.length > 0) {
          const nodesToRemove = existingNodes
            .filter((n) => keysToRemove.includes(n.nodeKey))
            .map((n) => n.id);
          // Delete cache entries for removed nodes
          await tx.nodeCache.deleteMany({ where: { nodeId: { in: nodesToRemove } } });
          // Delete the nodes (cascade handles edges)
          await tx.workflowNode.deleteMany({ where: { id: { in: nodesToRemove } } });
        }

        // Upsert remaining nodes (create new, update existing)
        const createdNodes: Array<{ id: string; nodeKey: string }> = [];
        for (const node of validNodes) {
          const existingId = existingNodeKeys.get(node.nodeKey);
          if (existingId) {
            // Update existing node — preserves execution history
            await tx.workflowNode.update({
              where: { id: existingId },
              data: {
                type: node.type || 'image_gen',
                label: node.label || 'Node',
                positionX: node.positionX ?? 0,
                positionY: node.positionY ?? 0,
                params: (node.params ?? {}) as any,
                inputPorts: (node.inputPorts ?? []) as Array<{ id: string; label: string; type: string }>,
                outputPorts: (node.outputPorts ?? []) as Array<{ id: string; label: string; type: string }>,
              },
            });
            createdNodes.push({ id: existingId, nodeKey: node.nodeKey });
          } else {
            // Create new node
            const createdNode = await tx.workflowNode.create({
              data: {
                workflowId: id,
                nodeKey: node.nodeKey,
                type: node.type || 'image_gen',
                label: node.label || 'Node',
                positionX: node.positionX ?? 0,
                positionY: node.positionY ?? 0,
                params: (node.params ?? {}) as any,
                inputPorts: (node.inputPorts ?? []) as Array<{ id: string; label: string; type: string }>,
                outputPorts: (node.outputPorts ?? []) as Array<{ id: string; label: string; type: string }>,
              },
            });
            createdNodes.push({ id: createdNode.id, nodeKey: createdNode.nodeKey });
          }
        }

        // Re-create edges if also provided, or if edges is explicitly empty array
        if (edges !== undefined) {
          const nodeKeyToId = new Map(createdNodes.map((n) => [n.nodeKey, n.id]));

          // Delete edges where source or target node no longer exists
          const allExistingEdges = await tx.workflowEdge.findMany({
            where: { workflowId: id },
            select: { sourceNodeId: true, targetNodeId: true, id: true },
          });
          const validNodeIds = new Set(createdNodes.map((n) => n.id));
          const staleEdgeIds = allExistingEdges
            .filter((e) => !validNodeIds.has(e.sourceNodeId) || !validNodeIds.has(e.targetNodeId))
            .map((e) => e.id);
          if (staleEdgeIds.length > 0) {
            await tx.workflowEdge.deleteMany({ where: { id: { in: staleEdgeIds } } });
          }

          for (const edge of edges) {
            // Skip edges with missing nodeKeys (defensive)
            if (!edge.sourceNodeKey || !edge.targetNodeKey) continue;

            const sourceNodeId = nodeKeyToId.get(edge.sourceNodeKey);
            const targetNodeId = nodeKeyToId.get(edge.targetNodeKey);

            if (!sourceNodeId || !targetNodeId) {
              console.warn(`Skipping edge: unknown node key (src=${edge.sourceNodeKey}, tgt=${edge.targetNodeKey})`);
              continue;
            }

            await tx.workflowEdge.upsert({
              where: {
                workflowId_sourceNodeId_sourcePortId_targetNodeId_targetPortId: {
                  workflowId: id,
                  sourceNodeId,
                  sourcePortId: edge.sourcePortId || 'output',
                  targetNodeId,
                  targetPortId: edge.targetPortId || 'input',
                },
              },
              create: {
                workflowId: id,
                sourceNodeId,
                sourcePortId: edge.sourcePortId || 'output',
                targetNodeId,
                targetPortId: edge.targetPortId || 'input',
                label: edge.label ?? null,
              },
              update: { label: edge.label ?? null },
            });
          }
        }
      }

      // Return the updated workflow with relations
      return tx.workflow.findUnique({
        where: { id },
        include: {
          project: true,
          nodes: { orderBy: { createdAt: 'asc' } },
          edges: { orderBy: { createdAt: 'asc' } },
        },
      });
      } catch (err: any) {
        console.error('[WorkflowService.update] Transaction error:', err.message, err.code);
        throw err;
      }
    });
  }

  async delete(id: string) {
    const workflow = await this.prisma.workflow.findUnique({ where: { id } });

    if (!workflow) {
      throw new NotFoundException(`Workflow with ID "${id}" not found`);
    }

    return this.prisma.workflow.delete({
      where: { id },
    });
  }
}
