import { Injectable, Logger } from '@nestjs/common';

type EventCallback = (data: any) => void;

@Injectable()
export class EventBusService {
  private readonly logger = new Logger(EventBusService.name);
  private listeners = new Map<string, Array<EventCallback>>();

  /**
   * Emit an event to all registered listeners.
   * @param event - The event name (e.g., 'workflow:started', 'node:state')
   * @param data - The payload to deliver to listeners
   */
  emit(event: string, data: any): void {
    const cbs = this.listeners.get(event);
    if (!cbs || cbs.length === 0) {
      this.logger.debug(`Event "${event}" emitted but has no listeners`);
      return;
    }

    this.logger.debug(`Event "${event}" emitted to ${cbs.length} listener(s)`);

    // Execute callbacks asynchronously so one slow listener doesn't block others
    for (const callback of cbs) {
      try {
        Promise.resolve(callback(data)).catch((err) => {
          this.logger.error(
            `Async error in EventBus listener for "${event}": ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      } catch (err) {
        this.logger.error(
          `Error in EventBus listener for "${event}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  /**
   * Register a listener for a specific event.
   * Returns the same callback reference so it can be passed to off() later.
   */
  on(event: string, callback: EventCallback): EventCallback {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event)!.push(callback);
    this.logger.debug(`Listener registered for "${event}"`);
    return callback;
  }

  /**
   * Unregister a previously registered listener.
   */
  off(event: string, callback: EventCallback): void {
    const cbs = this.listeners.get(event);
    if (!cbs) return;

    const idx = cbs.indexOf(callback);
    if (idx !== -1) {
      cbs.splice(idx, 1);
      if (cbs.length === 0) {
        this.listeners.delete(event);
      }
      this.logger.debug(`Listener unregistered for "${event}"`);
    }
  }

  /**
   * Get the count of listeners for a given event (useful for diagnostics).
   */
  listenerCount(event: string): number {
    return this.listeners.get(event)?.length ?? 0;
  }

  /**
   * Remove all listeners (useful during module teardown or testing).
   */
  removeAllListeners(event?: string): void {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
  }
}
