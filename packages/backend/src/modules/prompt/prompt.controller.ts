import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import { PromptTemplateService } from './prompt-template.service';

@Controller('prompt-templates')
export class PromptController {
  constructor(private readonly promptTemplateService: PromptTemplateService) {}

  @Get()
  async findAll(
    @Query('projectId') projectId?: string,
    @Query('category') category?: string,
  ) {
    const data = await this.promptTemplateService.findAll({ projectId, category });
    return { success: true, data };
  }

  @Post()
  async create(
    @Body()
    body: {
      name: string;
      template: string;
      category?: string;
      negativeTemplate?: string;
      variables?: Array<{ name: string; type: string; label: string }>;
      tags?: string[];
      projectId?: string;
      createdBy?: string;
    },
  ) {
    const data = await this.promptTemplateService.create(body);
    return { success: true, data };
  }

  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.promptTemplateService.findById(id);
    return { success: true, data };
  }

  @Put(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    body: {
      name?: string;
      template?: string;
      category?: string;
      negativeTemplate?: string;
      variables?: Array<{ name: string; type: string; label: string }>;
      tags?: string[];
    },
  ) {
    const data = await this.promptTemplateService.update(id, body);
    return { success: true, data };
  }

  @Delete(':id')
  async delete(@Param('id', ParseUUIDPipe) id: string) {
    await this.promptTemplateService.delete(id);
    return { success: true, message: 'Prompt template deleted successfully' };
  }
}
