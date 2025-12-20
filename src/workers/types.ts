/**
 * Cloudflare Workers environment bindings and types
 */

export interface Env {
  // KV Namespaces
  SESSIONS: KVNamespace;

  // Environment variables
  ENVIRONMENT: string;
  LOG_LEVEL: string;
  SESSION_TTL_HOURS: string;
  ALLOWED_ORIGINS: string;
  WP_SITE_URL?: string;

  // Secrets
  SESSION_SECRET: string;
}

export interface WorkerContext {
  env: Env;
  request: Request;
  baseUrl: string;
}

/**
 * Session data stored in KV
 */
export interface Session {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;

  // WordPress connection
  wpSiteUrl?: string;
  wpUsername?: string;
  wpAppPassword?: string; // Encrypted
  wpUserId?: number;
  wpUserEmail?: string;

  // MCP state
  mcpInitialized: boolean;

  // OAuth flow state (for connect flow)
  pendingConnectState?: string;
}

/**
 * Session store interface
 */
export interface SessionStore {
  get(sessionId: string): Promise<Session | null>;
  set(sessionId: string, session: Session): Promise<void>;
  delete(sessionId: string): Promise<void>;
  isMcpInitialized(sessionId: string): Promise<boolean>;
  setMcpInitialized(sessionId: string): Promise<void>;
}
