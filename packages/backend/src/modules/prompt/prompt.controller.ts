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
import {
  CreatePromptTemplateDto,
  UpdatePromptTemplateDto,
} from './dto/create-prompt-template.dto';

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
    @Body() dto: CreatePromptTemplateDto,
  ) {
    // Strip client-supplied createdBy — it is populated server-side
    // from the authenticated user context (or omitted for unauthenticated use).
    const { createdBy: _forged, ...safe } = dto;
    const data = await this.promptTemplateService.create(safe);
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
    @Body() dto: UpdatePromptTemplateDto,
  ) {
    const data = await this.promptTemplateService.update(id, dto);
    return { success: true, data };
  }

  @Delete(':id')
  async delete(@Param('id', ParseUUIDPipe) id: string) {
    await this.promptTemplateService.delete(id);
    return { success: true, message: 'Prompt template deleted successfully' };
  }
}
