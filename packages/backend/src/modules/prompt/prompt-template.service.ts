import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class PromptTemplateService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(filters?: { projectId?: string; category?: string }) {
    const where: Record<string, unknown> = {};

    if (filters?.projectId) {
      where.projectId = filters.projectId;
    }

    if (filters?.category) {
      where.category = filters.category;
    }

    return this.prisma.promptTemplate.findMany({
      where: where as any,
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        _count: {
          select: {
            promptVersions: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findById(id: string) {
    const template = await this.prisma.promptTemplate.findUnique({
      where: { id },
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        promptVersions: {
          orderBy: { version: 'desc' },
          take: 10,
        },
      },
    });

    if (!template) {
      throw new NotFoundException(`Prompt template with ID "${id}" not found`);
    }

    return template;
  }

  async create(data: {
    name: string;
    template: string;
    category?: string;
    negativeTemplate?: string;
    variables?: Array<{ name: string; type: string; label: string }>;
    tags?: string[];
    projectId?: string;
    createdBy?: string;
  }) {
    return this.prisma.promptTemplate.create({
      data: {
        name: data.name,
        template: data.template,
        category: data.category ?? 'general',
        negativeTemplate: data.negativeTemplate ?? null,
        variables: (data.variables ?? []) as any,
        tags: data.tags ?? [],
        projectId: data.projectId ?? null,
        createdBy: data.createdBy ?? null,
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  async update(
    id: string,
    data: {
      name?: string;
      template?: string;
      category?: string;
      negativeTemplate?: string;
      variables?: Array<{ name: string; type: string; label: string }>;
      tags?: string[];
    },
  ) {
    const existing = await this.prisma.promptTemplate.findUnique({ where: { id } });

    if (!existing) {
      throw new NotFoundException(`Prompt template with ID "${id}" not found`);
    }

    return this.prisma.promptTemplate.update({
      where: { id },
      data: data as any,
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  async delete(id: string) {
    const existing = await this.prisma.promptTemplate.findUnique({ where: { id } });

    if (!existing) {
      throw new NotFoundException(`Prompt template with ID "${id}" not found`);
    }

    return this.prisma.promptTemplate.delete({ where: { id } });
  }
}
