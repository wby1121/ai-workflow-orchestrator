"use client";

import { useEffect, useRef, useCallback } from "react";
import { io, type Socket } from "socket.io-client";
import {
  useExecutionStore,
  type WSExecutionEvent,
} from "../store/execution-store";

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:3001/ws/execution";
const RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_ATTEMPTS = 5;

interface UseExecutionWSOptions {
  /** Optional callback when connection is established */
  onConnected?: () => void;
  /** Optional callback when disconnected */
  onDisconnected?: () => void;
  /** Optional callback on unrecoverable error */
  onError?: (error: Error) => void;
}

/**
 * Manages a WebSocket connection to the execution server.
 *
 * - Connects when the store has a non-null executionId
 * - Subscribes to execution events on open
 * - Dispatches every event to executionStore.handleWSMessage()
 * - On disconnect, attempts reconnection up to MAX_RECONNECT_ATTEMPTS
 *   with snapshot recovery via GET /api/executions/:id/snapshot
 * - Cleans up on unmount or when executionId becomes null
 */
export function useExecutionWS(options?: UseExecutionWSOptions): { socket: Socket | null; isConnected: boolean } {
  const socketRef = useRef<Socket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const executionId = useExecutionStore((s) => s.executionId);
  const isRunning = useExecutionStore((s) => s.isRunning);
  const handleWSMessage = useExecutionStore((s) => s.handleWSMessage);
  const hydrateFromSnapshot = useExecutionStore((s) => s.hydrateFromSnapshot);

  // ── Snapshot recovery ──────────────────────────────────────────────────────
  const recoverFromSnapshot = useCallback(
    async (execId: string) => {
      try {
        const { default: apiClient } = await import("@/lib/api-client");
        const res = (await apiClient.get(
          `/executions/${execId}/snapshot`,
        )) as {
          data?: {
            executionId: string;
            isRunning: boolean;
            nodeStates: Record<string, any>;
            nodePreviews: Record<string, string>;
            overallProgress: number;
            totalCost: number;
          };
        };
        const snapshot = res.data ?? (res as any);
        if (snapshot?.executionId) {
          hydrateFromSnapshot(snapshot);
        }
      } catch {
        // Snapshot may not be available — proceed without it
      }
    },
    [hydrateFromSnapshot],
  );

  // ── Connect / disconnect logic ─────────────────────────────────────────────
  useEffect(() => {
    // Only connect when there's an active execution
    if (!executionId || !isRunning) {
      // Clean up any existing connection
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      reconnectAttemptRef.current = 0;
      return;
    }

    function connect() {
      const socket = io(WS_URL, {
        transports: ["websocket"],
        forceNew: true,
        query: { executionId },
      });

      socket.on("connect", () => {
        reconnectAttemptRef.current = 0;
        options?.onConnected?.();

        // Subscribe to this execution's events
        socket.emit("subscribe:execution", { executionId });
      });

      socket.on("disconnect", (_reason: string) => {
        options?.onDisconnected?.();

        // Attempt reconnection with snapshot recovery
        if (reconnectAttemptRef.current < MAX_RECONNECT_ATTEMPTS) {
          reconnectAttemptRef.current += 1;
          reconnectTimerRef.current = setTimeout(() => {
            if (executionId) recoverFromSnapshot(executionId);
            connect();
          }, RECONNECT_DELAY_MS * reconnectAttemptRef.current);
        } else {
          options?.onError?.(
            new Error(
              `WebSocket reconnection failed after ${MAX_RECONNECT_ATTEMPTS} attempts`,
            ),
          );
        }
      });

      socket.on("connect_error", (err: Error) => {
        options?.onError?.(err);
      });

      // Handle all event types
      socket.on("node:state", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socket.on("node:completed", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socket.on("node:error", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socket.on("node:progress", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socket.on("node:preview", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socket.on("workflow:completed", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socket.on("workflow:failed", (event: WSExecutionEvent) => {
        handleWSMessage(event);
      });

      socketRef.current = socket;
    }

    connect();

    // Cleanup on unmount or dependency change
    return () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      reconnectAttemptRef.current = 0;
    };
  }, [executionId, isRunning, handleWSMessage, options, recoverFromSnapshot]);

  return {
    socket: socketRef.current,
    isConnected: socketRef.current?.connected ?? false,
  };
}
