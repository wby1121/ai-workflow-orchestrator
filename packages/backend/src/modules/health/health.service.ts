import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  async check() {
    const start = Date.now();
    let dbConnected = false;
    let dbError: string | null = null;

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbConnected = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown database error';
      dbError = message;
    }

    const dbLatencyMs = Date.now() - start;

    const status: 'ok' | 'degraded' = dbConnected ? 'ok' : 'degraded';

    return {
      status,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      database: {
        connected: dbConnected,
        latencyMs: dbLatencyMs,
        error: dbError,
      },
    };
  }

  async checkDb() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { connected: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown database error';
      throw new ServiceUnavailableException({
        connected: false,
        error: message,
      });
    }
  }
}
