import { Module } from '@nestjs/common';
import { PromptController } from './prompt.controller';
import { PromptTemplateService } from './prompt-template.service';

@Module({
  controllers: [PromptController],
  providers: [PromptTemplateService],
  exports: [PromptTemplateService],
})
export class PromptModule {}
