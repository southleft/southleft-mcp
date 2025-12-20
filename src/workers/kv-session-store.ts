/**
 * KV-based session store for Cloudflare Workers
 */

import type { Session, SessionStore } from '../session/types.js';
import { createEmptySession, isSessionExpired } from '../session/types.js';

const SESSION_PREFIX = 'session:';
const MCP_INIT_PREFIX = 'mcp_init:';

export class KVSessionStore implements SessionStore {
  private kv: KVNamespace;
  private ttlHours: number;

  constructor(kv: KVNamespace, ttlHours: number = 24) {
    this.kv = kv;
    this.ttlHours = ttlHours;
  }

  async get(sessionId: string): Promise<Session | null> {
    const key = SESSION_PREFIX + sessionId;
    const data = await this.kv.get(key, 'json');

    if (!data) {
      return null;
    }

    const session = data as Session;

    // Check if session is expired
    if (isSessionExpired(session)) {
      await this.delete(sessionId);
      return null;
    }

    return session;
  }

  async set(sessionId: string, session: Session): Promise<void> {
    const key = SESSION_PREFIX + sessionId;
    const ttlSeconds = this.ttlHours * 60 * 60;

    // Update the updatedAt timestamp
    session.updatedAt = new Date().toISOString();

    await this.kv.put(key, JSON.stringify(session), {
      expirationTtl: ttlSeconds,
    });
  }

  async delete(sessionId: string): Promise<void> {
    const sessionKey = SESSION_PREFIX + sessionId;
    const mcpInitKey = MCP_INIT_PREFIX + sessionId;

    await Promise.all([
      this.kv.delete(sessionKey),
      this.kv.delete(mcpInitKey),
    ]);
  }

  async isMcpInitialized(sessionId: string): Promise<boolean> {
    const key = MCP_INIT_PREFIX + sessionId;
    const value = await this.kv.get(key);
    return value === 'true';
  }

  async setMcpInitialized(sessionId: string): Promise<void> {
    const key = MCP_INIT_PREFIX + sessionId;
    const ttlSeconds = this.ttlHours * 60 * 60;

    await this.kv.put(key, 'true', {
      expirationTtl: ttlSeconds,
    });
  }

  /**
   * Create a new session and store it
   */
  async create(): Promise<Session> {
    const sessionId = crypto.randomUUID();
    const session = createEmptySession(sessionId, this.ttlHours);
    await this.set(sessionId, session);
    return session;
  }
}
