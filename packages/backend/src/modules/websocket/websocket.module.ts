import { Module } from '@nestjs/common';
import { ExecutionGateway } from './execution.gateway';
import { EventBusService } from './event-bus.service';
import { EventDeduplicatorService } from './event-deduplicator.service';

@Module({
  providers: [
    ExecutionGateway,
    EventBusService,
    EventDeduplicatorService,
  ],
  exports: [
    ExecutionGateway,
    EventBusService,
    EventDeduplicatorService,
  ],
})
export class WebsocketModule {}
