import 'dotenv/config';
import { neo4jClient } from './graph/neo4j-client.js';
import { startServer } from './api/server.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  logger.info('SwarmExecutor starting up');

  // Connect to Neo4j (non-fatal if unavailable)
  await neo4jClient.connect();

  // Start API + WebSocket server
  await startServer();

  logger.info('SwarmExecutor ready');
  logger.info('API: http://localhost:3001/api');
  logger.info('Health: http://localhost:3001/health');
}

main().catch((err) => {
  logger.error('Fatal startup error', { error: err.message, stack: err.stack });
  process.exit(1);
});
