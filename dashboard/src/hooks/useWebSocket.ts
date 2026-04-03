import { useEffect, useRef, useCallback, useState } from 'react';

export type WsEventType =
  | 'round:start' | 'round:end' | 'solution:created' | 'solution:forked'
  | 'solution:eliminated' | 'challenge:raised' | 'cross:pollinate'
  | 'synthesis:start' | 'execution:step' | 'error:occurred' | 'cost:update'
  | 'phase:changed' | 'run:paused' | 'run:resumed' | 'run:aborted' | 'state:snapshot';

export interface WsMessage {
  type: WsEventType;
  taskId: string;
  data: unknown;
  timestamp: string;
}

type EventHandler = (data: unknown) => void;

interface UseWebSocketOptions {
  taskId: string | null;
  onMessage?: (msg: WsMessage) => void;
}

export function useWebSocket({ taskId, onMessage }: UseWebSocketOptions) {
  const ws = useRef<WebSocket | null>(null);
  const handlers = useRef<Map<WsEventType, EventHandler[]>>(new Map());
  const [connected, setConnected] = useState(false);
  const reconnectTimeout = useRef<ReturnType<typeof setTimeout>>();

  const connect = useCallback(() => {
    if (!taskId) return;
    if (ws.current?.readyState === WebSocket.OPEN) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//localhost:3001?taskId=${taskId}`;
    const socket = new WebSocket(url);

    socket.onopen = () => {
      setConnected(true);
      console.log('[WS] Connected for task', taskId);
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as WsMessage;
        onMessage?.(msg);

        const typeHandlers = handlers.current.get(msg.type) ?? [];
        for (const handler of typeHandlers) {
          handler(msg.data);
        }
      } catch (err) {
        console.error('[WS] Parse error', err);
      }
    };

    socket.onclose = () => {
      setConnected(false);
      reconnectTimeout.current = setTimeout(connect, 3000);
    };

    socket.onerror = () => {
      socket.close();
    };

    ws.current = socket;
  }, [taskId, onMessage]);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimeout.current);
      ws.current?.close();
    };
  }, [connect]);

  const on = useCallback((type: WsEventType, handler: EventHandler) => {
    const existing = handlers.current.get(type) ?? [];
    handlers.current.set(type, [...existing, handler]);

    return () => {
      const current = handlers.current.get(type) ?? [];
      handlers.current.set(type, current.filter(h => h !== handler));
    };
  }, []);

  const send = useCallback((type: string, data: unknown) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({ type, taskId, ...data as object }));
    }
  }, [taskId]);

  return { connected, on, send };
}
