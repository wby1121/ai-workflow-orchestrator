import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';

@Injectable()
export class ProjectService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.prisma.project.findMany({
      include: {
        organization: true,
        owner: true,
        members: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: {
        organization: true,
        owner: true,
        members: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundException(`Project with ID "${id}" not found`);
    }

    return project;
  }

  async findWorkflows(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found`);
    }

    return this.prisma.workflow.findMany({
      where: { projectId },
      include: {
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

  async create(dto: CreateProjectDto) {
    // Resolve default IDs for MVP single-user mode
    const organizationId = dto.organizationId ?? await this.resolveDefaultOrganizationId();
    const ownerId = dto.ownerId ?? await this.resolveDefaultUserId();

    return this.prisma.project.create({
      data: {
        name: dto.name,
        organizationId,
        ownerId,
        description: dto.description,
      },
      include: {
        organization: true,
        owner: true,
      },
    });
  }

  private async resolveDefaultOrganizationId(): Promise<string> {
    // Try to find the seed organization by slug
    const org = await this.prisma.organization.findFirst({
      where: { slug: 'cineflow-seed-org' },
      orderBy: { createdAt: 'asc' },
    });
    if (org) return org.id;

    // Fallback: get the first organization
    const firstOrg = await this.prisma.organization.findFirst({
      orderBy: { createdAt: 'asc' },
    });
    if (firstOrg) return firstOrg.id;

    // Auto-create a default organization for MVP mode (no seed required).
    const created = await this.prisma.organization.create({
      data: {
        name: 'Default Organization',
        slug: 'cineflow-seed-org',
        plan: 'pro',
        settings: {
          maxProjects: 50,
          maxMembers: 10,
          featureFlags: {
            advancedConsistency: true,
            batchGeneration: true,
            apiAccess: true,
          },
        },
      },
    });
    return created.id;
  }

  private async resolveDefaultUserId(): Promise<string> {
    // Try to find the seed user by email
    const user = await this.prisma.user.findFirst({
      where: { email: 'seed@cineflow.dev' },
    });
    if (user) return user.id;

    // Fallback: get the first user
    const firstUser = await this.prisma.user.findFirst({
      orderBy: { createdAt: 'asc' },
    });
    if (firstUser) return firstUser.id;

    // Auto-create a default user for MVP mode (no seed required).
    const created = await this.prisma.user.create({
      data: {
        email: 'seed@cineflow.dev',
        name: 'Default User',
      },
    });
    return created.id;
  }

  async update(id: string, data: { name?: string; description?: string; status?: string }) {
    const project = await this.prisma.project.findUnique({ where: { id } });

    if (!project) {
      throw new NotFoundException(`Project with ID "${id}" not found`);
    }

    return this.prisma.project.update({
      where: { id },
      data,
      include: {
        organization: true,
        owner: true,
      },
    });
  }

  async delete(id: string) {
    const project = await this.prisma.project.findUnique({ where: { id } });

    if (!project) {
      throw new NotFoundException(`Project with ID "${id}" not found`);
    }

    return this.prisma.project.delete({
      where: { id },
    });
  }
}
