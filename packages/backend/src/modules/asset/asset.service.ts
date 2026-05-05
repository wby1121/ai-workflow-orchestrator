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
    const where: Record<string, unknown> = {};

    if (filters?.projectId) {
      where.projectId = filters.projectId;
    }

    if (filters?.type) {
      where.assetType = filters.type;
    }

    // When workflowId is provided, we find assets associated with nodes
    // that belong to that workflow, or assets linked via other relations
    if (filters?.workflowId) {
      where.OR = [
        { sourceNodeId: { in: await this.getNodeIdsForWorkflow(filters.workflowId) } },
      ];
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
