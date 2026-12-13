import { MongoClient, type ClientSession, type Db } from "mongodb";

/**
 * Thin, typed wrapper around the Native Driver. Owns the connection lifecycle
 * and the transaction helper — nothing else in the app creates clients.
 *
 * NOTE: `withTransaction` requires a **replica set** (Atlas free tier is one;
 * a standalone `mongod` is not). See docs/domain-model.v2.md INV-2.
 */
export class MongoDb {
  private client?: MongoClient;
  private database?: Db;

  constructor(
    private readonly uri: string,
    private readonly dbName: string,
    /** Bounded per instance: instances × pool must stay below Atlas limits. */
    private readonly maxPoolSize = 10,
  ) {}

  async connect(): Promise<void> {
    if (this.database) return;
    this.client = new MongoClient(this.uri, {
      maxPoolSize: this.maxPoolSize,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
    });
    await this.client.connect();
    this.database = this.client.db(this.dbName);
  }

  /** Fails fast if used before `connect()`. */
  get db(): Db {
    if (!this.database) throw new Error("MongoDb not connected — call connect() first");
    return this.database;
  }

  async ping(): Promise<void> {
    await this.db.command({ ping: 1 });
  }

  /**
   * Run `fn` inside a single MongoDB transaction. The callback must not
   * perform network I/O (INV: no provider calls inside a transaction).
   */
  async withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    if (!this.client) throw new Error("MongoDb not connected — call connect() first");
    const session = this.client.startSession();
    try {
      let result!: T;
      await session.withTransaction(async () => {
        result = await fn(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async close(): Promise<void> {
    await this.client?.close();
    this.client = undefined;
    this.database = undefined;
  }
}
