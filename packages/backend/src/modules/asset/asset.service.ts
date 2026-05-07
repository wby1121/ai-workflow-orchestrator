import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AssetService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(filters?: {
    projectId?: string;
    workflowId?: string;
    type?: string;
  }) {
    // Build a list of AND conditions explicitly to avoid the OR semantics pitfall:
    // mixing AND fields (projectId, assetType) with an OR array at the where
    // top level can produce unintended query shapes.
    const conditions: Record<string, unknown>[] = [];

    if (filters?.projectId) {
      conditions.push({ projectId: filters.projectId });
    }

    if (filters?.type) {
      conditions.push({ assetType: filters.type });
    }

    if (filters?.workflowId) {
      conditions.push({
        sourceNodeId: { in: await this.getNodeIdsForWorkflow(filters.workflowId) },
      });
    }

    const where: Record<string, unknown> = {};
    if (conditions.length === 1) {
      Object.assign(where, conditions[0]);
    } else if (conditions.length > 1) {
      where.AND = conditions;
    }

    return this.prisma.asset.findMany({
      where: where as any,
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string) {
    return this.prisma.asset.findUnique({
      where: { id },
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
        character: {
          select: {
            id: true,
            name: true,
          },
        },
        scene: {
          select: {
            id: true,
            name: true,
          },
        },
        shot: {
          select: {
            id: true,
            index: true,
          },
        },
      },
    });
  }

  private async getNodeIdsForWorkflow(workflowId: string): Promise<string[]> {
    const nodes = await this.prisma.workflowNode.findMany({
      where: { workflowId },
      select: { id: true },
    });
    return nodes.map((n) => n.id);
  }
}
