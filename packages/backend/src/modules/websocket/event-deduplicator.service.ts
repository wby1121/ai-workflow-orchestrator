import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

@Injectable()
export class EventDeduplicatorService implements OnModuleDestroy {
  private readonly logger = new Logger(EventDeduplicatorService.name);
  private processed = new Map<string, number>(); // key → timestamp

  private readonly TTL_MS = 300_000; // 5 minutes
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // Run cleanup every 5 minutes
    this.cleanupInterval = setInterval(() => this.cleanup(), this.TTL_MS);
  }

  /**
   * Determine whether an event should be processed.
   * Returns false if an identical event (same nodeExecutionId + state + attempt)
   * was already processed within the last 5 minutes.
   */
  shouldProcess(nodeExecutionId: string, state: string, attempt: number): boolean {
    const key = `${nodeExecutionId}:${state}:${attempt}`;
    const lastProcessed = this.processed.get(key);

    if (lastProcessed !== undefined && Date.now() - lastProcessed < this.TTL_MS) {
      this.logger.warn(`Duplicate event suppressed: ${key}`);
      return false;
    }

    this.processed.set(key, Date.now());
    return true;
  }

  /**
   * Remove entries older than the TTL (5 minutes).
   * Called automatically on an interval, and can be called manually for immediate cleanup.
   */
  cleanup(): void {
    const now = Date.now();
    let removedCount = 0;

    for (const [key, timestamp] of this.processed.entries()) {
      if (now - timestamp >= this.TTL_MS) {
        this.processed.delete(key);
        removedCount++;
      }
    }

    if (removedCount > 0) {
      this.logger.debug(`Event deduplicator cleanup: removed ${removedCount} stale entries`);
    }
  }

  /**
   * Dispose of the cleanup interval.
   * Call this during module teardown to prevent memory leaks.
   */
  onModuleDestroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.processed.clear();
  }
}
