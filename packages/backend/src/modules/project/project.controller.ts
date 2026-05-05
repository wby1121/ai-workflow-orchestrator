import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ProjectService } from './project.service';
import { WorkflowService } from '../workflow/workflow.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { CreateWorkflowDto } from '../workflow/dto/create-workflow.dto';

@Controller('projects')
export class ProjectController {
  constructor(
    private readonly projectService: ProjectService,
    private readonly workflowService: WorkflowService,
  ) {}

  @Get()
  async findAll() {
    const data = await this.projectService.findAll();
    return { success: true, data };
  }

  @Post()
  async create(@Body() dto: CreateProjectDto) {
    const data = await this.projectService.create(dto);
    return { success: true, data };
  }

  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.projectService.findById(id);
    return { success: true, data };
  }

  @Get(':id/workflows')
  async findWorkflows(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.projectService.findWorkflows(id);
    return { success: true, data };
  }

  @Post(':id/workflows')
  async createWorkflow(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateWorkflowDto,
  ) {
    const data = await this.workflowService.create({
      ...dto,
      projectId: id,
    });
    return { success: true, data };
  }
}
