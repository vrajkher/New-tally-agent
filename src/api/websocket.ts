import { WebSocket, WebSocketServer } from 'ws';
import { IncomingMessage } from 'http';
import { Server as HttpServer } from 'http';
import { GodsEye } from '../core/gods-eye.js';
import { logger } from '../utils/logger.js';

export type WsEventType =
  | 'round:start'
  | 'round:end'
  | 'solution:created'
  | 'solution:forked'
  | 'solution:eliminated'
  | 'challenge:raised'
  | 'cross:pollinate'
  | 'synthesis:start'
  | 'execution:step'
  | 'error:occurred'
  | 'cost:update'
  | 'phase:changed'
  | 'run:paused'
  | 'run:resumed'
  | 'run:aborted'
  | 'state:snapshot';

export interface WsMessage {
  type: WsEventType;
  taskId: string;
  data: unknown;
  timestamp: string;
}

interface ClientMessage {
  type: 'query_agent' | 'inject_requirement' | 'pause' | 'resume' | 'abort' | 'get_state' | 'eliminate_agent';
  taskId: string;
  agentId?: string;
  question?: string;
  requirement?: string;
}

const rooms = new Map<string, Set<WebSocket>>();
const godsEyes = new Map<string, GodsEye>();

export function createWebSocketServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url ?? '/', `ws://${req.headers.host}`);
    const taskId = url.searchParams.get('taskId') ?? 'global';

    // Add client to room
    if (!rooms.has(taskId)) rooms.set(taskId, new Set());
    rooms.get(taskId)!.add(ws);

    logger.debug('WebSocket client connected', { taskId, totalClients: rooms.get(taskId)!.size });

    // Send current state snapshot if available
    const godsEye = godsEyes.get(taskId);
    if (godsEye) {
      send(ws, 'state:snapshot', taskId, godsEye.getState());
    }

    ws.on('message', async (data) => {
      try {
        const msg = JSON.parse(data.toString()) as ClientMessage;
        await handleClientMessage(ws, msg);
      } catch (err) {
        send(ws, 'error:occurred', taskId, {
          message: err instanceof Error ? err.message : 'Invalid message',
        });
      }
    });

    ws.on('close', () => {
      rooms.get(taskId)?.delete(ws);
      logger.debug('WebSocket client disconnected', { taskId });
    });

    ws.on('error', (err) => {
      logger.warn('WebSocket error', { taskId, error: err.message });
    });
  });

  logger.info('WebSocket server ready');
  return wss;
}

async function handleClientMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
  const { taskId } = msg;
  const godsEye = godsEyes.get(taskId);

  switch (msg.type) {
    case 'get_state': {
      if (godsEye) {
        send(ws, 'state:snapshot', taskId, godsEye.getState());
      }
      break;
    }

    case 'pause': {
      godsEye?.pause();
      broadcast(taskId, 'run:paused', taskId, {});
      break;
    }

    case 'resume': {
      godsEye?.resume();
      broadcast(taskId, 'run:resumed', taskId, {});
      break;
    }

    case 'abort': {
      godsEye?.abort();
      broadcast(taskId, 'run:aborted', taskId, {});
      break;
    }

    case 'inject_requirement': {
      if (msg.requirement && godsEye) {
        godsEye.injectRequirement(msg.requirement);
        broadcast(taskId, 'synthesis:start', taskId, { requirement: msg.requirement });
      }
      break;
    }

    case 'query_agent': {
      if (msg.agentId && msg.question && godsEye) {
        try {
          const response = await godsEye.queryAgent(msg.agentId, msg.question);
          send(ws, 'state:snapshot', taskId, { agentId: msg.agentId, question: msg.question, response });
        } catch (err) {
          send(ws, 'error:occurred', taskId, { message: err instanceof Error ? err.message : String(err) });
        }
      }
      break;
    }

    case 'eliminate_agent': {
      if (msg.agentId && godsEye) {
        godsEye.eliminateAgent(msg.agentId);
      }
      break;
    }
  }
}

export function registerGodsEye(taskId: string, godsEye: GodsEye): void {
  godsEyes.set(taskId, godsEye);

  // Forward all GodsEye events to WebSocket room
  const events: WsEventType[] = [
    'phase:changed', 'run:paused', 'run:resumed', 'run:aborted',
    'synthesis:start', 'execution:step', 'error:occurred',
  ];

  for (const event of events) {
    godsEye.on(event, (data) => broadcast(taskId, event, taskId, data));
  }

  // Cost updates every 5 seconds
  const costInterval = setInterval(() => {
    const state = godsEye.getState();
    broadcast(taskId, 'cost:update', taskId, {
      cost_so_far: state.cost_so_far,
      estimated_remaining: state.estimated_remaining_cost,
    });
  }, 5000);

  godsEye.once('run:aborted', () => clearInterval(costInterval));
  godsEye.once('phase:changed', (d: { to: string }) => {
    if (d.to === 'complete') clearInterval(costInterval);
  });
}

export function broadcast(taskId: string, type: WsEventType, msgTaskId: string, data: unknown): void {
  const clients = rooms.get(taskId) ?? new Set();
  const msg: WsMessage = {
    type,
    taskId: msgTaskId,
    data,
    timestamp: new Date().toISOString(),
  };
  const payload = JSON.stringify(msg);

  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function send(ws: WebSocket, type: WsEventType, taskId: string, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, taskId, data, timestamp: new Date().toISOString() }));
  }
}
