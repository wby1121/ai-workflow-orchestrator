import {
  Controller,
  Get,
  Param,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import { AssetService } from './asset.service';

@Controller('assets')
export class AssetController {
  constructor(private readonly assetService: AssetService) {}

  @Get()
  async findAll(
    @Query('projectId') projectId?: string,
    @Query('workflowId') workflowId?: string,
    @Query('type') type?: string,
  ) {
    const data = await this.assetService.findAll({
      projectId,
      workflowId,
      type,
    });
    return { success: true, data };
  }

  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.assetService.findById(id);
    return { success: true, data };
  }
}
