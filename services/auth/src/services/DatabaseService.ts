import { Pool, PoolClient } from 'pg';

export class DatabaseService {
  private pool: Pool;
  private isConnected: boolean = false;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.pool.on('connect', (_client: PoolClient) => {
      console.log('🔌 New database connection established');
      this.isConnected = true;
    });

    this.pool.on('error', (err: Error, _client: PoolClient) => {
      console.error('❌ Database error:', err);
      this.isConnected = false;
    });

    this.pool.on('remove', () => {
      console.log('🔌 Database connection removed');
    });
  }

  async connect(): Promise<void> {
    try {
      const client = await this.pool.connect();
      console.log('✅ Database connected successfully');
      client.release();
      this.isConnected = true;
    } catch (error) {
      console.error('❌ Database connection failed:', error);
      this.isConnected = false;
      throw error;
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      const client = await this.pool.connect();
      await client.query('SELECT 1');
      client.release();
      return true;
    } catch (error) {
      console.error('❌ Database health check failed:', error);
      return false;
    }
  }

  getPool(): Pool {
    return this.pool;
  }

  isHealthy(): boolean {
    return this.isConnected;
  }

  async close(): Promise<void> {
    await this.pool.end();
    this.isConnected = false;
    console.log('🔌 Database connection closed');
  }
}
