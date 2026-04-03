import neo4j, { Driver, Session, QueryResult } from 'neo4j-driver';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

class Neo4jClient {
  private driver: Driver | null = null;
  private connected = false;

  async connect(): Promise<void> {
    if (this.connected) return;

    this.driver = neo4j.driver(
      config.neo4j.uri,
      neo4j.auth.basic(config.neo4j.user, config.neo4j.password)
    );

    try {
      await this.driver.verifyConnectivity();
      this.connected = true;
      logger.info('Connected to Neo4j', { uri: config.neo4j.uri });
      await this.initSchema();
    } catch (err) {
      logger.warn('Neo4j connection failed — running without graph storage', {
        error: err instanceof Error ? err.message : String(err),
      });
      this.driver = null;
    }
  }

  private async initSchema(): Promise<void> {
    await this.run(`CREATE CONSTRAINT task_id IF NOT EXISTS FOR (t:Task) REQUIRE t.id IS UNIQUE`);
    await this.run(`CREATE CONSTRAINT subtask_id IF NOT EXISTS FOR (s:SubTask) REQUIRE s.id IS UNIQUE`);
    await this.run(`CREATE CONSTRAINT agent_id IF NOT EXISTS FOR (a:Agent) REQUIRE a.id IS UNIQUE`);
    await this.run(`CREATE CONSTRAINT solution_id IF NOT EXISTS FOR (sol:Solution) REQUIRE sol.id IS UNIQUE`);
    logger.debug('Neo4j schema initialized');
  }

  async run(query: string, params: Record<string, unknown> = {}): Promise<QueryResult> {
    if (!this.driver) {
      // Return a stub when Neo4j is unavailable
      return { records: [], summary: {} as never, keys: [] };
    }

    const session: Session = this.driver.session();
    try {
      return await session.run(query, params);
    } finally {
      await session.close();
    }
  }

  async runInTransaction(
    queries: Array<{ query: string; params: Record<string, unknown> }>
  ): Promise<void> {
    if (!this.driver) return;

    const session = this.driver.session();
    const tx = session.beginTransaction();
    try {
      for (const { query, params } of queries) {
        await tx.run(query, params);
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    } finally {
      await session.close();
    }
  }

  async disconnect(): Promise<void> {
    if (this.driver) {
      await this.driver.close();
      this.connected = false;
      logger.info('Disconnected from Neo4j');
    }
  }

  isConnected(): boolean {
    return this.connected;
  }
}

export const neo4jClient = new Neo4jClient();
