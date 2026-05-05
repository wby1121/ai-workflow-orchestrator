import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './modules/health/health.module';
import { ProjectModule } from './modules/project/project.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { AssetModule } from './modules/asset/asset.module';
import { PromptModule } from './modules/prompt/prompt.module';
import { WebsocketModule } from './modules/websocket/websocket.module';
// import { AiTaskModule } from './modules/ai-task/ai-task.module'; // Needs Redis

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    PrismaModule,
    HealthModule,
    ProjectModule,
    WorkflowModule,
    AssetModule,
    PromptModule,
    WebsocketModule,
    // AiTaskModule, // Enable when Redis is available
  ],
})
export class AppModule {}
