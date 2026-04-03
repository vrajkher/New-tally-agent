import express from 'express';
import cors from 'cors';
import http from 'http';
import { router } from './routes.js';
import { createWebSocketServer } from './websocket.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

export function createServer(): { app: express.Application; server: http.Server } {
  const app = express();

  // Middleware
  app.use(cors({ origin: '*' }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Request logging
  app.use((req, _res, next) => {
    logger.debug(`${req.method} ${req.path}`, { body: req.method === 'POST' ? req.body : undefined });
    next();
  });

  // Health check
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // API routes
  app.use('/api', router);

  // Error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logger.error('Unhandled request error', { error: err.message, stack: err.stack });
    res.status(500).json({ error: err.message });
  });

  const server = http.createServer(app);
  createWebSocketServer(server);

  return { app, server };
}

export async function startServer(): Promise<void> {
  const { server } = createServer();

  await new Promise<void>((resolve) => {
    server.listen(config.server.port, () => {
      logger.info(`SwarmExecutor API listening on port ${config.server.port}`);
      logger.info(`WebSocket available on same port (ws://localhost:${config.server.port}?taskId=<id>)`);
      resolve();
    });
  });

  // Graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down...');
    server.close(() => {
      logger.info('Server closed');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
